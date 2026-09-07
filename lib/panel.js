/**
 * Now-Playing panel — Clean, minimal UI matching the reference design.
 *
 * Layout:
 *   Embed:  Wide video banner with NOW PLAYING overlay info
 *   Row 1:  Select Filters dropdown (Lyrics, Playlists, Add to Playlist, Watch Video)
 *   Row 2:  ⏸ Pause  |  ⏭ Skip  |  🟥 Stop
 *   Row 3:  🔁 Loop   |  🔀 Shuffle  |  📻 Autoplay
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

function createProgressBar(currentMs, totalMs, length = 20) {
  if (!totalMs || totalMs <= 0) return '`──────────────────────`';
  const progress = Math.min(1, Math.max(0, currentMs / totalMs));
  const filled = Math.round(progress * length);

  let bar = '';
  for (let i = 0; i < length; i++) {
    bar += i < filled ? '━' : '─';
  }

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

const LOOP_LABELS = ['OFF', '🔂 TRACK', '🔁 QUEUE'];

function buildEmbed(queue) {
  const track = queue.nowPlaying();
  if (!track) {
    return new EmbedBuilder()
      .setTitle('🎵 DevMusic')
      .setDescription(
        '```\n' +
        '   Nothing is playing right now.\n' +
        '   Use /play <song> to start listening.\n' +
        '```'
      )
      .setColor(COLORS.BLACK);
  }

  const isPaused = queue.player.state.status === 'paused';
  const currentDuration = queue.getPlaybackDuration();
  const progressBar = createProgressBar(currentDuration, track.duration);

  const embed = new EmbedBuilder()
    .setColor(COLORS.BLACK)
    .setDescription(
      `**NOW PLAYING**\n` +
      `### [${track.title}](${track.url})\n` +
      `*${track.artist ?? 'YouTube Music'}*\n\n` +
      `${progressBar}\n\n` +
      `\`LOOP: ${LOOP_LABELS[queue.loop]}  ·  VOL: ${queue.volume}%${queue.shuffle ? '  ·  SHUFFLE: ON' : ''}\`\n\n` +
      `-# *DevMusic. Powered by Dexteria Devs.*`
    )
    .setFooter({
      text: `Track ${queue.current + 1} of ${queue.tracks.length}${isPaused ? '  •  ⏸ Paused' : ''}`,
    });

  const bannerImage = getHighResThumbnail(track.thumbnail);
  if (bannerImage) {
    embed.setThumbnail(bannerImage);
  }

  return embed;
}

function buildLyricsEmbed(track, lyrics) {
  const embed = new EmbedBuilder()
    .setColor(COLORS.BLACK)
    .setAuthor({
      name: '📜 LYRICS',
    })
    .setTitle(track.title)
    .setURL(track.url)
    .setDescription(lyrics.length > 3900 ? lyrics.slice(0, 3900) + '\n\n*(Lyrics truncated…)*' : lyrics)
    .setFooter({ text: 'Powered by LRCLIB • Select "Player" from filters to return' });

  if (track.thumbnail) {
    embed.setThumbnail(track.thumbnail);
  }
  return embed;
}

function buildComponents(queue) {
  const isPaused = queue.player.state.status === 'paused';
  const track = queue.nowPlaying();

  // ─── Row 1: Select Filters Dropdown ───
  const filterMenu = new StringSelectMenuBuilder()
    .setCustomId('panel_filters')
    .setPlaceholder('Select Filters')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel(queue.panelShowLyrics ? 'Player' : 'Lyrics')
        .setDescription(queue.panelShowLyrics ? 'Switch back to the player view' : 'View lyrics for the current song')
        .setValue('filter_lyrics')
        .setEmoji('📜'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Playlists')
        .setDescription('View and play your saved playlists')
        .setValue('filter_playlists')
        .setEmoji('📁'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Add to Playlist')
        .setDescription('Save the current song to a playlist')
        .setValue('filter_add_playlist')
        .setEmoji('❤️'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Watch Video')
        .setDescription('Get a link to watch on YouTube')
        .setValue('filter_watch')
        .setEmoji('📺'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Previous Track')
        .setDescription('Go back to the previous song')
        .setValue('filter_prev')
        .setEmoji('⏮️'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Volume Up (+10%)')
        .setDescription(`Current volume: ${queue.volume}%`)
        .setValue('filter_vol_up')
        .setEmoji('🔊'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Volume Down (-10%)')
        .setDescription(`Current volume: ${queue.volume}%`)
        .setValue('filter_vol_down')
        .setEmoji('🔉'),
    );

  const filterRow = new ActionRowBuilder().addComponents(filterMenu);

  // ─── Row 2: Pause, Skip, Stop ───
  const controlRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_playpause')
      .setLabel(isPaused ? 'Resume' : 'Pause')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_skip')
      .setLabel('Skip')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_stop')
      .setLabel('Stop')
      .setStyle(ButtonStyle.Danger),
  );

  // ─── Row 3: Loop, Shuffle, Autoplay ───
  const modeRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_loop')
      .setLabel('Loop')
      .setStyle(queue.loop > 0 ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_shuffle')
      .setLabel('Shuffle')
      .setStyle(queue.shuffle ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_autoplay')
      .setLabel('Autoplay')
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
