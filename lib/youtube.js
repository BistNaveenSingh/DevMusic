/**
 * YouTube helpers powered by yt-dlp and ffmpeg-static.
 * - search(query)            → single track { title, url, duration, thumbnail }
 * - searchMany(query, limit) → array of tracks [{ title, artist, url, duration, thumbnail }]
 * - getInfo(url)             → track info from a direct URL
 * - streamUrl(url)           → fresh playable audio URL
 * - createAudioStream(url)   → FFmpeg PCM audio stream (lag-free, reconnect-enabled)
 * - downloadClip(url)        → path to a ~10s 360p mp4 clip
 */

const ytdlp = require('youtube-dl-exec');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const YOUTUBE_RE =
  /(?:youtube\.com\/(?:watch\?.*v=|shorts\/|music\?.*v=)|youtu\.be\/|music\.youtube\.com\/watch\?.*v=)([A-Za-z0-9_-]{11})/;

const YOUTUBE_PLAYLIST_RE =
  /(?:youtube\.com\/(?:playlist\?|watch\?.*list=)|music\.youtube\.com\/(?:playlist\?|watch\?.*list=)|youtu\.be\/.*list=)(?:.*list=)?([A-Za-z0-9_-]+)/;

function isYouTubePlaylist(url) {
  return YOUTUBE_PLAYLIST_RE.test(url);
}

const CLIPS_DIR = path.join(__dirname, '..', 'clips');
if (!fs.existsSync(CLIPS_DIR)) fs.mkdirSync(CLIPS_DIR, { recursive: true });

function getFfmpegPath() {
  return process.env.FFMPEG_PATH || require('ffmpeg-static');
}

/**
 * Resolve the bundled yt-dlp binary path.
 */
