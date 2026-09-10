/**
 * Now-Playing Master Dashboard — Clean, Cyber-Noir UI Design.
 *
 * Features:
 *   - High-contrast visual progress bar with elapsed and total duration
 *   - Live state matrix (Loop, Shuffle, Volume, Queue Size)
 *   - Dynamic embed accent color (Primary Blurple while playing, Amber Gold while paused)
 *   - High-resolution track artwork thumbnail
 *   - Row 1: Smart Filter / View Switcher Dropdown (Lyrics, Queue Peek, Playlists, Add, Watch, Refresh)
 *   - Row 2: Ergonomic Transport Controls (⏮️ Prev, ⏯️ Pause/Resume, ⏭️ Skip, ⏹️ Stop)
 *   - Row 3: Utility & Volume Quick Bar (🔁 Loop, 🔀 Shuffle, 🔉 Vol -, 🔊 Vol +, 📻 Autoplay)
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const { fetchLyrics } = require('./lyrics');
const { COLORS } = require('./theme');

function msToTime(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

/** High-contrast audio progress bar with slider indicator */
function createProgressBar(currentMs, totalMs, length = 14) {
  if (!totalMs || totalMs <= 0) return '`00:00`  `──────────────`  `LIVE`';
  const progress = Math.min(1, Math.max(0, currentMs / totalMs));
  const filled = Math.min(length, Math.max(0, Math.round(progress * length)));
  const unfilled = Math.max(0, length - filled);

  const bar = '━'.repeat(filled) + '🔘' + '─'.repeat(unfilled);
  return `\`${msToTime(currentMs)}\`  ${bar}  \`${msToTime(totalMs)}\``;
}

/** Get highest resolution available for YouTube thumbnail */
function getHighResThumbnail(thumbnailUrl) {
  if (!thumbnailUrl) return null;
  if (thumbnailUrl.includes('hqdefault.jpg')) {
    return thumbnailUrl.replace('hqdefault.jpg', 'maxresdefault.jpg');
  }
  return thumbnailUrl;
}

const LOOP_BADGES = ['OFF', '🔂 TRACK', '🔁 QUEUE'];

