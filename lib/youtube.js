/**
 * YouTube helpers powered by play-dl.
 * - search(query)            → single track { title, url, duration, thumbnail }
 * - searchMany(query, limit) → array of tracks [{ title, artist, url, duration, thumbnail }]
 * - getInfo(url)             → track info from a direct URL
 * - createAudioStream(url)   → { stream, type } (used directly by @discordjs/voice)
 * - downloadClip(url)        → currently disabled for play-dl migration
 */

const play = require('play-dl');

const YOUTUBE_RE =
  /(?:youtube\.com\/(?:watch\?.*v=|shorts\/|music\?.*v=)|youtu\.be\/|music\.youtube\.com\/watch\?.*v=)([A-Za-z0-9_-]{11})/;

const YOUTUBE_PLAYLIST_RE =
  /(?:youtube\.com\/(?:playlist\?|watch\?.*list=)|music\.youtube\.com\/(?:playlist\?|watch\?.*list=)|youtu\.be\/.*list=)(?:.*list=)?([A-Za-z0-9_-]+)/;

function isYouTubePlaylist(url) {
  return YOUTUBE_PLAYLIST_RE.test(url);
}

// Initialize SoundCloud Client ID for play-dl to bypass YouTube IP blocks
play.getFreeClientID().then((clientId) => {
  play.setToken({ soundcloud: { client_id: clientId } });
  console.log('[play-dl] SoundCloud Client ID initialized.');
}).catch((err) => {
  console.error('[play-dl] Failed to initialize SoundCloud:', err.message);
});

/**
 * Search SoundCloud and return up to `limit` results.
 */
async function searchMany(query, limit = 5) {
  try {
    // If it's a direct youtube link, try to stream it directly via yt, 
    // but if it's a search term, use SoundCloud to avoid IP bans.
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

/**
 * Not used anymore with play-dl, kept for backwards compatibility stub.
 */
async function streamUrl(url) {
  return null;
}

/**
 * Create a high-performance audio stream using play-dl.
 */
async function createAudioStream(webpageUrl, track) {
  try {
    // If it's a YouTube URL and we have track info, fallback to SoundCloud to avoid IP blocks!
    if (YOUTUBE_RE.test(webpageUrl) && track && track.title) {
      console.log(`[yt-stream] YouTube URL detected for "${track.title}". Converting to SoundCloud stream...`);
      const query = `${track.title} ${track.artist || ''}`;
      const scResults = await play.search(query, { limit: 1, source: { soundcloud: 'tracks' } });
      if (scResults && scResults.length > 0) {
        webpageUrl = scResults[0].url;
      }
    }

    const streamInfo = await play.stream(webpageUrl);
    return {
      stream: streamInfo.stream,
      type: streamInfo.type,
      process: null // No child process to kill, play-dl handles it
    };
  } catch (err) {
    console.error('[yt-stream] failed:', err.message);
    return null;
  }
}

/**
 * Clip downloading is temporarily disabled for play-dl migration.
 */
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
