const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');
const { updatePanel } = require('../lib/panel');

const data = new SlashCommandBuilder()
  .setName('loop')
  .setDescription('Cycle loop mode: Off → Track → Queue');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing.');

  const mode = q.cycleLoop();
  await updatePanel(q);
  reply(`🔁 Loop: **${mode}**`);
}

module.exports = { data, execute };
