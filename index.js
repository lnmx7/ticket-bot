require('./env'); // يقرأ .env
/*
 * Ticket Bot | بوت التذاكر
 * discord.js v14 — الأوامر: /setup  /add  /remove  /rename  /close
 */
const fs = require('fs');

/* حفظ مؤجّل وآمن: يجمّع الكتابات (مرة كل 3 ثواني كحد أقصى) بدل إعادة كتابة الملف كاملاً مع كل حدث، ويحفظ فوراً عند الإغلاق */
const saveLater = (() => {
  const timers = new Map(), pend = new Map();
  const flush = f => { const g = pend.get(f); if (!g) return; pend.delete(f); try { fs.writeFileSync(f + '.tmp', JSON.stringify(g())); fs.renameSync(f + '.tmp', f); } catch (e) { console.error('save failed:', e.message); } };
  process.on('exit', () => { for (const f of [...pend.keys()]) flush(f); });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
  return (f, get, ms = 3000) => { pend.set(f, get); if (!timers.has(f)) timers.set(f, setTimeout(() => { timers.delete(f); flush(f); }, ms).unref()); };
})();

const path = require('path');
const {
  Client, GatewayIntentBits, Events, ChannelType, PermissionFlagsBits, MessageFlags,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder,
  TextInputBuilder, TextInputStyle, AttachmentBuilder, SlashCommandBuilder, Options
} = require('discord.js');

/* تقليل استهلاك الذاكرة: ما نخزّن إلا اللي يحتاجه البوت فعلاً */
const LEAN = {
  makeCache: Options.cacheWithLimits({ MessageManager: 0, GuildEmojiManager: 0, GuildStickerManager: 0, StageInstanceManager: 0, GuildScheduledEventManager: 0, GuildInviteManager: 0, GuildBanManager: 0, PresenceManager: 0, ReactionManager: 0, ReactionUserManager: 0 }),
  sweepers: { users: { interval: 3600, filter: () => u => u.id !== u.client.user?.id } },
};


/* ───────────── الإعدادات ───────────── */
const PLACEHOLDER = 'ضع توكن البوت هنا';
let config = {};
try {
  config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
} catch (e) {
  console.log('⚠️ تعذّرت قراءة config.json، سيتم استخدام القيم الافتراضية:', e.message);
}
const TOKEN = process.env.DISCORD_TOKEN || config.token;
const TRANSCRIPTS = config.transcripts !== false;      // حفظ سجل المحادثة (يحتاج Message Content Intent)
const DM_TRANSCRIPT = config.dmTranscript !== false;   // إرسال نسخة من السجل لصاحب التذكرة بالخاص
const CLOSE_DELAY = Math.min(Math.max(Number(config.closeDelaySeconds) || 5, 1), 60);

if (!TOKEN || TOKEN === PLACEHOLDER) {
  console.log('❌ ضع توكن البوت في config.json (الحقل token) أو في متغير البيئة DISCORD_TOKEN');
  process.exit(1);
}

/* ───────────── التخزين (data.json) ───────────── */
const DATA_FILE = path.join(__dirname, 'data.json');
let data = { guilds: {}, tickets: {} };
try {
  const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  data.guilds = raw.guilds || {};
  data.tickets = raw.tickets || {};
} catch { /* أول تشغيل */ }

function save() { saveLater(DATA_FILE, () => data); }

/* ───────────── العميل ───────────── */
const intents = [GatewayIntentBits.Guilds];
if (TRANSCRIPTS) intents.push(GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent);
const client = new Client({ ...LEAN, intents });

const COLORS = { main: 0x5865f2, ok: 0x2ecc71, warn: 0xf1c40f, bad: 0xe74c3c };
const EPHEMERAL = MessageFlags.Ephemeral;
const closing = new Set();

