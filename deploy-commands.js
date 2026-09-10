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

  // Simple hash to detect if commands changed since last deploy
  const crypto = require('crypto');
  const commandsHash = crypto.createHash('md5').update(JSON.stringify(commands)).digest('hex');
  const hashFile = path.join(__dirname, '.commands-hash');
  try {
    const lastHash = fs.readFileSync(hashFile, 'utf8').trim();
    if (lastHash === commandsHash) {
      console.log('✅ [deploy-commands] Commands unchanged — skipping deploy.');
      return;
    }
  } catch {} // File doesn't exist yet = first deploy

  const rest = new REST({ version: '10' }).setToken(token);

  try {
    // Always deploy globally so ALL servers get the commands
    // (global commands can take up to 1 hour to propagate)
    console.log(`📡 [deploy-commands] Registering ${commands.length} slash commands globally…`);
    await rest.put(Routes.applicationCommands(clientId), { body: commands });
    console.log('✅ [deploy-commands] Global slash commands registered!');

    // If GUILD_ID is set, also deploy to that guild for INSTANT availability
    // Guild commands override global in the same server — no duplicates
    if (guildId) {
      console.log(`📡 [deploy-commands] Also registering to guild ${guildId} for instant availability…`);
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
      console.log('✅ [deploy-commands] Guild slash commands registered!');
    }

    // Save hash so we don't re-deploy if nothing changed
    fs.writeFileSync(hashFile, commandsHash);
  } catch (err) {
    console.error('❌ [deploy-commands] Failed to register slash commands:', err);
  }
}

if (require.main === module) {
  deployCommands();
}

module.exports = { deployCommands };

