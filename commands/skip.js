const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');
const { updatePanel } = require('../lib/panel');

const data = new SlashCommandBuilder()
  .setName('skip')
  .setDescription('Skip to the next track');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing.');
  q.skip();
  reply('⏭️ Skipped.');
}

module.exports = { data, execute };