/* ───────────── الأوامر ───────────── */
const commands = [
  new SlashCommandBuilder()
    .setName('setup')
    .setDescription('إعداد نظام التذاكر وإرسال لوحة فتح التذاكر')
    .addRoleOption(o => o.setName('role').setDescription('رتبة الدعم الفني (يشوفون التذاكر)').setRequired(true))
    .addChannelOption(o => o.setName('category').setDescription('الكاتيجوري اللي تنفتح فيه التذاكر').addChannelTypes(ChannelType.GuildCategory))
    .addChannelOption(o => o.setName('log').setDescription('روم سجلات التذاكر (يرسل فيه السجل عند الإغلاق)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addChannelOption(o => o.setName('channel').setDescription('الروم اللي تنرسل فيه لوحة التذاكر (الافتراضي الروم الحالي)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addIntegerOption(o => o.setName('max').setDescription('أقصى عدد تذاكر مفتوحة للعضو الواحد (الافتراضي 1)').setMinValue(1).setMaxValue(5))
    .addStringOption(o => o.setName('title').setDescription('عنوان اللوحة').setMaxLength(100))
    .addStringOption(o => o.setName('description').setDescription('نص اللوحة').setMaxLength(1000))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('add')
    .setDescription('إضافة عضو للتذكرة الحالية')
    .addUserOption(o => o.setName('user').setDescription('العضو').setRequired(true))
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('remove')
    .setDescription('إزالة عضو من التذكرة الحالية')
    .addUserOption(o => o.setName('user').setDescription('العضو').setRequired(true))
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('rename')
    .setDescription('تغيير اسم التذكرة الحالية')
    .addStringOption(o => o.setName('name').setDescription('الاسم الجديد').setRequired(true).setMaxLength(80))
    .setDMPermission(false),
  new SlashCommandBuilder()
    .setName('close')
    .setDescription('إغلاق التذكرة الحالية')
    .setDMPermission(false)
].map(c => c.toJSON());

/* ───────────── دوال مساعدة ───────────── */
const pad = n => String(n).padStart(4, '0');
const ts = d => new Date(d).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

function getTicket(channel) {
  if (!channel) return null;
  const t = data.tickets[channel.id];
  if (t) return t;
  // احتياط: لو ضاع data.json نقرأ صاحب التذكرة من وصف الروم
  const m = channel.topic && channel.topic.match(/ticket-owner:(\d{5,25})/);
  return m ? { userId: m[1], guildId: channel.guild && channel.guild.id, number: 0, reason: '—', openedAt: channel.createdTimestamp || Date.now(), claimedBy: null, recovered: true } : null;
}

function isStaff(member, settings) {
  if (!member) return false;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  return !!(settings && settings.roleId && member.roles.cache.has(settings.roleId));
}

function ticketButtons(claimed) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_close').setLabel('إغلاق التذكرة').setEmoji('🔒').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ticket_claim').setLabel(claimed ? 'تم الاستلام' : 'استلام التذكرة').setEmoji('🙋').setStyle(ButtonStyle.Success).setDisabled(!!claimed)
  );
}

const errEmbed = text => new EmbedBuilder().setColor(COLORS.bad).setDescription('❌ ' + text);

async function fetchAllMessages(channel, limit = 3000) {
  const all = [];
  let before;
  while (all.length < limit) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    all.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return all.reverse();
}

function buildTranscript(channel, ticket, messages, closedBy) {
  const lines = [
    '==================== Ticket Transcript ====================',
    `Server : ${channel.guild.name}`,
    `Ticket : #${pad(ticket.number)} (${channel.name})`,
    `Owner  : ${ticket.userId}`,
    `Reason : ${ticket.reason}`,
    `Opened : ${ts(ticket.openedAt)}`,
    `Closed : ${ts(Date.now())} by ${closedBy.username} (${closedBy.id})`,
    `Messages: ${messages.length}`,
    '===========================================================',
    ''
  ];
  for (const m of messages) {
    let text = m.content || '';
    if (m.attachments && m.attachments.size) text += (text ? '\n' : '') + [...m.attachments.values()].map(a => `[Attachment] ${a.url}`).join('\n');
    if (m.embeds && m.embeds.length && !text) text = `[Embed x${m.embeds.length}]`;
    if (!text) text = '[no content]';
    lines.push(`[${ts(m.createdTimestamp)}] ${m.author.username} (${m.author.id}): ${text}`);
  }
  return Buffer.from(lines.join('\n'), 'utf8');
}

