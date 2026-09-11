const { SlashCommandBuilder } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('ping')
  .setDescription('Shows the bot\'s latency');

async function execute({ reply, interaction, message, client }) {
  const cl = client || interaction?.client || message?.client;
  const api = Math.round(cl?.ws?.ping ?? 0);
  const created = interaction?.createdTimestamp || message?.createdTimestamp || Date.now();
  const roundtrip = Math.max(0, Date.now() - created);

  await reply(`🏓 **Pong!**\n> **API Latency:** \`${api}ms\`\n> **Response Time:** \`${roundtrip}ms\``);
}

module.exports = { data, execute };
