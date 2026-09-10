/**
 * Dynamic Music Player Card Generator using @napi-rs/canvas
 * Renders an ash-black cyberpunk music player card matching the reference design:
 *  - Album artwork with subtle rounded neon border
 *  - Bold track title and artist
 *  - Glowing multi-frequency cyan-magenta audio waveform equalizer
 *  - Full-width dual-timestamp gradient progress bar
 *  - Audio controls: 🔉 ⏮ ⏸ ⏭ 🔊
 *  - Quality & Source badges: [FLAC 320kbps] [● Spotify Sync]
 *  - Requester pill badge: @User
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
    const width = 760;
    const height = 310;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    // ─── 1. Background Card (Discord Ash Dark) ───
    ctx.fillStyle = '#1e1f22';
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, 16);
    ctx.fill();

    // Subtle dark border
    ctx.strokeStyle = '#2b2d31';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(0.75, 0.75, width - 1.5, height - 1.5, 16);
    ctx.stroke();

    // Left blue accent bar (matching reference)
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.roundRect(0, 0, 5, height, [16, 0, 0, 16]);
    ctx.fill();

    // ─── 2. Album Artwork ───
    const artX = 26;
    const artY = 24;
    const artSize = 145;

    const loadedImg = await fetchThumbnailImage(thumbnailUrl);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(artX, artY, artSize, artSize, 12);
    ctx.clip();

    if (loadedImg) {
      // Smart cover-crop
      const imgAspect = loadedImg.width / loadedImg.height;
      let sx = 0;
      let sy = 0;
      let sWidth = loadedImg.width;
      let sHeight = loadedImg.height;

      if (imgAspect > 1) {
        // Wider than square -> center crop width
        sWidth = loadedImg.height;
        sx = (loadedImg.width - sWidth) / 2;
      } else if (imgAspect < 1) {
        // Taller than square -> center crop height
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
      for (let r = 18; r < artSize / 2; r += 16) {
        ctx.beginPath();
        ctx.arc(artX + artSize / 2, artY + artSize / 2, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Artwork border (neon gradient)
    const borderGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
    borderGrad.addColorStop(0, 'rgba(56, 189, 248, 0.5)');
    borderGrad.addColorStop(1, 'rgba(236, 72, 153, 0.5)');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(artX, artY, artSize, artSize, 12);
    ctx.stroke();

    // ─── 3. Track Title & Artist ───
    const textX = artX + artSize + 22;
    const maxTextWidth = width - textX - 25;

    // Clean sans-serif system font
    const baseFontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

    // Title
    ctx.fillStyle = '#f8fafc';
    ctx.font = `bold 22px ${baseFontFamily}`;
    let displayTitle = title;
    while (ctx.measureText(displayTitle).width > maxTextWidth && displayTitle.length > 5) {
      displayTitle = displayTitle.slice(0, -4) + '…';
    }
    ctx.fillText(displayTitle, textX, artY + 28);

    // Artist / Subtitle
    ctx.fillStyle = '#94a3b8';
    ctx.font = `15px ${baseFontFamily}`;
    let displayArtist = artist;
    while (ctx.measureText(displayArtist).width > maxTextWidth && displayArtist.length > 5) {
      displayArtist = displayArtist.slice(0, -4) + '…';
    }
    ctx.fillText(displayArtist, textX, artY + 54);

    // ─── 4. Waveform Audio Visualizer ───
    const waveX = textX;
    const waveY = artY + 98;
    const waveWidth = width - waveX - 25;
    const waveBars = 48;
    const barWidth = 3.5;
    const barGap = (waveWidth - waveBars * barWidth) / (waveBars - 1);

    const waveGrad = ctx.createLinearGradient(waveX, 0, waveX + waveWidth, 0);
    waveGrad.addColorStop(0, '#00e5ff');
    waveGrad.addColorStop(0.45, '#38bdf8');
    waveGrad.addColorStop(0.7, '#c084fc');
    waveGrad.addColorStop(1, '#f43f5e');

    ctx.fillStyle = waveGrad;

    // Realistic multi-harmonic soundwave spectrum with 3 resonant peaks
    for (let i = 0; i < waveBars; i++) {
      const t = i / (waveBars - 1);
      const envelope = Math.sin(t * Math.PI);
      const peak1 = Math.sin(t * Math.PI * 4);
      const peak2 = Math.cos(t * Math.PI * 8);
      const wave = Math.abs(peak1 * 0.6 + peak2 * 0.4);
      const barHeight = isPaused ? 4 : Math.max(4, envelope * (10 + wave * 46));

      const bx = waveX + i * (barWidth + barGap);
      const by = waveY - barHeight / 2;

      ctx.beginPath();
      ctx.roundRect(bx, by, barWidth, barHeight, barWidth / 2);
      ctx.fill();
    }

    // ─── 5. Progress Bar ───
    const progY = artY + artSize + 24; // y = 193
    ctx.font = `13px ${baseFontFamily}`;
    ctx.fillStyle = '#94a3b8';

    const curTimeStr = formatTime(currentMs);
    const totTimeStr = formatTime(totalMs);

    const curTimeWidth = ctx.measureText(curTimeStr).width;
    const totTimeWidth = ctx.measureText(totTimeStr).width;

    ctx.fillText(curTimeStr, artX, progY + 5);
    ctx.fillText(totTimeStr, width - 25 - totTimeWidth, progY + 5);

    const barStart = artX + curTimeWidth + 14;
    const barEnd = width - 25 - totTimeWidth - 14;
    const barTotalWidth = barEnd - barStart;
    const barHeight = 5;

    // Background track
    ctx.fillStyle = '#2d3036';
    ctx.beginPath();
    ctx.roundRect(barStart, progY - 2, barTotalWidth, barHeight, barHeight / 2);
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
    ctx.roundRect(barStart, progY - 2, fillWidth, barHeight, barHeight / 2);
    ctx.fill();

    // ─── 6. Controls & Badges Row ───
    const botY = progY + 32;

    // Drawn controls on the left: 🔉  ⏮  ⏸/▶  ⏭  🔊
    const drawControlIcon = (type, cx, cy) => {
      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (type === 'voldown') {
        ctx.beginPath();
        ctx.moveTo(cx - 6, cy - 3);
        ctx.lineTo(cx - 3, cy - 3);
        ctx.lineTo(cx + 1, cy - 7);
        ctx.lineTo(cx + 1, cy + 7);
        ctx.lineTo(cx - 3, cy + 3);
        ctx.lineTo(cx - 6, cy + 3);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx + 1, cy, 5, -Math.PI / 4, Math.PI / 4);
        ctx.stroke();
      } else if (type === 'volup') {
        ctx.beginPath();
        ctx.moveTo(cx - 7, cy - 3);
        ctx.lineTo(cx - 4, cy - 3);
        ctx.lineTo(cx, cy - 7);
        ctx.lineTo(cx, cy + 7);
        ctx.lineTo(cx - 4, cy + 3);
        ctx.lineTo(cx - 7, cy + 3);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, cy, 5, -Math.PI / 3, Math.PI / 3);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, 9, -Math.PI / 3, Math.PI / 3);
        ctx.stroke();
      } else if (type === 'prev') {
        ctx.fillRect(cx - 7, cy - 7, 2.5, 14);
        ctx.beginPath();
        ctx.moveTo(cx + 5, cy - 7);
        ctx.lineTo(cx - 3, cy);
        ctx.lineTo(cx + 5, cy + 7);
        ctx.closePath();
        ctx.fill();
      } else if (type === 'next') {
        ctx.fillRect(cx + 4.5, cy - 7, 2.5, 14);
        ctx.beginPath();
        ctx.moveTo(cx - 5, cy - 7);
        ctx.lineTo(cx + 3, cy);
        ctx.lineTo(cx - 5, cy + 7);
        ctx.closePath();
        ctx.fill();
      } else if (type === 'pause') {
        ctx.fillRect(cx - 4.5, cy - 8, 3.5, 16);
        ctx.fillRect(cx + 1.5, cy - 8, 3.5, 16);
      } else if (type === 'play') {
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 8);
        ctx.lineTo(cx + 6, cy);
        ctx.lineTo(cx - 4, cy + 8);
        ctx.closePath();
        ctx.fill();
      }
    };

    const ctrlStartX = artX + 8;
    const ctrlSpacing = 32;

    drawControlIcon('voldown', ctrlStartX, botY);
    drawControlIcon('prev', ctrlStartX + ctrlSpacing, botY);
    drawControlIcon(isPaused ? 'play' : 'pause', ctrlStartX + ctrlSpacing * 2 + 2, botY);
    drawControlIcon('next', ctrlStartX + ctrlSpacing * 3 + 4, botY);
    drawControlIcon('volup', ctrlStartX + ctrlSpacing * 4 + 6, botY);

    // Badges on the right
    let badgeRight = width - 25;

    // Source Badge: [● Spotify Sync] or [● YouTube Music]
    ctx.font = `bold 12px ${baseFontFamily}`;
    const srcText = isSpotify ? 'Spotify Sync' : 'YouTube Music';
    const srcTextWidth = ctx.measureText(srcText).width;
    const srcBadgeWidth = srcTextWidth + 28;
    const srcBadgeHeight = 24;
    const srcBadgeX = badgeRight - srcBadgeWidth;
    const srcBadgeY = botY - 12;

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.roundRect(srcBadgeX, srcBadgeY, srcBadgeWidth, srcBadgeHeight, 6);
    ctx.fill();

    // Green dot for Spotify or Red dot for YouTube
    ctx.fillStyle = isSpotify ? '#22c55e' : '#ef4444';
    ctx.beginPath();
    ctx.arc(srcBadgeX + 12, botY, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(srcText, srcBadgeX + 22, botY + 4);

    badgeRight = srcBadgeX - 10;

    // Quality Badge: [FLAC 320kbps]
    const qText = 'FLAC 320kbps';
    const qTextWidth = ctx.measureText(qText).width;
    const qBadgeWidth = qTextWidth + 18;
    const qBadgeHeight = 24;
    const qBadgeX = badgeRight - qBadgeWidth;
    const qBadgeY = botY - 12;

    ctx.fillStyle = 'rgba(30, 58, 138, 0.4)';
    ctx.beginPath();
    ctx.roundRect(qBadgeX, qBadgeY, qBadgeWidth, qBadgeHeight, 6);
    ctx.fill();

    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(qBadgeX, qBadgeY, qBadgeWidth, qBadgeHeight, 6);
    ctx.stroke();

    ctx.fillStyle = '#60a5fa';
    ctx.fillText(qText, qBadgeX + 9, botY + 4);

    // Requester pill badge (@User) below controls on the left
    const reqY = botY + 24;
    ctx.font = `12px ${baseFontFamily}`;
    const cleanRequester = requester ? (requester.startsWith('@') ? requester : `@${requester}`) : '@User';
    const reqWidth = ctx.measureText(cleanRequester).width + 16;
    const reqHeight = 20;

    ctx.fillStyle = '#2a2e3d';
    ctx.beginPath();
    ctx.roundRect(artX, reqY - 12, reqWidth, reqHeight, 5);
    ctx.fill();

    ctx.fillStyle = '#c7d2fe';
    ctx.fillText(cleanRequester, artX + 8, reqY + 2);

    return canvas.toBuffer('image/png');
  } catch (err) {
    console.error('[card:render:error]', err.message);
    return null;
  }
}

module.exports = { renderNowPlayingCard };
