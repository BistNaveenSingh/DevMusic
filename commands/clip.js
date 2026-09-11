/**
 * /clip — View the video banner / high-res artwork and direct link for the current song.
 */

const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getQueue } = require('../lib/player');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('clip')
  .setDescription('View the HD video banner and link for the current track');

async function execute({ member, reply }) {
  const q = getQueue(member.guild.id);
  const track = q?.nowPlaying();
  if (!track) return reply('❌ Nothing is playing right now.');

  const embed = new EmbedBuilder()
    .setAuthor({
      name: 'DevMusic • Video Banner',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(`🎬 ${track.title}`)
    .setURL(track.url)
    .setDescription(`👤 **Artist / Channel:** \`${track.artist}\`\n\nClick the button below to watch the full music video on YouTube.`)
    .setColor(COLORS.PRIMARY || 0x2B2D31)
    .setFooter({ text: 'DevMusic Video Deck' });

  if (track.thumbnail) {
    embed.setImage(track.thumbnail.includes('hqdefault.jpg') ? track.thumbnail.replace('hqdefault.jpg', 'maxresdefault.jpg') : track.thumbnail);
  }

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Watch on YouTube')
      .setEmoji('📺')
      .setStyle(ButtonStyle.Link)
      .setURL(track.url)
  );

  reply({ embeds: [embed], components: [row] });
}

module.exports = { data, execute };
