/**
 * /play <query> — play a track, album, playlist, or search by name.
 *
 * Accepts:
 *  - Spotify track URL    → extract metadata → play
 *  - Spotify album URL    → load tracks → instant play first + progressive load rest
 *  - Spotify playlist URL → load tracks → instant play first + progressive load rest
 *  - YouTube URL          → play directly
 *  - Plain text search    → search Spotify/SoundCloud → play top result
 *
 * The initial "🔍 Searching..." message automatically disappears (is deleted)
 * once the task is completed and the track is playing or queued.
 */

const {
  SlashCommandBuilder,
  EmbedBuilder,
} = require('discord.js');
const { AudioPlayerStatus } = require('@discordjs/voice');
const youtube = require('../lib/youtube');
const spotify = require('../lib/spotify');
const { getOrCreateQueue } = require('../lib/player');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('play')
  .setDescription('Play a Spotify/YouTube track, album, playlist, or song name')
  .addStringOption(opt =>
    opt
      .setName('query')
      .setDescription('Song name, artist, Spotify link, or YouTube link')
      .setRequired(true)
  );

/**
 * Convert a Spotify track { title, artist } into a streamable track object
 * by searching SoundCloud via yt-dlp at stream time.
 */
function makeTrackFromSpotify(sp) {
  return {
    title: sp.title,
    artist: sp.artist || 'Unknown Artist',
    url: `spotify:search:${sp.title} ${sp.artist}`,
    duration: sp.duration_ms || 0,
    thumbnail: sp.thumbnail || null,
    _spotifyQuery: `${sp.title} ${sp.artist}`,
  };
}

