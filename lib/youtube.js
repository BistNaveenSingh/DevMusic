/**
 * Audio stream helpers powered by play-dl and youtube-dl-exec fallback.
 *
 * Stream strategy:
 *  - YouTube URLs: skip play-dl entirely (Render IP is banned), go straight to yt-dlp SoundCloud search
 *  - Non-YT URLs: try play-dl first, fall back to yt-dlp
 *  - yt-dlp always uses `format: bestaudio/best` and picks the best audio format
 *
 * Search strategy:
 *  - Cleans artist fields before building search queries (strips YouTube channel suffixes)
 *  - Prefers `title + artist` but strips noise words for accurate SoundCloud matching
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

// YouTube channel name patterns that should NOT appear in search queries
const CHANNEL_NOISE = [
  /\s*[-–]\s*topic$/i,
  /\s*vevo$/i,
  /\s*music$/i,
  /^[\w\s]+\s+(lyrics?|official|records|music|audio|entertainment|channel)$/i,
];

/**
 * Clean a YouTube channel name into an actual artist name for search queries.
 */
function cleanArtist(artist) {
  if (!artist) return '';
  let cleaned = artist.trim();
  for (const pattern of CHANNEL_NOISE) {
    cleaned = cleaned.replace(pattern, '').trim();
  }
  return cleaned;
}

/**
 * Build a clean search query for SoundCloud from track metadata.
 * Strips YouTube junk like "(Official Video)", "[Lyrics]", etc.
 */
function buildSearchQuery(track) {
  const title = (track.title || '').trim();
  const artist = cleanArtist(track.artist);

  const cleanTitle = title
    .replace(/\s*[\[(](?:official\s+(?:music\s+)?(?:video|audio|lyric\s+video)|lyrics?|lyric\s+video|hd|4k|mv|audio|visualizer|feat\.[^\])]*)[\])]/gi, '')
    .trim();

  const genericArtists = ['youtube', 'soundcloud', 'youtube music'];
  if (artist && !genericArtists.includes(artist.toLowerCase())) {
    return `${cleanTitle} ${artist}`;
  }
  return cleanTitle;
}

// Hardcode SoundCloud Client ID to avoid dynamic scraping rate-limits on Render
const HARDCODED_SC_CLIENT_ID = 'Pb72ranhoyt6gw7hM7TkzUItXlMWSNSo';
play.setToken({ soundcloud: { client_id: HARDCODED_SC_CLIENT_ID } });
console.log('[play-dl] SoundCloud Client ID initialized.');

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

    const results = await play.search(query, { limit, source: { youtube: 'video' } });
    if (!results || results.length === 0) return [];

    return results.map(item => ({
      title: item.title || 'Unknown Title',
      artist: item.channel?.name || 'YouTube',
      url: item.url,
      duration: (item.durationInSec || 0) * 1000,
      thumbnail: item.thumbnails?.[0]?.url || null,
    }));
  } catch (err) {
    console.error('[searchMany] failed:', err.message);
    return [];
  }
}

/**
 * Search for the first result matching `query`.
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

/**
 * Extract the best audio stream URL using yt-dlp.
 * Uses bestaudio/best format and scans formats array as fallback.
 */
async function extractWithYtDlp(query) {
  const output = await youtubedl(query, {
    dumpJson: true,
    noWarnings: true,
    noCheckCertificate: true,
    format: 'bestaudio/best',
  });

  // Direct URL (most common for SoundCloud single-format streams)
  if (output.url) return output.url;

  // Scan formats: prefer audio-only tracks, sorted by bitrate
  if (output.formats && output.formats.length > 0) {
    const formats = output.formats;

    const audioOnly = formats
      .filter(f => f.url && f.vcodec === 'none' && f.acodec !== 'none')
      .sort((a, b) => (b.abr || 0) - (a.abr || 0));
    if (audioOnly.length > 0) return audioOnly[0].url;

    // Fall back to any format that has a URL
    const anyWithUrl = formats.filter(f => f.url);
    if (anyWithUrl.length > 0) return anyWithUrl[anyWithUrl.length - 1].url;
  }

  return null;
}

