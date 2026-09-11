const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');

const data = new SlashCommandBuilder()
  .setName('autoplay')
  .setDescription('Toggle autoplay to automatically recommend songs when the queue finishes');

async function execute({ member, reply }) {
  reply('ℹ️ The auto-recommendation / autoplay system is temporarily disabled.');
}

module.exports = { data, execute };
