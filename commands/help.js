/**
 * /help [command] or m!help [command]
 * Comprehensive command catalog with interactive category filtering.
 */

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} = require('discord.js');
const { COLORS } = require('../lib/theme');

const data = new SlashCommandBuilder()
  .setName('help')
  .setDescription('View the command manual and guide')
  .addStringOption(opt =>
    opt
      .setName('command')
      .setDescription('Get detailed help for a specific command (e.g. play, queue, volume)')
      .setRequired(false)
  );

const COMMAND_DETAILS = {
  play: {
    name: 'play',
    aliases: ['p'],
    description: 'Play a track, album, or playlist from Spotify or YouTube, or search by song name.',
    usage: 'm!play <song name | Spotify link | YouTube link>  (or  m!p <query>)',
    examples: ['m!p Faded', 'm!play https://open.spotify.com/track/...', 'm!play https://youtube.com/watch?...'],
  },
  pause: {
    name: 'pause',
    aliases: [],
    description: 'Pause the current active audio playback.',
    usage: 'm!pause',
    examples: ['m!pause'],
  },
  resume: {
    name: 'resume',
    aliases: ['unpause'],
    description: 'Resume paused audio playback.',
    usage: 'm!resume',
    examples: ['m!resume'],
  },
  skip: {
    name: 'skip',
    aliases: ['s', 'next'],
    description: 'Skip the current track and begin playing the next song in queue.',
    usage: 'm!skip  (or  m!s)',
    examples: ['m!skip', 'm!s'],
  },
  previous: {
    name: 'previous',
    aliases: ['prev', 'back'],
    description: 'Go back and play the previous song in queue history.',
    usage: 'm!previous  (or  m!prev)',
    examples: ['m!previous', 'm!prev'],
  },
  stop: {
    name: 'stop',
    aliases: ['leave', 'dc', 'disconnect'],
    description: 'Stop music playback, clear queue, and disconnect bot from voice channel.',
    usage: 'm!stop',
    examples: ['m!stop', 'm!leave'],
  },
  queue: {
    name: 'queue',
    aliases: ['q'],
    description: 'Display interactive paginated list of all queued tracks or jump directly to a track number.',
    usage: 'm!queue [page]  (or  m!q <track_number> to play that song)',
    examples: ['m!queue', 'm!q', 'm!q 4'],
  },
  skipto: {
    name: 'skipto',
    aliases: ['jump', 'jumpto'],
    description: 'Jump directly to a specific song number in the queue.',
    usage: 'm!skipto <song_number>',
    examples: ['m!skipto 4', 'm!jump 2'],
  },
  nowplaying: {
    name: 'nowplaying',
    aliases: ['np'],
    description: 'Display cyber-noir live now-playing player dashboard.',
    usage: 'm!nowplaying  (or  m!np)',
    examples: ['m!nowplaying', 'm!np'],
  },
  volume: {
    name: 'volume',
    aliases: ['vol', 'v'],
    description: 'Adjust playback volume percentage between 0% and 200%.',
    usage: 'm!volume <0-200>',
    examples: ['m!vol 80', 'm!vol 120', 'm!volume 100'],
  },
  loop: {
    name: 'loop',
    aliases: ['l', 'repeat'],
    description: 'Cycle loop mode between Off, Track (repeat single), and Queue (repeat all).',
    usage: 'm!loop  (or  m!loop <off|track|queue>)',
    examples: ['m!loop', 'm!loop track', 'm!loop queue', 'm!loop off'],
  },
  shuffle: {
    name: 'shuffle',
    aliases: ['sh'],
    description: 'Randomize the order of upcoming tracks in the playback queue.',
    usage: 'm!shuffle',
    examples: ['m!shuffle', 'm!sh'],
  },
  playlist: {
    name: 'playlist',
    aliases: ['pl', 'playlists'],
    description: 'Save, play, view, resume, or delete personal cloud playlists backed by MongoDB.',
    usage: 'm!playlist <play|save|list|delete|show> [name|index] [song_number]',
    examples: ['m!pl 1', 'm!pl 1 2', 'm!pl play Favorites', 'm!pl list', 'm!pl delete 1'],
  },
  lyrics: {
    name: 'lyrics',
    aliases: ['ly'],
    description: 'Search and display synchronized lyrics for current song or query.',
    usage: 'm!lyrics [song query]',
    examples: ['m!lyrics', 'm!ly Starboy'],
  },
  clip: {
    name: 'clip',
    aliases: [],
    description: 'Record, save, and replay memorable 30-second audio moments.',
    usage: 'm!clip <create|play|list|delete> [name]',
    examples: ['m!clip create epic_drop', 'm!clip play epic_drop', 'm!clip list'],
  },
  ping: {
    name: 'ping',
    aliases: ['latency'],
    description: 'Check bot round-trip latency and Discord gateway websocket response time.',
    usage: 'm!ping',
    examples: ['m!ping'],
  },
  help: {
    name: 'help',
    aliases: ['h', 'commands', 'cmd', 'cmds'],
    description: 'View the command guide and syntax manual.',
    usage: 'm!help [command]',
    examples: ['m!help', 'm!help play', 'm!h queue'],
  },
};

