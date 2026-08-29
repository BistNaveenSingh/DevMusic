# DevMusic 🎵

DevMusic is a feature-rich Discord music bot built with `discord.js`. It supports YouTube Music playback, queue controls, search dropdowns, lyrics fetching, audio clips, shuffle, volume control, and saved playlists backed by MongoDB.

## Features ✨

- **Music Playback**: High-quality audio playback from YouTube and YouTube Music.
- **Queue Management**: Full control over your music queue (play, pause, skip, stop, loop, shuffle).
- **Playlists**: Save and load custom playlists backed by MongoDB. Resume where you left off.
- **Lyrics & Clips**: Fetch lyrics for the currently playing song or play short audio clips.
- **Slash Commands**: Fully integrated with Discord's slash commands for a seamless user experience.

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
   CLIENT_ID=your_application_client_id
   GUILD_ID=your_test_server_id
   MONGODB_URI=your_mongodb_connection_string
   ```
   > **Note:** `GUILD_ID` is optional. Without it, slash commands are registered globally. `MONGODB_URI` is optional; playlist data will not persist when it is omitted.

   > For MongoDB Atlas, add your Render service's outbound IP addresses under **Network Access**. During testing, Atlas can temporarily allow `0.0.0.0/0`, but a restricted production allowlist is safer.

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
Commands are registered automatically when the bot starts, but you can also register them manually:

```bash
npm run deploy           # Deploy guild commands (when GUILD_ID is set)
npm run deploy:global    # Deploy global commands
```

## Available Commands 📋

The bot offers the following slash commands:

| Command | Description |
| :--- | :--- |
| `/play` | Play a song or playlist from YouTube |
| `/pause` | Pause the current song |
| `/resume` | Resume the paused song |
| `/stop` | Stop the music and clear the queue |
| `/skip` | Skip to the next song in the queue |
| `/queue` | Display the current music queue |
| `/nowplaying` | Show details about the currently playing song |
| `/volume` | Adjust the playback volume |
| `/shuffle` | Shuffle the current queue |
| `/loop` | Toggle loop mode (off, song, or queue) |
| `/playlist` | Manage your saved playlists |
| `/resumeplaylist` | Resume your playlist from where you left off |
| `/lyrics` | Fetch the lyrics of the current song |
| `/clip` | Play a short audio clip |

## Deployment ☁️

Set the same environment variables in your hosting provider, set the start command to `npm start`, and expose the configured `PORT`. **Do not commit `.env` or your bot tokens.** `yt-dlp` uses the binary bundled by npm, so no startup self-update is required.

## License 📄

ISC
