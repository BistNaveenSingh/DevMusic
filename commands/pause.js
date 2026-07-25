const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('pause')
  .setDescription('Pause the current track');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing.');
  q.pause();
  reply('⏸️ Paused.');
}

module.exports = { data, execute };