function getYtdlpBinPath() {
  // youtube-dl-exec stores binary in its package /bin directory
  const pkgRoot = path.dirname(require.resolve('youtube-dl-exec/package.json'));
  const binDir = path.join(pkgRoot, 'bin');
  // Check for Linux binary first (Render), then Windows, then macOS
  const candidates = ['yt-dlp', 'yt-dlp_linux', 'yt-dlp.exe', 'yt-dlp_macos'];
  for (const c of candidates) {
    const p = path.join(binDir, c);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

// ─── Extractor strategy priority list ───────────────────────────────────────
// Cloud servers (like Render) are often blocked by YouTube's bot detection.
// These strategies are ordered from most-cloud-friendly to least:
//   - tv_embedded: no bot check, no age gate, works on server IPs
//   - mweb:        mobile web client, lighter bot check
//   - web_creator: YouTube Studio client, often bypasses rate limits
//   - android_music/android: Android clients, still widely used
//   - web_embedded/tv: fallback
const EXTRACTOR_STRATEGIES = [
  'youtube:player_client=tv_embedded',
  'youtube:player_client=mweb',
  'youtube:player_client=web_creator',
  'youtube:player_client=tv_embedded,android_music',
  'youtube:player_client=android_music,android',
  'youtube:player_client=web_embedded',
  'youtube:player_client=android,web,tv',
  'youtube:player_client=tv',
];

// Shared yt-dlp flags that help in server/cloud environments
const COMMON_FLAGS = {
  noWarnings: true,
  noCheckCertificates: true,
  geoBypass: true,
};

/**
 * Search YouTube and return up to `limit` results (default 5).
 */
async function searchMany(query, limit = 5) {
  for (const extractorArgs of EXTRACTOR_STRATEGIES) {
    try {
      const result = await ytdlp(
        `ytsearch${limit}:${query}`,
        {
          ...COMMON_FLAGS,
          dumpSingleJson: true,
          flatPlaylist: false,
          skipDownload: true,
          preferFreeFormats: true,
          extractorArgs,
        }
      );

      const info = typeof result === 'string'
        ? JSON.parse(result)
        : (result.stdout ? JSON.parse(result.stdout) : result);
      const entries = info.entries || (info._type === 'playlist' ? info.entries : [info]);
      if (!entries || entries.length === 0) continue;

      return entries.map(item => ({
        title: item.title || 'Unknown Title',
        artist: item.uploader || item.channel || item.artist || 'YouTube Music',
        url: item.webpage_url || item.original_url || `https://www.youtube.com/watch?v=${item.id}`,
        duration: (item.duration || 0) * 1000,
        thumbnail: item.thumbnail || item.thumbnails?.[0]?.url || null,
      }));
    } catch (err) {
      console.warn(`[yt-searchMany:${extractorArgs}] failed: ${err.message || err}`);
    }
  }
  console.error('[yt-searchMany] All extractor strategies failed for query:', query);
  return [];
}

/**
 * Search YouTube for the first result matching `query`.
 */
async function search(query) {
  const results = await searchMany(query, 1);
  return results[0] || null;
}

/**
 * Get info for a direct YouTube URL.
 */
async function getInfo(url) {
  for (const extractorArgs of EXTRACTOR_STRATEGIES) {
    try {
      const result = await ytdlp(url, {
        ...COMMON_FLAGS,
        dumpSingleJson: true,
        noPlaylist: true,
        skipDownload: true,
        extractorArgs,
      });
      const info = typeof result === 'string'
        ? JSON.parse(result)
        : (result.stdout ? JSON.parse(result.stdout) : result);
      return {
        title: info.title || 'Unknown Title',
        artist: info.uploader || info.channel || info.artist || 'YouTube Music',
        url: info.webpage_url || url,
        duration: (info.duration || 0) * 1000,
        thumbnail: info.thumbnail || info.thumbnails?.[0]?.url || null,
      };
    } catch (err) {
      console.warn(`[yt-info:${extractorArgs}] failed: ${err.message || err}`);
    }
  }
  console.error('[yt-info] All extractor strategies failed for URL:', url);
  return null;
}

/**
 * Get a fresh direct audio stream URL for playback.
 */
async function streamUrl(url) {
  for (const extractorArgs of EXTRACTOR_STRATEGIES) {
    try {
      const result = await ytdlp(url, {
        ...COMMON_FLAGS,
        format: 'bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio/best',
        getUrl: true,
        noPlaylist: true,
        extractorArgs,
      });
      const raw = typeof result === 'string' ? result : (result.stdout || '');
      const direct = raw.trim().split('\n')[0];
      if (direct && direct.startsWith('http')) {
        console.log(`[yt-stream] Got stream URL via ${extractorArgs}`);
        return direct;
      }
    } catch (err) {
      console.warn(`[yt-stream:${extractorArgs}] failed: ${err.message || err}`);
    }
  }
  console.error('[yt-stream] All extractor strategies failed for stream URL:', url);
  return null;
}

/**
 * Create a high-performance, lag-free PCM audio stream using FFmpeg.
 * Reconnect flags prevent stutter and handle YouTube CDN redirects.
 */
async function createAudioStream(webpageUrl) {
  const directUrl = await streamUrl(webpageUrl);
  if (!directUrl) return null;

  const ffmpeg = getFfmpegPath();

  const args = [
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_delay_max', '5',
    '-i', directUrl,
    '-analyzeduration', '0',
    '-loglevel', 'error',
    '-ar', '48000',
    '-ac', '2',
    '-f', 's16le',
    'pipe:1',
  ];

  const ffmpegProcess = spawn(ffmpeg, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  ffmpegProcess.stderr?.on('data', d => {
    const msg = d.toString().trim();
    if (msg) console.warn('[ffmpeg:stderr]', msg.slice(0, 300));
  });

  ffmpegProcess.on('error', err => {
    console.error('[ffmpeg:process error]', err.message);
  });

  return {
    stream: ffmpegProcess.stdout,
    process: ffmpegProcess,
  };
}

/**
 * Download a ~10s 360p mp4 clip of the song.
 * Returns the absolute file path, or null on failure.
 */
async function downloadClip(url) {
  const id = url.match(YOUTUBE_RE)?.[1] ?? Date.now().toString();
  const outPath = path.join(CLIPS_DIR, `${id}.mp4`);

  if (fs.existsSync(outPath)) return outPath;

  const ffmpeg = getFfmpegPath();

  try {
    await ytdlp(url, {
      format: 'best[height<=360]/best',
      output: outPath,
      ffmpegLocation: ffmpeg,
      extractorArgs: 'youtube:player_client=tv_embedded',
      noWarnings: true,
      noPlaylist: true,
      downloadSections: '*00:00:10-00:00:20',
      forceKeyframesAtCuts: true,
    });
    return fs.existsSync(outPath) ? outPath : null;
  } catch (err) {
    console.warn('[yt-clip:downloadSections failed, trying fallback]', err.message);
    try {
      await ytdlp(url, {
        format: 'best[height<=360]/best',
        output: outPath,
        ffmpegLocation: ffmpeg,
        extractorArgs: 'youtube:player_client=tv_embedded',
        noWarnings: true,
        noPlaylist: true,
        downloadSections: '*00:00:00-00:00:10',
      });
      return fs.existsSync(outPath) ? outPath : null;
    } catch (e) {
      console.error('[yt-clip]', e.message);
      return null;
    }
  }
}

/**
 * Fetch tracks from a YouTube playlist URL.
 */
async function getYouTubePlaylist(url) {
  for (const extractorArgs of EXTRACTOR_STRATEGIES) {
    try {
      const result = await ytdlp(url, {
        ...COMMON_FLAGS,
        dumpSingleJson: true,
        flatPlaylist: true,
        skipDownload: true,
        extractorArgs,
      });

      const info = typeof result === 'string'
        ? JSON.parse(result)
        : (result.stdout ? JSON.parse(result.stdout) : result);

      const entries = info.entries || (info._type === 'playlist' ? info.entries : [info]);
      if (!entries || entries.length === 0) continue;

      return entries.map(item => ({
        title: item.title || 'Unknown Title',
        artist: item.uploader || item.channel || item.artist || 'YouTube Music',
        url: item.url || item.webpage_url || (item.id ? `https://www.youtube.com/watch?v=${item.id}` : null),
        duration: (item.duration || 0) * 1000,
        thumbnail: item.thumbnail || item.thumbnails?.[0]?.url || null,
      })).filter(t => t.url);
    } catch (err) {
      console.warn(`[yt-playlist:${extractorArgs}] failed: ${err.message || err}`);
    }
  }
  console.error('[yt-playlist] All extractor strategies failed for playlist URL:', url);
  return [];
}

module.exports = {
  search,
  searchMany,
  getInfo,
  streamUrl,
  createAudioStream,
  downloadClip,
  isYouTubePlaylist,
  getYouTubePlaylist,
  YOUTUBE_RE,
  YOUTUBE_PLAYLIST_RE,
};
