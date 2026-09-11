/**
 * /play <query> — play a track, album, playlist, or search by name.
 *
 * Accepts:
 *  - Spotify track URL    → extract metadata → play
 *  - Spotify album URL    → load tracks → instant play first + progressive load rest
 *  - Spotify playlist URL → load tracks → instant play first + progressive load rest
 *  - YouTube URL          → play directly
 *  - Plain text search    → search YouTube → show 5-result dropdown → user picks
 *
 * The initial "🔍 Searching..." message automatically disappears (is deleted)
 * once the task is completed. For text searches, it transforms into the results
 * dropdown which expires in 30 s if no selection is made.
 */

const {
  SlashCommandBuilder,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ActionRowBuilder,
} = require('discord.js');
const { AudioPlayerStatus, VoiceConnectionStatus } = require('@discordjs/voice');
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
function makeTrackFromSpotify(sp, requester = 'User') {
  return {
    title: sp.title,
    artist: sp.artist || 'Unknown Artist',
    url: `spotify:search:${sp.title} ${sp.artist}`,
    duration: sp.duration_ms || 0,
    thumbnail: sp.thumbnail || null,
    requestedBy: requester,
    _spotifyQuery: `${sp.title} ${sp.artist}`,
  };
}

/**
 * Determines whether a search result is a clear/confident match for the query.
 * If true, the bot plays it immediately. If false, it falls back to the 5-option selection menu.
 */
