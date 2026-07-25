/**
 * Lyrics fetching via LRCLIB.net (no API key required).
 * Tries exact match first, then falls back to search.
 */

const BASE = 'https://lrclib.net/api';

/**
 * Fetch lyrics for a track.
 * @param {string} title  - Song title
 * @param {string} artist - Artist name
 * @returns {Promise<string|null>} Plain lyrics text or null
 */
async function fetchLyrics(title, artist) {
  // 1) Try exact GET
  try {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    const res = await fetch(`${BASE}/get?${params}`, {
      headers: { 'User-Agent': 'DevMusic Bot v1.0 (https://github.com/devmusic)' },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.plainLyrics) return data.plainLyrics;
      if (data.syncedLyrics) return stripTimestamps(data.syncedLyrics);
    }
  } catch { /* fall through */ }

  // 2) Fallback: search endpoint
  try {
    const q = `${title} ${artist}`.trim();
    const res = await fetch(`${BASE}/search?q=${encodeURIComponent(q)}`, {
      headers: { 'User-Agent': 'DevMusic Bot v1.0 (https://github.com/devmusic)' },
    });
    if (res.ok) {
      const results = await res.json();
      if (results.length > 0) {
        const best = results[0];
        if (best.plainLyrics) return best.plainLyrics;
        if (best.syncedLyrics) return stripTimestamps(best.syncedLyrics);
      }
    }
  } catch { /* nothing */ }

  return null;
}

/** Strip LRC timestamps like [01:23.45] from synced lyrics */
function stripTimestamps(synced) {
  return synced.replace(/\[\d{2}:\d{2}\.\d{2,3}]/g, '').trim();
}

module.exports = { fetchLyrics };
