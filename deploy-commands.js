/**
 * deploy-commands.js — Register all slash commands with Discord.
 *
 * Usage:
 *   node deploy-commands.js          — deploy to a single guild (if GUILD_ID is set) or global
 *   node deploy-commands.js --global — force deploy globally
 */

require('dotenv').config();

const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');

async function deployCommands() {
  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.CLIENT_ID;
  const guildId = process.env.GUILD_ID;

  if (!token || !clientId) {
    console.warn('⚠️ [deploy-commands] Set DISCORD_TOKEN and CLIENT_ID in .env to auto-deploy commands.');
    return;
  }

  const commands = [];
  const commandsDir = path.join(__dirname, 'commands');

  for (const file of fs.readdirSync(commandsDir).filter(f => f.endsWith('.js'))) {
    const cmd = require(path.join(commandsDir, file));
    if (cmd.data) commands.push(cmd.data.toJSON());
  }

  const rest = new REST({ version: '10' }).setToken(token);
  const isGlobal = process.argv.includes('--global') || !guildId;

  try {
    if (guildId) {
      console.log(`📡 [deploy-commands] Registering ${commands.length} slash commands to guild ${guildId}…`);
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
      console.log('✅ [deploy-commands] Guild slash commands registered!');
    }

    if (isGlobal) {
      console.log(`📡 [deploy-commands] Registering ${commands.length} slash commands globally…`);
      await rest.put(Routes.applicationCommands(clientId), { body: commands });
      console.log('✅ [deploy-commands] Global slash commands registered!');
    }
  } catch (err) {
    console.error('❌ [deploy-commands] Failed to register slash commands:', err);
  }
}

if (require.main === module) {
  deployCommands();
}

module.exports = { deployCommands };

