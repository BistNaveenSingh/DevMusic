/**
 * Event: messageCreate
 * Mirrors all slash commands via !prefix (e.g. !play, !skip, !playlist save my-list).
 */

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    if (message.author.bot) return;
    const prefix = process.env.PREFIX || '!';
    if (!message.content.startsWith(prefix)) return;

    const args = message.content.slice(prefix.length).trim().split(/\s+/);
    const cmdName = args.shift()?.toLowerCase();
    if (!cmdName) return;

    const command = message.client.commands.get(cmdName);
    if (!command) return;

    // Build options from args
    const opts = {};

    // Special handling for subcommand-based commands (playlist)
    if (cmdName === 'playlist') {
      opts.subcommand = args[0]?.toLowerCase() ?? '';
      opts.name = args.slice(1).join(' ') || undefined;
    } else if (cmdName === 'play') {
      opts.query = args.join(' ');
    } else if (cmdName === 'volume') {
      opts.level = parseInt(args[0], 10) || 100;
    } else if (cmdName === 'queue') {
      opts.page = parseInt(args[0], 10) || 1;
    }

    let replied = false;
    const replyFn = async (content) => {
      try {
        if (typeof content === 'string') {
          if (!replied) {
            replied = true;
            await message.reply(content);
          } else {
            await message.channel.send(content);
          }
        } else {
          if (!replied) {
            replied = true;
            await message.reply(content);
          } else {
            await message.channel.send(content);
          }
        }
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
      });
    } catch (err) {
      console.error('[prefix]', err);
      replyFn('❌ Something went wrong.');
    }
  },
};
