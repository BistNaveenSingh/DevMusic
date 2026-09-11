/**
 * Audio stream helpers powered by yt-dlp, ffmpeg-static, and play-dl fallback.
 *
 * Stream strategy:
 *  - Primary: yt-dlp extraction with android/web client (fast, stable, full audio, no 30s cutoffs)
 *  - Output: ffmpeg subprocess producing clean 48kHz stereo 16-bit PCM for Discord
 *  - Fallbacks: Clean query retry -> SoundCloud non-preview search -> play-dl
 *
 * Search strategy:
 *  - Cleans artist & title noise for maximum search accuracy
 *  - Resilient multi-tier search fallback: play-dl -> yt-dlp flatPlaylist
 */

const play = require('play-dl');
const youtubedl = require('youtube-dl-exec');
const { StreamType } = require('@discordjs/voice');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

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
 * Build a clean search query from track metadata.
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

// Initialize play-dl SoundCloud token
try {
  play.setToken({ soundcloud: { client_id: 'Pb72ranhoyt6gw7hM7TkzUItXlMWSNSo' } });
} catch {}

/**
 * Search YouTube and return up to `limit` results.
 * Tries play-dl first, falls back to yt-dlp flatPlaylist.
 */
async function searchMany(query, limit = 5) {
  try {
    if (YOUTUBE_RE.test(query)) {
      const info = await getInfo(query);
      return info ? [info] : [];
    }

    try {
      const results = await play.search(query, { limit, source: { youtube: 'video' } });
      if (results && results.length > 0) {
        return results.map(item => ({
          title: item.title || 'Unknown Title',
          artist: item.channel?.name || 'YouTube',
          url: item.url,
          duration: (item.durationInSec || 0) * 1000,
          thumbnail: item.thumbnails?.[0]?.url || null,
        }));
      }
    } catch (playErr) {
      console.warn(`[searchMany] play-dl search failed: ${playErr.message}. Trying yt-dlp...`);
    }

    // Fallback: yt-dlp search
    const out = await youtubedl(`ytsearch${limit}:${query}`, {
      dumpSingleJson: true,
      noWarnings: true,
      noCheckCertificate: true,
      flatPlaylist: true,
    });

    if (out?.entries && out.entries.length > 0) {
      return out.entries.map(entry => ({
        title: entry.title || 'Unknown Title',
        artist: entry.channel || entry.uploader || 'YouTube',
        url: entry.url || `https://www.youtube.com/watch?v=${entry.id}`,
        duration: (entry.duration || 0) * 1000,
        thumbnail: entry.thumbnails?.[0]?.url || null,
      }));
    }

    return [];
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
    } catch {
      // Fallback: yt-dlp
      const output = await youtubedl(url, {
        dumpSingleJson: true,
        noWarnings: true,
        noCheckCertificate: true,
        extractorArgs: 'youtube:player_client=android,web',
      });
      return {
        title: output.title || 'Unknown Title',
        artist: output.channel || output.uploader || 'YouTube Music',
        url: output.webpage_url || url,
        duration: (output.duration || 0) * 1000,
        thumbnail: output.thumbnail || output.thumbnails?.[0]?.url || null,
      };
    }
  } catch (err) {
    console.error('[yt-info] failed:', err.message);
    return null;
  }
}

async function streamUrl(url) {
  return null;
}

/**
 * Extract the best audio stream URL and HTTP headers using yt-dlp.
 * Uses format: bestaudio/best with android,web player client.
 * Rejects 30-second preview URLs from SoundCloud.
 */