/* ───────────── /setup ───────────── */
async function handleSetup(interaction) {
  await interaction.deferReply({ flags: EPHEMERAL });
  const role = interaction.options.getRole('role', true);
  const category = interaction.options.getChannel('category');
  const log = interaction.options.getChannel('log');
  const target = interaction.options.getChannel('channel') || interaction.channel;
  const max = interaction.options.getInteger('max') || 1;
  const title = interaction.options.getString('title') || '🎫 الدعم الفني';
  const description = interaction.options.getString('description') ||
    'تحتاج مساعدة؟ اضغط على الزر بالأسفل لفتح تذكرة، وسيقوم فريق الدعم بالرد عليك بأقرب وقت.';

  if (!target || !target.isTextBased() || typeof target.send !== 'function') {
    return interaction.editReply({ embeds: [errEmbed('الروم المحدد لا يدعم إرسال الرسائل.')] });
  }

  const embed = new EmbedBuilder().setColor(COLORS.main).setTitle(title).setDescription(description)
    .setFooter({ text: interaction.guild.name });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_open').setLabel('فتح تذكرة').setEmoji('🎫').setStyle(ButtonStyle.Primary)
  );

  try {
    await target.send({ embeds: [embed], components: [row] });
  } catch (e) {
    return interaction.editReply({ embeds: [errEmbed('ما قدرت أرسل اللوحة في ' + target.toString() + ' — تأكد إن البوت يقدر يشوف الروم ويرسل فيه.')] });
  }

  const old = data.guilds[interaction.guild.id] || {};
  data.guilds[interaction.guild.id] = {
    roleId: role.id,
    categoryId: category ? category.id : null,
    logId: log ? log.id : null,
    max,
    counter: old.counter || 0
  };
  save();

  const warnings = [];
  const me = interaction.guild.members.me;
  if (me && !me.permissions.has(PermissionFlagsBits.ManageChannels)) warnings.push('⚠️ البوت ما عنده صلاحية **Manage Channels** وبدونها ما يقدر يفتح تذاكر.');
  if (!log) warnings.push('ℹ️ ما حددت روم للسجلات، فلن يتم حفظ سجل التذاكر في روم (يبقى الإرسال بالخاص لصاحب التذكرة).');

  return interaction.editReply({
    embeds: [new EmbedBuilder().setColor(COLORS.ok).setTitle('✅ تم الإعداد')
      .setDescription([
        `اللوحة أُرسلت في ${target.toString()}`,
        `رتبة الدعم: ${role.toString()}`,
        `الكاتيجوري: ${category ? category.toString() : 'بدون'}`,
        `روم السجلات: ${log ? log.toString() : 'بدون'}`,
        `أقصى تذاكر للعضو: **${max}**`,
        ...(warnings.length ? ['', ...warnings] : [])
      ].join('\n'))]
  });
}

/* ───────────── فتح التذكرة ───────────── */
async function showOpenModal(interaction) {
  const s = data.guilds[interaction.guild.id];
  if (!s) return interaction.reply({ embeds: [errEmbed('نظام التذاكر غير مُعدّ. اطلب من الإدارة تنفيذ /setup')], flags: EPHEMERAL });

  const modal = new ModalBuilder().setCustomId('ticket_modal').setTitle('فتح تذكرة جديدة');
  modal.addComponents(new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId('reason').setLabel('سبب فتح التذكرة').setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('اشرح مشكلتك أو طلبك بالتفصيل').setMinLength(3).setMaxLength(500).setRequired(true)
  ));
  return interaction.showModal(modal);
}

