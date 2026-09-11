/**
 * Autoplay & Track Recommendation Engine.
 *
 * When a queue runs out of songs, this module automatically recommends
 * and fetches the next track based on the previously played track.
 *
 * Strategy:
 *  1. Clean the previous track's title & artist to avoid YouTube metadata noise.
 *  2. Search Spotify for top/popular tracks by the same or related artist.
 *  3. Fallback to YouTube Music radio / similar search.
 *  4. Filter against played history so duplicate songs are never repeated.
 */

const youtube = require('./youtube');
const spotify = require('./spotify');

/** Clean artist name by removing YouTube / VEVO noise */
function cleanArtist(artist) {
  if (!artist) return '';
  return artist
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .replace(/\s*Music$/i, '')
    .trim();
}

/** Clean title by stripping official video, lyrics tags, etc. */
function cleanTitle(title) {
  if (!title) return '';
  return title
    .replace(/\s*[\[(](?:official\s+(?:music\s+)?(?:video|audio|lyric\s+video)|lyrics?|hd|4k|mv|audio)[\])]/gi, '')
    .trim();
}

/**
 * Get a recommended track based on the previous song.
 *
 * @param {Object} previousTrack - The track that just finished { title, artist, url, ... }
 * @param {Array<Object>} playedTracks - All tracks already played in this queue
 * @returns {Promise<Object|null>} A track object ready for queue.enqueue / play
 */
async function getRecommendedTrack(previousTrack, playedTracks = []) {
  if (!previousTrack || !previousTrack.title) return null;

  const rawArtist = cleanArtist(previousTrack.artist);
  const rawTitle = cleanTitle(previousTrack.title);

  // Normalize played titles to prevent looping on previously played songs
  const playedTitles = new Set(
    playedTracks.map(t => (cleanTitle(t.title) || '').toLowerCase().trim())
  );
  if (rawTitle) {
    playedTitles.add(rawTitle.toLowerCase().trim());
  }

  const isDuplicate = candidateTitle => {
    const norm = cleanTitle(candidateTitle).toLowerCase().trim();
    if (playedTitles.has(norm)) return true;
    if (rawTitle && norm.includes(rawTitle.toLowerCase())) return true;
    if (rawTitle && rawTitle.toLowerCase().includes(norm)) return true;
    return false;
  };

  // ── 1. Spotify Popular / Related Artist Tracks ──
  try {
    const query = rawArtist ? `${rawArtist}` : `${rawTitle}`;
    const spResults = await spotify.searchSpotify(query, 10);
    if (spResults && spResults.length > 0) {
      for (const sp of spResults) {
        if (!isDuplicate(sp.title)) {
          return {
            title: sp.title,
            artist: sp.artist || rawArtist || 'Spotify Music',
            url: `spotify:search:${sp.title} ${sp.artist || rawArtist}`,
            duration: sp.duration_ms || 0,
            thumbnail: sp.thumbnail,
            requestedBy: 'Autoplay 📻',
            _spotifyQuery: `${sp.title} ${sp.artist || rawArtist}`,
          };
        }
      }
    }
  } catch (err) {
    // Spotify search failed or credentials not present, continue to YouTube
  }

  // ── 2. YouTube Music / Video Search for Similar Tracks ──
  try {
    const ytQueries = [];
    if (rawArtist) {
      ytQueries.push(`${rawArtist} songs`);
      ytQueries.push(`${rawArtist} popular music`);
    }
    ytQueries.push(`${rawTitle} ${rawArtist} similar`);
    ytQueries.push(`${rawTitle} radio`);

    for (const q of ytQueries) {
      const ytResults = await youtube.searchMany(q, 6);
      if (ytResults && ytResults.length > 0) {
        for (const yt of ytResults) {
          const titleLower = (yt.title || '').toLowerCase();
          const isCompilation =
            titleLower.includes('playlist') ||
            titleLower.includes('full album') ||
            titleLower.includes('1 hour') ||
            titleLower.includes('10 hours') ||
            titleLower.includes('best of');

          if (!isCompilation && !isDuplicate(yt.title)) {
            yt.requestedBy = 'Autoplay 📻';
            return yt;
          }
        }
      }
    }
  } catch (err) {
    console.error('[recommendations:youtube:error]', err.message);
  }

  return null;
}

module.exports = {
  getRecommendedTrack,
  cleanArtist,
  cleanTitle,
};
