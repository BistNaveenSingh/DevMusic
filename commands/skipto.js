/**
 * /skipto <track> — Jump directly to a track number in the queue.
 */

const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('skipto')
  .setDescription('Jump directly to a specific song number in the queue')
  .addIntegerOption(opt =>
    opt
      .setName('track')
      .setDescription('Song number in queue to play')
      .setMinValue(1)
      .setRequired(true)
  );

async function execute({ member, reply, options }) {
  const q = getQueue(member.guild.id);
  if (!q || q.tracks.length === 0) {
    return reply('📭 The queue is currently empty.');
  }

  const target = options?.track ?? options?.jump;
  if (!target || target < 1 || target > q.tracks.length) {
    return reply(`❌ Song **#${target}** does not exist. The queue has **${q.tracks.length}** songs (use \`m!q\` to view).`);
  }

  const targetIndex = target - 1;
  if (targetIndex === q.current) {
    const currentTrack = q.nowPlaying();
    return reply(`▶️ Song **#${target}** is already currently playing: **${currentTrack?.title || 'Unknown'}**`);
  }

  q.current = targetIndex;
  await q.play();
  const playedTrack = q.nowPlaying();
  return reply(`⏭️ Jumped to song **#${target}**: **${playedTrack?.title || 'Unknown'}**`);
}

module.exports = { data, execute };
