/**
 * DevMusic — Discord Music Bot
 * Entry point: loads .env, sets FFMPEG path, connects to DB, registers commands & events, logs in.
 */

require('dotenv').config();

// Prevent unhandled promise rejections from crashing the bot
process.on('unhandledRejection', (error) => {
  console.error('[Unhandled Rejection]:', error?.message || error);
});
process.on('uncaughtException', (error) => {
  console.error('[Uncaught Exception]:', error?.message || error);
});

// Set ffmpeg path from ffmpeg-static before anything uses it
const ffmpegPath = require('ffmpeg-static');
process.env.FFMPEG_PATH = ffmpegPath;

const { Client, Collection, GatewayIntentBits } = require('discord.js');
const fs = require('fs');
const path = require('path');
const { connectDB } = require('./lib/db');
const { deployCommands } = require('./deploy-commands');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  rest: {
    timeout: 30000,
    retries: 2,
  },
});

client.on('error', error => {
  console.error('[Discord Client Error]:', error?.message || error);
});

// ─── Load commands ───
client.commands = new Collection();
const commandsDir = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsDir).filter(f => f.endsWith('.js'))) {
  const cmd = require(path.join(commandsDir, file));
  if (cmd.data) {
    client.commands.set(cmd.data.name, cmd);
    console.log(`  📦 Command: /${cmd.data.name}`);
  }
}

// ─── Load events ───
const eventsDir = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsDir).filter(f => f.endsWith('.js'))) {
  const event = require(path.join(eventsDir, file));
  if (event.once) {
    client.once(event.name, (...args) => event.execute(...args));
  } else {
    client.on(event.name, (...args) => event.execute(...args));
  }
  console.log(`  ⚡ Event: ${event.name}`);
}

// ─── Boot & Login ───
async function start() {
  // Start dummy HTTP server for Render's port check / health check immediately
  const http = require('http');
  const port = process.env.PORT || 3000;
  const healthServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('DevMusic Bot is online!\n');
  });
  healthServer.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`⚠️ Port ${port} is already in use; health endpoint was not started.`);
      return;
    }
    console.error('❌ Health server error:', err.message);
  });
  healthServer.listen(port, () => {
    console.log(`📡 Render Port Binder: Listening on port ${port}`);
  });

  // Connect to MongoDB
  await connectDB();

  // Auto-register slash commands with Discord REST API on startup
  // Note: This can hit rate limits and delay startup if done too often.
  await deployCommands();

  const token = process.env.DISCORD_TOKEN;
  if (!token) {
    console.error('❌ No DISCORD_TOKEN found in .env');
    process.exit(1);
  }

  client.login(token);
}

start();
