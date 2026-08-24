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
    this._advancing = false;

    // Wire up auto-advance
    this.player.on(AudioPlayerStatus.Idle, () => this._onIdle());
    this.player.on('error', err => {
      console.error(`[player:${guildId}]`, err.message);
      this._advance();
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

    // Kill any active stream process
    this._killActiveProcess();

    const audio = await youtube.createAudioStream(track.url);
    if (!audio || !audio.stream) {
      if (this.textChannel) {
        try { await this.textChannel.send(`⚠️ Could not stream **${track.title}** — skipping to next.`); } catch {}
      }
      return this._advance();
    }

    this._activeProcess = audio.process;

    const resource = createAudioResource(audio.stream, {
      inputType: StreamType.Raw,
      inlineVolume: true,
    });

    resource.volume.setVolume(this.volume / 100);
    this._volumeTransform = resource.volume;
    this.currentResource = resource;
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
  }

  /** Adjust volume by delta */
  adjustVolume(delta) {
    this.setVolume(this.volume + delta);
    return this.volume;
  }

  /** Skip to next track. */
  skip() {
    this._advance();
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

  /** Stop playback and clear queue. */
  stop() {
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
    this._advance();
  }

  _advance() {
    // Stopping a stream emits Idle; keep that event from advancing twice.
    if (this._advancing) return;
    this._advancing = true;
    this._killActiveProcess();

    let next;

    if (this.loop === LoopMode.TRACK) {
      next = this.play();
    } else if (this.shuffle) {
      if (this.tracks.length > 1) {
        let nextIndex;
        do { nextIndex = Math.floor(Math.random() * this.tracks.length); }
        while (nextIndex === this.current);
        this.current = nextIndex;
      }
      next = this.play();
    } else {
      this.current++;

      if (this.current >= this.tracks.length) {
        if (this.loop === LoopMode.QUEUE) {
          this.current = 0;
          next = this.play();
        } else {
          this.currentResource = null;
          this._startIdle();
          next = Promise.resolve();
        }
      } else {
        next = this.play();
      }
    }

    Promise.resolve(next)
      .catch(err => console.error(`[player:${this.guildId}] Track transition failed:`, err.message))
      .finally(() => {
        this._advancing = false;
      });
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

  destroy() {
    this._clearIdle();
    this._killActiveProcess();
    this.player.stop(true);
    try { this.connection?.destroy(); } catch {}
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
