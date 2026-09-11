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

/**
 * Extract the dominant vibrant theme color from artwork.
 * Clamps luminance into Spotify's rich dark-theme aesthetic zone (45 to 130)
 * so white title text maintains 100% legibility and maximum contrast.
 */
function extractDominantColor(img) {
  if (img._themeColor) return img._themeColor;
  try {
    // Center-crop to the square album artwork (eliminating 16:9 pillarbox bars and corner watermarks)
    let sx = 0, sy = 0, sWidth = img.width, sHeight = img.height;
    if (img.width > img.height) {
      sWidth = img.height;
      sx = Math.round((img.width - sWidth) / 2);
    } else if (img.height > img.width) {
      sHeight = img.width;
      sy = Math.round((img.height - sHeight) / 2);
    }

    const thumbCanvas = createCanvas(32, 32);
    const tCtx = thumbCanvas.getContext('2d');
    tCtx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, 32, 32);
    const data = tCtx.getImageData(0, 0, 32, 32).data;

    // 12 hue bins (30° each) to cluster vibrant colors and ignore single-pixel artifacts
    const bins = Array.from({ length: 12 }, () => ({ weight: 0, rSum: 0, gSum: 0, bSum: 0, count: 0 }));
    let rSum = 0, gSum = 0, bSum = 0, totalCount = 0;
    let maxWeight = 0;
    let bestBin = null;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      if (a < 128) continue;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const delta = max - min;
      const brightness = (r * 299 + g * 587 + b * 114) / 1000;

      // Filter out pure black or blown-out white noise
      if (brightness < 28 || brightness > 238) continue;

      rSum += r;
      gSum += g;
      bSum += b;
      totalCount++;

      const sat = max === 0 ? 0 : delta / max;
      if (sat < 0.15) continue; // ignore near-grayscale

      let hue = 0;
      if (delta > 0) {
        if (max === r) hue = ((g - b) / delta) % 6;
        else if (max === g) hue = (b - r) / delta + 2;
        else hue = (r - g) / delta + 4;
        hue = Math.round(hue * 60);
        if (hue < 0) hue += 360;
      }

      const binIdx = Math.floor((hue % 360) / 30);
      const weight = sat * (1 - Math.abs(brightness - 128) / 128);
      const bObj = bins[binIdx];
      bObj.weight += weight;
      bObj.rSum += r * weight;
      bObj.gSum += g * weight;
      bObj.bSum += b * weight;
      bObj.count++;

      if (bObj.weight > maxWeight) {
        maxWeight = bObj.weight;
        bestBin = bObj;
      }
    }

    let bestR = 0, bestG = 88, bestB = 150; // default Spotify blue
    if (bestBin && bestBin.weight > 0) {
      bestR = Math.round(bestBin.rSum / bestBin.weight);
      bestG = Math.round(bestBin.gSum / bestBin.weight);
      bestB = Math.round(bestBin.bSum / bestBin.weight);
    } else if (totalCount > 0) {
      bestR = Math.round(rSum / totalCount);
      bestG = Math.round(gSum / totalCount);
      bestB = Math.round(bSum / totalCount);
    }

    // Keep brightness within the aesthetic zone for Spotify player cards (between 45 and 130)
    const curBrightness = (bestR * 299 + bestG * 587 + bestB * 114) / 1000;
    if (curBrightness > 135) {
      const scale = 120 / curBrightness;
      bestR = Math.round(bestR * scale);
      bestG = Math.round(bestG * scale);
      bestB = Math.round(bestB * scale);
    } else if (curBrightness < 45) {
      const boost = 55 / Math.max(1, curBrightness);
      bestR = Math.min(255, Math.round(bestR * boost));
      bestG = Math.min(255, Math.round(bestG * boost));
      bestB = Math.min(255, Math.round(bestB * boost));
    }

    const theme = { r: bestR, g: bestG, b: bestB };
    img._themeColor = theme;
    return theme;
  } catch {
    return { r: 0, g: 88, b: 150 };
  }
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
  playlistName = null,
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

    // ─── 1. Fetch Artwork & Extract Dynamic Theme Palette ───
    const loadedImg = await fetchThumbnailImage(thumbnailUrl);
    const themeColor = loadedImg ? extractDominantColor(loadedImg) : { r: 0, g: 88, b: 150 };
    const { r, g, b } = themeColor;

    const topColor = `rgb(${r}, ${g}, ${b})`;
    const midColor = `rgb(${Math.round(r * 0.65)}, ${Math.round(g * 0.65)}, ${Math.round(b * 0.65)})`;
    const splitColor = `rgb(${Math.round(r * 0.45)}, ${Math.round(g * 0.45)}, ${Math.round(b * 0.45)})`;
    const botColor = `rgb(${Math.round(r * 0.25)}, ${Math.round(g * 0.25)}, ${Math.round(b * 0.25)})`;
    const tintText = `rgb(${Math.min(255, Math.round(r + (255 - r) * 0.7))}, ${Math.min(255, Math.round(g + (255 - g) * 0.7))}, ${Math.min(255, Math.round(b + (255 - b) * 0.7))})`;
    const numColor = `rgb(${Math.min(255, Math.round(r + (255 - r) * 0.5))}, ${Math.min(255, Math.round(g + (255 - g) * 0.5))}, ${Math.min(255, Math.round(b + (255 - b) * 0.5))})`;

    // ─── 2. Background: Dynamic Artwork Theme Gradient ───
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, topColor);
    bgGrad.addColorStop(0.42, midColor);
    bgGrad.addColorStop(0.46, splitColor);
    bgGrad.addColorStop(1, botColor);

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

    // ─── 3. Top Section: Now Playing Artwork ───
    const artX = 26;
    const artY = 26;
    const artSize = 140;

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

    // Artist / Subtitle (Theme-tinted)
    ctx.fillStyle = tintText;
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
    ctx.fillStyle = tintText;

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

    // ─── 4. Bottom Section: Up Next Queue ───
    let listY = splitY + 40;
    const maxTracks = 3;
    const tracksToShow = (upNextTracks || []).slice(0, maxTracks);

    if (tracksToShow.length === 0) {
      ctx.fillStyle = tintText;
      ctx.font = `italic 15px ${baseFont}`;
      ctx.textAlign = 'center';
      ctx.fillText('No upcoming tracks — queue more with m!p <song>', width / 2, listY + 60);
      ctx.textAlign = 'left';
    } else {
      tracksToShow.forEach((t, i) => {
        const numStr = `${i + 1}`;
        const durStr = formatTime(t.duration);

        // Track index number (Theme-accented)
        ctx.fillStyle = numColor;
        ctx.font = `bold 16px ${baseFont}`;
        ctx.fillText(numStr, artX + 4, listY + 8);

        // Track duration on far right (Theme-tinted)
        ctx.fillStyle = tintText;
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

        // Track artist (Theme-tinted)
        ctx.fillStyle = tintText;
        ctx.font = `13px ${baseFont}`;
        let tArtist = t.artist || 'YouTube / Spotify';
        while (ctx.measureText(tArtist).width > titleMaxW && tArtist.length > 5) {
          tArtist = tArtist.slice(0, -4) + '…';
        }
        ctx.fillText(tArtist, titleX, listY + 30);

        listY += 68;
      });
    }

    // ─── 5. Bottom Footer: Queue Stats & Requester / Playlist Badge ───
    const pillH = 26;
    const pillY = height - 16 - pillH;

    // Left: remaining count
    const remainingCount = totalQueueCount - (tracksToShow.length + 1);
    if (remainingCount > 0) {
      ctx.fillStyle = numColor;
      ctx.font = `12px ${baseFont}`;
      ctx.fillText(`+ ${remainingCount} more in queue (m!q to view all)`, artX + 4, pillY + 17);
    }

    // Right: Requester & Playlist mention pill
    let reqLabel = playlistName
      ? `${playlistName} • @${requester}`
      : `Played by @${requester}`;

    ctx.font = `bold 11px ${baseFont}`;
    const maxTextW = 220;
    while (ctx.measureText(reqLabel).width > maxTextW && reqLabel.length > 8) {
      reqLabel = reqLabel.slice(0, -4) + '…';
    }

    const textW = ctx.measureText(reqLabel).width;
    const padLeft = 26; // space for vector icon
    const padRight = 12;
    const pillW = textW + padLeft + padRight;
    const pillX = width - 26 - pillW;

    // Glassmorphic pill background
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.stroke();

    // Draw Vector Icon inside pill
    const iconX = pillX + 13;
    const iconY = pillY + 13;

    if (playlistName) {
      // Playlist lines icon
      ctx.strokeStyle = tintText;
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(iconX - 5, iconY - 4);
      ctx.lineTo(iconX + 5, iconY - 4);
      ctx.moveTo(iconX - 5, iconY);
      ctx.lineTo(iconX + 5, iconY);
      ctx.moveTo(iconX - 5, iconY + 4);
      ctx.lineTo(iconX + 2, iconY + 4);
      ctx.stroke();
    } else {
      // User avatar icon
      ctx.fillStyle = tintText;
      ctx.beginPath();
      ctx.arc(iconX, iconY - 4, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(iconX, iconY + 7, 5.5, Math.PI, 0);
      ctx.fill();
    }

    // Pill text
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 11px ${baseFont}`;
    ctx.fillText(reqLabel, pillX + padLeft, pillY + 17);

    const buffer = canvas.toBuffer('image/png');
    buffer.themeColor = themeColor;
    return buffer;
  } catch (err) {
    console.error('[card:render:error]', err.message);
    return null;
  }
}

/**
 * Map RGB theme color to the closest native Discord button style:
 *   1 = ButtonStyle.Primary (Blurple)
 *   2 = ButtonStyle.Secondary (Ash Gray)
 *   3 = ButtonStyle.Success (Green)
 *   4 = ButtonStyle.Danger (Red)
 */
function getThemeButtonStyle(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const sat = max === 0 ? 0 : delta / max;

  if (sat < 0.15) return 2; // Ash Gray for muted / monochrome

  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue = Math.round(hue * 60);
    if (hue < 0) hue += 360;
  }

  // 65° - 154°: Pure Green / Emerald
  if (hue >= 65 && hue < 155) return 3; // Success (Green)
  // 155° - 290°: Cyan / Teal / Sky Blue / Pure Blue / Indigo / Blurple / Violet
  if (hue >= 155 && hue <= 290) return 1; // Primary (Blurple / Blue)
  // 291° - 360° & 0° - 64°: Red / Crimson / Coral / Pink / Orange / Warm
  return 4; // Danger (Red / Coral / Pink)
}

module.exports = { renderNowPlayingCard, getThemeButtonStyle, extractDominantColor };
