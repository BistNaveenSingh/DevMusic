const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');
const { updatePanel } = require('../lib/panel');

const data = new SlashCommandBuilder()
  .setName('shuffle')
  .setDescription('Toggle shuffle mode');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing.');

  const on = q.toggleShuffle();
  await updatePanel(q);
  reply(`🔀 Shuffle: **${on ? 'On' : 'Off'}**`);
}

module.exports = { data, execute };
