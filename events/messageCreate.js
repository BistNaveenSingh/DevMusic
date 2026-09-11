/**
 * Event: messageCreate
 * Fast prefix command router supporting m! (e.g. m!p, m!s, m!help, m!q).
 * Supports aliases, case-insensitivity, bot mention prefix, and structured options.
 */

const { getQueue } = require('../lib/player');

// Comprehensive command alias mapping
const ALIASES = {
  // Playback
  p: 'play',
  play: 'play',
  s: 'skip',
  skip: 'skip',
  next: 'skip',
  fs: 'skip',
  forceskip: 'skip',
  prev: 'previous',
  previous: 'previous',
  back: 'previous',
  pause: 'pause',
  resume: 'resume',
  unpause: 'resume',
  stop: 'stop',
  leave: 'stop',
  disconnect: 'stop',
  dc: 'stop',

  // Queue & Navigation
  q: 'queue',
  queue: 'queue',
  skipto: 'skipto',
  jump: 'skipto',
  jumpto: 'skipto',
  np: 'nowplaying',
  nowplaying: 'nowplaying',
  now: 'nowplaying',
  playing: 'nowplaying',
  current: 'nowplaying',
  l: 'loop',
  loop: 'loop',
  repeat: 'loop',
  sh: 'shuffle',
  shuffle: 'shuffle',
  ap: 'autoplay',
  autoplay: 'autoplay',
  auto: 'autoplay',

  // Audio & Utilities
  vol: 'volume',
  v: 'volume',
  volume: 'volume',
  ly: 'lyrics',
  lyrics: 'lyrics',
  pl: 'playlist',
  playlist: 'playlist',
  playlists: 'playlist',
  resumeplaylist: 'resumeplaylist',
  playlistresume: 'resumeplaylist',
  resumepl: 'resumeplaylist',
  plresume: 'resumeplaylist',
  rpl: 'resumeplaylist',
  plr: 'resumeplaylist',
  clip: 'clip',

  // Info & Help
  h: 'help',
  help: 'help',
  cmd: 'help',
  cmds: 'help',
  commands: 'help',
  ping: 'ping',
  latency: 'ping',
};

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    if (!message || message.author?.bot) return;

    const configuredPrefix = (process.env.PREFIX || 'm!').toLowerCase();
    const contentLower = message.content.toLowerCase();
    const botMention = message.client.user ? `<@!?${message.client.user.id}>` : null;
    const botMentionRegex = botMention ? new RegExp(`^${botMention}(?:\\s+)?`, 'i') : null;

    let prefixLength = 0;
    if (contentLower.startsWith(configuredPrefix)) {
      prefixLength = configuredPrefix.length;
    } else if (contentLower.startsWith('m!')) {
      prefixLength = 2;
    } else if (contentLower.startsWith('!')) {
      prefixLength = 1;
    } else if (botMentionRegex && botMentionRegex.test(message.content)) {
      const match = message.content.match(botMentionRegex);
      prefixLength = match ? match[0].length : 0;
    }

    if (prefixLength === 0) return;

    const rawArgs = message.content.slice(prefixLength).trim();
    if (!rawArgs) return;

    const args = rawArgs.split(/\s+/);
    const rawCmd = args.shift()?.toLowerCase();
    if (!rawCmd) return;

    const resolvedCmd = ALIASES[rawCmd] || rawCmd;
    const command = message.client.commands.get(resolvedCmd);
    if (!command) return;

    const activePrefix = process.env.PREFIX || 'm!';

    // Build options object mapped to slash command option names
    const opts = {};

    if (resolvedCmd === 'play') {
      const query = args.join(' ').trim();
      if (!query) {
        const usageMsg = await message.reply(`❌ **Usage:** \`${activePrefix}play <song name or link>\` (or \`${activePrefix}p <query>\`)`).catch(() => {});
        if (usageMsg) setTimeout(() => usageMsg.delete().catch(() => {}), 10000);
        setTimeout(() => message.delete().catch(() => {}), 10000);
        return;
      }
      opts.query = query;
    } else if (resolvedCmd === 'volume') {
      if (args.length === 0) {
        const q = getQueue(message.guild.id);
        const cur = q ? q.volume : 100;
        const volMsg = await message.reply(`🔊 Current volume is **${cur}%**. Change it with: \`${activePrefix}volume <0-200>\` (or \`${activePrefix}vol <0-200>\`)`).catch(() => {});
        if (volMsg) setTimeout(() => volMsg.delete().catch(() => {}), 10000);
        setTimeout(() => message.delete().catch(() => {}), 10000);
        return;
      }
      opts.level = parseInt(args[0], 10) || 100;
    } else if (resolvedCmd === 'queue') {
      const firstArg = args[0]?.toLowerCase();
      if (/^\d+$/.test(firstArg)) {
        // e.g. m!q 4 -> plays 4th song in queue!
        opts.jump = parseInt(firstArg, 10);
      } else if (firstArg === 'page' || firstArg === 'p') {
        opts.page = parseInt(args[1], 10) || 1;
      } else {
        opts.page = 1;
      }
    } else if (resolvedCmd === 'skipto') {
      opts.track = parseInt(args[0], 10) || 1;
    } else if (resolvedCmd === 'playlist') {
      const firstArg = args[0]?.toLowerCase();
      if (!firstArg || firstArg === 'list') {
        opts.subcommand = 'list';
      } else if (firstArg === 'save' || firstArg === 'create') {
        opts.subcommand = 'save';
        opts.name = args.slice(1).join(' ').trim() || undefined;
      } else if (firstArg === 'delete' || firstArg === 'del' || firstArg === 'remove' || firstArg === 'rm') {
        opts.subcommand = 'delete';
        const target = args.slice(1).join(' ').trim();
        if (/^\d+$/.test(target)) {
          opts.index = parseInt(target, 10);
        }
        opts.name = target || undefined;
      } else if (firstArg === 'show' || firstArg === 'view') {
        opts.subcommand = 'show';
        const target = args.slice(1).join(' ').trim();
        if (/^\d+$/.test(target)) {
          opts.index = parseInt(target, 10);
        }
        opts.name = target || undefined;
      } else if (firstArg === 'resume') {
        opts.subcommand = 'resume';
      } else if (firstArg === 'play' || firstArg === 'load') {
        // e.g. m!pl play 1 OR m!pl play 1 2 OR m!pl play MyMix OR m!pl play MyMix 2
        opts.subcommand = 'load';
        const restArgs = args.slice(1);
        if (restArgs.length === 0) {
          // show dropdown
        } else if (/^\d+$/.test(restArgs[0])) {
          opts.playlistIndex = parseInt(restArgs[0], 10);
          if (restArgs[1] && /^\d+$/.test(restArgs[1])) {
            opts.trackIndex = parseInt(restArgs[1], 10);
          }
        } else {
          // Playlist name, possibly with track number at end
          const lastArg = restArgs[restArgs.length - 1];
          if (restArgs.length > 1 && /^\d+$/.test(lastArg)) {
            opts.trackIndex = parseInt(lastArg, 10);
            opts.name = restArgs.slice(0, -1).join(' ').trim();
          } else {
            opts.name = restArgs.join(' ').trim();
          }
        }
      } else if (/^\d+$/.test(firstArg)) {
        // e.g. m!pl 1 OR m!pl 1 2
        opts.subcommand = 'load';
        opts.playlistIndex = parseInt(firstArg, 10);
        if (args[1] && /^\d+$/.test(args[1])) {
          opts.trackIndex = parseInt(args[1], 10);
        }
      } else {
        // e.g. m!pl MyMix OR m!pl MyMix 2
        opts.subcommand = 'load';
        const lastArg = args[args.length - 1];
        if (args.length > 1 && /^\d+$/.test(lastArg)) {
          opts.trackIndex = parseInt(lastArg, 10);
          opts.name = args.slice(0, -1).join(' ').trim();
        } else {
          opts.name = args.join(' ').trim();
        }
      }
    } else if (resolvedCmd === 'lyrics') {
      opts.song = args.join(' ').trim() || undefined;
    } else if (resolvedCmd === 'help') {
      opts.command = args[0]?.toLowerCase() || undefined;
    } else if (resolvedCmd === 'clip') {
      opts.subcommand = args[0]?.toLowerCase() ?? 'list';
      opts.start = args[1];
      opts.end = args[2];
      opts.name = args.slice(3).join(' ');
    }

    let initialMessage = null;
    const replyFn = async (content, replyOpts = {}) => {
      try {
        const payload = typeof content === 'string' ? { content } : content;
        let sent;
        if (!initialMessage) {
          sent = await message.reply(payload);
          initialMessage = sent;
        } else {
          sent = await message.channel.send(payload);
        }

        // Auto-delete feedback messages after 10 seconds to keep chat pristine
        // (Exempting only interactive menus with components, e.g. help directory or queue pagination)
        const hasComponents = Boolean(payload.components && payload.components.length > 0);
        const isHelpMenu = resolvedCmd === 'help' && hasComponents;
        const isQueueMenu = resolvedCmd === 'queue' && hasComponents && !opts.jump;
        const isSelectMenu = hasComponents && payload.components.some(r => r.components?.some(c => c.type === 3 || c.data?.type === 3));
        const isExempt = isHelpMenu || isQueueMenu || isSelectMenu || replyOpts.persist;

        if (!isExempt && sent && typeof sent.delete === 'function') {
          setTimeout(() => {
            sent.delete().catch(() => {});
          }, 10000);
          setTimeout(() => {
            message.delete().catch(() => {});
          }, 10000);
        }

        return sent;
      } catch (err) {
        console.error('[prefix:reply]', err.message);
      }
    };

    try {
      await command.execute({
        query: opts.query ?? args.join(' '),
        member: message.member,
        channel: message.channel,
        reply: replyFn,
        options: opts,
        guild: message.guild,
        message: message,
        client: message.client,
        interaction: null,
      });
    } catch (err) {
      console.error(`[prefix:${resolvedCmd}] execution error:`, err);
      replyFn(`❌ Something went wrong while running \`${activePrefix}${rawCmd}\`.`);
    }
  },
};
