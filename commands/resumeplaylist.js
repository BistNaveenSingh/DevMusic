const { SlashCommandBuilder } = require('discord.js');
const { getOrCreateQueue } = require('../lib/player');
const db = require('../lib/db');

const data = new SlashCommandBuilder()
  .setName('resumeplaylist')
  .setDescription('Resume your playlist from where you left off');

async function execute({ member, channel, reply }) {
  const guildId = member.guild.id;
  
  // Try to load saved queue state
  const state = await db.loadQueueState(guildId);
  if (!state || !state.tracks || state.tracks.length === 0) {
    return reply('❌ No saved playlist state to resume.');
  }

  const voice = member.voice?.channel;
  if (!voice) {
    return reply('❌ You must join a voice channel first to resume the playlist!');
  }

  const q = getOrCreateQueue(guildId);
  
  // Connect to the voice channel
  if (!q.connection) {
    await q.connect(voice, channel);
  } else if (q.voiceChannel?.id !== voice.id) {
    return reply('❌ I am already playing in another voice channel.');
  }

  // Restore state
  q.tracks = state.tracks;
  q.current = state.currentIndex || 0;
  q.loop = state.loop || 0;
  q.shuffle = state.shuffle || false;
  q.setVolume(state.volume || 100);

  // Send reply first
  await reply(`▶️ Resuming playlist from track **${q.current + 1}** out of **${q.tracks.length}**...`);
  
  // Start playing
  await q.play();
}

module.exports = { data, execute };
