/**
 * /queue [page] — Display queue with sleek aesthetic layout and track links.
 */

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('queue')
  .setDescription('View the current server queue')
  .addIntegerOption(opt =>
    opt.setName('page').setDescription('Page number').setMinValue(1).setRequired(false)
  );

function msToTime(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

async function execute({ member, reply, options }) {
  const q = getQueue(member.guild.id);
  if (!q || q.tracks.length === 0) {
    return reply('📭 The queue is currently empty. Use `/play` to add songs!');
  }

  const page = (options?.page ?? 1) - 1;
  const perPage = 8;
  const start = page * perPage;
  const tracks = q.tracks.slice(start, start + perPage);

  if (tracks.length === 0) {
    return reply(`📭 Page ${page + 1} does not exist.`);
  }

  const totalPages = Math.ceil(q.tracks.length / perPage);

  const lines = tracks.map((t, i) => {
    const idx = start + i;
    const isCurrent = idx === q.current;
    const badge = isCurrent ? '▶️ **[NOW PLAYING]**' : `\`${idx + 1}.\``;
    return `${badge} [${t.title}](${t.url})\n   👤 \`${t.artist}\` • ⏱️ \`${msToTime(t.duration)}\``;
  });

  const totalDurationMs = q.tracks.reduce((acc, t) => acc + (t.duration || 0), 0);

  const embed = new EmbedBuilder()
    .setAuthor({
      name: `DevMusic Queue • ${member.guild.name}`,
      iconURL: member.guild.iconURL() || 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(`📋 Track Queue (${q.tracks.length} Songs)`)
    .setDescription(lines.join('\n\n'))
    .setColor(COLORS.BLACK)
    .setFooter({
      text: `Page ${page + 1}/${totalPages} • Total Duration: ${msToTime(totalDurationMs)} • Vol: ${q.volume}%`,
    });

  if (q.nowPlaying()?.thumbnail) {
    embed.setThumbnail(q.nowPlaying().thumbnail);
  }

  reply({ embeds: [embed] });
}

module.exports = { data, execute };
