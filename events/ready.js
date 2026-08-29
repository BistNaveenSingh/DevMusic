/** Event: clientReady — fires once when the bot connects to Discord. */

const { ActivityType, Events } = require('discord.js');
const db = require('../lib/db');
const { getOrCreateQueue } = require('../lib/player');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`✅ Logged in as ${client.user.tag}`);
    client.user.setActivity('YouTube Music 🎶', { type: ActivityType.Listening });

    // Auto-resume queues
    try {
      const states = await db.loadAllQueueStates();
      if (states && states.length > 0) {
        console.log(`[AutoResume] Found ${states.length} saved queue states, attempting to resume...`);
        for (const state of states) {
          try {
            const guild = await client.guilds.fetch(state.guildId).catch(() => null);
            if (!guild) continue;
            
            const voiceChannel = await guild.channels.fetch(state.voiceChannelId).catch(() => null);
            if (!voiceChannel || voiceChannel.members.filter(m => !m.user.bot).size === 0) {
              db.deleteQueueState(state.guildId).catch(() => {});
              continue;
            }

            const textChannel = state.textChannelId ? await guild.channels.fetch(state.textChannelId).catch(() => null) : null;
            const queue = getOrCreateQueue(state.guildId);
            
            queue.tracks = (state.tracks || []).map(t => ({
              title: t.title,
              artist: t.artist ?? 'Unknown',
              url: t.url,
              duration: t.duration ?? 0,
              thumbnail: t.thumbnail ?? null,
            }));
            queue.current = state.currentIndex || 0;
            queue.loop = state.loop || 0;
            queue.shuffle = state.shuffle || false;
            queue.volume = state.volume || 100;
            
            await queue.connect(voiceChannel, textChannel);
            await queue.play();
            console.log(`[AutoResume] Resumed playback in guild ${guild.name}`);
            
            if (textChannel) {
              textChannel.send(`🔄 **DevMusic** is back online and has auto-resumed the queue!`).catch(() => {});
            }
          } catch (err) {
            console.error(`[AutoResume] Error resuming guild ${state.guildId}:`, err.message);
          }
        }
      }
    } catch (err) {
      console.error('[AutoResume] DB error:', err.message);
    }
  },
};
