/**
 * Now-Playing Master Dashboard — Matching Cyber-Noir Player UI.
 *
 * Features:
 *   - Dynamic Canvas Card generation (@napi-rs/canvas) with:
 *       • Album artwork with neon rounded border
 *       • Bold title and artist
 *       • Glowing multi-harmonic cyan-magenta audio waveform equalizer
 *       • Dual-timestamp progress bar with vibrant gradient fill
 *       • Embedded audio control indicators and badges (FLAC 320kbps, Spotify Sync / YouTube Music)
 *       • Requester pill badge (@User)
 *   - Clean Discord interaction controls row:
 *       • 🔉 Vol -  |  ⏮️ Prev  |  ⏸️/▶️ Pause/Resume  |  ⏭️ Next  |  🔊 Vol +
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
} = require('discord.js');
const { fetchLyrics } = require('./lyrics');
const { COLORS } = require('./theme');
const { renderNowPlayingCard, getThemeButtonStyle } = require('./card');

function buildIdleEmbed() {
  return new EmbedBuilder()
    .setTitle('🎵 DevMusic')
    .setDescription(
      '```ansi\n' +
      '\u001b[1;30m┌────────────────────────────────────────┐\u001b[0m\n' +
      '\u001b[1;36m│       Nothing is playing right now     │\u001b[0m\n' +
      '\u001b[1;30m│    Use m!play <song> or m!p <query>    │\u001b[0m\n' +
      '\u001b[1;30m└────────────────────────────────────────┘\u001b[0m\n' +
      '```'
    )
    .setColor(COLORS.DARK);
}

function buildFallbackEmbed(queue) {
  const track = queue.nowPlaying();
  if (!track) return buildIdleEmbed();

  const isPaused = queue.player.state.status === 'paused';
  const embed = new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setTitle(track.title)
    .setURL(track.url?.startsWith('http') ? track.url : 'https://music.youtube.com')
    .setDescription(
      `👤 \`${track.artist || 'YouTube Music'}\`\n\n` +
      `\`🔊 Volume: ${queue.volume}%\` • \`🔁 Loop: ${queue.loop > 0 ? 'ON' : 'OFF'}\` • \`📑 Queue: ${queue.tracks.length}\`\n\n` +
      `-# Discord Ash Theme • Prefix: m! • Use m!help for commands`
    );

  if (track.thumbnail) embed.setThumbnail(track.thumbnail);
  return embed;
}

function buildLyricsEmbed(track, lyrics) {
  const embed = new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setAuthor({
      name: '📜 SYNCHRONIZED LYRICS',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(`🎤 ${track.title}`)
    .setURL(track.url?.startsWith('http') ? track.url : 'https://music.youtube.com')
    .setDescription(lyrics.length > 3900 ? lyrics.slice(0, 3900) + '\n\n*(Lyrics truncated…)*' : lyrics)
    .setFooter({ text: 'Powered by LRCLIB' });

  if (track.thumbnail) {
    embed.setThumbnail(track.thumbnail);
  }
  return embed;
}

/**
 * Music Toggle Controls: Previous | Pause / ▶ Resume | Next | Stop
 * Dynamically changes button colors to mirror the album artwork theme!
 * - Red / Pink / Crimson album → Danger Red buttons
 * - Blue / Indigo / Cyan album → Primary Blurple buttons
 * - Green / Emerald album → Success Green buttons
 * - Dark / Monochrome album → Secondary Ash Gray buttons
 */
function buildComponents(queue) {
  const isPaused = queue.player.state.status === 'paused';
  const track = queue.nowPlaying();
  const theme = track?._themeColor;

  // Dynamically adapt button style based on extracted album theme color
  let themeStyle = ButtonStyle.Primary;
  if (theme) {
    themeStyle = getThemeButtonStyle(theme.r, theme.g, theme.b);
  }

  // Next & Previous match the album theme
  const navStyle = themeStyle;

  // Play / Resume button:
  // When paused: Success Green (▶ Resume)
  // When playing: Theme color (Pause)
  const playStyle = isPaused ? ButtonStyle.Success : (themeStyle === ButtonStyle.Secondary ? ButtonStyle.Primary : themeStyle);

  // Stop button:
  // When theme is Blue (Primary), match in Blue (ButtonStyle.Primary) so all buttons are blue shades!
  // Otherwise, use sleek Secondary Ash Gray so it never clashes with the album theme
  const stopStyle = themeStyle === ButtonStyle.Primary ? ButtonStyle.Primary : ButtonStyle.Secondary;

  const controlRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_prev')
      .setLabel('Previous')
      .setStyle(navStyle),
    new ButtonBuilder()
      .setCustomId('panel_playpause')
      .setLabel(isPaused ? '▶ Resume' : 'Pause')
      .setStyle(playStyle),
    new ButtonBuilder()
      .setCustomId('panel_skip')
      .setLabel('Next')
      .setStyle(navStyle),
    new ButtonBuilder()
      .setCustomId('panel_stop')
      .setLabel('Stop')
      .setStyle(stopStyle),
  );

  return [controlRow];
}

