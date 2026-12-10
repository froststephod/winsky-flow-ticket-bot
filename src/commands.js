const {
  ChannelType,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
} = require('discord.js');
const config = require('./config');

const commands = [
  new SlashCommandBuilder()
    .setName('ticket-panel')
    .setDescription('ส่ง Ticket Panel แบบ Components V2 (แบนเนอร์ WINSKY FLOW + ปุ่มเปิด Ticket)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption((opt) =>
      opt
        .setName('channel')
        .setDescription('เลือกห้องที่ต้องการส่ง Panel (หากไม่เลือกจะส่งในห้องปัจจุบัน)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName('ticket-close')
    .setDescription('ปิดห้อง Ticket ปัจจุบัน (ล็อกสิทธิ์ผู้เปิดห้องและส่ง Log เข้า DM)'),

  new SlashCommandBuilder()
    .setName('ticket-delete')
    .setDescription('ลบห้อง Ticket ปัจจุบัน (เฉพาะแอดมิน/ทีมงาน)'),

  new SlashCommandBuilder()
    .setName('ticket-add')
    .setDescription('เพิ่มสมาชิกเข้ามาในห้อง Ticket นี้ (เฉพาะแอดมิน/ทีมงาน)')
    .addUserOption((opt) =>
      opt
        .setName('user')
        .setDescription('สมาชิกที่ต้องการเพิ่มเข้าห้อง Ticket')
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName('ticket-remove')
    .setDescription('นำสมาชิกออกจากห้อง Ticket นี้ (เฉพาะแอดมิน/ทีมงาน)')
    .addUserOption((opt) =>
      opt
        .setName('user')
        .setDescription('สมาชิกที่ต้องการนำออกจากห้อง Ticket')
        .setRequired(true)
    ),
];

async function registerSlashCommandsForGuild(clientId, guildId, guildName = '') {
  const rest = new REST({ version: '10' }).setToken(config.token);
  const body = commands.map((cmd) => cmd.toJSON());
  await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body });
  console.log(
    `[Commands] ลงทะเบียน ${body.length} Slash Commands ไปที่ ${guildName || guildId} (${guildId}) เรียบร้อย`
  );
}

async function registerSlashCommands(clientId, guilds = []) {
  const rest = new REST({ version: '10' }).setToken(config.token);
  const body = commands.map((cmd) => cmd.toJSON());

  // ลงทะเบียนเข้าทุกเซิร์ฟเวอร์ที่บอทอยู่จริงทันที (ไม่ต้องรอ Global cache)
  const targetGuilds = Array.isArray(guilds) ? guilds : [...guilds.values()];
  for (const guild of targetGuilds) {
    try {
      await registerSlashCommandsForGuild(clientId, guild.id, guild.name);
    } catch (err) {
      console.error(`[Commands] ลงทะเบียนที่ ${guild.name} (${guild.id}) ไม่สำเร็จ:`, err.message || err);
    }
  }

  // ลงทะเบียน Global เสริมไว้ด้วย
  try {
    await rest.put(Routes.applicationCommands(clientId), { body });
    console.log(`[Commands] ลงทะเบียน ${body.length} Global Slash Commands เรียบร้อย`);
  } catch (err) {
    console.error('[Commands Global Error]', err.message || err);
  }
}

module.exports = {
  commands,
  registerSlashCommands,
  registerSlashCommandsForGuild,
};
