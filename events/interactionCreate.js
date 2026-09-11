/**
 * Event: interactionCreate
 * Routes slash commands, autocomplete, panel buttons, modals, and dropdown selections.
 */

const {
  AttachmentBuilder,
  MessageFlags,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} = require('discord.js');
const { getQueue, getOrCreateQueue } = require('../lib/player');
const { updatePanel, toggleLyrics } = require('../lib/panel');
const { COLORS } = require('../lib/theme');
const youtube = require('../lib/youtube');
const db = require('../lib/db');

const DISCORD_REPLY_TIMEOUT = 25000;
const DISCORD_FOLLOWUP_TIMEOUT = 10000;
const COMMAND_TIMEOUT = 300000; // 5 minutes for normal commands
const EXEMPT_FROM_TIMEOUT = new Set(['play', 'playlist']); // These manage their own lifecycle

function withTimeout(promise, ms, timeoutMessage) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(timeoutMessage)), ms)
    ),
  ]);
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    console.log(
      `[interactionCreate] Interaction received: type=${interaction.type} | commandName=${interaction.commandName || 'N/A'} | customId=${interaction.customId || 'N/A'} | user=${interaction.user?.tag} (${interaction.user?.id}) | guild=${interaction.guildId} | interactionId=${interaction.id} | appId=${interaction.applicationId}`
    );

    try {
      // ─── Autocomplete ───
      if (interaction.isAutocomplete()) {
        console.log(`[interaction:autocomplete] Autocomplete triggered for /${interaction.commandName}`);
        const command = interaction.client.commands.get(interaction.commandName);
        if (command && typeof command.autocomplete === 'function') {
          try {
            await command.autocomplete(interaction);
          } catch (err) {
            console.error(`[interaction:autocomplete:error] Failed for /${interaction.commandName}:`, err.message);
          }
        }
        return;
      }

      // ─── Modal Submissions ───
      if (interaction.isModalSubmit()) {
        console.log(`[interaction:modalSubmit] Modal submitted: customId=${interaction.customId}`);
        if (interaction.customId === 'modal_create_playlist_add') {
          const playlistName = interaction.fields.getTextInputValue('playlist_name_input').trim();
          if (!playlistName) {
            return interaction.reply({}).catch(() => { });
          }

          const q = getQueue(interaction.guildId);
          const track = q?.nowPlaying();
          if (!track) {
            return interaction.reply({}).catch(() => { });
          }

          await db.addToPlaylist(interaction.user.id, playlistName, track);

          return interaction.reply({}).catch(() => { });
        }
      }

      // ─── Slash Commands ───
      if (interaction.isChatInputCommand()) {
        console.log(
          `[slash:start] /${interaction.commandName} invoked by ${interaction.user?.tag} in guild ${interaction.guildId} [interactionId=${interaction.id}, appId=${interaction.applicationId}]`
        );

        const command = interaction.client.commands.get(interaction.commandName);
        if (!command) {
          console.warn(`[slash:commandNotFound] Command /${interaction.commandName} was not found in registered commands.`);
          try {
            if (!interaction.deferred && !interaction.replied) {
              await interaction.reply({
                content: `❌ Command \`/${interaction.commandName}\` is not recognized.`,
                flags: MessageFlags.Ephemeral,
              });
            } else {
              await interaction.editReply({
                content: `❌ Command \`/${interaction.commandName}\` is not recognized.`,
              });
            }
          } catch (err) {
            console.error(`[slash:commandNotFound:error] Failed to respond:`, err.message);
          }
          return;
        }

        // Trace: deferReply()
        console.log(
          `[slash:deferReply:before] Deferring reply for /${interaction.commandName}... [interactionId=${interaction.id}, tokenPrefix=${interaction.token ? interaction.token.slice(0, 10) : 'none'}]`
        );
        // Track whether deferReply() failed — Discord may still have processed the
        // request even though it threw (10062 + 40060 race condition). If so,
        // replyFn must use editReply() instead of reply().
        let deferFailed = false;
        try {
          await interaction.deferReply();
          console.log(
            `[slash:deferReply:after] Successfully deferred reply for /${interaction.commandName} [deferred=${interaction.deferred}]`
          );
        } catch (deferErr) {
          deferFailed = true;
          console.error(`[slash:deferReply:error] Failed to defer reply for /${interaction.commandName}:`, deferErr.message);
        }

        const opts = {};
        const sub = interaction.options.getSubcommand(false);
        if (sub) opts.subcommand = sub;

        for (const opt of interaction.options.data) {
          if (opt.type === 1) {
            for (const subOpt of opt.options ?? []) {
              opts[subOpt.name] = subOpt.value;
            }
          } else {
            opts[opt.name] = opt.value;
          }
        }

        let hasReplied = false;

        // Trace: reply() → interaction.editReply()
        const replyFn = async (content) => {
          console.log(`[slash:reply:before] reply() called for /${interaction.commandName}`);
          const payload = typeof content === 'string' ? { content } : content;

          // Use editReply when:
          //  a) discord.js confirmed deferred/replied, OR
          //  b) deferReply() threw but Discord may have processed it anyway (race: 10062→40060), OR
          //  c) already replied previously (allowing status message updates)
          if (interaction.deferred || interaction.replied || hasReplied || deferFailed) {
            console.log(
              `[slash:editReply:before] Calling interaction.editReply() for /${interaction.commandName}... [deferred=${interaction.deferred}, replied=${interaction.replied}, deferFailed=${deferFailed}]`
            );
            try {
              const res = await withTimeout(
                interaction.editReply(payload),
                DISCORD_REPLY_TIMEOUT,
                `interaction.editReply() timed out after ${DISCORD_REPLY_TIMEOUT}ms for /${interaction.commandName}`
              );
              console.log(`[slash:editReply:after] interaction.editReply() succeeded for /${interaction.commandName}`);
              hasReplied = true;
              return res;
            } catch (editErr) {
              console.error('[slash:editReply:error]', editErr.message);
              // editReply failed — try followUp as last resort
              try {
                const followUpRes = await withTimeout(
                  interaction.followUp(payload),
                  DISCORD_FOLLOWUP_TIMEOUT,
                  `interaction.followUp() timed out after ${DISCORD_FOLLOWUP_TIMEOUT}ms for /${interaction.commandName}`
                );
                console.log(`[slash:followUp:after] Sent followUp for /${interaction.commandName}`);
                hasReplied = true;
                return followUpRes;
              } catch (followUpErr) {
                console.error(`[slash:followUp:error]`, followUpErr.message);
              }
            }
          } else {
            // Not deferred/replied yet — use a fresh reply()
            console.log(
              `[slash:reply:direct:before] Calling interaction.reply() for /${interaction.commandName}... [interactionId=${interaction.id}]`
            );
            try {
              const res = await withTimeout(
                interaction.reply(payload),
                DISCORD_REPLY_TIMEOUT,
                `interaction.reply() timed out after ${DISCORD_REPLY_TIMEOUT}ms for /${interaction.commandName}`
              );
              console.log(`[slash:reply:direct:after] interaction.reply() succeeded for /${interaction.commandName}`);
              hasReplied = true;
              return res;
            } catch (replyErr) {
              console.error('[slash:reply:direct:error]', replyErr.message);
              // If Discord says "already acknowledged" (40060), fall back to editReply
              if (replyErr.code === 40060) {
                console.log(`[slash:reply:direct:fallback] 40060 detected — trying editReply instead`);
                try {
                  const res = await withTimeout(interaction.editReply(payload), DISCORD_REPLY_TIMEOUT, 'editReply fallback timed out');
                  hasReplied = true;
                  return res;
                } catch (editFallbackErr) {
                  console.error('[slash:reply:direct:editFallback:error]', editFallbackErr.message);
                }
              }
            }
          }
        };

        // Ensure member object safely has guild reference attached
        const member = interaction.member;
        if (member && !member.guild && interaction.guild) {
          member.guild = interaction.guild;
        }

        // Trace: command.execute()
        console.log(`[slash:execute:before] Executing command.execute() for /${interaction.commandName} with options:`, JSON.stringify(opts));
        try {
          const executeArgs = {
            query: opts.query ?? opts.name ?? '',
            member: member,
            guild: interaction.guild,
            guildId: interaction.guildId,
            channel: interaction.channel,
            reply: replyFn,
            options: opts,
            interaction: interaction,
          };

          // Exempt long-running commands (play, playlist) from timeout
          // — they manage their own lifecycle with loading sessions
          if (EXEMPT_FROM_TIMEOUT.has(interaction.commandName)) {
            await command.execute(executeArgs);
          } else {
            await withTimeout(
              command.execute(executeArgs),
              COMMAND_TIMEOUT,
              `/${interaction.commandName} timed out after ${COMMAND_TIMEOUT}ms`
            );
          }
          console.log(`[slash:execute:after] Successfully finished command.execute() for /${interaction.commandName}`);
        } catch (err) {
          console.error(`[slash:execute:error] Unhandled error during /${interaction.commandName} execution:`, err);
          await replyFn('❌ An unexpected error occurred while running this command.');
        }

        // Auto-delete feedback slash command replies after 10 seconds to keep channel clean
        const feedbackCmds = new Set(['skip', 'pause', 'resume', 'volume', 'loop', 'shuffle', 'previous', 'stop', 'skipto', 'ping']);
        const isQueueJump = interaction.commandName === 'queue' && Boolean(opts.jump || opts.track);
        const isPlaylistFeedback = interaction.commandName === 'playlist' && ['addcurrent', 'delete'].includes(sub);
        if (feedbackCmds.has(interaction.commandName) || isQueueJump || isPlaylistFeedback) {
          setTimeout(() => {
            interaction.deleteReply().catch(() => {});
          }, 10000);
        }

        // Safety fallback: if command finished without sending a reply and interaction is still deferred/unanswered
        if (!hasReplied && (interaction.deferred || !interaction.replied)) {
          console.warn(`[slash:fallback] Command /${interaction.commandName} completed without calling reply(). Sending fallback response.`);
          await replyFn('✅ Done.');
        }
        return;
      }

      // ─── Dropdown Menus ───
      if (interaction.isStringSelectMenu()) {
        console.log(`[interaction:selectMenu] Select menu interaction: customId=${interaction.customId}`);

        // ─── Panel Filters Dropdown ───
        if (interaction.customId === 'panel_filters') {
          const selected = interaction.values[0];
          const q = getQueue(interaction.guildId);

          switch (selected) {
            case 'filter_lyrics': {
              await interaction.deferUpdate().catch(() => { });
              if (q) await toggleLyrics(q);
              return;
            }

            case 'filter_playlists': {
              const playlists = await db.listPlaylists(interaction.user.id);
              if (!playlists || playlists.length === 0) {
                return interaction.reply({
                  content: '📭 You do not have any saved playlists yet. Use `/playlist create <name>` or save songs from this menu!',
                  flags: MessageFlags.Ephemeral,
                }).catch(() => { });
              }

              const selectMenu = new StringSelectMenuBuilder()
                .setCustomId(`playlist_load_select:${interaction.user.id}`)
                .setPlaceholder('▶️ Choose a playlist to play…')
                .addOptions(
                  playlists.slice(0, 25).map(p =>
                    new StringSelectMenuOptionBuilder()
                      .setLabel(p.name.slice(0, 100))
                      .setDescription(`${p.tracks.length} tracks`)
                      .setValue(p.name)
                      .setEmoji('📁')
                  )
                );

              const row = new ActionRowBuilder().addComponents(selectMenu);
              const embed = new EmbedBuilder()
                .setAuthor({
                  name: 'DevMusic Cloud Playlists',
                  iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
                })
                .setTitle('📂 Your Saved Playlists')
                .setDescription(
                  playlists.map((p, i) => `\`${i + 1}.\` 📁 **${p.name}** — \`${p.tracks.length} tracks\``).join('\n') +
                  '\n\n*Select a playlist below to start playback:*'
                )
                .setColor(COLORS.PRIMARY);

              return interaction.reply({ embeds: [embed], components: [row], flags: MessageFlags.Ephemeral }).catch(() => { });
            }

            case 'filter_add_playlist': {
              if (!q || !q.nowPlaying()) {
                return interaction.reply({
                  content: '❌ Nothing is currently playing to add!',
                  flags: MessageFlags.Ephemeral,
                }).catch(() => { });
              }

              const track = q.nowPlaying();
              const playlists = await db.listPlaylists(interaction.user.id);

              if (!playlists || playlists.length === 0) {
                const modal = new ModalBuilder()
                  .setCustomId('modal_create_playlist_add')
                  .setTitle('Create Playlist & Save Song');

                const nameInput = new TextInputBuilder()
                  .setCustomId('playlist_name_input')
                  .setLabel('Playlist Name')
                  .setPlaceholder('e.g. My Favorites, Phonk, Chill Vibes')
                  .setStyle(TextInputStyle.Short)
                  .setRequired(true);

                modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
                return interaction.showModal(modal);
              }

              const selectMenu = new StringSelectMenuBuilder()
                .setCustomId(`playlist_add_select:${interaction.user.id}`)
                .setPlaceholder('❤️ Choose playlist to add song to…')
                .addOptions(
                  playlists.slice(0, 25).map(p =>
                    new StringSelectMenuOptionBuilder()
                      .setLabel(p.name.slice(0, 100))
                      .setDescription(`Currently ${p.tracks.length} tracks`)
                      .setValue(p.name)
                      .setEmoji('📁')
                  )
                );

              const row = new ActionRowBuilder().addComponents(selectMenu);
              return interaction.reply({
                content: `💾 Choose a playlist to save **${track.title}**:`,
                components: [row],
                flags: MessageFlags.Ephemeral,
              }).catch(() => { });
            }

            case 'filter_watch': {
              const track = q?.nowPlaying();
              const url = track?.url || 'https://music.youtube.com';
              return interaction.reply({
                content: `📺 **Watch on YouTube:** ${url}`,
                flags: MessageFlags.Ephemeral,
              }).catch(() => { });
            }

            case 'filter_queue_peek': {
              if (!q || q.tracks.length === 0) {
                return interaction.reply({ content: '❌ The queue is empty.', flags: MessageFlags.Ephemeral }).catch(() => { });
              }
              const upcoming = q.tracks.slice(q.current + 1, q.current + 6);
              const peekList = upcoming.length > 0
                ? upcoming.map((t, i) => `**${i + 1}.** [${t.title}](${t.url}) — \`${t.artist || 'Unknown'}\``).join('\n')
                : '*No upcoming tracks — this is the last song.*';

              const peekEmbed = new EmbedBuilder()
                .setTitle('📑 Upcoming Tracks (Quick Peek)')
                .setColor(COLORS.PRIMARY)
                .setDescription(
                  `▶️ **Now Playing:** [${q.nowPlaying()?.title}](${q.nowPlaying()?.url})\n\n` +
                  `**Up Next:**\n${peekList}\n\n` +
                  `*Total in queue: ${q.tracks.length} tracks • Use /queue for the full paginated list*`
                );

              return interaction.reply({ embeds: [peekEmbed], flags: MessageFlags.Ephemeral }).catch(() => { });
            }

            case 'filter_refresh': {
              await interaction.deferUpdate().catch(() => { });
              if (q) await updatePanel(q);
              return;
            }

            case 'filter_prev': {
              await interaction.deferUpdate().catch(() => { });
              if (q) q.previous();
              return;
            }

            case 'filter_vol_up': {
              await interaction.deferUpdate().catch(() => { });
              if (q) {
                q.adjustVolume(10);
                await updatePanel(q);
              }
              return;
            }

            case 'filter_vol_down': {
              await interaction.deferUpdate().catch(() => { });
              if (q) {
                q.adjustVolume(-10);
                await updatePanel(q);
              }
              return;
            }
          }
          return;
        }

        // ─── Help Category Selection ───
        if (interaction.customId === 'help_category_select') {
          const selected = interaction.values[0];
          const prefix = process.env.PREFIX || 'm!';
          const { buildMainHelpEmbed, COMMAND_DETAILS } = require('../commands/help');

          if (selected === 'cat_all') {
            const embed = buildMainHelpEmbed(prefix);
            return interaction.update({ embeds: [embed] }).catch(() => { });
          }

          let catName = 'Commands';
          let fieldMap = [];
          if (selected === 'cat_playback') {
            catName = '🎵 Playback Commands';
            fieldMap = ['play', 'pause', 'resume', 'skip', 'previous', 'stop'];
          } else if (selected === 'cat_queue') {
            catName = '📑 Queue & Playlists';
            fieldMap = ['queue', 'nowplaying', 'loop', 'shuffle', 'playlist'];
          } else if (selected === 'cat_audio') {
            catName = '🔊 Audio & Settings';
            fieldMap = ['volume', 'lyrics', 'clip'];
          } else if (selected === 'cat_info') {
            catName = 'ℹ️ General & Information';
            fieldMap = ['help', 'ping'];
          }

          const embed = new EmbedBuilder()
            .setColor(COLORS.PRIMARY)
            .setAuthor({
              name: catName,
              iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
            })
            .setTitle(`📖 ${catName}`)
            .setDescription(`The server prefix is \`${prefix}\` • Choose "All Commands" in the menu to return.`)
            .addFields(
              fieldMap.map(k => {
                const cmd = COMMAND_DETAILS[k];
                const aliasStr = cmd.aliases.length > 0 ? ` (aliases: ${cmd.aliases.map(a => `\`${prefix}${a}\``).join(', ')})` : '';
                return {
                  name: `\`${prefix}${cmd.name}\`${aliasStr}`,
                  value: `${cmd.description}\n> 📝 Usage: \`${cmd.usage}\``,
                  inline: false,
                };
              })
            )
            .setFooter({ text: `Prefix: ${prefix}` });

          return interaction.update({ embeds: [embed] }).catch(() => { });
        }

        // ─── Song Search Selection ───
        if (interaction.customId.startsWith('play_search_select')) {
          const [_, allowedUserId] = interaction.customId.split(':');
          if (allowedUserId && interaction.user.id !== allowedUserId) {
            return interaction.reply({
              content: '❌ Only the user who ran the search command can choose a track.',
              flags: MessageFlags.Ephemeral,
            }).catch(() => { });
          }

          const selectedValue = interaction.values[0];
          if (!selectedValue) return;

          await interaction.deferUpdate().catch(() => { });

          const voice = interaction.member?.voice?.channel;
          if (!voice) {
            return interaction.followUp({
              content: '❌ Join a voice channel first!',
              flags: MessageFlags.Ephemeral,
            });
          }

          // Build a track object from the spotify:track:Title|||Artist virtual URL
          let track;
          if (selectedValue.startsWith('spotify:')) {
            const payload = selectedValue.replace(/^spotify:[^:]+:/, '');
            const [title, artist] = payload.split('|||');
            track = {
              title: title || 'Unknown Title',
              artist: artist || 'Unknown Artist',
              url: selectedValue,
              duration: 0,
              thumbnail: null,
              requestedBy: interaction.member?.displayName || interaction.user.username,
              _spotifyQuery: `${title} ${artist || ''}`.trim(),
            };
          } else if (selectedValue.startsWith('yt:')) {
            const payload = selectedValue.substring(3);
            const [videoId, ...titleParts] = payload.split('|||');
            const title = titleParts.join('|||');
            track = {
              title: title || 'Unknown Title',
              artist: 'YouTube',
              url: `https://www.youtube.com/watch?v=${videoId}`,
              duration: 0,
              thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null,
              requestedBy: interaction.member?.displayName || interaction.user.username,
            };
          } else {
            // Fallback for any legacy YouTube URL values in cache
            track = await youtube.getInfo(selectedValue);
            if (track) {
              track.requestedBy = interaction.member?.displayName || interaction.user.username;
            }
          }

          if (!track) {
            return interaction.followUp({
              content: '❌ Could not load the selected track.',
              flags: MessageFlags.Ephemeral,
            });
          }

          const queue = getOrCreateQueue(interaction.guildId);
          if (!queue.connection) {
            await queue.connect(voice, interaction.channel);
          }

          await queue.enqueue([track], interaction.channel);

          try {
            await interaction.editReply({
              content: `🎶 Added **${track.title}** — ${track.artist} to queue!`,
              embeds: [],
              components: [],
            });
            setTimeout(() => {
              interaction.deleteReply().catch(() => { });
            }, 10000);
          } catch (err) {
            console.error('[search:editReply]', err.message);
          }
          return;
        }

        // ─── Playlist Search Selection ───
        if (interaction.customId.startsWith('playlist_search_select')) {
          const [_, allowedUserId] = interaction.customId.split(':');
          if (allowedUserId && interaction.user.id !== allowedUserId) {
            return interaction.reply({}).catch(() => { });
          }

          const value = interaction.values[0];
          if (!value) return;

          const [playlistName, indexStr] = value.split('::');
          const startIndex = parseInt(indexStr, 10);

          await interaction.deferUpdate().catch(() => { });

          const voice = interaction.member?.voice?.channel;
          if (!voice) {
            return interaction.followUp({
              content: '❌ Join a voice channel first!',
              flags: MessageFlags.Ephemeral,
            });
          }

          const playlists = await db.listPlaylists(interaction.user.id);
          const playlist = playlists.find(p => p.name.startsWith(playlistName));

          if (!playlist) {
            return interaction.followUp({
              content: `❌ Could not find playlist matching **${playlistName}**.`,
              flags: MessageFlags.Ephemeral,
            });
          }

          const tracks = playlist.tracks.slice(startIndex);
          if (!tracks || tracks.length === 0) {
            return interaction.followUp({
              content: `❌ Could not load tracks.`,
              flags: MessageFlags.Ephemeral,
            });
          }

          const queue = getOrCreateQueue(interaction.guildId);
          if (!queue.connection) {
            await queue.connect(voice, interaction.channel);
          }

          await queue.enqueue(tracks, interaction.channel);

          try {
            await interaction.editReply({
              content: `🎶 Playing **${tracks[0].title}** and queued the rest of **${playlist.name}**!`,
              embeds: [],
              components: [],
            });
            setTimeout(() => {
              interaction.deleteReply().catch(() => { });
            }, 10000);
          } catch (err) {
            console.error('[search_select:editReply]', err.message);
          }
          return;
        }

        // ─── Playlist Load Selection ───
        if (interaction.customId.startsWith('playlist_load_select')) {
          const [_, allowedUserId] = interaction.customId.split(':');
          if (allowedUserId && interaction.user.id !== allowedUserId) {
            return interaction.reply({}).catch(() => { });
          }

          const playlistName = interaction.values[0];
          if (!playlistName) return;

          await interaction.deferUpdate().catch(() => { });

          const voice = interaction.member?.voice?.channel;
          if (!voice) {
            return interaction.followUp({
              content: '❌ Join a voice channel first!',
              flags: MessageFlags.Ephemeral,
            });
          }

          const tracks = await db.loadPlaylist(interaction.user.id, playlistName);
          if (!tracks || tracks.length === 0) {
            return interaction.followUp({
              content: `❌ Could not load playlist **${playlistName}**.`,
              flags: MessageFlags.Ephemeral,
            });
          }

          const queue = getOrCreateQueue(interaction.guildId);
          if (!queue.connection) {
            await queue.connect(voice, interaction.channel);
          }

          const requesterName = interaction.member?.displayName || interaction.user?.username || 'User';
          for (const t of tracks) {
            t.requestedBy = requesterName;
            t.playlistName = playlistName;
          }

          await queue.enqueue(tracks, interaction.channel);

          try {
            await interaction.editReply({
              content: `🎶 Loaded and playing playlist **${playlistName}** (${tracks.length} tracks)!`,
              embeds: [],
              components: [],
            });
            setTimeout(() => {
              interaction.deleteReply().catch(() => { });
            }, 10000);
          } catch (err) {
            console.error('[playlist:editReply]', err.message);
          }
          return;
        }

        // ─── Add Current Song to Playlist Selection ───
        if (interaction.customId.startsWith('playlist_add_select')) {
          const selectedPlaylist = interaction.values[0];
          const q = getQueue(interaction.guildId);
          const track = q?.nowPlaying();

          if (!track) {
            return interaction.reply({}).catch(() => { });
          }

          await db.addToPlaylist(interaction.user.id, selectedPlaylist, track);

          return interaction.reply({}).catch(() => { });
        }
      }

      // ─── Panel Buttons ───
      if (interaction.isButton()) {
        console.log(`[interaction:button] Button clicked: customId=${interaction.customId} in guild ${interaction.guildId}`);
        const q = getQueue(interaction.guildId);

        if (!q) {
          return interaction.reply({}).catch(() => { });
        }

        await interaction.deferUpdate().catch(() => { });

        if (interaction.customId.startsWith('queue_page:')) {
          const page = parseInt(interaction.customId.split(':')[1], 10);
          const { buildQueuePage } = require('../commands/queue');
          const { embed, components } = buildQueuePage(q, page, interaction.guild);
          return interaction.editReply({ embeds: [embed], components }).catch(() => { });
        }

        switch (interaction.customId) {
          case 'panel_playpause': {
            const { AudioPlayerStatus } = require('@discordjs/voice');
            if (q.player.state.status === AudioPlayerStatus.Paused) {
              q.resume();
            } else {
              q.pause();
            }
            await updatePanel(q);
            break;
          }

          case 'panel_prev': {
            q.previous();
            break;
          }

          case 'panel_skip': {
            q.skip();
            break;
          }

          case 'panel_stop': {
            q.stop();
            await updatePanel(q);
            break;
          }

          case 'panel_loop': {
            q.cycleLoop();
            await updatePanel(q);
            break;
          }

          case 'panel_shuffle': {
            q.toggleShuffle();
            await updatePanel(q);
            break;
          }

          case 'panel_autoplay': {
            q.autoplay = !q.autoplay;
            await updatePanel(q);
            break;
          }

          case 'panel_vol_down': {
            q.adjustVolume(-10);
            await updatePanel(q);
            break;
          }

          case 'panel_vol_up': {
            q.adjustVolume(10);
            await updatePanel(q);
            break;
          }
        }
      }
    } catch (globalErr) {
      console.error('[interactionCreate:unhandledError]', globalErr);
      try {
        if (interaction.isRepliable()) {
          if (interaction.deferred || interaction.replied) {
            await interaction.editReply({ content: '❌ An unexpected error occurred.' }).catch(() => { });
          } else {
            await interaction.reply({ content: '❌ An unexpected error occurred.', flags: MessageFlags.Ephemeral }).catch(() => { });
          }
        }
      } catch (err) {
        console.error('[interactionCreate:errorReplyFailed]', err.message);
      }
    }
  },
};

