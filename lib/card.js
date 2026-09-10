/**
 * Dynamic Music Player Card Generator using @napi-rs/canvas
 * Renders an ash-black cyberpunk music player card:
 *  - Big 180x180 album artwork with subtle rounded neon border (center cover cropped)
 *  - Bold, prominent track title and artist
 *  - Glowing multi-harmonic cyan-magenta audio waveform equalizer
 *  - Dual-timestamp progress bar with vibrant gradient fill
 *  - Quality & Source badges: [FLAC 320kbps] [● Spotify Sync / ● YouTube Music]
 *  - Requester pill badge: @User
 *  - Full-bleed design (no double card borders, no fake play buttons on image)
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

  // Try maxresdefault first for YouTube URLs to avoid letterboxing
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

    // If maxresdefault 404s, fallback to original url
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
 * Render the Now Playing player card image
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
  isSpotify = false,
}) {
  try {
    // Full-bleed wide format: 840 x 360 px
    const width = 840;
    const height = 360;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    const baseFont = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    // ─── 1. Full-Bleed Seamless Background (Discord Ash Dark) ───
    ctx.fillStyle = '#1e1f22';
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 12);
    ctx.fill();

    // Subtle edge border to merge cleanly with Discord's dark theme
    ctx.strokeStyle = '#2b2d31';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(0.5, 0.5, width - 1, height - 1, 12);
    ctx.stroke();

    // ─── 2. Big Album Artwork (180 x 180 px) ───
    const artX = 28;
    const artY = 28;
    const artSize = 180;

    const loadedImg = await fetchThumbnailImage(thumbnailUrl);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(artX, artY, artSize, artSize, 16);
    ctx.clip();

    if (loadedImg) {
      // Smart center cover-crop
      const imgAspect = loadedImg.width / loadedImg.height;
      let sx = 0;
      let sy = 0;
      let sWidth = loadedImg.width;
      let sHeight = loadedImg.height;

      if (imgAspect > 1) {
        sWidth = loadedImg.height;
        sx = (loadedImg.width - sWidth) / 2;
      } else if (imgAspect < 1) {
        sHeight = loadedImg.width;
        sy = (loadedImg.height - sHeight) / 2;
      }

      ctx.drawImage(loadedImg, sx, sy, sWidth, sHeight, artX, artY, artSize, artSize);
    } else {
      // Sleek fallback gradient
      const artGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
      artGrad.addColorStop(0, '#1e3a8a');
      artGrad.addColorStop(0.5, '#701a75');
      artGrad.addColorStop(1, '#db2777');
      ctx.fillStyle = artGrad;
      ctx.fillRect(artX, artY, artSize, artSize);

      // Subtle vinyl concentric circles
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 2;
      for (let r = 20; r < artSize / 2; r += 18) {
        ctx.beginPath();
        ctx.arc(artX + artSize / 2, artY + artSize / 2, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Artwork border (neon gradient)
    const borderGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
    borderGrad.addColorStop(0, 'rgba(56, 189, 248, 0.6)');
    borderGrad.addColorStop(1, 'rgba(236, 72, 153, 0.6)');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(artX, artY, artSize, artSize, 16);
    ctx.stroke();

    // ─── 3. Track Title & Artist ───
    const textX = artX + artSize + 28;
    const maxTextWidth = width - textX - 28;

    // Title (Bold 28px)
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold 28px ${baseFont}`;
    let displayTitle = title;
    while (ctx.measureText(displayTitle).width > maxTextWidth && displayTitle.length > 5) {
      displayTitle = displayTitle.slice(0, -4) + '…';
    }
    ctx.fillText(displayTitle, textX, artY + 34);

    // Artist (18px)
    ctx.fillStyle = '#94a3b8';
    ctx.font = `18px ${baseFont}`;
    let displayArtist = artist;
    while (ctx.measureText(displayArtist).width > maxTextWidth && displayArtist.length > 5) {
      displayArtist = displayArtist.slice(0, -4) + '…';
    }
    ctx.fillText(displayArtist, textX, artY + 66);

    // ─── 4. Waveform Audio Visualizer ───
    const waveX = textX;
    const waveY = artY + 125;
    const waveWidth = width - waveX - 28;
    const waveBars = 46;
    const barWidth = 4.5;
    const barGap = (waveWidth - waveBars * barWidth) / (waveBars - 1);

    const waveGrad = ctx.createLinearGradient(waveX, 0, waveX + waveWidth, 0);
    waveGrad.addColorStop(0, '#00e5ff');
    waveGrad.addColorStop(0.4, '#38bdf8');
    waveGrad.addColorStop(0.7, '#c084fc');
    waveGrad.addColorStop(1, '#f43f5e');

    ctx.fillStyle = waveGrad;

    for (let i = 0; i < waveBars; i++) {
      const t = i / (waveBars - 1);
      const envelope = Math.sin(t * Math.PI);
      const peak1 = Math.sin(t * Math.PI * 4);
      const peak2 = Math.cos(t * Math.PI * 8);
      const wave = Math.abs(peak1 * 0.65 + peak2 * 0.35);
      const barHeight = isPaused ? 6 : Math.max(6, envelope * (14 + wave * 56));

      const bx = waveX + i * (barWidth + barGap);
      const by = waveY - barHeight / 2;

      ctx.beginPath();
      ctx.roundRect(bx, by, barWidth, barHeight, barWidth / 2);
      ctx.fill();
    }

    // ─── 5. Dual-Timestamp Progress Bar ───
    const progY = artY + artSize + 36; // y = 244
    ctx.font = `15px ${baseFont}`;
    ctx.fillStyle = '#94a3b8';

    const curTimeStr = formatTime(currentMs);
    const totTimeStr = formatTime(totalMs);

    const curTimeWidth = ctx.measureText(curTimeStr).width;
    const totTimeWidth = ctx.measureText(totTimeStr).width;

    ctx.fillText(curTimeStr, artX, progY + 6);
    ctx.fillText(totTimeStr, width - 28 - totTimeWidth, progY + 6);

    const barStart = artX + curTimeWidth + 16;
    const barEnd = width - 28 - totTimeWidth - 16;
    const barTotalWidth = barEnd - barStart;
    const barHeight = 7;

    // Background track
    ctx.fillStyle = '#2d3036';
    ctx.beginPath();
    ctx.roundRect(barStart, progY - 3, barTotalWidth, barHeight, barHeight / 2);
    ctx.fill();

    // Progress fill with cyan-to-magenta gradient
    const progressRatio = totalMs > 0 ? Math.min(1, Math.max(0, currentMs / totalMs)) : 0;
    const fillWidth = Math.max(barHeight, barTotalWidth * progressRatio);

    const fillGrad = ctx.createLinearGradient(barStart, 0, barEnd, 0);
    fillGrad.addColorStop(0, '#00d2ff');
    fillGrad.addColorStop(0.5, '#38bdf8');
    fillGrad.addColorStop(1, '#f43f5e');

    ctx.fillStyle = fillGrad;
    ctx.beginPath();
    ctx.roundRect(barStart, progY - 3, fillWidth, barHeight, barHeight / 2);
    ctx.fill();

    // ─── 6. Bottom Information Row (NO FAKE PLAY BUTTONS) ───
    const botY = progY + 44; // y = 288

    // Requester pill badge (@User) on bottom left
    const cleanRequester = requester ? (requester.startsWith('@') ? requester : `@${requester}`) : '@User';
    ctx.font = `14px ${baseFont}`;
    const reqWidth = ctx.measureText(cleanRequester).width + 20;
    const reqHeight = 28;

    ctx.fillStyle = '#282b35';
    ctx.beginPath();
    ctx.roundRect(artX, botY - 14, reqWidth, reqHeight, 8);
    ctx.fill();

    ctx.strokeStyle = '#383c4a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(artX, botY - 14, reqWidth, reqHeight, 8);
    ctx.stroke();

    ctx.fillStyle = '#c7d2fe';
    ctx.fillText(cleanRequester, artX + 10, botY + 5);

    // Badges on bottom right
    let badgeRight = width - 28;

    // Source Badge: [● Spotify Sync] or [● YouTube Music]
    ctx.font = `bold 13px ${baseFont}`;
    const srcText = isSpotify ? 'Spotify Sync' : 'YouTube Music';
    const srcTextWidth = ctx.measureText(srcText).width;
    const srcBadgeWidth = srcTextWidth + 32;
    const srcBadgeHeight = 28;
    const srcBadgeX = badgeRight - srcBadgeWidth;
    const srcBadgeY = botY - 14;

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(srcBadgeX, srcBadgeY, srcBadgeWidth, srcBadgeHeight, 8);
    ctx.fill();

    // Green dot for Spotify or Red dot for YouTube
    ctx.fillStyle = isSpotify ? '#22c55e' : '#ef4444';
    ctx.beginPath();
    ctx.arc(srcBadgeX + 14, botY, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(srcText, srcBadgeX + 25, botY + 5);

    badgeRight = srcBadgeX - 12;

    // Quality Badge: [FLAC 320kbps]
    const qText = 'FLAC 320kbps';
    const qTextWidth = ctx.measureText(qText).width;
    const qBadgeWidth = qTextWidth + 22;
    const qBadgeHeight = 28;
    const qBadgeX = badgeRight - qBadgeWidth;
    const qBadgeY = botY - 14;

    ctx.fillStyle = 'rgba(30, 58, 138, 0.4)';
    ctx.beginPath();
    ctx.roundRect(qBadgeX, qBadgeY, qBadgeWidth, qBadgeHeight, 8);
    ctx.fill();

    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(qBadgeX, qBadgeY, qBadgeWidth, qBadgeHeight, 8);
    ctx.stroke();

    ctx.fillStyle = '#60a5fa';
    ctx.fillText(qText, qBadgeX + 11, botY + 5);

    return canvas.toBuffer('image/png');
  } catch (err) {
    console.error('[card:render:error]', err.message);
    return null;
  }
}

module.exports = { renderNowPlayingCard };
