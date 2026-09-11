/**
 * Per-guild audio player / queue manager.
 *
 * Features:
 *  - Robust queue indexing (never drops new playlist loads)
 *  - High-performance, stutter-free PCM audio pipeline
 *  - Loop modes: off / track / queue
 *  - Shuffle toggle
 *  - Volume control (0–200 %) with quick step adjustment
 *  - Auto-advance & Previous track support
 *  - Auto-leave after 5 min of idle
 *  - Playback duration tracking for dynamic progress bar
 */

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  NoSubscriberBehavior,
  StreamType,
} = require('@discordjs/voice');

const youtube = require('./youtube');
const { sendPanel, updatePanel } = require('./panel');
const { getRecommendedTrack } = require('./recommendations');
const db = require('./db');

/** Map<guildId, GuildQueue> */
const queues = new Map();

const LoopMode = { OFF: 0, TRACK: 1, QUEUE: 2 };

class GuildQueue {
  constructor(guildId) {
    this.guildId = guildId;
    this.textChannel = null;
    this.voiceChannel = null;
    this.connection = null;
    this.player = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Play },
    });
    this.tracks = [];
    this.current = 0;
    this.loop = LoopMode.OFF;
    this.shuffle = false;
    this.volume = 100;
    this.panelMessage = null;
    this.panelShowLyrics = false;
    this.autoplay = true;
    this._idleTimeout = null;
    this._volumeTransform = null;
    this.currentResource = null;
    this._activeProcess = null;
    this.loadingSessionId = 0;
    this._playId = 0;
    this._isLoadingTrack = false;
    this.trackedMessages = [];

    // Wire up auto-advance
    this.player.on(AudioPlayerStatus.Idle, () => this._onIdle());
    this.player.on('error', err => {
      console.error(`[player:${guildId}] AudioPlayer error:`, err.message);
      if (this._isLoadingTrack) return;
      this._onIdle();
    });
  }

  /** Connect to voice and start playing. */
  async connect(voiceChannel, textChannel) {
    this.voiceChannel = voiceChannel;
    this.textChannel = textChannel;

    this.connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: true,
    });

    this.connection.subscribe(this.player);

    // Handle disconnects
    this.connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(this.connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(this.connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        this.destroy();
      }
    });
  }

  /** Add tracks and start playing if not already playing a valid track. */
  async enqueue(tracks, textChannel) {
    if (textChannel) this.textChannel = textChannel;
    if (!tracks || tracks.length === 0) return;

    const startIndex = this.tracks.length;
    this.tracks.push(...tracks);

    const isCurrentlyPlaying =
      (this.player.state.status === AudioPlayerStatus.Playing ||
       this.player.state.status === AudioPlayerStatus.Buffering ||
       this.player.state.status === AudioPlayerStatus.Paused) &&
      this.current < startIndex &&
      this.tracks[this.current] !== undefined;

    if (!isCurrentlyPlaying) {
      this.current = startIndex;
      await this.play();
    } else {
      await updatePanel(this);
    }
  }

  /** Play the track at this.current index. */
  async play() {
    this._clearIdle();
    const track = this.tracks[this.current];
    if (!track) return this._startIdle();

    const playId = ++this._playId;
    this._isLoadingTrack = true;
    this.currentResource = null;

    // Kill any active stream process
    this._killActiveProcess();

    // Stop current player resource safely so it doesn't emit unexpected audio
    this.player.stop(true);

    const audio = await youtube.createAudioStream(track.url, track);

    // If another play() was invoked while this was fetching, abort this stale stream
    if (this._playId !== playId) {
      if (audio?.process) {
        try { audio.process.kill(); } catch {}
      }
      return;
    }

    if (!audio || !audio.stream) {
      this._isLoadingTrack = false;
      if (this.textChannel) {
        try {
          const msg = await this.textChannel.send(`⚠️ Could not stream **${track.title}** — skipping to next.`);
          this.trackMessage(msg);
        } catch {}
      }
      return this._advance();
    }

    // Populate duration & thumbnail if missing
    if (audio.duration && (!track.duration || track.duration <= 0)) {
      track.duration = audio.duration * 1000;
    }
    if (audio.thumbnail && !track.thumbnail) {
      track.thumbnail = audio.thumbnail;
    }

    this._activeProcess = audio.process;

    const resource = createAudioResource(audio.stream, {
      inputType: audio.type || StreamType.Raw,
      inlineVolume: true,
    });
    resource.metadata = { playId };

    resource.volume.setVolume(this.volume / 100);
    this._volumeTransform = resource.volume;
    this.currentResource = resource;
    this._isLoadingTrack = false;

    this.player.play(resource);

    this.panelShowLyrics = false;
    await sendPanel(this);
    this._saveState();
  }

  /** Background save queue state to MongoDB for resumeplaylist */
  async _saveState() {
    try {
      if (this.tracks && this.tracks.length > 0) {
        await db.saveQueueState(this.guildId, {
          voiceChannelId: this.voiceChannel?.id,
          textChannelId: this.textChannel?.id,
          tracks: this.tracks,
          currentIndex: this.current,
          loop: this.loop,
          shuffle: this.shuffle,
          volume: this.volume,
        });
      }
    } catch {}
  }

  /** Get elapsed time in ms */
  getPlaybackDuration() {
    return this.currentResource?.playbackDuration ?? 0;
  }

  /** Set volume 0-200 */
  setVolume(v) {
    this.volume = Math.max(0, Math.min(200, v));
    if (this._volumeTransform) {
      this._volumeTransform.setVolume(this.volume / 100);
    }
  }

  /** Adjust volume by delta */
  adjustVolume(delta) {
    this.setVolume(this.volume + delta);
    return this.volume;
  }

  /** Skip to next track (bypasses single track loop on manual skip). */
  skip() {
    this._advance(true);
  }

  /** Play previous track. */
  previous() {
    if (this.current > 0) {
      this.current--;
      this.play();
    } else {
      this.play();
    }
  }

  /** Pause playback. */
  pause() {
    this.player.pause();
  }

  /** Resume playback. */
  resume() {
    this.player.unpause();
  }

  /** Create a new loading session ID to cancel previous in-flight loaders. */
  createLoadingSession() {
    this.loadingSessionId++;
    return this.loadingSessionId;
  }

  /** Check if a loading session is still valid for this queue. */
  isSessionActive(sessionId) {
    return this.loadingSessionId === sessionId && !!this.connection;
  }

  /** Stop playback and clear queue. */
  stop() {
    this.loadingSessionId++;
    this._playId++;
    this._isLoadingTrack = false;
    this.tracks = [];
    this.current = 0;
    this.currentResource = null;
    this._killActiveProcess();
    this.player.stop(true);
    this._startIdle();
  }

  /** Cycle loop mode: OFF → TRACK → QUEUE → OFF */
  cycleLoop() {
    this.loop = (this.loop + 1) % 3;
    return ['Off', 'Track', 'Queue'][this.loop];
  }

  /** Track a message sent by the bot so it can be deleted on disconnect. */
  trackMessage(msg) {
    if (msg) this.trackedMessages.push(msg);
  }

  /** Toggle shuffle. */
  toggleShuffle() {
    this.shuffle = !this.shuffle;
    return this.shuffle;
  }

  /** Get current track or null. */
  nowPlaying() {
    return this.tracks[this.current] ?? null;
  }

  /** Get next track preview */
  nextTrack() {
    return this.tracks[this.current + 1] ?? null;
  }

  /* ── internal ─────────────────────────────────── */

  _onIdle() {
    // Ignore spurious Idle events during manual skips, track loading, or if no active resource was running
    if (this._isLoadingTrack) return;
    if (!this.currentResource) return;

    this.currentResource = null;
    this._advance();
  }

  async _advance(forceNext = false) {
    this._killActiveProcess();
    this.currentResource = null;

    if (!forceNext && this.loop === LoopMode.TRACK) {
      return this.play();
    }

    if (this.shuffle) {
      if (this.tracks.length > 1) {
        let nextIndex;
        do { nextIndex = Math.floor(Math.random() * this.tracks.length); }
        while (nextIndex === this.current);
        this.current = nextIndex;
      }
      return this.play();
    }

    const previousTrack = this.tracks[this.current] || this.tracks[this.tracks.length - 1];
    this.current++;

    if (this.current >= this.tracks.length) {
      if (this.loop === LoopMode.QUEUE) {
        this.current = 0;
        return this.play();
      }

      // Autoplay: If out of songs, automatically recommend based on the previous track!
      if (this.autoplay && previousTrack) {
        try {
          const rec = await getRecommendedTrack(previousTrack, this.tracks);
          if (rec) {
            this.tracks.push(rec);
            return this.play();
          }
        } catch (err) {
          console.error('[autoplay:advance:error]', err.message);
        }
      }

      return this._startIdle();
    }

    this.play();
  }

  _killActiveProcess() {
    if (!this._activeProcess) return;
    try { this._activeProcess.kill(); } catch {}
    this._activeProcess = null;
  }

  _startIdle() {
    this._clearIdle();
    this._idleTimeout = setTimeout(() => {
      this.destroy();
    }, 5 * 60 * 1000);
  }

  _clearIdle() {
    if (this._idleTimeout) {
      clearTimeout(this._idleTimeout);
      this._idleTimeout = null;
    }
  }

  destroy() {
    this.loadingSessionId++;
    this._playId++;
    this._isLoadingTrack = false;
    this._clearIdle();
    this.currentResource = null;
    this._killActiveProcess();
    this.player.stop(true);
    try { this.connection?.destroy(); } catch {}

    // Delete all tracked bot messages from this session (if they are older than 14 days, bulkDelete won't work, so keep fallback)
    for (const msg of this.trackedMessages) {
      try { msg.delete().catch(() => {}); } catch {}
    }
    this.trackedMessages = [];

    // Also delete the panel message
    if (this.panelMessage) {
      try { this.panelMessage.delete().catch(() => {}); } catch {}
      this.panelMessage = null;
    }

    // Sweep all remaining recent bot messages from the channel
    if (this.textChannel) {
      try {
        this.textChannel.messages.fetch({ limit: 50 }).then(fetched => {
          const botMessages = fetched.filter(m => m.author.id === this.textChannel.client.user.id);
          this.textChannel.bulkDelete(botMessages, true).catch(() => {});
        }).catch(() => {});
      } catch {}
    }

    queues.delete(this.guildId);
  }
}

/* ── public helpers ─────────────────────────────── */

function getQueue(guildId) {
  return queues.get(guildId) ?? null;
}

function getOrCreateQueue(guildId) {
  if (!queues.has(guildId)) {
    queues.set(guildId, new GuildQueue(guildId));
  }
  return queues.get(guildId);
}

module.exports = { getQueue, getOrCreateQueue, LoopMode };
