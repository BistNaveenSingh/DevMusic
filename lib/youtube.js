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

const path = require('path');
const fs = require('fs');
const play = require('play-dl');
const youtubedlExec = require('youtube-dl-exec');
const { StreamType } = require('@discordjs/voice');
const { spawn, execSync } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

// Prefer system yt-dlp binary (which has the BgUtils PO token plugin loaded)
let youtubedl = youtubedlExec;
try {
  execSync('yt-dlp --version', { stdio: 'ignore' });
  youtubedl = youtubedlExec.create('yt-dlp');
  console.log('[yt-dlp] ✅ Using system yt-dlp binary with BgUtils plugin');
} catch {
  console.log('[yt-dlp] Using bundled yt-dlp binary');
}

/**
 * Return cookie arguments only when the operator explicitly enables them.
 * Cookies are deliberately a fallback: the normal mweb + BgUtils route avoids
 * coupling every public playback request to a Google account session.
 */
function getCookieArgs() {
  if (process.env.USE_COOKIES !== 'true') return {};

  const cookiePath = process.env.COOKIES_PATH || path.join(process.cwd(), 'cookies.txt');
  if (!fs.existsSync(cookiePath)) {
    console.warn(`[cookies] USE_COOKIES=true, but no cookie file was found at: ${cookiePath}`);
    return {};
  }

  // Never read or log the file contents. yt-dlp receives only its local path.
  return { cookies: cookiePath };
}

// In-memory caches for near-instant searches and stream extraction
const streamCache = new Map();
const searchCache = new Map();
const infoCache = new Map();

/**
 * Standardized yt-dlp arguments optimized for datacenter IPs & BgUtils POT provider.
 */
function getYtDlpOptions(playerClient = null, extra = {}) {
  const isForYouTube = extra._forYouTube !== false;
  const useCookies = extra._useCookies === true;
  delete extra._forYouTube;
  delete extra._useCookies;

  const opts = {
    dumpSingleJson: true,
    noWarnings: true,
    noCheckCertificate: true,
    noPlaylist: true,
    skipDownload: true,
    ...extra,
  };

  // Only inject YouTube cookies and extractor args for YouTube targets
  if (isForYouTube) {
    if (useCookies) Object.assign(opts, getCookieArgs());
    if (playerClient) {
      opts.extractorArgs = `youtube:player_client=${playerClient}`;
    }
  }

  return opts;
}

/**
 * Search SoundCloud directly using play-dl (no yt-dlp, no YouTube involved).
 * Returns { url, title, duration, thumbnail, headers } or null.
 */
async function searchSoundCloudDirect(query) {
  try {
    console.log(`[soundcloud] Searching play-dl: "${query}"`);
    const results = await play.search(query, { limit: 5, source: { soundcloud: 'tracks' } });
    if (!results || results.length === 0) {
      console.warn('[soundcloud] No results from play-dl search');
      return null;
    }

    // Try to stream each result until one works
    for (const result of results) {
      // Skip very short tracks (likely previews)
      if (result.durationInSec && result.durationInSec <= 35) continue;

      try {
        const streamInfo = await play.stream(result.url, { discordPlayerCompatibility: true });
        console.log(`[soundcloud] ✅ Found playable track: "${result.name || result.title}" (${result.durationInSec}s)`);
        return {
          stream: streamInfo.stream,
          streamType: streamInfo.type,
          title: result.name || result.title || 'Unknown',
          duration: result.durationInSec || 0,
          thumbnail: result.thumbnail || null,
        };
      } catch (streamErr) {
        console.warn(`[soundcloud] Stream failed for "${result.name}": ${streamErr.message}`);
        continue;
      }
    }
    console.warn('[soundcloud] All results failed to stream');
    return null;
  } catch (err) {
    console.error('[soundcloud] Search error:', err.message);
    return null;
  }
}

/**
 * Automatically ensure yt-dlp is running the latest nightly build.
 */
async function ensureLatestYtDlp() {
  try {
    const { execFile } = require('child_process');
    const { YOUTUBE_DL_PATH } = require('youtube-dl-exec/src/constants');
    await new Promise((resolve) => {
      execFile(YOUTUBE_DL_PATH, ['--update-to', 'nightly'], { timeout: 30000 }, (err, stdout) => {
        if (stdout) console.log('[yt-dlp:updater]', stdout.trim().split('\n')[0]);
        resolve();
      });
    });
  } catch {
    // Non-fatal
  }
}
ensureLatestYtDlp();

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
 * Fast direct yt-dlp flatPlaylist search (with in-memory cache).
 */
