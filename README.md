# DevMusic

DevMusic is a Discord music bot built with `discord.js`. It supports YouTube Music playback, queue controls, search, lyrics, clips, shuffle, volume control, and saved playlists backed by MongoDB.

## Requirements

- Node.js 18 or newer
- A Discord application and bot token
- A Discord server where the bot can be installed
- MongoDB, optional and required only for persistent playlists

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in the Discord application values:

   ```text
   DISCORD_TOKEN=your_bot_token
   CLIENT_ID=your_application_client_id
   GUILD_ID=your_test_server_id
   MONGODB_URI=your_mongodb_connection_string
   YT_DLP_AUTO_UPDATE=false
   ```

   `GUILD_ID` is optional. Without it, slash commands are registered globally. `MONGODB_URI` is optional; playlist data will not persist when it is omitted. Leave `YT_DLP_AUTO_UPDATE=false` in Render to avoid GitHub release API rate limits; enable it only when you intentionally want a startup update.

   For MongoDB Atlas, add your Render service's outbound IP addresses under **Network Access**. During testing, Atlas can temporarily allow `0.0.0.0/0`, but a restricted production allowlist is safer.

3. Enable the **Message Content Intent** and **Voice States Intent** for the bot in the Discord Developer Portal.

4. Invite the bot with the `bot` and `applications.commands` scopes and permissions to view channels, send messages, connect to voice, and speak.

## Run

Start the bot locally:

```bash
npm start
```

The bot also starts a small HTTP health endpoint on `PORT` (default `3000`), which is useful for hosting platforms that require a listening port.

Register commands manually when needed:

```bash
npm run deploy           # guild commands when GUILD_ID is set
npm run deploy:global    # global commands
```

Commands are also registered automatically when the bot starts.

## Commands

Available slash commands include:

- `/play`, `/pause`, `/resume`, `/stop`, `/skip`
- `/queue`, `/nowplaying`, `/volume`, `/shuffle`, `/loop`
- `/playlist`
- `/lyrics`, `/clip`

## Deployment

Set the same environment variables in the hosting provider, set the start command to `npm start`, and expose the configured `PORT`. Do not commit `.env` or bot tokens.

## License

ISC
