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

// --- Official Spotify API Integration ---
let spotifyAccessToken = null;
let tokenExpirationTime = 0;

async function getSpotifyAccessToken() {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  if (spotifyAccessToken && Date.now() < tokenExpirationTime) {
    return spotifyAccessToken;
  }

  return new Promise((resolve) => {
    const data = 'grant_type=client_credentials';
    const req = https.request('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'),
      }
    }, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        if (res.statusCode === 200) {
          const json = JSON.parse(body);
          spotifyAccessToken = json.access_token;
          // Subtract 5 mins for safety
          tokenExpirationTime = Date.now() + (json.expires_in - 300) * 1000; 
          resolve(spotifyAccessToken);
        } else {
          console.warn('[spotify api auth failed]', body);
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.write(data);
    req.end();
  });
}

/**
 * Fetch a single URL from Spotify API and return parsed JSON.
 */
function fetchSpotifyUrl(url, token) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.request(url, {
      headers: { 'Authorization': `Bearer ${token}` }
    }, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        if (res.statusCode === 200) {
          try { resolve(JSON.parse(body)); } catch(e) { resolve(null); }
        } else {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.end();
  });
}

/**
 * Fetch all paginated items from a Spotify API list endpoint.
 * Spotify returns max 100 items per page for playlists, 50 for albums.
 * This follows the `next` URL until all items are collected.
 */
async function fetchAllPaginatedItems(initialUrl, token) {
  const allItems = [];
  let url = initialUrl;

  while (url) {
    const page = await fetchSpotifyUrl(url, token);
    if (!page) break;

    const items = page.items || [];
    allItems.push(...items);

    url = page.next || null;
  }

  return allItems;
}

async function fetchFromSpotifyApi(type, id) {
  const token = await getSpotifyAccessToken();
  if (!token) return null;

  let endpoint = '';
  if (type === 'track') endpoint = `/v1/tracks/${id}`;
  else if (type === 'playlist') endpoint = `/v1/playlists/${id}`;
  else if (type === 'album') endpoint = `/v1/albums/${id}`;
  else return null;

  const data = await fetchSpotifyUrl(`https://api.spotify.com${endpoint}`, token);
  if (!data) return null;

  // For playlists and albums, fetch ALL pages of tracks
  if (type === 'playlist' && data.tracks) {
    // First page items are already in data.tracks.items
    const firstPageItems = data.tracks.items || [];
    if (data.tracks.next) {
      // Fetch remaining pages
      const remainingItems = await fetchAllPaginatedItems(data.tracks.next, token);
      data.tracks.items = [...firstPageItems, ...remainingItems];
    }
  } else if (type === 'album' && data.tracks) {
    const firstPageItems = data.tracks.items || [];
    if (data.tracks.next) {
      const remainingItems = await fetchAllPaginatedItems(data.tracks.next, token);
      data.tracks.items = [...firstPageItems, ...remainingItems];
    }
  }

  return data;
}

/**
 * Search the Spotify catalog for tracks matching a query.
 * Returns up to `limit` results as { title, artist, duration_ms, thumbnail }.
 */
async function searchSpotify(query, limit = 5) {
  const token = await getSpotifyAccessToken();
  if (!token) throw new Error('Spotify auth failed — check SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET in .env');

  return new Promise((resolve, reject) => {
    const endpoint = `/v1/search?q=${encodeURIComponent(query)}&type=track&limit=${limit}`;
    const req = https.request(`https://api.spotify.com${endpoint}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    }, res => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`Spotify search HTTP ${res.statusCode}`));
        try {
          const data = JSON.parse(body);
          const items = data?.tracks?.items || [];
          resolve(items.map(item => ({
            title: item.name,
            artist: item.artists.map(a => a.name).join(', '),
            duration_ms: item.duration_ms,
            thumbnail: item.album?.images?.[0]?.url || null,
          })));
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}
// ----------------------------------------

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
 * Extract tracks from a Spotify URL.
 * Tries the Official API first, falls back to embed page scraping.
 */
async function getSpotifyTracks(url) {
  const match = url.match(SPOTIFY_RE);
  if (!match) throw new Error('Invalid Spotify URL');

  const [, type, id] = match;

  // 1. Try Official API
  try {
    const data = await fetchFromSpotifyApi(type, id);
    if (data) {
       const tracks = [];
       if (type === 'track') {
         if (data.name) {
           const artistName = (data.artists || []).map(a => a.name).join(', ') || 'Unknown';
           tracks.push({ title: data.name, artist: artistName });
         }
       } else if (type === 'playlist') {
         const items = data.tracks?.items || [];
         for (const item of items) {
            const track = item?.track;
            if (track && track.name) {
               const artistName = (track.artists || []).map(a => a.name).join(', ') || 'Unknown';
               tracks.push({ title: track.name, artist: artistName });
            }
         }
       } else if (type === 'album') {
         const items = data.tracks?.items || [];
         for (const track of items) {
            if (track && track.name) {
               const artistName = (track.artists || []).map(a => a.name).join(', ') || 'Unknown';
               tracks.push({ title: track.name, artist: artistName });
            }
         }
       }
       if (tracks.length > 0) return tracks;
    }
  } catch (err) {
    console.warn('[spotify api error]', err.message);
  }

  // 2. Fallback to Embed Scraper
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
  searchSpotify,
  SPOTIFY_RE,
};
