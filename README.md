# DevMusic 🎵

DevMusic is a feature-rich, high-fidelity Discord music bot styled after **Jockie Music**. It supports Spotify & YouTube streaming, responsive `m!` prefix commands, interactive queue controls, synced lyrics, custom cloud playlists backed by MongoDB, and 1-click player dashboards.

## Features ✨

- **Jockie Music-Style Experience**: Fast, responsive prefix commands (`m!p <query>`, `m!skip`, `m!queue`, `m!help`) with rich embed notifications.
- **Music Playback**: High-quality audio playback from Spotify tracks/playlists/albums and YouTube.
- **Queue Management**: Full control over your music queue (play, pause, skip, previous, stop, loop, shuffle).
- **Playlists**: Save and load custom playlists backed by MongoDB. Resume where you left off.
- **Lyrics & Clips**: Fetch synced lyrics for the currently playing song or play short audio clips.
- **Dual Support**: Supports both traditional `m!` prefix commands and Discord slash commands (`/`).

## Requirements 🛠️

- [Node.js 18](https://nodejs.org/) or newer
- A Discord application and bot token
- A Discord server where the bot can be installed
- MongoDB (optional, required only for persistent playlists)

## Setup 🚀

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Environment Variables:**
   Copy `.env.example` to `.env` and fill in the required values:
   ```env
   DISCORD_TOKEN=your_bot_token
   PREFIX=m!
   CLIENT_ID=your_application_client_id
   GUILD_ID=your_test_server_id
   MONGODB_URI=your_mongodb_connection_string
   ```
   > **Note:** `GUILD_ID` is optional. Without it, slash commands are registered globally. `MONGODB_URI` is optional; playlist data will not persist when it is omitted.

3. **Discord Developer Portal:**
   - Enable the **Message Content Intent** and **Voice States Intent** for your bot.
   - Invite the bot with the `bot` and `applications.commands` scopes, granting permissions to view channels, send messages, connect to voice, and speak.

## Running the Bot 🏃‍♂️

Start the bot locally:

```bash
npm start
```

The bot also starts a small HTTP health endpoint on `PORT` (default `3000`), which is useful for hosting platforms that require a listening port.

### Registering Commands
Slash commands are registered automatically when the bot starts, but you can also register them manually:

```bash
npm run deploy           # Deploy guild commands (when GUILD_ID is set)
npm run deploy:global    # Deploy global commands
```

## Available Commands 📋 (Prefix: `m!`)

DevMusic features a **Jockie Music-style** experience. You can use the `m!` prefix or Discord slash commands (`/`):

| Command | Aliases | Description | Example |
| :--- | :--- | :--- | :--- |
| `m!play <query>` | `m!p` | Play a song or playlist from Spotify, YouTube, or search | `m!p Starboy The Weeknd` |
| `m!pause` | | Pause current playback | `m!pause` |
| `m!resume` | `m!unpause` | Resume paused playback | `m!resume` |
| `m!skip` | `m!s`, `m!next` | Skip to next song in queue | `m!s` |
| `m!previous` | `m!prev`, `m!back` | Play previous song or restart current | `m!prev` |
| `m!stop` | `m!leave`, `m!dc` | Stop playback, clear queue, and leave voice | `m!stop` |
| `m!queue [page]` | `m!q` | View queue with interactive page flip | `m!q` or `m!q 2` |
| `m!nowplaying` | `m!np` | Show now playing card with 1-click controller | `m!np` |
| `m!volume [0-200]` | `m!vol`, `m!v` | Change playback volume level | `m!vol 80` |
| `m!loop` | `m!l`, `m!repeat` | Cycle loop mode (off, track, queue) | `m!l` |
| `m!shuffle` | `m!sh` | Randomize upcoming tracks in queue | `m!sh` |
| `m!lyrics [song]` | `m!ly` | Display synchronized song lyrics | `m!ly` |
| `m!playlist` | `m!pl` | Save, load, list, and delete custom playlists | `m!pl list` |
| `m!help [command]` | `m!h`, `m!commands` | Interactive command catalog and manual | `m!help` or `m!help play` |
| `m!ping` | `m!latency` | Check bot response and websocket latency | `m!ping` |
| `m!clip` | | Play a short audio clip | `m!clip list` |

## Deployment ☁️

Set the same environment variables in your hosting provider, set the start command to `npm start`, and expose the configured `PORT`. **Do not commit `.env` or your bot tokens.** `yt-dlp` uses the binary bundled by npm, so no startup self-update is required.

## License 📄

ISC
