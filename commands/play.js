/**
 * /play <query> — play a track, album, or playlist from Spotify only.
 *
 * Accepts:
 *  - Spotify track URL   → extract metadata → search SoundCloud via yt-dlp → play
 *  - Spotify album URL   → load all tracks → instant play first + progressive load rest
 *  - Spotify playlist URL → load all tracks → instant play first + progressive load rest
 *  - Plain text search   → search Spotify catalog → show dropdown of results
 *
 * YouTube URLs and direct text searches are no longer supported.
 */

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  EmbedBuilder,
} = require('discord.js');
const youtube = require('../lib/youtube');
const spotify = require('../lib/spotify');
const { getOrCreateQueue } = require('../lib/player');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('play')
  .setDescription('Play a Spotify track, album, or playlist')
  .addStringOption(opt =>
    opt
      .setName('query')
      .setDescription('Spotify track/album/playlist URL, or song name to search on Spotify')
      .setRequired(true)
  );

function msToTime(ms) {
  if (!ms || ms <= 0) return '??:??';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

/**
 * Convert a Spotify track { title, artist } into a streamable track object
 * by searching SoundCloud via yt-dlp.
 */
function makeTrackFromSpotify(sp) {
  return {
    title: sp.title,
    artist: sp.artist || 'Unknown Artist',
    url: `spotify:search:${sp.title} ${sp.artist}`, // Virtual URL — resolved at stream time
    duration: sp.duration_ms || 0,
    thumbnail: sp.thumbnail || null,
    // Store clean search query so createAudioStream can build it properly
    _spotifyQuery: `${sp.title} ${sp.artist}`,
  };
}

async function execute({ query, member, channel, reply }) {
  const voice = member.voice?.channel;
  if (!voice) return reply('❌ Join a voice channel first!');

  // ─── Spotify URL ─────────────────────────────────────────────────
  if (spotify.isSpotifyUrl(query)) {
    await reply('🎧 Fetching Spotify metadata…');

    let spotifyTracks;
    try {
      spotifyTracks = await spotify.getSpotifyTracks(query);
    } catch (err) {
      console.error('[spotify:play]', err.message);
      return reply('❌ Could not load that Spotify URL. Make sure it\'s a public playlist, album, or track.');
    }

    if (!spotifyTracks || spotifyTracks.length === 0) {
      return reply('❌ No tracks found in that Spotify link.');
    }

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection) {
      await queue.connect(voice, channel);
    }

    // ── Single Track ──
    if (spotifyTracks.length === 1) {
      const track = makeTrackFromSpotify(spotifyTracks[0]);
      await queue.enqueue([track], channel);
      return reply(`🎶 Queued **${track.title}** — ${track.artist}`);
    }

    // ── Playlist / Album ──
    const total = spotifyTracks.length;
    const sessionId = queue.createLoadingSession();

    let statusMsg;
    try {
      statusMsg = await channel.send(`🔍 Loading **${total}** tracks from Spotify…`);
    } catch {}

    // Enqueue all tracks immediately as "virtual" Spotify tracks
    const allTracks = spotifyTracks.map(makeTrackFromSpotify);

    // Start playing the first one right away
    await queue.enqueue([allTracks[0]], channel);
    try {
      await statusMsg?.edit(`▶️ **Now Playing:** ${allTracks[0].title}\n🔄 Loading remaining **${total - 1}** tracks…`);
    } catch {}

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

  // ─── Plain Text Search → Spotify Catalog ─────────────────────────
  await reply('🔍 Searching Spotify…');

  let spotifyResults;
  try {
    // Use the Spotify API to search the catalog
    spotifyResults = await spotify.searchSpotify(query, 5);
  } catch (err) {
    console.error('[spotify:search]', err.message);
    return reply('❌ Spotify search failed. Please try a Spotify URL directly.');
  }

  if (!spotifyResults || spotifyResults.length === 0) {
    return reply(`❌ No Spotify results found for **${query}**`);
  }

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`play_search_select:${member.id}`)
    .setPlaceholder('🎵 Choose a track to play…')
    .addOptions(
      spotifyResults.map((track, i) => {
        const durationStr = msToTime(track.duration_ms);
        const label = `${i + 1}. ${track.title}`.slice(0, 100);
        const description = `${track.artist} · ${durationStr}`.slice(0, 100);
        // Value encodes a virtual spotify-search URL
        return new StringSelectMenuOptionBuilder()
          .setLabel(label)
          .setDescription(description)
          .setValue(`spotify:track:${track.title}|||${track.artist}`)
          .setEmoji('▶️');
      })
    );

  const row = new ActionRowBuilder().addComponents(selectMenu);

  const embed = new EmbedBuilder()
    .setTitle(`🔎 Spotify results for "${query}"`)
    .setDescription(
      spotifyResults
        .map((t, i) => `**${i + 1}.** ${t.title} — \`${msToTime(t.duration_ms)}\` (${t.artist})`)
        .join('\n\n') + '\n\n*Select a song from the dropdown below:*'
    )
    .setColor(COLORS.BLACK)
    .setFooter({ text: `Requested by ${member.displayName || member.user.username}` });

  if (spotifyResults[0]?.thumbnail) {
    embed.setThumbnail(spotifyResults[0].thumbnail);
  }

  return reply({ embeds: [embed], components: [row] });
}

module.exports = { data, execute };
