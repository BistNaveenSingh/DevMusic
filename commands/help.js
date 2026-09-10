/**
 * /help [command] or m!help [command]
 * Jockie Music-style comprehensive command catalog with interactive category filtering.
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
  .setDescription('View the Jockie Music command manual and guide')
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
    examples: [
      'm!p Starboy The Weeknd',
      'm!play https://open.spotify.com/track/7MXVkk9YM5IZxh0WSlVI1q',
      'm!p https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
    ],
  },
  skip: {
    name: 'skip',
    aliases: ['s', 'next', 'fs'],
    description: 'Skip the current track and begin playing the next song in the queue.',
    usage: 'm!skip  (or  m!s)',
    examples: ['m!skip', 'm!s'],
  },
  previous: {
    name: 'previous',
    aliases: ['prev', 'back'],
    description: 'Play the previous song from the queue, or restart current song if at the start.',
    usage: 'm!previous  (or  m!prev)',
    examples: ['m!previous', 'm!prev'],
  },
  pause: {
    name: 'pause',
    aliases: [],
    description: 'Pause the currently playing track.',
    usage: 'm!pause',
    examples: ['m!pause'],
  },
  resume: {
    name: 'resume',
    aliases: ['unpause'],
    description: 'Resume audio playback if currently paused.',
    usage: 'm!resume',
    examples: ['m!resume'],
  },
  stop: {
    name: 'stop',
    aliases: ['leave', 'disconnect', 'dc'],
    description: 'Stop audio playback, clear the active queue, and disconnect from the voice channel.',
    usage: 'm!stop',
    examples: ['m!stop'],
  },
  queue: {
    name: 'queue',
    aliases: ['q'],
    description: 'Display the upcoming track queue with duration timestamps and interactive pagination buttons.',
    usage: 'm!queue [page]  (or  m!q [page])',
    examples: ['m!queue', 'm!q 2'],
  },
  nowplaying: {
    name: 'nowplaying',
    aliases: ['np', 'now', 'playing', 'current'],
    description: 'Display the interactive Now Playing master dashboard with transport buttons, progress bar, and volume controls.',
    usage: 'm!nowplaying  (or  m!np)',
    examples: ['m!nowplaying', 'm!np'],
  },
  volume: {
    name: 'volume',
    aliases: ['vol', 'v'],
    description: 'Adjust the playback volume level between 0% and 200%.',
    usage: 'm!volume <0-200>  (or  m!vol <0-200>)',
    examples: ['m!volume 80', 'm!vol 120'],
  },
  loop: {
    name: 'loop',
    aliases: ['l', 'repeat'],
    description: 'Cycle loop mode between OFF, TRACK (repeat current), and QUEUE (repeat entire list).',
    usage: 'm!loop  (or  m!l)',
    examples: ['m!loop', 'm!l'],
  },
  shuffle: {
    name: 'shuffle',
    aliases: ['sh'],
    description: 'Randomize the order of all upcoming songs in the queue.',
    usage: 'm!shuffle  (or  m!sh)',
    examples: ['m!shuffle', 'm!sh'],
  },
  lyrics: {
    name: 'lyrics',
    aliases: ['ly'],
    description: 'Fetch and display synchronized lyrics for the active track or a specified song query.',
    usage: 'm!lyrics [song title]  (or  m!ly [song title])',
    examples: ['m!lyrics', 'm!ly Bohemian Rhapsody Queen'],
  },
  playlist: {
    name: 'playlist',
    aliases: ['pl'],
    description: 'Save, load, list, inspect, and delete cloud playlists in MongoDB.',
    usage: 'm!playlist <save|load|list|show|delete> [name]',
    examples: [
      'm!playlist save My Favorites',
      'm!playlist load My Favorites',
      'm!playlist list',
      'm!playlist show My Favorites',
      'm!playlist delete My Favorites',
    ],
  },
  clip: {
    name: 'clip',
    aliases: [],
    description: 'Create and play short audio clips directly from YouTube.',
    usage: 'm!clip create <start> <end> <name> | m!clip play <name>',
    examples: ['m!clip list'],
  },
  ping: {
    name: 'ping',
    aliases: ['latency'],
    description: 'Check the bot response latency and Discord websocket heartbeat.',
    usage: 'm!ping',
    examples: ['m!ping'],
  },
  help: {
    name: 'help',
    aliases: ['h', 'commands', 'cmd', 'cmds'],
    description: 'View the Jockie Music command guide and syntax manual.',
    usage: 'm!help [command]',
    examples: ['m!help', 'm!help play', 'm!h queue'],
  },
};

function buildMainHelpEmbed(prefix = 'm!') {
  return new EmbedBuilder()
    .setColor(COLORS.PRIMARY)
    .setAuthor({
      name: 'Jockie Music • Command Manual',
      iconURL: 'https://cdn-icons-png.flaticon.com/512/3844/3844724.png',
    })
    .setTitle('📚 Jockie Music Command Catalog')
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
      text: `Jockie Music Style • Prefix: ${prefix} • Slash commands (/play, /queue) are also supported`,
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
      name: `Jockie Music • Command: ${info.name}`,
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
    .setFooter({ text: `Jockie Music Style • Prefix: ${prefix}` });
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
