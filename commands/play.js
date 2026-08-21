/**
 * /play <query> — play a song from YouTube, a Spotify playlist/track/album, or search with a selection dropdown.
 *
 * Supports:
 *  - YouTube URL            → direct play
 *  - Spotify playlist URL   → extract all tracks → search YouTube → queue all
 *  - Spotify album URL      → extract all tracks → search YouTube → queue all
 *  - Spotify track URL      → extract track name → search YouTube → play
 *  - Plain text search      → show a dropdown of YouTube results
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

const data = new SlashCommandBuilder()
  .setName('play')
  .setDescription('Play a song or search on YouTube Music')
  .addStringOption(opt =>
    opt
      .setName('query')
      .setDescription('YouTube URL, Spotify playlist/album/track URL, or song name')
      .setRequired(true)
  );

function msToTime(ms) {
  if (!ms || ms <= 0) return '??:??';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

async function execute({ query, member, channel, reply }) {
  const voice = member.voice?.channel;
  if (!voice) return reply('❌ Join a voice channel first!');

  // ─── Spotify URL ───────────────────────────────────────
  if (spotify.isSpotifyUrl(query)) {
    await reply('🎧 Loading Spotify tracks…');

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

    const total = spotifyTracks.length;
    const statusMsg = await channel.send(
      `🔍 Searching **${total}** track${total > 1 ? 's' : ''} on YouTube Music… (0/${total})`
    );

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection) {
      await queue.connect(voice, channel);
    }

    const resolved = [];
    const failed = [];

    for (let i = 0; i < spotifyTracks.length; i++) {
      const sp = spotifyTracks[i];
      const searchQuery = `${sp.title} ${sp.artist}`;
      try {
        const result = await youtube.search(searchQuery);
        if (result) {
          resolved.push(result);
        } else {
          failed.push(sp.title);
        }
      } catch {
        failed.push(sp.title);
      }

      // Update status every 3 tracks
      if ((i + 1) % 3 === 0 || i === spotifyTracks.length - 1) {
        try {
          await statusMsg.edit(
            `🔍 Searching tracks on YouTube Music… (${i + 1}/${total})`
          );
        } catch {}
      }
    }

    // Delete progress message
    try { await statusMsg.delete(); } catch {}

    if (resolved.length === 0) {
      return reply('❌ Could not find any of the Spotify tracks on YouTube.');
    }

    // Enqueue all resolved tracks
    await queue.enqueue(resolved, channel);

    // Build a summary embed
    const embed = new EmbedBuilder()
      .setTitle('🎧 Spotify → DevMusic')
      .setColor(0x1DB954) // Spotify green
      .setDescription(
        `✅ Queued **${resolved.length}** of **${total}** tracks from Spotify!\n\n` +
        resolved.slice(0, 10).map((t, i) => `**${i + 1}.** ${t.title} — ${t.artist}`).join('\n') +
        (resolved.length > 10 ? `\n… and **${resolved.length - 10}** more` : '') +
        (failed.length > 0
          ? `\n\n⚠️ **${failed.length}** track${failed.length > 1 ? 's' : ''} not found:\n` +
            failed.slice(0, 5).map(t => `• ${t}`).join('\n') +
            (failed.length > 5 ? `\n… and ${failed.length - 5} more` : '')
          : '')
      )
      .setFooter({ text: `Requested by ${member.displayName || member.user.username}` })
      .setTimestamp();

    return reply({ embeds: [embed] });
  }

  // ─── Direct YouTube URL ───────────────────────────────
  if (youtube.YOUTUBE_RE.test(query)) {
    await reply('🔍 Loading YouTube track…');
    const info = await youtube.getInfo(query);
    if (!info) return reply('❌ Could not load that YouTube URL.');

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection) {
      await queue.connect(voice, channel);
    }
    await queue.enqueue([info], channel);
    return reply(`🎶 Queued **${info.title}**`);
  }

  // ─── Plain Text Search (Dropdown Selection) ───────────
  await reply('🔍 Searching YouTube Music…');
  const results = await youtube.searchMany(query, 5);

  if (!results || results.length === 0) {
    return reply(`❌ No results found for **${query}**`);
  }

  // Build StringSelectMenu
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`play_search_select:${member.id}`)
    .setPlaceholder('🎵 Choose a track to play…')
    .addOptions(
      results.map((track, i) => {
        const durationStr = msToTime(track.duration);
        const label = `${i + 1}. ${track.title}`.slice(0, 100);
        const description = `${track.artist} · ${durationStr}`.slice(0, 100);
        return new StringSelectMenuOptionBuilder()
          .setLabel(label)
          .setDescription(description)
          .setValue(track.url)
          .setEmoji('▶️');
      })
    );

  const row = new ActionRowBuilder().addComponents(selectMenu);

  const embed = new EmbedBuilder()
    .setTitle(`🔎 Results for "${query}"`)
    .setDescription(
      results
        .map((t, i) => `**${i + 1}.** [${t.title}](${t.url}) — \`${msToTime(t.duration)}\` (${t.artist})`)
        .join('\n\n') + '\n\n*Select a song from the dropdown below:*'
    )
    .setColor(0xff0000)
    .setFooter({ text: `Requested by ${member.displayName || member.user.username}` });

  if (results[0]?.thumbnail) {
    embed.setThumbnail(results[0].thumbnail);
  }

  return reply({
    embeds: [embed],
    components: [row],
  });
}

module.exports = { data, execute };