async function createTicket(interaction) {
  await interaction.deferReply({ flags: EPHEMERAL });
  const guild = interaction.guild;
  const user = interaction.user;
  const s = data.guilds[guild.id];
  if (!s) return interaction.editReply({ embeds: [errEmbed('نظام التذاكر غير مُعدّ. اطلب من الإدارة تنفيذ /setup')] });

  const reason = interaction.fields.getTextInputValue('reason').trim() || '—';

  // تنظيف التذاكر اللي انحذف رومها وحساب المفتوح للعضو
  let openCount = 0, lastOpen = null;
  for (const [cid, t] of Object.entries(data.tickets)) {
    if (t.guildId !== guild.id) continue;
    if (!guild.channels.cache.has(cid)) { delete data.tickets[cid]; continue; }
    if (t.userId === user.id) { openCount++; lastOpen = cid; }
  }
  if (openCount >= (s.max || 1)) {
    return interaction.editReply({ embeds: [errEmbed(`عندك ${openCount} تذكرة مفتوحة بالفعل: <#${lastOpen}>`)] });
  }

  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles] }
  ];
  const roleOk = guild.roles.cache.has(s.roleId);
  if (roleOk) overwrites.push({ id: s.roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageMessages] });

  const parent = s.categoryId && guild.channels.cache.has(s.categoryId) ? s.categoryId : undefined;
  const number = (s.counter || 0) + 1;

  let channel;
  try {
    channel = await guild.channels.create({
      name: `ticket-${pad(number)}`,
      type: ChannelType.GuildText,
      parent,
      topic: `ticket-owner:${user.id}`,
      permissionOverwrites: overwrites,
      reason: `Ticket opened by ${user.username}`
    });
  } catch (e) {
    console.error('❌ فشل إنشاء روم التذكرة:', e.message);
    return interaction.editReply({ embeds: [errEmbed('ما قدرت أنشئ التذكرة. تأكد من صلاحيات البوت (Manage Channels) وإن الكاتيجوري مو ممتلئ.')] });
  }

  s.counter = number;
  data.tickets[channel.id] = { guildId: guild.id, userId: user.id, number, reason, openedAt: Date.now(), claimedBy: null };
  save();

  const embed = new EmbedBuilder().setColor(COLORS.main).setTitle(`🎫 تذكرة #${pad(number)}`)
    .setDescription('أهلاً بك! تم فتح تذكرتك، اكتب تفاصيل أكثر هنا وانتظر رد فريق الدعم.')
    .addFields({ name: 'صاحب التذكرة', value: user.toString(), inline: true },
      { name: 'السبب', value: reason.slice(0, 1000) })
    .setTimestamp();

  try {
    await channel.send({
      content: `${user.toString()}${roleOk ? ' ' + `<@&${s.roleId}>` : ''}`,
      embeds: [embed],
      components: [ticketButtons(false)],
      allowedMentions: { users: [user.id], roles: roleOk ? [s.roleId] : [] }
    });
  } catch (e) {
    console.error('⚠️ فشل إرسال رسالة الترحيب بالتذكرة:', e.message);
  }

  return interaction.editReply({ embeds: [new EmbedBuilder().setColor(COLORS.ok).setDescription(`✅ تم فتح تذكرتك: ${channel.toString()}`)] });
}

/* ───────────── الاستلام ───────────── */
async function claimTicket(interaction) {
  const ticket = getTicket(interaction.channel);
  const s = data.guilds[interaction.guild.id];
  if (!ticket) return interaction.reply({ embeds: [errEmbed('هذا الروم مو تذكرة.')], flags: EPHEMERAL });
  if (!isStaff(interaction.member, s)) return interaction.reply({ embeds: [errEmbed('فقط فريق الدعم يقدر يستلم التذاكر.')], flags: EPHEMERAL });
  if (ticket.claimedBy) return interaction.reply({ embeds: [errEmbed(`التذكرة مستلمة بالفعل بواسطة <@${ticket.claimedBy}>`)], flags: EPHEMERAL });

  ticket.claimedBy = interaction.user.id;
  if (data.tickets[interaction.channel.id]) save();

  await interaction.update({ components: [ticketButtons(true)] });
  await interaction.channel.send({
    embeds: [new EmbedBuilder().setColor(COLORS.warn).setDescription(`🙋 تم استلام التذكرة بواسطة ${interaction.user.toString()}`)],
    allowedMentions: { parse: [] }
  }).catch(() => {});
}

/* ───────────── الإغلاق ───────────── */
async function askClose(interaction) {
  const ticket = getTicket(interaction.channel);
  const s = data.guilds[interaction.guild.id];
  if (!ticket) return interaction.reply({ embeds: [errEmbed('هذا الأمر يعمل داخل التذاكر فقط.')], flags: EPHEMERAL });
  if (interaction.user.id !== ticket.userId && !isStaff(interaction.member, s)) {
    return interaction.reply({ embeds: [errEmbed('فقط صاحب التذكرة أو فريق الدعم يقدر يغلقها.')], flags: EPHEMERAL });
  }
  if (closing.has(interaction.channel.id)) return interaction.reply({ embeds: [errEmbed('التذكرة قيد الإغلاق.')], flags: EPHEMERAL });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket_close_confirm').setLabel('تأكيد الإغلاق').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ticket_close_cancel').setLabel('إلغاء').setStyle(ButtonStyle.Secondary)
  );
  return interaction.reply({ content: 'هل أنت متأكد من إغلاق هذه التذكرة؟ سيتم حذف الروم بعد حفظ السجل.', components: [row], flags: EPHEMERAL });
}

