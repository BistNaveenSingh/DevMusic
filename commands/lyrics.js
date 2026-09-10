const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../lib/player');
const { fetchLyrics } = require('../lib/lyrics');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('lyrics')
  .setDescription('Fetch lyrics for the current track')
  .addStringOption(opt =>
    opt.setName('song').setDescription('Search lyrics for a specific song (optional)').setRequired(false)
  );

async function execute({ member, reply, options }) {
  const q = getQueue(member.guild.id);
  const currentTrack = q?.nowPlaying();

  const searchTitle = options?.song || currentTrack?.title;
  const searchArtist = options?.song ? '' : currentTrack?.artist ?? '';

  if (!searchTitle) {
    return reply('❌ Specify a song title or start playing a track first.');
  }

  await reply(`📜 Fetching lyrics for **${searchTitle}**…`);

  const lyrics = await fetchLyrics(searchTitle, searchArtist);
  if (!lyrics) {
    return reply(`❌ No lyrics found for **${searchTitle}**.`);
  }

  const embed = new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setAuthor({
      name: 'DevMusic • Synchronized Lyrics',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(`📜 ${searchTitle}`)
    .setDescription(lyrics.length > 3900 ? lyrics.slice(0, 3900) + '\n\n*(Lyrics truncated…)*' : lyrics)
    .setFooter({ text: 'DevMusic Player • Lyrics Engine (Powered by LRCLIB)' });

  if (currentTrack?.thumbnail && !options?.song) {
    embed.setThumbnail(currentTrack.thumbnail);
  }

  reply({ embeds: [embed] });
}

module.exports = { data, execute };
