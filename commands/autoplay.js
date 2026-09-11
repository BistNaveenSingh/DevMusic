const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('autoplay')
  .setDescription('Toggle autoplay to automatically recommend songs when the queue finishes');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing right now.');

  q.autoplay = !q.autoplay;
  reply(`📻 Autoplay is now **${q.autoplay ? 'Enabled ✅ (Will auto-recommend similar songs)' : 'Disabled ❌'}**.`);
}

module.exports = { data, execute };