/**
 * Create a resilient audio stream.
 *
 * Strategy:
 *  - spotify:search: / spotify:track: virtual URLs → extract query → yt-dlp SoundCloud search
 *  - YouTube URL → skip play-dl (Render IP blocked) → yt-dlp SoundCloud search
 *  - Other URL   → try play-dl → fall back to yt-dlp
 */
async function createAudioStream(webpageUrl, track) {
  try {
    const isYouTube = webpageUrl ? YOUTUBE_RE.test(webpageUrl) : false;
    const isVirtualSpotify = webpageUrl ? webpageUrl.startsWith('spotify:') : false;

    if (!isYouTube && !isVirtualSpotify && webpageUrl && (webpageUrl.startsWith('http://') || webpageUrl.startsWith('https://'))) {
      // Try play-dl for non-YouTube direct URLs (e.g. a raw SoundCloud link)
      try {
        const streamInfo = await play.stream(webpageUrl, { discordPlayerCompatibility: true });
        return {
          stream: streamInfo.stream,
          type: streamInfo.type,
          process: null,
          duration: track?.duration ? track.duration / 1000 : null,
          thumbnail: track?.thumbnail || null,
        };
      } catch (playErr) {
        console.warn(`[yt-stream] play-dl failed: ${playErr.message}. Falling back to yt-dlp...`);
      }
    }

    // Build the SoundCloud search query:
    //  - Prefer the pre-built _spotifyQuery on the track (set by play.js)
    //  - Otherwise fall back to buildSearchQuery() from title + artist
    let searchQuery;
    if (track?._spotifyQuery) {
      searchQuery = track._spotifyQuery;
    } else if (isVirtualSpotify) {
      // spotify:track:Title|||Artist format from the dropdown select menu
      const payload = webpageUrl.replace(/^spotify:[^:]+:/, '');
      const [title, artist] = payload.split('|||');
      searchQuery = `${title} ${artist || ''}`.trim();
    } else if (track) {
      searchQuery = buildSearchQuery(track);
    }

    if (searchQuery) {
      console.log(`[yt-stream] play-dl SoundCloud search: "${searchQuery}"`);
      try {
        const scResults = await play.search(searchQuery, { limit: 1, source: { soundcloud: 'tracks' } });
        if (scResults && scResults.length > 0) {
          const streamInfo = await play.stream(scResults[0].url, { discordPlayerCompatibility: true });
          console.log('[yt-stream] ✅ play-dl recovered stream URL successfully.');
          return {
            stream: streamInfo.stream,
            type: streamInfo.type,
            process: null,
            duration: scResults[0].durationInSec || (track?.duration ? track.duration / 1000 : null),
            thumbnail: scResults[0].thumbnails?.[0]?.url || track?.thumbnail || null,
          };
        }
      } catch (err) {
        console.warn(`[yt-stream] play-dl SoundCloud search failed: ${err.message}`);
      }
    }

    const fallbackQuery = searchQuery ? `scsearch1:${searchQuery}` : webpageUrl;
    console.log(`[yt-stream] yt-dlp extracting fallback: "${fallbackQuery}"`);

    const directUrl = await extractWithYtDlp(fallbackQuery);

    if (directUrl) {
      console.log('[yt-stream] ✅ yt-dlp recovered stream URL successfully.');
      return {
        stream: directUrl,
        type: StreamType.Arbitrary,
        process: null,
        duration: track?.duration ? track.duration / 1000 : null,
        thumbnail: track?.thumbnail || null,
      };
    }

    console.error('[yt-stream] ❌ yt-dlp found no usable stream URL.');
    return null;

  } catch (err) {
    console.error('[yt-stream] Fatal failure:', err.message);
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
  buildSearchQuery,
  YOUTUBE_RE,
  YOUTUBE_PLAYLIST_RE,
};

