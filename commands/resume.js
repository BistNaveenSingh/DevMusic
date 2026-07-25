const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('resume')
  .setDescription('Resume playback');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing.');
  q.resume();
  reply('▶️ Resumed.');
}

module.exports = { data, execute };
