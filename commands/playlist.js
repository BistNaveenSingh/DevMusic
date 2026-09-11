/**
 * /playlist — Manage and play personal cloud playlists backed by MongoDB.
 *
 * Subcommands:
 *   /playlist save <name>                 — Save current queue as a new playlist
 *   /playlist load [name] [track]         — Load and play a saved playlist (by name or index e.g. 1)
 *   /playlist list                        — Interactive list of saved playlists
 *   /playlist show [name]                 — View tracks inside a playlist
 *   /playlist addcurrent <name>           — Add currently playing track to playlist
 *   /playlist delete <name>               — Delete a saved playlist
 *   /playlist search <name> [query]       — Search & jump to track in a playlist
 */

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const db = require('../lib/db');
const { getQueue, getOrCreateQueue } = require('../lib/player');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('playlist')
  .setDescription('Manage and play your saved playlists')
  .addSubcommand(sub =>
    sub
      .setName('save')
      .setDescription('Save the current queue as a new playlist')
      .addStringOption(o => o.setName('name').setDescription('Name for your playlist').setRequired(true))
  )
  .addSubcommand(sub =>
    sub
      .setName('load')
      .setDescription('Load and play a saved playlist')
      .addStringOption(o =>
        o
          .setName('name')
          .setDescription('Choose a playlist from the list (or playlist number like 1)')
          .setAutocomplete(true)
          .setRequired(false)
      )
      .addIntegerOption(o =>
        o
          .setName('track')
          .setDescription('Starting track number to play (e.g. 2 for 2nd song)')
          .setMinValue(1)
          .setRequired(false)
      )
  )
  .addSubcommand(sub =>
    sub.setName('list').setDescription('List your saved playlists with instant play dropdown')
  )
  .addSubcommand(sub =>
    sub
      .setName('show')
      .setDescription('View tracks in a playlist')
      .addStringOption(o =>
        o
          .setName('name')
          .setDescription('Choose a playlist to inspect (or number like 1)')
          .setAutocomplete(true)
          .setRequired(false)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName('addcurrent')
      .setDescription('Add the currently playing track to a playlist')
      .addStringOption(o =>
        o
          .setName('name')
          .setDescription('Target playlist name')
          .setAutocomplete(true)
          .setRequired(true)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName('delete')
      .setDescription('Delete a saved playlist')
      .addStringOption(o =>
        o
          .setName('name')
          .setDescription('Playlist to delete (or number like 1)')
          .setAutocomplete(true)
          .setRequired(true)
      )
  )
  .addSubcommand(sub =>
    sub
      .setName('search')
      .setDescription('Search for and play a specific track from a playlist')
      .addStringOption(o =>
        o
          .setName('name')
          .setDescription('Choose a playlist to search')
          .setAutocomplete(true)
          .setRequired(true)
      )
      .addStringOption(o =>
        o
          .setName('query')
          .setDescription('Track name to search for (optional)')
          .setRequired(false)
      )
  );

/** Autocomplete handler for Discord search */
async function autocomplete(interaction) {
  try {
    const focusedValue = interaction.options.getFocused().toLowerCase();
    const playlists = await db.listPlaylists(interaction.user.id);
    if (!playlists || playlists.length === 0) {
      return interaction.respond([]);
    }

    const filtered = playlists
      .filter(p => p.name.toLowerCase().includes(focusedValue))
      .slice(0, 25);

    await interaction.respond(
      filtered.map(p => ({
        name: `📁 ${p.name} (${p.tracks.length} tracks)`,
        value: p.name,
      }))
    );
  } catch (err) {
    console.error('[playlist:autocomplete]', err.message);
  }
}

async function execute({ member, channel, reply, options }) {
  const userId = member.id ?? member.user?.id;
  const sub = options.subcommand;

  switch (sub) {
    case 'save': {
      const name = options.name;
      const q = getQueue(member.guild.id);
      if (!q || q.tracks.length === 0) return reply('❌ The queue is empty — nothing to save.');
      await db.savePlaylist(userId, name, q.tracks);
      reply(`✅ Saved **${q.tracks.length}** tracks as **${name}** in your cloud playlists!`);
      break;
    }

    case 'load': {
      const playlistName = options.name;
      const playlistIndex = options.playlistIndex ?? options.index;
      const trackIndex = options.trackIndex ?? options.track ?? 1;

      const playlists = await db.listPlaylists(userId);
      if (!playlists || playlists.length === 0) {
        return reply('📭 You have no saved playlists yet. Use `/playlist save <name>` or `m!pl save <name>` to create one!');
      }

      let selectedPlaylist = null;

      // 1. Resolve by numeric index if playlistIndex was specified or if name is a pure number
      if (typeof playlistIndex === 'number' && !isNaN(playlistIndex)) {
        if (playlistIndex < 1 || playlistIndex > playlists.length) {
          return reply(`❌ Playlist **#${playlistIndex}** does not exist. You have **${playlists.length}** saved playlist${playlists.length === 1 ? '' : 's'} (use \`m!pl list\` to view).`);
        }
        selectedPlaylist = playlists[playlistIndex - 1];
      } else if (playlistName && /^\d+$/.test(playlistName.trim())) {
        const num = parseInt(playlistName.trim(), 10);
        if (num >= 1 && num <= playlists.length) {
          selectedPlaylist = playlists[num - 1];
        }
      }

      // 2. Resolve by playlist name
      if (!selectedPlaylist && playlistName) {
        selectedPlaylist = playlists.find(p => p.name.toLowerCase() === playlistName.toLowerCase())
          || playlists.find(p => p.name.toLowerCase().startsWith(playlistName.toLowerCase()));
      }

      // 3. If no playlist could be determined, show dropdown
      if (!selectedPlaylist) {
        if (playlistName) {
          return reply(`❌ No playlist named **${playlistName}** found. Use \`m!pl list\` to view your playlists.`);
        }

        const selectMenu = new StringSelectMenuBuilder()
          .setCustomId(`playlist_load_select:${userId}`)
          .setPlaceholder('📁 Select a playlist to play…')
          .addOptions(
            playlists.slice(0, 25).map((p, i) =>
              new StringSelectMenuOptionBuilder()
                .setLabel(`${i + 1}. ${p.name}`.slice(0, 100))
                .setDescription(`${p.tracks.length} tracks`.slice(0, 100))
                .setValue(p.name)
                .setEmoji('🎵')
            )
          );

        const row = new ActionRowBuilder().addComponents(selectMenu);
        const embed = new EmbedBuilder()
          .setTitle('📂 Your Cloud Playlists')
          .setDescription('Select a playlist below to start playing immediately:')
          .setColor(COLORS.PRIMARY || 0x2B2D31);

        return reply({
          embeds: [embed],
          components: [row],
        });
      }

      const tracks = selectedPlaylist.tracks;
      if (!tracks || tracks.length === 0) {
        return reply(`❌ Playlist **${selectedPlaylist.name}** is empty.`);
      }

      // Validate trackIndex
      const numTracks = tracks.length;
      if (trackIndex < 1 || trackIndex > numTracks) {
        return reply(`❌ Song **#${trackIndex}** does not exist in playlist **${selectedPlaylist.name}** (it has **${numTracks}** songs).`);
      }

      const voice = member.voice?.channel;
      if (!voice) return reply('❌ Join a voice channel first!');

      const q = getOrCreateQueue(member.guild.id);
      if (!q.connection) await q.connect(voice, channel);

      const requesterName = member.displayName || member.user?.username || 'User';
      const clonedTracks = tracks.map(t => ({
        title: t.title,
        artist: t.artist,
        url: t.url,
        duration: t.duration,
        thumbnail: t.thumbnail,
        requestedBy: requesterName,
        playlistName: selectedPlaylist.name,
      }));

      const startIndex = q.tracks.length;
      q.tracks.push(...clonedTracks);

      // Set current to the requested song in this playlist and play immediately
      q.current = startIndex + (trackIndex - 1);
      await q.play();

      const targetTrack = clonedTracks[trackIndex - 1];
      if (trackIndex > 1) {
        return reply(`▶️ Playing **${targetTrack.title}** (song #${trackIndex}) from playlist **${selectedPlaylist.name}** (${numTracks} tracks queued)`);
      } else {
        return reply(`🎶 Loaded playlist **${selectedPlaylist.name}** (${numTracks} tracks) starting with **${targetTrack.title}**`);
      }
    }

    case 'list': {
      const playlists = await db.listPlaylists(userId);
      if (!playlists || playlists.length === 0) {
        return reply('📭 You have no saved playlists yet. Use `/playlist save <name>` while listening to music!');
      }

      const lines = playlists.map((p, i) => `**${i + 1}.** 📁 **${p.name}** — \`${p.tracks.length} tracks\``);

      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId(`playlist_load_select:${userId}`)
        .setPlaceholder('▶️ Pick a playlist to play now…')
        .addOptions(
          playlists.slice(0, 25).map(p =>
            new StringSelectMenuOptionBuilder()
              .setLabel(p.name.slice(0, 100))
              .setDescription(`${p.tracks.length} tracks`)
              .setValue(p.name)
              .setEmoji('▶️')
          )
        );

      const row = new ActionRowBuilder().addComponents(selectMenu);

      const embed = new EmbedBuilder()
        .setAuthor({
          name: `${member.displayName || member.user.username}'s Playlists`,
          iconURL: member.user?.displayAvatarURL?.() || 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
        })
        .setTitle(`📋 Saved Playlists (${playlists.length})`)
        .setDescription(lines.join('\n') + '\n\n*Choose a playlist below to load and play:*')
        .setColor(COLORS.PRIMARY || 0x2B2D31)
        .setFooter({ text: 'DevMusic Cloud Database • m!pl <num> [song_num] to play' });

      return reply({ embeds: [embed], components: [row] });
    }

    case 'show': {
      let name = options.name;
      const index = options.index;

      const playlists = await db.listPlaylists(userId);
      if (!playlists || playlists.length === 0) return reply('📭 You have no saved playlists.');

      if (index && typeof index === 'number') {
        if (index >= 1 && index <= playlists.length) {
          name = playlists[index - 1].name;
        }
      } else if (name && /^\d+$/.test(name.trim())) {
        const num = parseInt(name.trim(), 10);
        if (num >= 1 && num <= playlists.length) {
          name = playlists[num - 1].name;
        }
      } else if (!name) {
        name = playlists[0].name;
      }

      const tracks = await db.showPlaylist(userId, name);
      if (!tracks || tracks.length === 0) return reply(`❌ No playlist named **${name}** found.`);

      const lines = tracks.slice(0, 15).map((t, i) => `\`${i + 1}.\` [${t.title}](${t.url}) — \`${t.artist}\``);
      const extra = tracks.length > 15 ? `\n*…and ${tracks.length - 15} more tracks*` : '';

      const embed = new EmbedBuilder()
        .setTitle(`📁 Playlist: ${name}`)
        .setDescription(lines.join('\n') + extra)
        .setFooter({ text: `${tracks.length} tracks • MongoDB • m!pl load ${name} [num]` })
        .setColor(COLORS.PRIMARY || 0x2B2D31);

      return reply({ embeds: [embed] });
    }

    case 'addcurrent': {
      const name = options.name;
      const q = getQueue(member.guild.id);
      const track = q?.nowPlaying();
      if (!track) return reply('❌ Nothing is playing right now.');
      await db.addToPlaylist(userId, name, track);
      return reply(`✅ Added **${track.title}** to **${name}**`);
    }

    case 'delete': {
      let name = options.name;
      const index = options.index;

      if (index && typeof index === 'number') {
        const playlists = await db.listPlaylists(userId);
        if (playlists && playlists[index - 1]) {
          name = playlists[index - 1].name;
        }
      } else if (name && /^\d+$/.test(name.trim())) {
        const num = parseInt(name.trim(), 10);
        const playlists = await db.listPlaylists(userId);
        if (playlists && playlists[num - 1]) {
          name = playlists[num - 1].name;
        }
      }

      if (!name) return reply('❌ Specify a playlist name or number to delete (e.g. `m!pl delete 1`).');

      const ok = await db.deletePlaylist(userId, name);
      if (!ok) return reply(`❌ No playlist named **${name}** found.`);
      return reply(`🗑️ Deleted playlist **${name}**.`);
    }

    case 'search': {
      const name = options.name;
      const query = options.query?.toLowerCase() || '';

      const tracks = await db.showPlaylist(userId, name);
      if (!tracks || tracks.length === 0) return reply(`❌ No playlist named **${name}** found.`);

      const filtered = query
        ? tracks.filter(t => t.title.toLowerCase().includes(query) || t.artist.toLowerCase().includes(query))
        : tracks;

      if (filtered.length === 0) {
        return reply(`❌ No tracks matching "**${query}**" found in **${name}**.`);
      }

      const matchOptions = filtered.slice(0, 25).map(t => {
        const originalIndex = tracks.findIndex(tr => tr.url === t.url);
        return new StringSelectMenuOptionBuilder()
          .setLabel(t.title.slice(0, 100))
          .setDescription(t.artist.slice(0, 100))
          .setValue(`${name.slice(0, 80)}::${originalIndex}`)
          .setEmoji('▶️');
      });

      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId(`playlist_search_select:${userId}`)
        .setPlaceholder('▶️ Choose a track to play…')
        .addOptions(matchOptions);

      const row = new ActionRowBuilder().addComponents(selectMenu);
      const embed = new EmbedBuilder()
        .setTitle(`🔍 Search results in ${name}`)
        .setDescription(`Found **${filtered.length}** matching track${filtered.length === 1 ? '' : 's'}. Choose below to play:`)
        .setColor(COLORS.PRIMARY || 0x2B2D31);

      return reply({
        embeds: [embed],
        components: [row],
      });
    }
  }
}

module.exports = { data, execute, autocomplete };