async function execute({ query, member, channel, reply, interaction }) {
  const voice = member.voice?.channel;
  if (!voice) {
    await reply('❌ Join a voice channel first!');
    if (interaction) setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
    return;
  }

  // Safe helper to delete the interaction reply after the task is done
  const cleanupReply = async (delayMs = 0) => {
    if (!interaction) return;
    if (delayMs > 0) {
      setTimeout(() => interaction.deleteReply().catch(() => {}), delayMs);
    } else {
      await interaction.deleteReply().catch(() => {});
    }
  };

  // ─── 1. Send Searching Status Message ───
  await reply('🔍 Searching...');

  // ─── 2. Spotify URL ───────────────────────────────────────────────
  if (spotify.isSpotifyUrl(query)) {
    let spotifyTracks;
    try {
      spotifyTracks = await spotify.getSpotifyTracks(query);
    } catch (err) {
      console.error('[spotify:play]', err.message);
      await reply('❌ Could not load that Spotify URL. Make sure it\'s a public playlist, album, or track.');
      cleanupReply(5000);
      return;
    }

    if (!spotifyTracks || spotifyTracks.length === 0) {
      await reply('❌ No tracks found in that Spotify link.');
      cleanupReply(5000);
      return;
    }

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection) {
      await queue.connect(voice, channel);
    }

    // ── Single Track ──
    if (spotifyTracks.length === 1) {
      const track = makeTrackFromSpotify(spotifyTracks[0]);
      const wasPlaying =
        (queue.player.state.status === AudioPlayerStatus.Playing ||
         queue.player.state.status === AudioPlayerStatus.Buffering ||
         queue.player.state.status === AudioPlayerStatus.Paused) &&
        queue.nowPlaying();

      await queue.enqueue([track], channel);

      if (!wasPlaying) {
        // Started playing immediately: search message disappears
        await cleanupReply();
      } else {
        // Was already playing: notify it was queued and disappear after 3 seconds
        await reply(`🎶 Queued **${track.title}** — ${track.artist}`);
        cleanupReply(3000);
      }
      return;
    }

    // ── Playlist / Album ──
    const total = spotifyTracks.length;
    const sessionId = queue.createLoadingSession();

    let statusMsg;
    try {
      statusMsg = await channel.send(`🔍 Loading **${total}** tracks from Spotify…`);
    } catch {}

    const allTracks = spotifyTracks.map(makeTrackFromSpotify);

    // Start playing the first one right away
    await queue.enqueue([allTracks[0]], channel);
    try {
      await statusMsg?.edit(`▶️ **Now Playing:** ${allTracks[0].title}\n🔄 Loading remaining **${total - 1}** tracks…`);
    } catch {}

    // Delete the initial search interaction message
    await cleanupReply();

    // Enqueue rest in chunks so the bot starts playing immediately
    const CHUNK = 10;
    for (let i = 1; i < allTracks.length; i += CHUNK) {
      if (!queue.isSessionActive(sessionId)) break;
      await queue.enqueue(allTracks.slice(i, i + CHUNK), channel);
    }

    try { await statusMsg?.delete(); } catch {}

    const embed = new EmbedBuilder()
      .setTitle('🎧 Spotify Playlist Loaded')
      .setColor(COLORS.BLACK)
      .setDescription(
        `✅ Queued **${total}** tracks from Spotify!\n` +
        `▶️ **Currently Playing:** ${queue.nowPlaying()?.title ?? allTracks[0].title}\n\n` +
        allTracks.slice(0, 10).map((t, i) => `**${i + 1}.** ${t.title} — ${t.artist}`).join('\n') +
        (total > 10 ? `\n… and **${total - 10}** more` : '')
      )
      .setFooter({ text: `Requested by ${member.displayName || member.user.username}` })
      .setTimestamp();

    return channel.send({ embeds: [embed] });
  }

  // ─── 3. Direct YouTube URL ────────────────────────────────────────
  if (youtube.YOUTUBE_RE.test(query)) {
    const info = await youtube.getInfo(query);
    if (!info) {
      await reply('❌ Could not load that YouTube URL.');
      cleanupReply(5000);
      return;
    }

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection) {
      await queue.connect(voice, channel);
    }

    const wasPlaying =
      (queue.player.state.status === AudioPlayerStatus.Playing ||
       queue.player.state.status === AudioPlayerStatus.Buffering ||
       queue.player.state.status === AudioPlayerStatus.Paused) &&
      queue.nowPlaying();

    await queue.enqueue([info], channel);

    if (!wasPlaying) {
      await cleanupReply();
    } else {
      await reply(`🎶 Queued **${info.title}**`);
      cleanupReply(3000);
    }
    return;
  }

  // ─── 4. Plain Text Search ─────────────────────────────────────────
  let track = null;

  // Search Spotify catalog first
  try {
    const spotifyResults = await spotify.searchSpotify(query, 1);
    if (spotifyResults && spotifyResults.length > 0) {
      track = makeTrackFromSpotify(spotifyResults[0]);
    }
  } catch (err) {
    console.warn('[spotify:search:fallback]', err.message);
  }

  // Fallback to SoundCloud/YouTube search if Spotify yielded nothing
  if (!track) {
    try {
      const results = await youtube.searchMany(query, 1);
      if (results && results.length > 0) {
        track = results[0];
      }
    } catch (err) {
      console.error('[youtube:search:error]', err.message);
    }
  }

  if (!track) {
    await reply(`❌ No results found for **${query}**`);
    cleanupReply(5000);
    return;
  }

  const queue = getOrCreateQueue(member.guild.id);
  if (!queue.connection) {
    await queue.connect(voice, channel);
  }

  const wasPlaying =
    (queue.player.state.status === AudioPlayerStatus.Playing ||
     queue.player.state.status === AudioPlayerStatus.Buffering ||
     queue.player.state.status === AudioPlayerStatus.Paused) &&
    queue.nowPlaying();

  await queue.enqueue([track], channel);

  if (!wasPlaying) {
    // Started playing right away: "🔍 Searching..." message disappears immediately!
    await cleanupReply();
  } else {
    // Already playing something: update to queued notification and disappear after 3 seconds
    await reply(`🎶 Queued **${track.title}** — ${track.artist}`);
    cleanupReply(3000);
  }
}

module.exports = { data, execute };
