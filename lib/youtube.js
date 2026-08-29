/**
 * YouTube helpers powered by play-dl and youtube-dl-exec fallback.
 * - search(query)            → single track { title, url, duration, thumbnail }
 * - searchMany(query, limit) → array of tracks [{ title, artist, url, duration, thumbnail }]
 * - getInfo(url)             → track info from a direct URL
 * - createAudioStream(url)   → { stream, type } (used directly by @discordjs/voice)
 */

const play = require('play-dl');
const youtubedl = require('youtube-dl-exec');
const { StreamType } = require('@discordjs/voice');

const YOUTUBE_RE =
  /(?:youtube\.com\/(?:watch\?.*v=|shorts\/|music\?.*v=)|youtu\.be\/|music\.youtube\.com\/watch\?.*v=)([A-Za-z0-9_-]{11})/;

const YOUTUBE_PLAYLIST_RE =
  /(?:youtube\.com\/(?:playlist\?|watch\?.*list=)|music\.youtube\.com\/(?:playlist\?|watch\?.*list=)|youtu\.be\/.*list=)(?:.*list=)?([A-Za-z0-9_-]+)/;

function isYouTubePlaylist(url) {
  return YOUTUBE_PLAYLIST_RE.test(url);
}

// Hardcode a SoundCloud Client ID to prevent rate-limiting when scraping for one
const HARDCODED_SC_CLIENT_ID = 'Pb72ranhoyt6gw7hM7TkzUItXlMWSNSo';
play.setToken({ soundcloud: { client_id: HARDCODED_SC_CLIENT_ID } });
console.log('[play-dl] SoundCloud Client ID set to bypass dynamic scraping limit.');

/**
 * Search SoundCloud and return up to `limit` results.
 */
async function searchMany(query, limit = 5) {
  try {
    if (YOUTUBE_RE.test(query)) {
      const info = await play.video_info(query);
      const item = info.video_details;
      return [{
        title: item.title || 'Unknown Title',
        artist: item.channel?.name || 'YouTube',
        url: item.url,
        duration: item.durationInSec * 1000,
        thumbnail: item.thumbnails?.[0]?.url || null,
      }];
    }

    const results = await play.search(query, { limit, source: { soundcloud: 'tracks' } });
    if (!results || results.length === 0) return [];

    return results.map(item => ({
      title: item.name || 'Unknown Title',
      artist: item.user?.name || 'SoundCloud',
      url: item.url,
      duration: item.durationInMs || 0,
      thumbnail: item.thumbnail || null,
    }));
  } catch (err) {
    console.error('[searchMany] failed:', err.message);
    return [];
  }
}

/**
 * Search YouTube/SC for the first result matching `query`.
 */
async function search(query) {
  const results = await searchMany(query, 1);
  return results[0] || null;
}

/**
 * Get info for a direct YouTube URL.
 */
async function getInfo(url) {
  try {
    const info = await play.video_info(url);
    const item = info.video_details;
    return {
      title: item.title || 'Unknown Title',
      artist: item.channel?.name || 'YouTube Music',
      url: item.url,
      duration: item.durationInSec * 1000,
      thumbnail: item.thumbnails?.[0]?.url || null,
    };
  } catch (err) {
    console.error('[yt-info] failed:', err.message);
    return null;
  }
}

async function streamUrl(url) {
  return null;
}

async function createAudioStream(webpageUrl, track) {
  let finalStreamUrl = webpageUrl;

  try {
    // 1. If it's a YouTube URL, play-dl will 429 on Render. We also know play-dl has an internal dangling promise bug when it 429s on SoundCloud search.
    // So if it's a YouTube URL, we completely skip play-dl and go straight to yt-dlp SoundCloud extraction.
    if (YOUTUBE_RE.test(finalStreamUrl)) {
      console.log(`[yt-stream] YouTube URL detected. Bypassing play-dl to prevent 429 dangling promises.`);
    } else {
      // 2. Attempt to stream natively using play-dl (for non-YouTube direct URLs, like Spotify if we had it, or pure SoundCloud URLs)
      try {
        const streamInfo = await play.stream(finalStreamUrl, { discordPlayerCompatibility: true });
        return {
          stream: streamInfo.stream,
          type: streamInfo.type,
          process: null
        };
      } catch (playErr) {
        console.warn(`[yt-stream] play-dl stream failed: ${playErr.message}. Executing yt-dlp final fallback...`);
      }
    }

    // 3. ULTIMATE FALLBACK: Use youtube-dl-exec to extract an audio stream URL
    // We prefer searching SoundCloud directly via yt-dlp because it doesn't give 429s as easily as play-dl's search logic
    const fallbackQuery = (track && track.title) 
      ? `scsearch1: ${track.title} ${track.artist || ''}`
      : webpageUrl; // If we don't have metadata, just try extracting the original URL

    console.log(`[yt-stream] Running yt-dlp ultimate fallback: "${fallbackQuery}"`);
    const ytOutput = await youtubedl(fallbackQuery, {
      dumpJson: true,
      noWarnings: true,
      noCheckCertificate: true,
    });

    // Determine the best stream URL from the output
    let directStreamUrl = ytOutput.url;
    if (!directStreamUrl && ytOutput.formats) {
      directStreamUrl = ytOutput.formats.find(f => f.url)?.url;
    }

    if (directStreamUrl) {
      console.log(`[yt-stream] yt-dlp successfully recovered stream URL.`);
      return {
        stream: directStreamUrl, // String URL is automatically passed to FFMPEG by discordjs/voice
        type: StreamType.Arbitrary,
        process: null
      };
    } else {
      console.error('[yt-stream] yt-dlp failed to find a valid stream URL in output.');
      return null;
    }

  } catch (err) {
    console.error('[yt-stream] Final failure:', err.message);
    return null;
  }
}

async function downloadClip(url) {
  return null;
}

/**
 * Fetch tracks from a YouTube playlist URL.
 */
async function getYouTubePlaylist(url) {
  try {
    const playlist = await play.playlist_info(url, { incomplete: true });
    const videos = await playlist.all_videos();
    
    return videos.map(item => ({
      title: item.title || 'Unknown Title',
      artist: item.channel?.name || 'YouTube Music',
      url: item.url,
      duration: item.durationInSec * 1000,
      thumbnail: item.thumbnails?.[0]?.url || null,
    })).filter(t => t.url);
  } catch (err) {
    console.error('[yt-playlist] failed:', err.message);
    return [];
  }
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