function buildEmbed(queue) {
  const track = queue.nowPlaying();
  if (!track) {
    return new EmbedBuilder()
      .setTitle('🎵 DevMusic Studio')
      .setDescription(
        '```ansi\n' +
        '\u001b[1;30m┌────────────────────────────────────────┐\u001b[0m\n' +
        '\u001b[1;36m│       Nothing is playing right now     │\u001b[0m\n' +
        '\u001b[1;30m│    Use /play <song> to start listening │\u001b[0m\n' +
        '\u001b[1;30m└────────────────────────────────────────┘\u001b[0m\n' +
        '```'
      )
      .setColor(COLORS.DARK);
  }

  const isPaused = queue.player.state.status === 'paused';
  const currentDuration = queue.getPlaybackDuration();
  const progressBar = createProgressBar(currentDuration, track.duration);
  const upNext = queue.tracks[queue.current + 1];

  // Truncate title for clean aesthetics
  const displayTitle = track.title.length > 70 ? track.title.slice(0, 67) + '…' : track.title;
  const displayArtist = track.artist ? (track.artist.length > 50 ? track.artist.slice(0, 47) + '…' : track.artist) : 'YouTube Music';

  const embed = new EmbedBuilder()
    .setColor(isPaused ? COLORS.WARNING : COLORS.PRIMARY)
    .setAuthor({
      name: isPaused ? '⏸️  PLAYBACK PAUSED' : '▶️  NOW PLAYING',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(displayTitle)
    .setURL(track.url?.startsWith('http') ? track.url : 'https://music.youtube.com')
    .setDescription(
      `> 👤 **Artist:** \`${displayArtist}\`\n\n` +
      `${progressBar}\n\n` +
      `\`🔁 Loop: ${LOOP_BADGES[queue.loop]}\` · \`🔀 Shuffle: ${queue.shuffle ? 'ON' : 'OFF'}\` · \`🔊 Vol: ${queue.volume}%\` · \`📑 In Queue: ${queue.tracks.length}\`\n` +
      (upNext ? `\n⏭️ **Up Next:** [${upNext.title.length > 45 ? upNext.title.slice(0, 42) + '…' : upNext.title}](${upNext.url?.startsWith('http') ? upNext.url : 'https://music.youtube.com'})` : '') +
      `\n\n-# DevMusic Studio • High Fidelity Audio Engine`
    )
    .setFooter({
      text: `Track ${queue.current + 1} of ${queue.tracks.length}  •  Use buttons below for instant control`,
    });

  const bannerImage = getHighResThumbnail(track.thumbnail);
  if (bannerImage) {
    embed.setThumbnail(bannerImage);
  }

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
    .setFooter({ text: 'Powered by LRCLIB • Select "Switch to Player" from the menu to return' });

  if (track.thumbnail) {
    embed.setThumbnail(track.thumbnail);
  }
  return embed;
}

function buildComponents(queue) {
  const isPaused = queue.player.state.status === 'paused';
  const track = queue.nowPlaying();

  // ─── Row 1: Smart Action & Filter Dropdown ───
  const filterMenu = new StringSelectMenuBuilder()
    .setCustomId('panel_filters')
    .setPlaceholder('⚡ Quick Actions & Tools…')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel(queue.panelShowLyrics ? 'Switch to Player' : 'View Lyrics')
        .setDescription(queue.panelShowLyrics ? 'Return to player and progress dashboard' : 'Read synchronized lyrics for this song')
        .setValue('filter_lyrics')
        .setEmoji(queue.panelShowLyrics ? '🎵' : '📜'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Peek Upcoming Queue')
        .setDescription('View the next 5 songs without typing /queue')
        .setValue('filter_queue_peek')
        .setEmoji('📑'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Cloud Playlists')
        .setDescription('Open and instant-play your saved playlists')
        .setValue('filter_playlists')
        .setEmoji('📁'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Save to Playlist')
        .setDescription('Add this song to your saved cloud playlists')
        .setValue('filter_add_playlist')
        .setEmoji('❤️'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Watch Official Video')
        .setDescription('Get direct link to watch in high definition')
        .setValue('filter_watch')
        .setEmoji('📺'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Refresh Dashboard')
        .setDescription('Re-render panel to current playback position')
        .setValue('filter_refresh')
        .setEmoji('🔄'),
    );

  const filterRow = new ActionRowBuilder().addComponents(filterMenu);

  // ─── Row 2: Primary Transport Controls ───
  const controlRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_prev')
      .setLabel('Prev')
      .setEmoji('⏮️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_playpause')
      .setLabel(isPaused ? 'Resume' : 'Pause')
      .setEmoji(isPaused ? '▶️' : '⏸️')
      .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('panel_skip')
      .setLabel('Skip')
      .setEmoji('⏭️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_stop')
      .setLabel('Stop')
      .setEmoji('⏹️')
      .setStyle(ButtonStyle.Danger),
  );

  // ─── Row 3: Quick Utilities & Volume Bar ───
  const modeRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_loop')
      .setLabel('Loop')
      .setEmoji('🔁')
      .setStyle(queue.loop > 0 ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_shuffle')
      .setLabel('Shuffle')
      .setEmoji('🔀')
      .setStyle(queue.shuffle ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_vol_down')
      .setLabel('Vol -10%')
      .setEmoji('🔉')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_vol_up')
      .setLabel('Vol +10%')
      .setEmoji('🔊')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_autoplay')
      .setLabel('Autoplay')
      .setEmoji('📻')
      .setStyle(queue.autoplay ? ButtonStyle.Success : ButtonStyle.Secondary),
  );

  return [filterRow, controlRow, modeRow];
}

/** Send or re-send the panel message. */
async function sendPanel(queue) {
  if (!queue.textChannel) return;

  const embed = buildEmbed(queue);
  const components = buildComponents(queue);

  try {
    if (queue.panelMessage) {
      try { await queue.panelMessage.delete(); } catch {}
    }

    queue.panelMessage = await queue.textChannel.send({
      embeds: [embed],
      components,
    });
  } catch (err) {
    console.error('[panel:send]', err.message);
  }
}

/** Update the existing panel in-place, or send a new one if missing. */
async function updatePanel(queue) {
  if (!queue.textChannel) return;

  const embed = queue.panelShowLyrics && queue.cachedLyrics
    ? buildLyricsEmbed(queue.nowPlaying(), queue.cachedLyrics)
    : buildEmbed(queue);

  const components = buildComponents(queue);

  try {
    if (queue.panelMessage) {
      await queue.panelMessage.edit({ embeds: [embed], components });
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