/** Helper to generate the card buffer and attachment */
async function createCardPayload(queue) {
  const track = queue.nowPlaying();
  if (!track) return null;

  const upcoming = queue.tracks.slice(queue.current + 1, queue.current + 4);
  const buffer = await renderNowPlayingCard({
    title: track.title,
    artist: track.artist || 'YouTube Music',
    currentMs: queue.getPlaybackDuration(),
    totalMs: track.duration,
    isPaused: queue.player.state.status === 'paused',
    volume: queue.volume,
    requester: track.requestedBy || 'User',
    playlistName: track.playlistName || null,
    thumbnailUrl: track.thumbnail,
    isSpotify: track.url?.includes('spotify') || Boolean(track._spotifyQuery),
    upNextTracks: upcoming,
    totalQueueCount: queue.tracks.length,
  });

  if (!buffer) return null;

  // Cache extracted theme color on track object for dynamic button styling
  if (buffer.themeColor) {
    track._themeColor = buffer.themeColor;
  }

  const fileName = `now-playing-${Date.now()}.png`;
  const attachment = new AttachmentBuilder(buffer, { name: fileName });

  return { attachment };
}

/** Send or re-send the panel message. */
async function sendPanel(queue) {
  if (!queue.textChannel) return;

  const track = queue.nowPlaying();
  if (!track) {
    try {
      if (queue.panelMessage) {
        try { await queue.panelMessage.delete(); } catch {}
      }
      queue.panelMessage = await queue.textChannel.send({ embeds: [buildIdleEmbed()] });
    } catch {}
    return;
  }

  const payload = await createCardPayload(queue);
  const components = buildComponents(queue);

  try {
    if (queue.panelMessage) {
      try { await queue.panelMessage.delete(); } catch {}
    }

    if (payload) {
      // Direct file attachment touches chat borders with native rounded corners (no embed box)
      queue.panelMessage = await queue.textChannel.send({
        files: [payload.attachment],
        components,
      });
    } else {
      queue.panelMessage = await queue.textChannel.send({
        embeds: [buildFallbackEmbed(queue)],
        components,
      });
    }
  } catch (err) {
    console.error('[panel:send]', err.message);
  }
}

/** Update the existing panel in-place, or send a new one if missing. */
async function updatePanel(queue) {
  if (!queue.textChannel) return;

  const track = queue.nowPlaying();
  if (!track) {
    return sendPanel(queue);
  }

  if (queue.panelShowLyrics && queue.cachedLyrics) {
    const embed = buildLyricsEmbed(track, queue.cachedLyrics);
    const components = buildComponents(queue);
    try {
      if (queue.panelMessage) {
        await queue.panelMessage.edit({ embeds: [embed], components, files: [] });
      } else {
        await sendPanel(queue);
      }
    } catch {
      await sendPanel(queue);
    }
    return;
  }

  const payload = await createCardPayload(queue);
  const components = buildComponents(queue);

  try {
    if (queue.panelMessage && payload) {
      await queue.panelMessage.edit({
        files: [payload.attachment],
        attachments: [],
        components,
      });
    } else {
      await sendPanel(queue);
    }
  } catch {
    await sendPanel(queue);
  }
}

/** Toggle between song info and lyrics on the panel. */
async function toggleLyrics(queue) {
  const track = queue.nowPlaying();
  if (!track) return;

  if (queue.panelShowLyrics) {
    queue.panelShowLyrics = false;
    queue.cachedLyrics = null;
    return updatePanel(queue);
  }

  const lyrics = await fetchLyrics(track.title, track.artist ?? '');
  if (!lyrics) {
    if (queue.textChannel) {
      try {
        const msg = await queue.textChannel.send('⚠️ No lyrics found for this track.');
        setTimeout(() => msg.delete().catch(() => {}), 4000);
      } catch {}
    }
    return;
  }

  queue.panelShowLyrics = true;
  queue.cachedLyrics = lyrics;
  await updatePanel(queue);
}

module.exports = { sendPanel, updatePanel, toggleLyrics };
