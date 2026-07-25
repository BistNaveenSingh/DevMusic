const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('stop')
  .setDescription('Stop playback and clear the queue');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing.');
  q.stop();
  reply('⏹️ Stopped and cleared the queue.');
}

module.exports = { data, execute };
