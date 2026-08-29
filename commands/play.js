/**
 * /play <query> — play a song from YouTube, a Spotify playlist/track/album, or search with a selection dropdown.
 *
 * Supports:
 *  - YouTube Playlist URL   → instant first track play + background queue load
 *  - YouTube Video URL      → direct play
 *  - Spotify playlist/album → instant first track play + background progressive loader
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
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('play')
  .setDescription('Play a song, playlist, or search on YouTube Music')
  .addStringOption(opt =>
    opt
      .setName('query')
      .setDescription('YouTube URL/Playlist, Spotify playlist/album/track URL, or song name')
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
      const sp = spotifyTracks[0];
      const searchRes = await youtube.search(`${sp.title} ${sp.artist}`);
      if (!searchRes) {
        return reply(`❌ Could not find **${sp.title} — ${sp.artist}** on YouTube.`);
      }
      await queue.enqueue([searchRes], channel);
      return reply(`🎶 Queued **${searchRes.title}**`);
    }

    // ── Playlist / Album with Progressive Instant Playback ──
    const total = spotifyTracks.length;
    const sessionId = queue.createLoadingSession();

    let statusMsg;
    try {
      statusMsg = await channel.send(
        `🔍 Searching **${total}** tracks on YouTube Music… Finding first track to play immediately!`
      );
    } catch {}

    const resolved = [];
    const failed = [];
    let firstPlayed = false;
    let nextIdx = 0;

    // Phase 1: Search track-by-track until we get the first playable track
    while (nextIdx < spotifyTracks.length && !firstPlayed) {
      if (!queue.isSessionActive(sessionId)) {
        try { await statusMsg?.delete(); } catch {}
        return;
      }

      const sp = spotifyTracks[nextIdx];
      nextIdx++;
      try {
        const result = await youtube.search(`${sp.title} ${sp.artist}`);
        if (result) {
          resolved.push(result);
          firstPlayed = true;
          // Immediately start playing the loaded first song!
          await queue.enqueue([result], channel);
          try {
            await statusMsg?.edit(
              `▶️ **Now Playing:** ${result.title}\n` +
              `🔄 Loading remaining playlist in background… (1/${total})`
            );
          } catch {}
        } else {
          failed.push(sp.title);
        }
      } catch {
        failed.push(sp.title);
      }
    }

    if (resolved.length === 0 && nextIdx >= spotifyTracks.length) {
      try { await statusMsg?.delete(); } catch {}
      return reply('❌ Could not find any of the Spotify tracks on YouTube.');
    }

    // Phase 2: Load the rest of the playlist in parallel chunks of 3
    const CHUNK_SIZE = 3;
    while (nextIdx < spotifyTracks.length) {
      if (!queue.isSessionActive(sessionId)) {
        try { await statusMsg?.delete(); } catch {}
        return;
      }

      const chunk = spotifyTracks.slice(nextIdx, nextIdx + CHUNK_SIZE);
      nextIdx += CHUNK_SIZE;

      const chunkResults = await Promise.allSettled(
        chunk.map(async sp => {
          const res = await youtube.search(`${sp.title} ${sp.artist}`);
          return { res, title: sp.title };
        })
      );

      if (!queue.isSessionActive(sessionId)) {
        try { await statusMsg?.delete(); } catch {}
        return;
      }

      const batchResolved = [];
      for (const item of chunkResults) {
        if (item.status === 'fulfilled' && item.value.res) {
          batchResolved.push(item.value.res);
          resolved.push(item.value.res);
        } else {
          const failTitle = item.status === 'fulfilled' ? item.value.title : 'Unknown track';
          failed.push(failTitle);
        }
      }

      if (batchResolved.length > 0) {
        await queue.enqueue(batchResolved, channel);
      }

      const processedCount = resolved.length + failed.length;
      try {
        await statusMsg?.edit(
          `▶️ **Playing from loading playlist:** ${queue.nowPlaying()?.title ?? resolved[0]?.title}\n` +
          `🔄 Loading tracks in background… (${processedCount}/${total}) · Queued: **${resolved.length}**`
        );
      } catch {}
    }

    // Phase 3: Cleanup status & show final summary embed
    try { await statusMsg?.delete(); } catch {}

    const embed = new EmbedBuilder()
      .setTitle('🎧 Spotify Playlist Loaded')
      .setColor(COLORS.BLACK)
      .setDescription(
        `✅ Queued **${resolved.length}** of **${total}** tracks from Spotify!\n` +
        `▶️ **Currently Playing:** ${queue.nowPlaying()?.title ?? resolved[0]?.title}\n\n` +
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

    return channel.send({ embeds: [embed] });
  }

  // ─── YouTube Playlist URL ─────────────────────────────
  if (youtube.isYouTubePlaylist(query)) {
    await reply('🔍 Loading YouTube playlist…');
    const ytTracks = await youtube.getYouTubePlaylist(query);

    if (!ytTracks || ytTracks.length === 0) {
      return reply('❌ Could not load any tracks from that YouTube playlist.');
    }

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection) {
      await queue.connect(voice, channel);
    }

    // Play first track immediately, then enqueue the rest
    await queue.enqueue([ytTracks[0]], channel);
    if (ytTracks.length > 1) {
      await queue.enqueue(ytTracks.slice(1), channel);
    }

    const embed = new EmbedBuilder()
      .setTitle('▶️ YouTube Playlist Loaded')
      .setColor(COLORS.BLACK)
      .setDescription(
        `✅ Queued **${ytTracks.length}** tracks from YouTube playlist!\n` +
        `▶️ **Currently Playing:** ${ytTracks[0].title}\n\n` +
        ytTracks.slice(0, 10).map((t, i) => `**${i + 1}.** ${t.title} — ${t.artist}`).join('\n') +
        (ytTracks.length > 10 ? `\n… and **${ytTracks.length - 10}** more` : '')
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
    .setColor(COLORS.BLACK)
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
