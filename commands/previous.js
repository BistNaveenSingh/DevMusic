const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('previous')
  .setDescription('Play the previous track');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q || !q.nowPlaying()) return reply('❌ Nothing is playing.');

  if (q.current <= 0) {
    q.previous();
    return reply('⏮️ Replaying the first track (no earlier track in queue).');
  }

  q.previous();
  reply(`⏮️ Playing previous track.`);
}

module.exports = { data, execute };