async function extractWithYtDlp(target) {
  try {
    const output = await youtubedl(target, {
      dumpSingleJson: true,
      noWarnings: true,
      noCheckCertificate: true,
      format: 'bestaudio/best',
      extractorArgs: 'youtube:player_client=android,web',
    });

    const entry = (output.entries && output.entries.length > 0) ? output.entries[0] : output;
    if (!entry) return null;

    // Reject 30s preview URLs from SoundCloud
    if (entry.url && entry.url.includes('cf-preview-media.sndcdn.com')) {
      console.warn('[yt-stream] Discarding 30s SoundCloud preview URL.');
      return null;
    }

    let directUrl = null;
    let headers = entry.http_headers || output.http_headers || null;

    if (entry.url) {
      directUrl = entry.url;
    } else if (entry.formats && entry.formats.length > 0) {
      const audioOnly = entry.formats
        .filter(f => f.url && f.vcodec === 'none' && f.acodec !== 'none')
        .sort((a, b) => (b.abr || 0) - (a.abr || 0));
      if (audioOnly.length > 0) {
        directUrl = audioOnly[0].url;
        headers = audioOnly[0].http_headers || headers;
      } else {
        const anyWithUrl = entry.formats.filter(f => f.url);
        if (anyWithUrl.length > 0) {
          directUrl = anyWithUrl[anyWithUrl.length - 1].url;
          headers = anyWithUrl[anyWithUrl.length - 1].http_headers || headers;
        }
      }
    }

    if (!directUrl) return null;

    return {
      url: directUrl,
      headers,
      title: entry.title,
      duration: entry.duration,
      thumbnail: entry.thumbnail || entry.thumbnails?.[0]?.url || null,
    };
  } catch (err) {
    console.warn(`[yt-dlp] extraction failed for "${target}":`, err.message);
    return null;
  }
}

/**
 * Pipe direct audio URL through ffmpeg to produce standard 48kHz stereo 16-bit PCM.
 */
function spawnFfmpegStream(directUrl, headers) {
  const ffmpegArgs = [
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_delay_max', '5',
  ];

  if (headers && headers['User-Agent']) {
    ffmpegArgs.push('-user_agent', headers['User-Agent']);
  }

  ffmpegArgs.push(
    '-i', directUrl,
    '-analyzeduration', '0',
    '-loglevel', 'error',
    '-f', 's16le',       // PCM signed 16-bit little-endian
    '-ar', '48000',      // 48kHz Discord standard
    '-ac', '2',          // Stereo
    'pipe:1'
  );

  const ffmpeg = spawn(ffmpegPath, ffmpegArgs, { stdio: ['ignore', 'pipe', 'pipe'] });

  ffmpeg.stderr.on('data', data => {
    const errText = data.toString().trim();
    if (errText) console.warn('[yt-stream:ffmpeg]', errText);
  });

  ffmpeg.on('error', (err) => {
    console.error('[yt-stream] ffmpeg process error:', err.message);
  });
  ffmpeg.stdout.on('error', () => {});

  return ffmpeg;
}

/**
 * Create a resilient audio stream.
 *
 * Priority:
 *  1. Direct YouTube URL -> extract directly with yt-dlp
 *  2. Direct non-YouTube audio link (e.g. SoundCloud link) -> extract with yt-dlp or play.stream
 *  3. Spotify track / text query -> search YouTube via yt-dlp (ytsearch1:)
 *  4. Fallback search: cleaned title/artist on YouTube
 *  5. Fallback search: non-preview SoundCloud track (scsearch1:)
 */