async function searchMany(query, limit = 5) {
  try {
    if (YOUTUBE_RE.test(query)) {
      const info = await getInfo(query);
      return info ? [info] : [];
    }

    const cacheKey = `${limit}:${query.toLowerCase().trim()}`;
    if (searchCache.has(cacheKey)) {
      const cached = searchCache.get(cacheKey);
      if (Date.now() - cached.timestamp < 30 * 60 * 1000) {
        return cached.data;
      }
    }

    // Direct fast yt-dlp search with flatPlaylist (instant extraction)
    const out = await youtubedl(`ytsearch${limit}:${query}`, getYtDlpOptions('mweb', {
      flatPlaylist: true,
      format: undefined,
    }));

    if (out?.entries && out.entries.length > 0) {
      const results = out.entries.map(entry => ({
        title: entry.title || 'Unknown Title',
        artist: entry.channel || entry.uploader || 'YouTube',
        url: entry.url || `https://www.youtube.com/watch?v=${entry.id}`,
        duration: (entry.duration || 0) * 1000,
        thumbnail: entry.thumbnails?.[0]?.url || entry.thumbnail || null,
      }));

      searchCache.set(cacheKey, { data: results, timestamp: Date.now() });
      return results;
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
    if (infoCache.has(url)) {
      const cached = infoCache.get(url);
      if (Date.now() - cached.timestamp < 30 * 60 * 1000) {
        return cached.data;
      }
    }

    try {
      // Direct fast yt-dlp extraction with default client (BgUtils POT supported)
      const output = await youtubedl(url, getYtDlpOptions('mweb', {
        format: 'bestaudio[ext=m4a]/bestaudio/best',
      }));

      const res = {
        title: output.title || 'Unknown Title',
        artist: output.channel || output.uploader || 'YouTube Music',
        url: output.webpage_url || url,
        duration: (output.duration || 0) * 1000,
        thumbnail: output.thumbnail || output.thumbnails?.[0]?.url || null,
      };

      infoCache.set(url, { data: res, timestamp: Date.now() });
      return res;
    } catch (ytdlErr) {
      console.warn(`[yt-info] yt-dlp info extraction failed, trying oEmbed fallback...`);
      // Final fallback: oEmbed API (bypasses bot blocks, but no duration)
      const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
      if (!res.ok) throw new Error('oEmbed failed');
      const data = await res.json();
      return {
        title: data.title || 'Unknown Title',
        artist: data.author_name || 'YouTube Music',
        url: url,
        duration: 0,
        thumbnail: data.thumbnail_url || null,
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
 * Uses mweb + BgUtils first, followed by a cookie-authenticated web request when
 * explicitly enabled, then a cookie-free TV fallback.
 * Rejects 30-second preview URLs from SoundCloud.
 */
async function extractWithYtDlp(target, preferredClients = null) {
  const isYouTubeTarget = target.includes('youtube.com') || target.includes('youtu.be') || target.startsWith('ytsearch');
  const isSoundCloudSearch = target.startsWith('scsearch');

  // Check stream cache (valid for 20 minutes)
  if (streamCache.has(target)) {
    const cached = streamCache.get(target);
    if (Date.now() - cached.timestamp < 20 * 60 * 1000) {
      return cached.data;
    }
    streamCache.delete(target);
  }

  // If searching SoundCloud, ask for 3 results to bypass 30s preview tracks
  const actualTarget = isSoundCloudSearch && target.startsWith('scsearch1:')
    ? target.replace('scsearch1:', 'scsearch3:')
    : target;

  const cookieFallbackEnabled = Boolean(getCookieArgs().cookies);
  const clientsToTry = isYouTubeTarget
    ? (preferredClients || [
      { name: 'ios', useCookies: false },
      { name: 'android', useCookies: false },
      { name: 'mweb', useCookies: false },
      ...(cookieFallbackEnabled ? [
        { name: 'web', useCookies: true },
        { name: 'web_creator', useCookies: true },
      ] : []),
      { name: 'tvhtml5', useCookies: false },
    ])
    : [{ name: null, useCookies: false }];

  for (const candidate of clientsToTry) {
    // Keep support for callers that pass the former string-array shape.
    const client = typeof candidate === 'string' ? candidate : candidate.name;
    const useCookies = typeof candidate === 'object' && candidate.useCookies;
    try {
      const opts = getYtDlpOptions(isYouTubeTarget ? client : null, {
        _forYouTube: isYouTubeTarget,
        _useCookies: useCookies,
        format: isYouTubeTarget ? 'bestaudio[ext=m4a]/bestaudio/best' : undefined,
      });
      const output = await youtubedl(actualTarget, opts);
      if (!output) continue;

      const entries = (output.entries && output.entries.length > 0) ? output.entries : [output];

      for (const entry of entries) {
        if (!entry) continue;

        // Discard 30s preview URLs from SoundCloud
        if (entry.url && entry.url.includes('cf-preview-media.sndcdn.com')) {
          continue;
        }
        if (isSoundCloudSearch && entry.duration && entry.duration <= 35) {
          continue;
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

        if (directUrl) {
          const result = {
            url: directUrl,
            headers,
            title: entry.title,
            duration: entry.duration,
            thumbnail: entry.thumbnail || entry.thumbnails?.[0]?.url || null,
          };
          streamCache.set(target, { data: result, timestamp: Date.now() });
          return result;
        }
      }
    } catch (err) {
      console.warn(`[yt-dlp] client ${client || 'default'} extraction failed for "${target}":`, err.message);
    }
  }

  return null;
}

/**
 * Pipe direct audio URL through ffmpeg to produce standard 48kHz stereo 16-bit PCM.
 * Optimized with -analyzeduration 0 and -probesize 32768 for near-instant playback.
 */
function spawnFfmpegStream(directUrl, headers) {
  const ffmpegArgs = [
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_delay_max', '5',
    '-analyzeduration', '0',
    '-probesize', '32768',
  ];

  if (headers && headers['User-Agent']) {
    ffmpegArgs.push('-user_agent', headers['User-Agent']);
  }

  ffmpegArgs.push(
    '-i', directUrl,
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

    // Build a search query from track metadata for SoundCloud fallback
    const buildFallbackQuery = () => {
      if (track?.title) {
        return `${track.title} ${cleanArtist(track.artist) || ''}`.trim();
      }
      return null;
    };

    // === Helper: try SoundCloud as final fallback ===
    const trySoundCloudFallback = async (query) => {
      if (!query) return null;
      console.log(`[yt-stream] 🔄 SoundCloud fallback: "${query}"`);
      
      // 1. Try yt-dlp SoundCloud search first (highly reliable on AWS)
      let extracted = await extractWithYtDlp(`scsearch1:${query}`);
      if (!extracted && track?.title && query !== track.title) {
        console.log(`[yt-stream] 🔄 SoundCloud retry with title only: "${track.title}"`);
        extracted = await extractWithYtDlp(`scsearch1:${track.title}`);
      }

      if (extracted) {
        console.log(`[yt-stream] ✅ Playing from SoundCloud (yt-dlp): "${extracted.title}"`);
        const ffmpeg = spawnFfmpegStream(extracted.url, extracted.headers);
        return {
          stream: ffmpeg.stdout,
          type: StreamType.Raw,
          process: ffmpeg,
          duration: extracted.duration,
          thumbnail: extracted.thumbnail,
        };
      }

      // 2. Try play-dl as a last resort
      console.log(`[yt-stream] yt-dlp SoundCloud failed, trying play-dl fallback`);
      const sc = await searchSoundCloudDirect(query);
      if (sc) {
        console.log(`[yt-stream] ✅ Playing from SoundCloud (play-dl): "${sc.title}"`);
        return { stream: sc.stream, type: sc.streamType, process: null, duration: sc.duration, thumbnail: sc.thumbnail };
      }
      if (track?.title && query !== track.title) {
        const sc2 = await searchSoundCloudDirect(track.title);
        if (sc2) {
          console.log(`[yt-stream] ✅ Playing from SoundCloud (play-dl): "${sc2.title}"`);
          return { stream: sc2.stream, type: sc2.streamType, process: null, duration: sc2.duration, thumbnail: sc2.thumbnail };
        }
      }
      return null;
    };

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

      // YouTube blocked → SoundCloud fallback
      console.log(`[yt-stream] ⚠️ YouTube blocked. Falling back to SoundCloud...`);
      const scResult = await trySoundCloudFallback(buildFallbackQuery());
      if (scResult) return scResult;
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
      // Try YouTube first
      console.log(`[yt-stream] YouTube search via yt-dlp: "${searchQuery}"`);
      let extracted = await extractWithYtDlp(`ytsearch1:${searchQuery}`);

      if (!extracted && track?.title) {
        const simpleQuery = `${track.title} ${cleanArtist(track.artist) || ''}`.trim();
        if (simpleQuery !== searchQuery) {
          console.log(`[yt-stream] Retrying YouTube with simplified query: "${simpleQuery}"`);
          extracted = await extractWithYtDlp(`ytsearch1:${simpleQuery}`);
        }
      }

      if (extracted) {
        console.log(`[yt-stream] ✅ Stream found: "${extracted.title}" (${extracted.duration}s)`);
        const ffmpeg = spawnFfmpegStream(extracted.url, extracted.headers);
        return {
          stream: ffmpeg.stdout,
          type: StreamType.Raw,
          process: ffmpeg,
          duration: extracted.duration,
          thumbnail: extracted.thumbnail,
        };
      }

      // YouTube failed → SoundCloud via play-dl directly (no yt-dlp involved)
      console.log(`[yt-stream] YouTube search failed. Trying SoundCloud...`);
      const scResult = await trySoundCloudFallback(searchQuery);
      if (scResult) return scResult;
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
      // Fallback: yt-dlp flatPlaylist with cookies / client
      const plClient = getCookieArgs().cookies ? null : 'android';
      const output = await youtubedl(url, getYtDlpOptions(plClient, {
        _useCookies: Boolean(getCookieArgs().cookies),
        flatPlaylist: true,
        format: undefined,
      }));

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
