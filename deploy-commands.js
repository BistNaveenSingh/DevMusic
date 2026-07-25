/**
 * deploy-commands.js — Register all slash commands with Discord.
 *
 * Usage:
 *   node deploy-commands.js          — deploy to a single guild (fast, for dev)
 *   node deploy-commands.js --global — deploy globally (takes ~1 hour to propagate)
 */

require('dotenv').config();

const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

if (!token || !clientId) {
  console.error('❌ Set DISCORD_TOKEN and CLIENT_ID in .env');
  process.exit(1);
}

const commands = [];
const commandsDir = path.join(__dirname, 'commands');

for (const file of fs.readdirSync(commandsDir).filter(f => f.endsWith('.js'))) {
  const cmd = require(path.join(commandsDir, file));
  if (cmd.data) commands.push(cmd.data.toJSON());
}

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
  const isGlobal = process.argv.includes('--global');

  console.log(`📡 Registering ${commands.length} commands${isGlobal ? ' globally' : ` to guild ${guildId}`}…`);

  try {
    if (isGlobal) {
      await rest.put(Routes.applicationCommands(clientId), { body: commands });
    } else {
      if (!guildId) {
        console.error('❌ Set GUILD_ID in .env for guild deployment, or use --global');
        process.exit(1);
      }
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
    }
    console.log('✅ Slash commands registered!');
  } catch (err) {
    console.error('❌ Failed:', err);
  }
})();
