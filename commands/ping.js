const { SlashCommandBuilder } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('ping')
  .setDescription('Shows the bot\'s latency');

async function execute({ reply, interaction }) {
  const api = Math.round(interaction.client.ws.ping);
  const roundtrip = Date.now() - interaction.createdTimestamp;

  await reply(`🏓 **Pong!**\n> **API Latency:** \`${api}ms\`\n> **Response Time:** \`${roundtrip}ms\``);
}

module.exports = { data, execute };
