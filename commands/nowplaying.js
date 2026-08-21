const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');
const { sendPanel } = require('../lib/panel');

const data = new SlashCommandBuilder()
  .setName('nowplaying')
  .setDescription('Show the current track panel');

async function execute({ member, channel, reply }) {
  const q = getQueue(member.guild.id);
  if (!q || !q.nowPlaying()) return reply('❌ Nothing is playing.');

  // Re-send the panel in the current channel
  q.textChannel = channel;
  await sendPanel(q);
  await reply('🎶 Displaying current track panel.');
}

module.exports = { data, execute };
