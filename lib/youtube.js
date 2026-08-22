/**
 * YouTube helpers powered by yt-dlp and ffmpeg-static.
 * - search(query)            → single track { title, url, duration, thumbnail }
 * - searchMany(query, limit) → array of tracks [{ title, artist, url, duration, thumbnail }]
 * - streamUrl(url)           → fresh playable audio URL (bypasses bot checks via android/ios client)
 * - createStream(url)        → robust, reconnect-enabled FFmpeg PCM audio stream (eliminates lag/stutter)
 * - downloadClip(url)        → path to a ~10s 360p mp4
 */

const ytdlp = require('youtube-dl-exec');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const YOUTUBE_RE =
  /(?:youtube\.com\/(?:watch\?.*v=|shorts\/|music\?.*v=)|youtu\.be\/|music\.youtube\.com\/watch\?.*v=)([A-Za-z0-9_-]{11})/;

const CLIPS_DIR = path.join(__dirname, '..', 'clips');
if (!fs.existsSync(CLIPS_DIR)) fs.mkdirSync(CLIPS_DIR, { recursive: true });

function getFfmpegPath() {
  return process.env.FFMPEG_PATH || require('ffmpeg-static');
}

const EXTRACTOR_STRATEGIES = [
  'youtube:player_client=tv_embedded,android_music,android',
  'youtube:player_client=android_music,android',
  'youtube:player_client=web_embedded,mweb',
  'youtube:player_client=tv',
];

/**
 * Search YouTube and return up to `limit` results (default 5).
 */
async function searchMany(query, limit = 5) {
  for (const extractorArgs of EXTRACTOR_STRATEGIES) {
    try {
      const result = await ytdlp(
        `ytsearch${limit}:${query}`,
        {
          dumpSingleJson: true,
          noWarnings: true,
          flatPlaylist: false,
          skipDownload: true,
          preferFreeFormats: true,
          noCheckCertificates: true,
          geoBypass: true,
          extractorArgs,
        }
      );

      const info = typeof result === 'string' ? JSON.parse(result) : (result.stdout ? JSON.parse(result.stdout) : result);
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
      console.warn(`[yt-searchMany:${extractorArgs}] failed:`, err.message || err.stderr);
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
        dumpSingleJson: true,
        noWarnings: true,
        noPlaylist: true,
        skipDownload: true,
        noCheckCertificates: true,
        geoBypass: true,
        extractorArgs,
      });
      const info = typeof result === 'string' ? JSON.parse(result) : (result.stdout ? JSON.parse(result.stdout) : result);
      return {
        title: info.title || 'Unknown Title',
        artist: info.uploader || info.channel || info.artist || 'YouTube Music',
        url: info.webpage_url || url,
        duration: (info.duration || 0) * 1000,
        thumbnail: info.thumbnail || info.thumbnails?.[0]?.url || null,
      };
    } catch (err) {
      console.warn(`[yt-info:${extractorArgs}] failed:`, err.message || err.stderr);
    }
  }
  console.error('[yt-info] All extractor strategies failed for URL:', url);
  return null;
}

/**
 * Get a fresh audio stream URL for playback.
 */
async function streamUrl(url) {
  for (const extractorArgs of EXTRACTOR_STRATEGIES) {
    try {
      const result = await ytdlp(url, {
        format: 'bestaudio/best',
        getUrl: true,
        noWarnings: true,
        noPlaylist: true,
        noCheckCertificates: true,
        geoBypass: true,
        extractorArgs,
      });
      const raw = typeof result === 'string' ? result : (result.stdout || '');
      const direct = raw.trim().split('\n')[0];
      if (direct && direct.startsWith('http')) {
        return direct;
      }
    } catch (err) {
      console.warn(`[yt-stream:${extractorArgs}] failed:`, err.message || err.stderr);
    }
  }
  console.error('[yt-stream] All extractor strategies failed for stream URL:', url);
  return null;
}

/**
 * Create a high-performance, lag-free audio stream.
 * Uses FFmpeg with reconnect flags and buffering to eliminate audio stuttering and YouTube throttle.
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
    '-loglevel', '0',
    '-ar', '48000',
    '-ac', '2',
    '-f', 's16le',
    'pipe:1',
  ];

  const ffmpegProcess = spawn(ffmpeg, args, {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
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
      extractorArgs: 'youtube:player_client=tv_embedded,android_music,android',
      noWarnings: true,
      noPlaylist: true,
      downloadSections: '*00:00:10-00:00:20',
      forceKeyframesAtCuts: true,
    });
    return fs.existsSync(outPath) ? outPath : null;
  } catch (err) {
    console.warn('[yt-clip:downloadSections failed, trying full trim]', err.message);
    try {
      await ytdlp(url, {
        format: 'best[height<=360]/best',
        output: outPath,
        ffmpegLocation: ffmpeg,
        extractorArgs: 'youtube:player_client=tv_embedded,android_music,android',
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

module.exports = {
  search,
  searchMany,
  getInfo,
  streamUrl,
  createAudioStream,
  downloadClip,
  YOUTUBE_RE,
};
