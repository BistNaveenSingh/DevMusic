/**
 * Spotify URL parser — extracts track names from playlists, albums, and single tracks.
 *
 * Uses Spotify's public embed page to scrape track metadata.
 * NO Spotify API keys required.
 *
 * Exports:
 *  - isSpotifyUrl(str)         → boolean
 *  - getSpotifyTracks(url)     → [{ title, artist }]
 */

const https = require('https');
const http = require('http');

/** Matches Spotify playlist, album, and track URLs */
const SPOTIFY_RE =
  /^https?:\/\/(?:open\.)?spotify\.com\/(playlist|album|track)\/([A-Za-z0-9]+)/;

function isSpotifyUrl(str) {
  return SPOTIFY_RE.test(str);
}

/**
 * Fetch a URL and return its body as a string.
 * Follows up to 5 redirects.
 */
function fetchPage(url, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    lib.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        if (maxRedirects <= 0) return reject(new Error('Too many redirects'));
        return resolve(fetchPage(res.headers.location, maxRedirects - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => (body += chunk));
      res.on('end', () => resolve(body));
      res.on('error', reject);
    }).on('error', reject);
  });
}

/**
 * Extract tracks from a Spotify embed page.
 * The embed page contains a <script id="__NEXT_DATA__"> tag with JSON.
 */
async function getSpotifyTracks(url) {
  const match = url.match(SPOTIFY_RE);
  if (!match) throw new Error('Invalid Spotify URL');

  const [, type, id] = match;
  const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;

  try {
    const html = await fetchPage(embedUrl);

    // Try to find __NEXT_DATA__ JSON blob
    const nextDataMatch = html.match(/<script\s+id="__NEXT_DATA__"\s+type="application\/json">([\s\S]*?)<\/script>/);
    if (nextDataMatch) {
      const data = JSON.parse(nextDataMatch[1]);
      return extractTracksFromNextData(data, type);
    }

    // Fallback: try to find resourceUrl or any JSON with track data
    const scriptBlocks = html.match(/<script[^>]*>([\s\S]*?)<\/script>/g) || [];
    for (const block of scriptBlocks) {
      const jsonMatch = block.match(/>\s*(\{[\s\S]*"tracks?"[\s\S]*\})\s*</);
      if (jsonMatch) {
        try {
          const data = JSON.parse(jsonMatch[1]);
          const tracks = findTracksInObject(data);
          if (tracks.length > 0) return tracks;
        } catch {}
      }
    }

    // Fallback: try oEmbed for single track
    if (type === 'track') {
      return await getTrackFromOembed(url);
    }

    throw new Error('Could not parse Spotify page');
  } catch (err) {
    console.error('[spotify]', err.message);
    // Last resort for single tracks: try oEmbed
    if (type === 'track') {
      try { return await getTrackFromOembed(url); } catch {}
    }
    throw err;
  }
}

/**
 * Extract tracks from the __NEXT_DATA__ JSON structure.
 */
function extractTracksFromNextData(data, type) {
  const tracks = [];

  // Navigate the nested structure
  const entity = data?.props?.pageProps?.state?.data?.entity;
  if (!entity) {
    // Try alternate path
    return findTracksInObject(data);
  }

  if (type === 'track') {
    const name = entity.name || entity.title;
    const artist = entity.artists?.map(a => a.name).join(', ') || 'Unknown Artist';
    if (name) tracks.push({ title: name, artist });
  } else {
    // Playlist or Album
    const trackList = entity.trackList || entity.tracks?.items || [];
    for (const item of trackList) {
      const track = item.track || item;
      const name = track.name || track.title;
      const artist = (track.artists || track.subtitle?.split(' • ') || [])
        .map(a => (typeof a === 'string' ? a : a.name))
        .join(', ') || 'Unknown Artist';
      if (name) tracks.push({ title: name, artist });
    }
  }

  return tracks;
}

/**
 * Recursively find track data in a JSON object.
 */
function findTracksInObject(obj, depth = 0) {
  if (depth > 10 || !obj || typeof obj !== 'object') return [];

  // Check if this looks like a track list
  if (Array.isArray(obj)) {
    const tracks = [];
    for (const item of obj) {
      if (item && (item.name || item.title) && (item.artists || item.artist)) {
        const name = item.name || item.title;
        const artists = item.artists
          ? (Array.isArray(item.artists) ? item.artists.map(a => a.name || a).join(', ') : item.artists)
          : item.artist;
        tracks.push({ title: name, artist: artists });
      }
    }
    if (tracks.length > 0) return tracks;
  }

  // Recurse into object properties
  for (const key of Object.keys(obj)) {
    if (['trackList', 'tracks', 'items'].includes(key)) {
      const val = obj[key];
      const items = Array.isArray(val) ? val : val?.items || [];
      const tracks = findTracksInObject(items, depth + 1);
      if (tracks.length > 0) return tracks;
    }
  }

  for (const key of Object.keys(obj)) {
    if (typeof obj[key] === 'object' && obj[key] !== null) {
      const tracks = findTracksInObject(obj[key], depth + 1);
      if (tracks.length > 0) return tracks;
    }
  }

  return [];
}

/**
 * Fallback: use Spotify oEmbed API for single tracks.
 */
async function getTrackFromOembed(url) {
  const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
  const body = await fetchPage(oembedUrl);
  const data = JSON.parse(body);

  // oEmbed title is typically "Song Name - Artist Name"
  const parts = (data.title || '').split(' - ');
  if (parts.length >= 2) {
    return [{ title: parts[0].trim(), artist: parts.slice(1).join(' - ').trim() }];
  }
  if (data.title) {
    return [{ title: data.title, artist: 'Unknown Artist' }];
  }
  throw new Error('Could not extract track from oEmbed');
}

module.exports = {
  isSpotifyUrl,
  getSpotifyTracks,
  SPOTIFY_RE,
};
