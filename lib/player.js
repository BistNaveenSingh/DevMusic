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
    this.autoplay = false;
    this._idleTimeout = null;
    this._volumeTransform = null;
    this.currentResource = null;
    this._activeProcess = null;
    this.loadingSessionId = 0;
    this._playId = 0;
    this._isLoadingTrack = false;
    this._saveTimeout = null;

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
    this._saveState();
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
        try { audio.process.kill('SIGKILL'); } catch {}
      }
      return;
    }

    if (!audio || !audio.stream) {
      this._isLoadingTrack = false;
      if (this.textChannel) {
        try { await this.textChannel.send(`⚠️ Could not stream **${track.title}** — skipping to next.`); } catch {}
      }
      return this._advance();
    }

    this._activeProcess = audio.process;

    const resource = createAudioResource(audio.stream, {
      inputType: StreamType.Arbitrary, // Force FFMPEG to prevent 2x speed bug with 24kHz opus streams
      inlineVolume: true,
    });
    resource.metadata = { playId };

    resource.volume.setVolume(this.volume / 100);
    this._volumeTransform = resource.volume;
    this.currentResource = resource;
    this._isLoadingTrack = false;

    this.player.play(resource);

    this.panelShowLyrics = false;
    await updatePanel(this);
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
    this._saveState();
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
    this._saveState();
  }

  /** Cycle loop mode: OFF → TRACK → QUEUE → OFF */
  cycleLoop() {
    this.loop = (this.loop + 1) % 3;
    this._saveState();
    return ['Off', 'Track', 'Queue'][this.loop];
  }

  /** Toggle shuffle. */
  toggleShuffle() {
    this.shuffle = !this.shuffle;
    this._saveState();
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

  _advance(forceNext = false) {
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

    this.current++;

    if (this.current >= this.tracks.length) {
      if (this.loop === LoopMode.QUEUE) {
        this.current = 0;
        return this.play();
      }
      return this._startIdle();
    }

    this.play();
  }

  _killActiveProcess() {
    if (!this._activeProcess) return;
    try { this._activeProcess.kill('SIGKILL'); } catch {}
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

  _saveState() {
    if (this._saveTimeout) clearTimeout(this._saveTimeout);
    this._saveTimeout = setTimeout(() => {
      db.saveQueueState(this.guildId, {
        voiceChannelId: this.voiceChannel?.id,
        textChannelId: this.textChannel?.id,
        tracks: this.tracks,
        currentIndex: this.current,
        loop: this.loop,
        shuffle: this.shuffle,
        volume: this.volume
      }).catch(err => console.error('[player:saveState]', err.message));
    }, 2000);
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
    queues.delete(this.guildId);
    // QueueState is intentionally kept in the database so the user can use /resumeplaylist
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