function buildMainHelpEmbed(prefix = 'm!') {
  return new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setAuthor({
      name: 'Command Manual',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle('📚 Command Catalog')
    .setDescription(
      `The default command prefix is \`${prefix}\`\n` +
      `Example: \`${prefix}p Faded\` or \`${prefix}queue\`\n` +
      `Type \`${prefix}help <command>\` for detailed syntax and options.`
    )
    .addFields(
      {
        name: '🎵 Playback Commands',
        value:
          `\`${prefix}play\` (\`${prefix}p\`) — Stream from Spotify, YouTube, or name search\n` +
          `\`${prefix}pause\` / \`${prefix}resume\` — Pause or unpause audio\n` +
          `\`${prefix}skip\` (\`${prefix}s\`) — Skip to next queued song\n` +
          `\`${prefix}previous\` (\`${prefix}prev\`) — Play previous song\n` +
          `\`${prefix}stop\` — Stop playback and leave voice channel`,
        inline: false,
      },
      {
        name: '📑 Queue & Playlists',
        value:
          `\`${prefix}queue\` (\`${prefix}q\`) — View queue with interactive pagination\n` +
          `\`${prefix}nowplaying\` (\`${prefix}np\`) — Show now playing dashboard\n` +
          `\`${prefix}loop\` (\`${prefix}l\`) — Toggle loop (Off / Track / Queue)\n` +
          `\`${prefix}shuffle\` (\`${prefix}sh\`) — Randomize queue order\n` +
          `\`${prefix}playlist\` (\`${prefix}pl\`) — Manage cloud playlists`,
        inline: false,
      },
      {
        name: '🔊 Audio & Tools',
        value:
          `\`${prefix}volume\` (\`${prefix}vol\`) — Adjust volume (0-200%)\n` +
          `\`${prefix}lyrics\` (\`${prefix}ly\`) — Display synchronized song lyrics\n` +
          `\`${prefix}clip\` — Save and play audio clips`,
        inline: false,
      },
      {
        name: 'ℹ️ Information',
        value:
          `\`${prefix}help\` (\`${prefix}commands\`, \`${prefix}h\`) — Display this menu\n` +
          `\`${prefix}ping\` — Bot and websocket response latency`,
        inline: false,
      }
    )
    .setFooter({
      text: `Prefix: ${prefix} • Slash commands (/play, /queue) are also supported`,
    });
}

function buildCategoryMenu() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('help_category_select')
    .setPlaceholder('📂 Filter commands by category…')
    .addOptions(
      new StringSelectMenuOptionBuilder()
        .setLabel('All Commands')
        .setDescription('Show complete list of all commands')
        .setValue('cat_all')
        .setEmoji('📚'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Playback Commands')
        .setDescription('Play, pause, resume, skip, previous, stop')
        .setValue('cat_playback')
        .setEmoji('🎵'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Queue & Playlists')
        .setDescription('Queue, nowplaying, loop, shuffle, playlists')
        .setValue('cat_queue')
        .setEmoji('📑'),
      new StringSelectMenuOptionBuilder()
        .setLabel('Audio & Settings')
        .setDescription('Volume, lyrics, audio clips')
        .setValue('cat_audio')
        .setEmoji('🔊'),
      new StringSelectMenuOptionBuilder()
        .setLabel('General & Info')
        .setDescription('Help, latency, system information')
        .setValue('cat_info')
        .setEmoji('ℹ️')
    );

  return new ActionRowBuilder().addComponents(menu);
}

function buildSpecificCommandEmbed(cmdKey, prefix = 'm!') {
  const normalized = cmdKey.toLowerCase().replace(/^[m!]*/, '');
  const foundKey = Object.keys(COMMAND_DETAILS).find(
    k => k === normalized || COMMAND_DETAILS[k].aliases.includes(normalized)
  );

  if (!foundKey) {
    return new EmbedBuilder()
      .setColor(COLORS.DANGER)
      .setTitle('❌ Command Not Found')
      .setDescription(`No command matching \`${cmdKey}\` was found. Type \`${prefix}help\` to view all commands.`);
  }

  const info = COMMAND_DETAILS[foundKey];
  const aliasStr = info.aliases.length > 0 ? info.aliases.map(a => `\`${prefix}${a}\``).join(', ') : '*None*';

  return new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setAuthor({
      name: `Command: ${info.name}`,
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle(`📖 Command: \`${prefix}${info.name}\``)
    .setDescription(info.description)
    .addFields(
      { name: '📝 Usage', value: `\`${info.usage}\``, inline: false },
      { name: '🔀 Aliases', value: aliasStr, inline: true },
      {
        name: '💡 Examples',
        value: info.examples.map(ex => `\`${ex}\``).join('\n'),
        inline: false,
      }
    )
    .setFooter({ text: `Prefix: ${prefix}` });
}

async function execute({ reply, options }) {
  const prefix = process.env.PREFIX || 'm!';
  const targetCommand = options?.command || options?.query;

  if (targetCommand) {
    const embed = buildSpecificCommandEmbed(targetCommand, prefix);
    return reply({ embeds: [embed] });
  }

  const embed = buildMainHelpEmbed(prefix);
  const row = buildCategoryMenu();

  return reply({ embeds: [embed], components: [row] });
}

module.exports = {
  data,
  execute,
  buildMainHelpEmbed,
  buildSpecificCommandEmbed,
  COMMAND_DETAILS,
};