async function closeTicket(interaction) {
  const channel = interaction.channel;
  const ticket = getTicket(channel);
  const s = data.guilds[interaction.guild.id];
  if (!ticket) return interaction.update({ content: '❌ هذا الروم مو تذكرة.', components: [] });
  if (interaction.user.id !== ticket.userId && !isStaff(interaction.member, s)) {
    return interaction.update({ content: '❌ ما عندك صلاحية إغلاق هذه التذكرة.', components: [] });
  }
  if (closing.has(channel.id)) return interaction.update({ content: '⏳ التذكرة قيد الإغلاق بالفعل.', components: [] });

  closing.add(channel.id);
  await interaction.update({ content: '⏳ جاري حفظ السجل وإغلاق التذكرة...', components: [] });

  // حفظ السجل
  if (TRANSCRIPTS) {
    try {
      const messages = await fetchAllMessages(channel);
      const file = buildTranscript(channel, ticket, messages, interaction.user);
      const fname = `ticket-${pad(ticket.number)}.txt`;

      const logEmbed = new EmbedBuilder().setColor(COLORS.bad).setTitle(`🔒 تم إغلاق تذكرة #${pad(ticket.number)}`)
        .addFields(
          { name: 'صاحب التذكرة', value: `<@${ticket.userId}>`, inline: true },
          { name: 'أغلقها', value: interaction.user.toString(), inline: true },
          { name: 'استلمها', value: ticket.claimedBy ? `<@${ticket.claimedBy}>` : 'لا أحد', inline: true },
          { name: 'السبب', value: String(ticket.reason).slice(0, 1000) },
          { name: 'عدد الرسائل', value: String(messages.length), inline: true }
        ).setTimestamp();

      const logCh = s && s.logId ? await interaction.guild.channels.fetch(s.logId).catch(() => null) : null;
      if (logCh && typeof logCh.send === 'function') {
        await logCh.send({ embeds: [logEmbed], files: [new AttachmentBuilder(file, { name: fname })], allowedMentions: { parse: [] } })
          .catch(e => console.error('⚠️ فشل إرسال السجل لروم اللوق:', e.message));
      }
      if (DM_TRANSCRIPT) {
        const owner = await client.users.fetch(ticket.userId).catch(() => null);
        if (owner) {
          await owner.send({ content: `تم إغلاق تذكرتك في **${interaction.guild.name}**. هذا سجل المحادثة:`, files: [new AttachmentBuilder(file, { name: fname })] })
            .catch(() => { /* الخاص مقفل */ });
        }
      }
    } catch (e) {
      console.error('⚠️ فشل حفظ السجل:', e.message);
    }
  }

  await channel.send({
    embeds: [new EmbedBuilder().setColor(COLORS.bad).setDescription(`🔒 تم إغلاق التذكرة بواسطة ${interaction.user.toString()} — سيتم حذف الروم بعد ${CLOSE_DELAY} ثوانٍ.`)],
    allowedMentions: { parse: [] }
  }).catch(() => {});

  setTimeout(async () => {
    try {
      delete data.tickets[channel.id];
      save();
      await channel.delete(`Ticket closed by ${interaction.user.username}`);
    } catch (e) {
      console.error('❌ فشل حذف روم التذكرة:', e.message);
    } finally {
      closing.delete(channel.id);
    }
  }, CLOSE_DELAY * 1000);
}

