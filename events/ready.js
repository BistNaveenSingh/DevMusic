/** Event: clientReady - fires once when the bot connects to Discord. */

const { ActivityType, Events } = require('discord.js');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`Logged in as ${client.user.tag}`);
    client.user.setActivity('Spotify', { type: ActivityType.Listening });
  },
};
