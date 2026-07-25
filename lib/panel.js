/**
 * Now-Playing panel — Cinematic Wide Video Banner UI for Discord Music.
 *
 * Controls:
 *   Row 1: ⏮️ Prev  |  ⏯️ Play/Pause  |  ⏭️ Skip    |  🔀 Shuffle    |  🔁 Loop
 *   Row 2: 🔉 Vol - |  🔊 Vol +       |  📜 Lyrics  |  📁 Playlists  |  ❤️ +Playlist
 *   Row 3: 📺 Watch Video (Link)      |  ⏹️ Stop
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { fetchLyrics } = require('./lyrics');

function msToTime(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function createProgressBar(currentMs, totalMs, length = 16) {
  if (!totalMs || totalMs <= 0) return '`🔘▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬`';
  const progress = Math.min(1, Math.max(0, currentMs / totalMs));
  const progressIndex = Math.round(progress * length);

  let bar = '';
  for (let i = 0; i <= length; i++) {
    if (i === progressIndex) {
      bar += '🔘';
    } else {
      bar += '▬';
    }
  }
  return `\`${msToTime(currentMs)}\` ${bar} \`${msToTime(totalMs)}\``;
}

/** Get highest resolution available for YouTube thumbnail */
function getHighResThumbnail(thumbnailUrl, videoUrl) {
  if (!thumbnailUrl) return null;
  if (thumbnailUrl.includes('hqdefault.jpg')) {
    return thumbnailUrl.replace('hqdefault.jpg', 'maxresdefault.jpg');
  }
  return thumbnailUrl;
}

const LOOP_LABELS = ['Off', '🔂 Track', '🔁 Queue'];

function buildEmbed(queue) {
  const track = queue.nowPlaying();
  if (!track) {
    return new EmbedBuilder()
      .setTitle('🎵 DevMusic • Nothing Playing')
      .setDescription(
        'The queue is currently empty!\n\n' +
        '👉 Use `/play <song>` or `!play <song>` to search and start listening.'
      )
      .setColor(0x2b2d31);
  }

  const isPaused = queue.player.state.status === 'paused';
  const currentDuration = queue.getPlaybackDuration();
  const progressBar = createProgressBar(currentDuration, track.duration);
  const nextTrack = queue.nextTrack();

  const embed = new EmbedBuilder()
    .setColor(isPaused ? 0xfaa61a : 0x5865f2)
    .setAuthor({
      name: 'DevMusic • Cinematic Video Player',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
      url: track.url,
    })
    .setTitle(`🎶 ${track.title}`)
    .setURL(track.url)
    .setDescription(
      `👤 **Artist / Channel:** \`${track.artist ?? 'YouTube Music'}\`\n\n` +
      `${progressBar}\n\n` +
      `**Status:** ${isPaused ? '⏸️ **Paused**' : '🟢 **Playing**'}  •  ` +
      `**Volume:** \`${queue.volume}%\`  •  ` +
      `**Loop:** \`${LOOP_LABELS[queue.loop]}\`  •  ` +
      `**Shuffle:** \`${queue.shuffle ? 'ON' : 'OFF'}\`\n\n` +
      (nextTrack
        ? `⏭️ **Up Next:** [${nextTrack.title.length > 40 ? nextTrack.title.slice(0, 37) + '…' : nextTrack.title}](${nextTrack.url})`
        : '⏭️ **Up Next:** `End of Queue`')
    )
    .setFooter({
      text: `Track ${queue.current + 1} of ${queue.tracks.length} in queue • DevMusic Player`,
    });

  const bannerImage = getHighResThumbnail(track.thumbnail, track.url);
  if (bannerImage) {
    embed.setImage(bannerImage);
  }

  return embed;
}

function buildLyricsEmbed(track, lyrics) {
  const embed = new EmbedBuilder()
    .setColor(0xff7700)
    .setAuthor({
      name: '📜 DevMusic Lyrics',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(track.title)
    .setURL(track.url)
    .setDescription(lyrics.length > 3900 ? lyrics.slice(0, 3900) + '\n\n*(Lyrics truncated…)*' : lyrics)
    .setFooter({ text: 'Powered by LRCLIB • Press 📜 Lyrics to return to Video Banner' });

  if (track.thumbnail) {
    embed.setThumbnail(track.thumbnail);
  }
  return embed;
}

function buildButtons(queue) {
  const isPaused = queue.player.state.status === 'paused';
  const track = queue.nowPlaying();

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_prev')
      .setEmoji('⏮️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_playpause')
      .setEmoji(isPaused ? '▶️' : '⏸️')
      .setLabel(isPaused ? 'Resume' : 'Pause')
      .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('panel_skip')
      .setEmoji('⏭️')
      .setLabel('Skip')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_shuffle')
      .setEmoji('🔀')
      .setLabel(queue.shuffle ? 'Shuffle ON' : 'Shuffle')
      .setStyle(queue.shuffle ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_loop')
      .setEmoji('🔁')
      .setLabel(LOOP_LABELS[queue.loop])
      .setStyle(queue.loop > 0 ? ButtonStyle.Success : ButtonStyle.Secondary),
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_vol_down')
      .setEmoji('🔉')
      .setLabel('-10%')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_vol_up')
      .setEmoji('🔊')
      .setLabel('+10%')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_lyrics')
      .setEmoji('📜')
      .setLabel(queue.panelShowLyrics ? 'Player' : 'Lyrics')
      .setStyle(queue.panelShowLyrics ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_playlists')
      .setEmoji('📁')
      .setLabel('Playlists')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('panel_add_playlist')
      .setEmoji('❤️')
      .setLabel('+Playlist')
      .setStyle(ButtonStyle.Success),
  );

  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Watch Video')
      .setEmoji('📺')
      .setStyle(ButtonStyle.Link)
      .setURL(track?.url || 'https://music.youtube.com'),
    new ButtonBuilder()
      .setCustomId('panel_stop')
      .setEmoji('⏹️')
      .setLabel('Stop')
      .setStyle(ButtonStyle.Danger),
  );

  return [row1, row2, row3];
}

/** Send or re-send the panel message. */
async function sendPanel(queue) {
  if (!queue.textChannel) return;

  const embed = buildEmbed(queue);
  const components = buildButtons(queue);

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

  const components = buildButtons(queue);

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