async function createAudioStream(webpageUrl, track) {
  try {
    const isYouTube = webpageUrl && YOUTUBE_RE.test(webpageUrl);
    const isVirtualSpotify = webpageUrl && webpageUrl.startsWith('spotify:');

    // 1. Direct YouTube URL
    if (isYouTube) {
      console.log(`[yt-stream] Extracting direct YouTube URL: "${webpageUrl}"`);
      const extracted = await extractWithYtDlp(webpageUrl);
      if (extracted) {
        console.log(`[yt-stream] ✅ YouTube extracted: "${extracted.title}" (${extracted.duration}s)`);
        const ffmpeg = spawnFfmpegStream(extracted.url, extracted.headers);
        return {
          stream: ffmpeg.stdout,
          type: StreamType.Raw,
          process: ffmpeg,
          duration: extracted.duration,
          thumbnail: extracted.thumbnail,
        };
      }
    }

    // 2. Direct external audio URL (e.g. soundcloud.com)
    if (webpageUrl && !isYouTube && !isVirtualSpotify && (webpageUrl.startsWith('http://') || webpageUrl.startsWith('https://'))) {
      console.log(`[yt-stream] Trying direct audio URL: "${webpageUrl}"`);
      try {
        const streamInfo = await play.stream(webpageUrl, { discordPlayerCompatibility: true });
        return { stream: streamInfo.stream, type: streamInfo.type, process: null };
      } catch (playErr) {
        console.warn(`[yt-stream] play-dl direct stream failed: ${playErr.message}. Trying yt-dlp...`);
      }

      const extracted = await extractWithYtDlp(webpageUrl);
      if (extracted) {
        const ffmpeg = spawnFfmpegStream(extracted.url, extracted.headers);
        return {
          stream: ffmpeg.stdout,
          type: StreamType.Raw,
          process: ffmpeg,
          duration: extracted.duration,
          thumbnail: extracted.thumbnail,
        };
      }
    }

    // 3. Search query from track metadata
    let searchQuery = null;
    if (track?._spotifyQuery) {
      searchQuery = track._spotifyQuery;
    } else if (isVirtualSpotify) {
      const payload = webpageUrl.replace(/^spotify:[^:]+:/, '');
      if (payload.includes('|||')) {
        const [title, artist] = payload.split('|||');
        searchQuery = `${title} ${artist || ''}`.trim();
      } else {
        searchQuery = payload.trim();
      }
    } else if (track) {
      searchQuery = buildSearchQuery(track);
    }

    if (searchQuery) {
      console.log(`[yt-stream] YouTube search via yt-dlp: "${searchQuery}"`);
      let extracted = await extractWithYtDlp(`ytsearch1:${searchQuery}`);

      // Fallback: simplified query if first YouTube search failed
      if (!extracted && track?.title) {
        const simpleQuery = `${track.title} ${cleanArtist(track.artist) || ''}`.trim();
        if (simpleQuery !== searchQuery) {
          console.log(`[yt-stream] Retrying YouTube with simplified query: "${simpleQuery}"`);
          extracted = await extractWithYtDlp(`ytsearch1:${simpleQuery}`);
        }
      }

      // Fallback: SoundCloud search (verified non-preview)
      if (!extracted) {
        console.log(`[yt-stream] YouTube search failed. Trying SoundCloud fallback: "${searchQuery}"`);
        const scExtracted = await extractWithYtDlp(`scsearch1:${searchQuery}`);
        if (scExtracted && (!scExtracted.duration || scExtracted.duration > 35)) {
          extracted = scExtracted;
        }
      }

      if (extracted) {
        console.log(`[yt-stream] ✅ Stream recovered: "${extracted.title}" (${extracted.duration}s) — piping through ffmpeg.`);
        const ffmpeg = spawnFfmpegStream(extracted.url, extracted.headers);
        return {
          stream: ffmpeg.stdout,
          type: StreamType.Raw,
          process: ffmpeg,
          duration: extracted.duration,
          thumbnail: extracted.thumbnail,
        };
      }
    }

    console.error('[yt-stream] ❌ Found no usable stream URL for:', webpageUrl || track?.title);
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
    } catch {
      // Fallback: yt-dlp flatPlaylist
      const output = await youtubedl(url, {
        dumpSingleJson: true,
        noWarnings: true,
        noCheckCertificate: true,
        flatPlaylist: true,
      });

      if (output?.entries && output.entries.length > 0) {
        return output.entries.map(item => ({
          title: item.title || 'Unknown Title',
          artist: item.channel || item.uploader || 'YouTube Music',
          url: item.url || `https://www.youtube.com/watch?v=${item.id}`,
          duration: (item.duration || 0) * 1000,
          thumbnail: item.thumbnails?.[0]?.url || null,
        })).filter(t => t.url);
      }
      return [];
    }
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
