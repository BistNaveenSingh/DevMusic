/**
 * /queue [page] or m!q [track_number] — Display queue with interactive pagination or jump directly to a track.
 */

const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getQueue } = require('../lib/player');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('queue')
  .setDescription('View the current server queue or jump directly to a song')
  .addIntegerOption(opt =>
    opt.setName('jump').setDescription('Jump directly to a track number and start playing it').setMinValue(1).setRequired(false)
  )
  .addIntegerOption(opt =>
    opt.setName('page').setDescription('Page number to view').setMinValue(1).setRequired(false)
  );

function msToTime(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function buildQueuePage(q, page, guild) {
  const perPage = 8;
  const start = page * perPage;
  const tracks = q.tracks.slice(start, start + perPage);
  const totalPages = Math.max(1, Math.ceil(q.tracks.length / perPage));

  if (tracks.length === 0) {
    return {
      embed: new EmbedBuilder()
        .setColor(COLORS.DARK || 0x1E1F22)
        .setDescription(`📭 Page ${page + 1} does not exist. Total pages: ${totalPages}`),
      components: [],
    };
  }

  const nowPlaying = q.nowPlaying();
  let desc = '';
  if (page === 0 && nowPlaying) {
    const npTitle = nowPlaying.title.length > 55 ? nowPlaying.title.slice(0, 52) + '…' : nowPlaying.title;
    desc += `__Now Playing:__\n▶️ [${npTitle}](${nowPlaying.url?.startsWith('http') ? nowPlaying.url : 'https://music.youtube.com'}) \`[${msToTime(nowPlaying.duration)}]\`\n\n__Up Next:__\n`;
  }

  const lines = tracks.map((t, i) => {
    const idx = start + i;
    const isCurrent = idx === q.current;
    const title = t.title.length > 50 ? t.title.slice(0, 47) + '…' : t.title;
    const dur = msToTime(t.duration);
    const prefixStr = isCurrent ? '▶️' : `\`${idx + 1}.\``;
    return `${prefixStr} [${title}](${t.url?.startsWith('http') ? t.url : 'https://music.youtube.com'}) \`[${dur}]\``;
  });

  desc += (lines.length > 0 ? lines.join('\n') : '*No upcoming tracks.*');

  const totalDurationMs = q.tracks.reduce((acc, t) => acc + (t.duration || 0), 0);

  const embed = new EmbedBuilder()
    .setAuthor({
      name: `Queue • ${guild?.name || 'Server'}`,
      iconURL: guild?.iconURL?.() || 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(`📋 Track Queue (${q.tracks.length} Songs)`)
    .setDescription(desc)
    .setColor(COLORS.PRIMARY || 0x2B2D31)
    .setFooter({
      text: `Page ${page + 1}/${totalPages} | ${q.tracks.length} tracks | ${msToTime(totalDurationMs)} total duration • m!q <num> to jump`,
    });

  if (q.nowPlaying()?.thumbnail) {
    embed.setThumbnail(q.nowPlaying().thumbnail);
  }

  const components = [];
  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`queue_page:${Math.max(0, page - 1)}`)
          .setLabel('Prev')
          .setEmoji('◀️')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page <= 0),
        new ButtonBuilder()
          .setCustomId(`queue_page:${page + 1}`)
          .setLabel('Next')
          .setEmoji('▶️')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(page >= totalPages - 1)
      )
    );
  }

  return { embed, components };
}

async function execute({ member, reply, options, guild }) {
  const q = getQueue(member.guild.id);
  if (!q || q.tracks.length === 0) {
    return reply('📭 The queue is currently empty. Use `m!play <song>` (or `m!p <query>`) to add music!');
  }

  // Check if jump target was provided (e.g. m!q 4 or /queue jump:4)
  const jumpTarget = options?.jump ?? options?.track;
  if (typeof jumpTarget === 'number' && !isNaN(jumpTarget)) {
    if (jumpTarget < 1 || jumpTarget > q.tracks.length) {
      return reply(`❌ Song **#${jumpTarget}** does not exist. The queue has **${q.tracks.length}** songs (use \`m!q\` to view).`);
    }

    const targetIndex = jumpTarget - 1;
    if (targetIndex === q.current) {
      const currentTrack = q.nowPlaying();
      return reply(`▶️ Song **#${jumpTarget}** is already currently playing: **${currentTrack?.title || 'Unknown'}**`);
    }

    q.current = targetIndex;
    await q.play();
    const playedTrack = q.nowPlaying();
    return reply(`⏭️ Jumped to song **#${jumpTarget}**: **${playedTrack?.title || 'Unknown'}**`);
  }

  const page = (options?.page ?? 1) - 1;
  const { embed, components } = buildQueuePage(q, page, guild || member.guild);

  reply({ embeds: [embed], components });
}

module.exports = { data, execute, buildQueuePage };