/* ───────────── أوامر داخل التذكرة ───────────── */
async function staffTicketCommand(interaction) {
  const ticket = getTicket(interaction.channel);
  const s = data.guilds[interaction.guild.id];
  if (!ticket) return interaction.reply({ embeds: [errEmbed('هذا الأمر يعمل داخل التذاكر فقط.')], flags: EPHEMERAL });
  if (!isStaff(interaction.member, s)) return interaction.reply({ embeds: [errEmbed('هذا الأمر لفريق الدعم فقط.')], flags: EPHEMERAL });

  const channel = interaction.channel;
  const name = interaction.commandName;

  if (name === 'add') {
    const user = interaction.options.getUser('user', true);
    if (user.bot) return interaction.reply({ embeds: [errEmbed('ما تقدر تضيف بوت للتذكرة.')], flags: EPHEMERAL });
    await channel.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true });
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(COLORS.ok).setDescription(`✅ تمت إضافة ${user.toString()} للتذكرة.`)], allowedMentions: { parse: [] } });
  }

  if (name === 'remove') {
    const user = interaction.options.getUser('user', true);
    if (user.id === ticket.userId) return interaction.reply({ embeds: [errEmbed('ما تقدر تزيل صاحب التذكرة.')], flags: EPHEMERAL });
    if (user.id === client.user.id) return interaction.reply({ embeds: [errEmbed('ما تقدر تزيل البوت.')], flags: EPHEMERAL });
    await channel.permissionOverwrites.delete(user.id);
    return interaction.reply({ embeds: [new EmbedBuilder().setColor(COLORS.warn).setDescription(`✅ تمت إزالة ${user.toString()} من التذكرة.`)], allowedMentions: { parse: [] } });
  }

  if (name === 'rename') {
    const raw = interaction.options.getString('name', true);
    const clean = raw.toLowerCase().trim().replace(/[^a-z0-9\u0600-\u06ff]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
    if (!clean) return interaction.reply({ embeds: [errEmbed('الاسم غير صالح.')], flags: EPHEMERAL });
    await interaction.deferReply();
    await channel.setName(clean);
    return interaction.editReply({ embeds: [new EmbedBuilder().setColor(COLORS.ok).setDescription(`✅ تم تغيير الاسم إلى **${clean}**`)] });
  }
}

/* ───────────── الموزّع الرئيسي ───────────── */
client.on(Events.InteractionCreate, async interaction => {
  try {
    if (!interaction.guild) return;

    if (interaction.isChatInputCommand()) {
      switch (interaction.commandName) {
        case 'setup': return await handleSetup(interaction);
        case 'close': return await askClose(interaction);
        case 'add':
        case 'remove':
        case 'rename': return await staffTicketCommand(interaction);
      }
      return;
    }

    if (interaction.isButton()) {
      switch (interaction.customId) {
        case 'ticket_open': return await showOpenModal(interaction);
        case 'ticket_claim': return await claimTicket(interaction);
        case 'ticket_close': return await askClose(interaction);
        case 'ticket_close_confirm': return await closeTicket(interaction);
        case 'ticket_close_cancel': return await interaction.update({ content: '👍 تم إلغاء الإغلاق.', components: [] });
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'ticket_modal') {
      return await createTicket(interaction);
    }
  } catch (e) {
    console.error('❌ خطأ في التفاعل:', e);
    const payload = { embeds: [errEmbed('صار خطأ غير متوقع، حاول مرة ثانية.')], flags: EPHEMERAL };
    try {
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
      else await interaction.reply(payload);
    } catch { /* التفاعل انتهى */ }
  }
});

client.on(Events.ChannelDelete, channel => {
  if (data.tickets[channel.id]) { delete data.tickets[channel.id]; save(); }
});

client.once(Events.ClientReady, async () => {
  console.log(`✅ تم تسجيل الدخول باسم: ${client.user.tag}`);
  try {
    await client.application.commands.set(commands);
    console.log('✅ تم تسجيل أوامر السلاش: /setup /add /remove /rename /close');
  } catch (e) {
    console.error('❌ فشل تسجيل الأوامر:', e.message);
  }
});

client.on(Events.Error, e => console.error('❌ Client error:', e.message));
process.on('unhandledRejection', e => console.error('❌ Unhandled rejection:', e));

client.login(TOKEN).catch(e => {
  if (/disallowed intents/i.test(e.message)) {
    console.log('❌ فعّل "Message Content Intent" من Discord Developer Portal ← Bot ← Privileged Gateway Intents،');
    console.log('   أو اجعل "transcripts": false في config.json لتعطيل حفظ السجل.');
  } else if (/invalid token|TokenInvalid/i.test(e.message)) {
    console.log('❌ التوكن غير صحيح، تأكد منه في config.json');
  } else {
    console.error('❌ فشل تسجيل الدخول:', e.message);
  }
  process.exit(1);
});
