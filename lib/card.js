/**
 * Dynamic Spotify-Style Player & Queue Card Generator
 * Replicates the exact Spotify playlist/player widget design:
 *  - Top: Album artwork, track title, artist, (+) Save on Spotify badge, progress bar with scrubber dot
 *  - Top Right: Spotify brand icon with audio waves
 *  - Bottom: Live up-next queue preview (Tracks 1, 2, 3 with titles, artists, and timestamps)
 *  - Deep ocean blue gradient background matching Spotify's rich embed
 */

const { createCanvas, loadImage } = require('@napi-rs/canvas');

// Cache fetched artwork buffers to prevent repeated downloads during playback updates
const artCache = new Map();
const MAX_CACHE = 50;

function formatTime(ms) {
  if (!ms || ms <= 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

async function fetchThumbnailImage(url) {
  if (!url) return null;

  let targetUrl = url;
  if (targetUrl.includes('hqdefault.jpg')) {
    targetUrl = targetUrl.replace('hqdefault.jpg', 'maxresdefault.jpg');
  }

  if (artCache.has(targetUrl)) return artCache.get(targetUrl);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    let res = await fetch(targetUrl, { signal: controller.signal });
    clearTimeout(timeout);

    if (!res.ok && targetUrl !== url) {
      const fallbackController = new AbortController();
      const fallbackTimeout = setTimeout(() => fallbackController.abort(), 2500);
      res = await fetch(url, { signal: fallbackController.signal });
      clearTimeout(fallbackTimeout);
    }

    if (!res.ok) return null;
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const img = await loadImage(buffer);

    if (artCache.size >= MAX_CACHE) {
      const firstKey = artCache.keys().next().value;
      artCache.delete(firstKey);
    }
    artCache.set(targetUrl, img);
    return img;
  } catch {
    return null;
  }
}

/**
 * Render the Spotify Player & Queue Widget Card
 */
async function renderNowPlayingCard({
  title = 'Unknown Track',
  artist = 'Unknown Artist',
  currentMs = 0,
  totalMs = 0,
  isPaused = false,
  volume = 100,
  requester = 'User',
  thumbnailUrl = null,
  isSpotify = true,
  upNextTracks = [],
  totalQueueCount = 0,
}) {
  try {
    // Dimensions matching Spotify widget ratio: 540 x 580 px
    const width = 540;
    const height = 580;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const baseFont = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    // ─── 1. Background: Spotify Deep Blue Gradient ───
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#005896');
    bgGrad.addColorStop(0.42, '#003a63');
    bgGrad.addColorStop(0.46, '#002844');
    bgGrad.addColorStop(1, '#001a2d');

    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 18);
    ctx.fill();

    // Subtle edge border to merge cleanly with Discord's dark theme
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(0.5, 0.5, width - 1, height - 1, 18);
    ctx.stroke();

    // ─── 2. Top Section: Now Playing ───
    const artX = 26;
    const artY = 26;
    const artSize = 140;

    const loadedImg = await fetchThumbnailImage(thumbnailUrl);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(artX, artY, artSize, artSize, 14);
    ctx.clip();

    if (loadedImg) {
      // Center cover-crop
      const imgAspect = loadedImg.width / loadedImg.height;
      let sx = 0, sy = 0, sWidth = loadedImg.width, sHeight = loadedImg.height;

      if (imgAspect > 1) {
        sWidth = loadedImg.height;
        sx = (loadedImg.width - sWidth) / 2;
      } else if (imgAspect < 1) {
        sHeight = loadedImg.width;
        sy = (loadedImg.height - sHeight) / 2;
      }

      ctx.drawImage(loadedImg, sx, sy, sWidth, sHeight, artX, artY, artSize, artSize);
    } else {
      // Fallback gradient
      const artGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
      artGrad.addColorStop(0, '#1e3a8a');
      artGrad.addColorStop(0.5, '#701a75');
      artGrad.addColorStop(1, '#db2777');
      ctx.fillStyle = artGrad;
      ctx.fillRect(artX, artY, artSize, artSize);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 2;
      for (let r = 20; r < artSize / 2; r += 18) {
        ctx.beginPath();
        ctx.arc(artX + artSize / 2, artY + artSize / 2, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Artwork subtle border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(artX, artY, artSize, artSize, 14);
    ctx.stroke();

    // ─── Spotify Brand Icon (Top Right) ───
    const logoX = width - 42;
    const logoY = 40;
    const logoR = 14;

    ctx.fillStyle = isSpotify ? '#1ed760' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(logoX, logoY, logoR, 0, Math.PI * 2);
    ctx.fill();

    // Spotify 3 audio soundwave curves inside icon
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const wy = logoY - 3 + i * 3.5;
      const wr = 9 - i * 1.5;
      ctx.beginPath();
      ctx.arc(logoX, wy + wr, wr, -Math.PI * 0.68, -Math.PI * 0.32);
      ctx.stroke();
    }

    // ─── Track Info (Right of Artwork) ───
    const textX = artX + artSize + 20;
    const maxTextWidth = width - textX - 48;

    // Title
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 23px ${baseFont}`;
    let displayTitle = title;
    while (ctx.measureText(displayTitle).width > maxTextWidth && displayTitle.length > 5) {
      displayTitle = displayTitle.slice(0, -4) + '…';
    }
    ctx.fillText(displayTitle, textX, artY + 44);

    // Artist / Subtitle
    ctx.fillStyle = '#b3d1ea';
    ctx.font = `15px ${baseFont}`;
    let displayArtist = artist;
    while (ctx.measureText(displayArtist).width > maxTextWidth && displayArtist.length > 5) {
      displayArtist = displayArtist.slice(0, -4) + '…';
    }
    ctx.fillText(displayArtist, textX, artY + 74);

    // (+) Save on Spotify / DevMusic badge
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    // Draw (+) circle
    ctx.beginPath();
    ctx.arc(textX + 9, artY + 112, 9, 0, Math.PI * 2);
    ctx.stroke();
    // Plus sign
    ctx.beginPath();
    ctx.moveTo(textX + 5, artY + 112);
    ctx.lineTo(textX + 13, artY + 112);
    ctx.moveTo(textX + 9, artY + 108);
    ctx.lineTo(textX + 9, artY + 116);
    ctx.stroke();

    ctx.font = `bold 14px ${baseFont}`;
    const badgeText = isSpotify ? 'Save on Spotify' : 'Save to Playlist';
    ctx.fillText(badgeText, textX + 25, artY + 117);

    // ─── Progress Bar ───
    const progY = artY + artSize + 28; // y = 194
    ctx.font = `13px ${baseFont}`;
    ctx.fillStyle = '#8dbad9';

    const curStr = formatTime(currentMs);
    const totStr = formatTime(totalMs);
    const curWidth = ctx.measureText(curStr).width;
    const totWidth = ctx.measureText(totStr).width;

    ctx.fillText(curStr, artX, progY + 5);
    ctx.fillText(totStr, width - 26 - totWidth, progY + 5);

    const barStart = artX + curWidth + 12;
    const barEnd = width - 26 - totWidth - 12;
    const barTotalWidth = barEnd - barStart;
    const barHeight = 4;

    // Track background
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.beginPath();
    ctx.roundRect(barStart, progY - 2, barTotalWidth, barHeight, barHeight / 2);
    ctx.fill();

    // Track progress fill
    const ratio = totalMs > 0 ? Math.min(1, Math.max(0, currentMs / totalMs)) : 0;
    const fillWidth = Math.max(barHeight, barTotalWidth * ratio);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(barStart, progY - 2, fillWidth, barHeight, barHeight / 2);
    ctx.fill();

    // Progress active scrubber dot
    ctx.beginPath();
    ctx.arc(barStart + fillWidth, progY, 4, 0, Math.PI * 2);
    ctx.fill();

    // ─── Divider into Queue List ───
    const splitY = 238;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(16, splitY);
    ctx.lineTo(width - 16, splitY);
    ctx.stroke();

    // ─── 3. Bottom Section: Up Next Queue ───
    let listY = splitY + 40;
    const maxTracks = 3;
    const tracksToShow = (upNextTracks || []).slice(0, maxTracks);

    if (tracksToShow.length === 0) {
      ctx.fillStyle = '#7da3c0';
      ctx.font = `italic 15px ${baseFont}`;
      ctx.textAlign = 'center';
      ctx.fillText('No upcoming tracks — queue more with m!p <song>', width / 2, listY + 60);
      ctx.textAlign = 'left';
    } else {
      tracksToShow.forEach((t, i) => {
        const numStr = `${i + 1}`;
        const durStr = formatTime(t.duration);

        // Track index number
        ctx.fillStyle = '#6e9bbd';
        ctx.font = `bold 16px ${baseFont}`;
        ctx.fillText(numStr, artX + 4, listY + 8);

        // Track duration on far right
        ctx.fillStyle = '#8dbad9';
        ctx.font = `14px ${baseFont}`;
        const dWidth = ctx.measureText(durStr).width;
        ctx.fillText(durStr, width - 26 - dWidth, listY + 8);

        // Track title
        const titleX = artX + 34;
        const titleMaxW = width - titleX - dWidth - 45;

        ctx.fillStyle = '#ffffff';
        ctx.font = `bold 16px ${baseFont}`;
        let tTitle = t.title || 'Unknown Title';
        while (ctx.measureText(tTitle).width > titleMaxW && tTitle.length > 5) {
          tTitle = tTitle.slice(0, -4) + '…';
        }
        ctx.fillText(tTitle, titleX, listY + 8);

        // Track artist
        ctx.fillStyle = '#8ab6d6';
        ctx.font = `13px ${baseFont}`;
        let tArtist = t.artist || 'YouTube / Spotify';
        while (ctx.measureText(tArtist).width > titleMaxW && tArtist.length > 5) {
          tArtist = tArtist.slice(0, -4) + '…';
        }
        ctx.fillText(tArtist, titleX, listY + 30);

        listY += 68;
      });

      // Extra count indicator if queue has more tracks
      const remainingCount = totalQueueCount - (tracksToShow.length + 1);
      if (remainingCount > 0) {
        ctx.fillStyle = '#6e9bbd';
        ctx.font = `12px ${baseFont}`;
        ctx.fillText(`+ ${remainingCount} more track${remainingCount === 1 ? '' : 's'} in queue (use m!queue to view all)`, artX + 34, listY + 8);
      }
    }

    return canvas.toBuffer('image/png');
  } catch (err) {
    console.error('[card:render:error]', err.message);
    return null;
  }
}

module.exports = { renderNowPlayingCard };