function isStrongMatch(query, topResult) {
  if (!topResult || !topResult.title) return false;

  const normalize = str =>
    (str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const q = normalize(query);
  const title = normalize(topResult.title);
  const artist = normalize(topResult.artist || '');
  const combined = `${title} ${artist}`;

  // 1. Direct whole-query substring match
  if (title.includes(q) || combined.includes(q)) {
    return true;
  }

  // 2. Token / keyword matching
  const stopWords = new Set(['the', 'a', 'an', 'and', 'by', 'ft', 'feat', 'in', 'on', 'of', 'to', 'for', 'with', 'song', 'audio', 'video']);
  const tokens = q.split(' ').filter(w => w.length > 1 && !stopWords.has(w));

  if (tokens.length === 0) {
    return combined.includes(q);
  }

  let matched = 0;
  for (const token of tokens) {
    if (combined.includes(token)) {
      matched++;
    }
  }

  const ratio = matched / tokens.length;

  if (tokens.length <= 3) {
    return matched === tokens.length;
  }
  return ratio >= 0.75;
}

async function execute({ query, member, channel, reply, interaction }) {
  const voice = member.voice?.channel;
  if (!voice) {
    await reply('❌ Join a voice channel first!');
    if (interaction) setTimeout(() => interaction.deleteReply().catch(() => {}), 5000);
    return;
  }

  // Safe helper to delete the interaction or search status message after the task is done
  let searchStatusMsg = null;
  const cleanupReply = async (delayMs = 0) => {
    if (interaction) {
      if (delayMs > 0) {
        setTimeout(() => interaction.deleteReply().catch(() => {}), delayMs);
      } else {
        await interaction.deleteReply().catch(() => {});
      }
    } else if (searchStatusMsg) {
      if (delayMs > 0) {
        setTimeout(() => searchStatusMsg.delete().catch(() => {}), delayMs);
      } else {
        await searchStatusMsg.delete().catch(() => {});
      }
    }
  };

  // ─── 1. Send Searching Status Message ───
  const initialReply = await reply('🔍 Searching...');
  if (initialReply && typeof initialReply.delete === 'function') {
    searchStatusMsg = initialReply;
  }

  // Helper for duration formatting
  const formatDur = ms => {
    if (!ms || ms <= 0) return '00:00';
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
  };

  function buildAddedToQueueEmbed(track, position) {
    const embed = new EmbedBuilder()
      .setColor(COLORS.PRIMARY)
      .setAuthor({
        name: 'Added to queue',
        iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
      })
      .setTitle(track.title.length > 70 ? track.title.slice(0, 67) + '…' : track.title)
      .setURL(track.url?.startsWith('http') ? track.url : 'https://music.youtube.com')
      .addFields(
        { name: 'Channel', value: `\`${track.artist || 'YouTube'}\``, inline: true },
        { name: 'Song Duration', value: `\`${formatDur(track.duration)}\``, inline: true },
        { name: 'Position in queue', value: `\`#${position}\``, inline: true }
      );
    if (track.thumbnail) embed.setThumbnail(track.thumbnail);
    return embed;
  }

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
    if (!queue.connection || queue.connection.state.status === VoiceConnectionStatus.Destroyed || queue.connection.state.status === VoiceConnectionStatus.Disconnected) {
      await queue.connect(voice, channel);
    }

    const requesterName = member.displayName || member.user.username;

    // ── Single Track ──
    if (spotifyTracks.length === 1) {
      const track = makeTrackFromSpotify(spotifyTracks[0], requesterName);
      const wasPlaying =
        (queue.player.state.status === AudioPlayerStatus.Playing ||
         queue.player.state.status === AudioPlayerStatus.Buffering ||
         queue.player.state.status === AudioPlayerStatus.Paused) &&
        queue.nowPlaying();

      await queue.enqueue([track], channel);

      if (!wasPlaying) {
        await cleanupReply();
      } else {
        await cleanupReply();
        const queuedCard = buildAddedToQueueEmbed(track, queue.tracks.length);
        const qMsg = await channel.send({ embeds: [queuedCard] }).catch(() => {});
        if (qMsg) setTimeout(() => qMsg.delete().catch(() => {}), 10000);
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

    const allTracks = spotifyTracks.map(t => makeTrackFromSpotify(t, requesterName));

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
      .setAuthor({
        name: '🎧 Spotify Collection Queued',
        iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
      })
      .setTitle(`✅ Queued ${total} tracks from Spotify`)
      .setColor(COLORS.PRIMARY)
      .setDescription(
        `▶️ **Now Playing:** [${queue.nowPlaying()?.title ?? allTracks[0].title}](${allTracks[0].url?.startsWith('http') ? allTracks[0].url : 'https://open.spotify.com'})\n\n` +
        allTracks.slice(0, 10).map((t, i) => `\`${i + 1}.\` **${t.title}** — \`${t.artist}\``).join('\n') +
        (total > 10 ? `\n\n*… and **${total - 10}** more tracks in queue*` : '')
      )
      .setFooter({ text: `Requested by ${requesterName} • Use /queue to view all` })
      .setTimestamp();

    const summaryMsg = await channel.send({ embeds: [embed] }).catch(() => {});
    if (summaryMsg) {
      queue.trackMessage(summaryMsg);
      setTimeout(() => summaryMsg.delete().catch(() => {}), 10000);
    }
    return;
  }

  // ─── 3. Direct YouTube URL ────────────────────────────────────────
  if (youtube.YOUTUBE_RE.test(query)) {
    const info = await youtube.getInfo(query);
    if (!info) {
      await reply('❌ Could not load that YouTube URL.');
      cleanupReply(5000);
      return;
    }

    info.requestedBy = member.displayName || member.user.username;

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection || queue.connection.state.status === VoiceConnectionStatus.Destroyed || queue.connection.state.status === VoiceConnectionStatus.Disconnected) {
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
      await cleanupReply();
      const queuedCard = buildAddedToQueueEmbed(info, queue.tracks.length);
      const qMsg = await channel.send({ embeds: [queuedCard] }).catch(() => {});
      if (qMsg) setTimeout(() => qMsg.delete().catch(() => {}), 10000);
    }
    return;
  }

  // ─── 4. Plain Text Search → YouTube → Dropdown ───────────────────
  let results;
  try {
    results = await youtube.searchMany(query, 5);
  } catch (err) {
    console.error('[youtube:search:error]', err.message);
    results = [];
  }

  if (!results || results.length === 0) {
    await reply(`❌ No results found for **${query}**`);
    cleanupReply(5000);
    return;
  }

  // ─── 4. Confident Match Check → Play Immediately ─────────────────
  const hasDirectMatch = results.length === 1 || isStrongMatch(query, results[0]);

  if (hasDirectMatch) {
    const track = results[0];
    track.requestedBy = member?.displayName || member?.user?.username || 'User';

    const queue = getOrCreateQueue(member.guild.id);
    if (!queue.connection || queue.connection.state.status === VoiceConnectionStatus.Destroyed || queue.connection.state.status === VoiceConnectionStatus.Disconnected) {
      await queue.connect(voice, channel);
    }

    const wasPlaying =
      (queue.player.state.status === AudioPlayerStatus.Playing ||
       queue.player.state.status === AudioPlayerStatus.Buffering ||
       queue.player.state.status === AudioPlayerStatus.Paused) &&
      queue.nowPlaying();

    await queue.enqueue([track], channel);

    if (!wasPlaying) {
      await cleanupReply();
    } else {
      await cleanupReply();
      const queuedCard = buildAddedToQueueEmbed(track, queue.tracks.length);
      const qMsg = await channel.send({ embeds: [queuedCard] }).catch(() => {});
      if (qMsg) setTimeout(() => qMsg.delete().catch(() => {}), 10000);
    }
    return;
  }

  // ─── 5. No Confident Match → Show Option Songs Dropdown ───────────
  const numEmojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

  // Build the select-menu options (encoded value to bypass rate-limited metadata fetching)
  const options = results.map((r, i) => {
    let value = r.url;
    const match = r.url.match(youtube.YOUTUBE_RE);
    if (match) {
      const vid = match[1];
      value = `yt:${vid}|||${r.title}`;
    }
    const emoji = numEmojis[i] || '🎵';
    const durBadge = r.duration ? ` [${formatDur(r.duration)}]` : '';
    return new StringSelectMenuOptionBuilder()
      .setEmoji(emoji)
      .setLabel((r.title || 'Unknown').substring(0, 100))
      .setDescription(`${(r.artist || 'YouTube').substring(0, 75)}${durBadge}`.substring(0, 100))
      .setValue(value.substring(0, 100));
  });

  const menu = new StringSelectMenuBuilder()
    .setCustomId(`play_search_select:${interaction?.user?.id ?? member?.user?.id ?? '0'}`)
    .setPlaceholder('🎵 Choose a track to play…')
    .addOptions(options);

  const row = new ActionRowBuilder().addComponents(menu);

  const resultCards = results.map((r, i) => {
    const title = r.title.length > 55 ? r.title.slice(0, 52) + '…' : r.title;
    const artist = (r.artist || 'YouTube').length > 35 ? (r.artist || 'YouTube').slice(0, 32) + '…' : (r.artist || 'YouTube');
    const dur = r.duration ? ` • ⏱️ \`${formatDur(r.duration)}\`` : '';
    return `\`${i + 1}\` **[${title}](${r.url})**\n   > 👤 \`${artist}\`${dur}`;
  }).join('\n\n');

  const embed = new EmbedBuilder()
    .setAuthor({
      name: 'Track Search',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3043/3043665.png',
    })
    .setTitle(`🔍 Search Results for "${query.length > 50 ? query.slice(0, 47) + '…' : query}"`)
    .setColor(COLORS.PRIMARY)
    .setDescription(
      `Select a track from the dropdown below to instantly stream in high quality:\n\n${resultCards}`
    )
    .setFooter({ text: '⏱️ Selection expires in 30 seconds • Select a track below' });

  // Transform the "🔍 Searching..." reply into the results dropdown
  if (interaction) {
    await interaction.editReply({ content: ' ', embeds: [embed], components: [row] });
    // Auto-expire the dropdown after 30 seconds if nobody picks
    setTimeout(() => interaction.deleteReply().catch(() => {}), 30_000);
  } else if (searchStatusMsg && typeof searchStatusMsg.edit === 'function') {
    await searchStatusMsg.edit({ content: ' ', embeds: [embed], components: [row] });
    setTimeout(() => searchStatusMsg.delete().catch(() => {}), 30_000);
  } else {
    await reply({ embeds: [embed], components: [row] });
  }
}

module.exports = { data, execute };
