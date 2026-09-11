/**
 * /playlist — per-user saved playlists in MongoDB.
 *
 * Features:
 *   - Auto-complete for playlist names as you type
 *   - Interactive Select Menu (Dropdown) to pick and play playlists with 1 click
 *
 * Subcommands:
 *   save <name>       — save the current queue as a playlist
 *   load [name]       — load a saved playlist (or pick from dropdown)
 *   list              — list your saved playlists + instant play dropdown
 *   show [name]       — show tracks in a playlist
 *   addcurrent [name] — add the currently playing track to a playlist
 *   delete [name]     — delete a saved playlist
 */

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const { COLORS } = require('../lib/theme');
const { getQueue, getOrCreateQueue } = require('../lib/player');
const db = require('../lib/db');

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
          .setDescription('Choose a playlist from the list')
          .setAutocomplete(true)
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
          .setDescription('Choose a playlist to inspect')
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
          .setDescription('Playlist to delete')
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
  )
  .addSubcommand(sub =>
    sub
      .setName('resume')
      .setDescription('Resume your playlist from where you left off')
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
  const sub = options.subcommand || 'list';

  switch (sub) {
    case 'resume': {
      const resumeCmd = require('./resumeplaylist');
      return await resumeCmd.execute({ member, channel, reply });
    }

    case 'save': {
      const name = options.name;
      const q = getQueue(member.guild.id);
      if (!q || q.tracks.length === 0) return await reply('❌ The queue is empty — nothing to save.');

      // Reorder tracks: current → upcoming → already-played
      // so the saved playlist reflects the user's playback perspective
      const reordered = [
        ...q.tracks.slice(q.current),      // current + upcoming
        ...q.tracks.slice(0, q.current),    // already played (wrap around)
      ];

      await db.savePlaylist(userId, name, reordered);
      return await reply(`✅ Saved **${reordered.length}** tracks as **${name}** in your cloud playlists!`);
    }

    case 'load': {
      let name = options.name;
      const isIndex = options.index !== undefined || (name && /^\d+$/.test(name.trim()));

      if (isIndex) {
        const idx = options.index !== undefined ? options.index : parseInt(name.trim(), 10);
        const playlists = await db.listPlaylists(userId);
        if (!playlists || playlists.length === 0) {
          return reply('📭 You have no saved playlists yet. Use `m!playlist save <name>` while listening to create one!');
        }
        if (idx < 1 || idx > playlists.length) {
          return reply(`❌ Playlist **#${idx}** not found. You have **${playlists.length}** saved playlist(s). Type \`m!pl list\` to see them.`);
        }
        name = playlists[idx - 1].name;
      }

      // If user provided a name directly or resolved via index/autocomplete
      if (name) {
        const tracks = await db.loadPlaylist(userId, name);
        if (!tracks || tracks.length === 0) return reply(`❌ No playlist named **${name}** found.`);

        const voice = member.voice?.channel;
        if (!voice) return reply('❌ Join a voice channel first!');

        const q = getOrCreateQueue(member.guild.id);
        if (!q.connection) await q.connect(voice, channel);

        const requesterName = member.displayName || member.user?.username || 'User';
        for (const t of tracks) {
          t.requestedBy = requesterName;
          t.playlistName = name;
        }

        await q.enqueue(tracks, channel);
        return reply(`🎶 Loaded playlist **${name}** (${tracks.length} tracks)`);
      }

      // If no name was specified, show an interactive dropdown menu
      const playlists = await db.listPlaylists(userId);
      if (!playlists || playlists.length === 0) {
        return reply('📭 You have no saved playlists yet. Use `/playlist save <name>` to create one!');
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
        .setColor(COLORS.PRIMARY);

      return reply({
        embeds: [embed],
        components: [row],
      });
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
        .setColor(COLORS.PRIMARY)
        .setFooter({ text: 'DevMusic Cloud Database' });

      return reply({ embeds: [embed], components: [row] });
    }

    case 'show': {
      let name = options.name;

      if (options.index !== undefined || (name && /^\d+$/.test(name.trim()))) {
        const idx = options.index !== undefined ? options.index : parseInt(name.trim(), 10);
        const playlists = await db.listPlaylists(userId);
        if (playlists && playlists[idx - 1]) {
          name = playlists[idx - 1].name;
        }
      }

      if (!name) {
        const playlists = await db.listPlaylists(userId);
        if (!playlists || playlists.length === 0) return reply('📭 You have no saved playlists.');
        name = playlists[0].name;
      }

      const tracks = await db.showPlaylist(userId, name);
      if (!tracks || tracks.length === 0) return reply(`❌ No playlist named **${name}** found.`);

      const lines = tracks.slice(0, 15).map((t, i) => `\`${i + 1}.\` [${t.title}](${t.url}) — \`${t.artist}\``);
      const extra = tracks.length > 15 ? `\n*…and ${tracks.length - 15} more tracks*` : '';

      const embed = new EmbedBuilder()
        .setTitle(`📁 Playlist: ${name}`)
        .setDescription(lines.join('\n') + extra)
        .setFooter({ text: `${tracks.length} tracks • MongoDB` })
        .setColor(COLORS.PRIMARY);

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
      if (options.index !== undefined || (name && /^\d+$/.test(name.trim()))) {
        const idx = options.index !== undefined ? options.index : parseInt(name.trim(), 10);
        const playlists = await db.listPlaylists(userId);
        if (playlists && playlists[idx - 1]) {
          name = playlists[idx - 1].name;
        }
      }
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
        .setDescription(`Found **${filtered.length}** tracks.\n\n*Select a track below to play it and queue the rest of the playlist:*`)
        .setColor(COLORS.BLACK);

      return reply({ embeds: [embed], components: [row] });
    }

    default:
      return await reply('❌ Unknown subcommand.');
  }
}

module.exports = { data, execute, autocomplete };
