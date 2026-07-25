const { SlashCommandBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');
const { updatePanel } = require('../lib/panel');

const data = new SlashCommandBuilder()
  .setName('volume')
  .setDescription('Set playback volume (0-200)')
  .addIntegerOption(opt =>
    opt.setName('level').setDescription('Volume level 0-200').setRequired(true)
      .setMinValue(0).setMaxValue(200),
  );

async function execute({ member, reply, options }) {
  const q = getQueue(member.guild.id);
  if (!q) return reply('❌ Nothing is playing.');

  const level = options.level;
  q.setVolume(level);
  await updatePanel(q);
  reply(`🔊 Volume set to **${level}%**`);
}

module.exports = { data, execute };
