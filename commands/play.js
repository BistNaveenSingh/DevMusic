/**
 * /play <query> — play a song from YouTube or search with a selection dropdown.
 */

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  EmbedBuilder,
} = require('discord.js');
const youtube = require('../lib/youtube');
const { getOrCreateQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('play')
  .setDescription('Play a song or search on YouTube Music')
  .addStringOption(opt =>
    opt
      .setName('query')
      .setDescription('YouTube URL, song title, or artist name')
      .setRequired(true)
  );

function msToTime(ms) {
  if (!ms || ms <= 0) return '??:??';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

async function execute({ query, member, channel, reply }) {
  const voice = member.voice?.channel;
  if (!voice) return reply('❌ Join a voice channel first!');

  // ─── Direct YouTube URL ───
  if (youtube.YOUTUBE_RE.test(query)) {
    await reply('🔍 Loading YouTube track…');
    const info = await youtube.getInfo(query);
    if (!info) return reply('❌ Could not load that YouTube URL.');

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection) {
      await queue.connect(voice, channel);
    }
    await queue.enqueue([info], channel);
    return reply(`🎶 Queued **${info.title}**`);
  }

  // ─── Plain Text Search (Dropdown Selection) ───
  await reply('🔍 Searching YouTube Music…');
  const results = await youtube.searchMany(query, 5);

  if (!results || results.length === 0) {
    return reply(`❌ No results found for **${query}**`);
  }

  // Build StringSelectMenu
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`play_search_select:${member.id}`)
    .setPlaceholder('🎵 Choose a track to play…')
    .addOptions(
      results.map((track, i) => {
        const durationStr = msToTime(track.duration);
        const label = `${i + 1}. ${track.title}`.slice(0, 100);
        const description = `${track.artist} · ${durationStr}`.slice(0, 100);
        return new StringSelectMenuOptionBuilder()
          .setLabel(label)
          .setDescription(description)
          .setValue(track.url)
          .setEmoji('▶️');
      })
    );

  const row = new ActionRowBuilder().addComponents(selectMenu);

  const embed = new EmbedBuilder()
    .setTitle(`🔎 Results for "${query}"`)
    .setDescription(
      results
        .map((t, i) => `**${i + 1}.** [${t.title}](${t.url}) — \`${msToTime(t.duration)}\` (${t.artist})`)
        .join('\n\n') + '\n\n*Select a song from the dropdown below:*'
    )
    .setColor(0xff0000)
    .setFooter({ text: `Requested by ${member.displayName || member.user.username}` });

  if (results[0]?.thumbnail) {
    embed.setThumbnail(results[0].thumbnail);
  }

  return reply({
    embeds: [embed],
    components: [row],
  });
}

module.exports = { data, execute };
