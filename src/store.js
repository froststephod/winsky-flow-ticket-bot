const fs = require('node:fs');
const path = require('node:path');
const { AttachmentBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const config = require('./config');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings-by-guild.json');
const BACKUP_MARKER_PREFIX = '[WINSKY_GUILD_SETTINGS:';
const DB_CHANNEL_NAME = 'ticket-settings-db';
const DB_CHANNEL_TOPIC = 'winsky_ticket_settings_store | ห้องลับเก็บค่าตั้งค่าบอท Ticket อัตโนมัติ (ห้ามลบ)';

const VALID_STYLES = new Set(['Secondary', 'Primary', 'Success', 'Danger']);
const VALID_STATUSES = new Set(['online', 'idle', 'dnd', 'invisible']);
const VALID_ACTIVITIES = new Set(['Custom', 'Playing', 'Watching', 'Listening', 'Competing', 'None']);

function buildDefaultSettings(guildId = '') {
  // ใช้ค่า ENV เริ่มต้นเฉพาะกรณีตรงกับ GUILD_ID หรือยังไม่ได้กำหนด GUILD_ID
  const useEnvIds = !config.guildId || !guildId || config.guildId === guildId;
  return {
    bannerUrl: config.bannerUrl || '',
    panelTitle: '',
    panelDescription: '',
    panelUseCard: false,
    panelShowAccent: false,
    panelBannerPosition: 'top',
    panelInputType: 'buttons',
    panelSelectPlaceholder: 'เลือกหัวข้อที่ต้องการติดต่อแอดมิน',
    accentColor: '#d4d4d8',
    defaultCategoryId: useEnvIds ? config.defaultCategoryId || '' : '',
    closedCategoryId: useEnvIds ? config.closedCategoryId || '' : '',
    staffRoleIds: useEnvIds ? [...config.staffRoleIds] : [],
    logChannelId: useEnvIds ? config.logChannelId || '' : '',
    backupChannelId: useEnvIds ? config.backupChannelId || '' : '',
    sendDmLog: true,
    maxTicketsPerType: config.maxTicketsPerType || 1,
    presence: {
      status: 'online',
      activityType: 'Watching',
      activityText: 'WINSKY FLOW · Support',
    },
    controls: {
      closeLabel: 'ปิด Ticket',
      reopenLabel: 'เปิดใหม่',
      deleteLabel: 'ลบห้อง',
    },
    ticketTypes: config.defaultTicketTypes.map((t) => ({
      ...t,
      categoryId: useEnvIds ? t.categoryId || '' : '',
    })),
  };
}

function sanitizeKey(raw, fallbackIdx) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned || `ticket_${fallbackIdx + 1}`;
}

function sanitizePrefix(raw, fallbackKey) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 24);
  return cleaned || fallbackKey || 'ticket';
}

function sanitizeHexColor(raw) {
  const val = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(val)) return val.toLowerCase();
  return '#d4d4d8';
}

function normalizeSettings(input = {}, guildId = '') {
  const base = buildDefaultSettings(guildId);
  const merged = {
    ...base,
    bannerUrl: typeof input.bannerUrl === 'string' ? input.bannerUrl.trim() : base.bannerUrl,
    panelTitle:
      typeof input.panelTitle === 'string'
        ? input.panelTitle.trim().slice(0, 150)
        : base.panelTitle,
    panelDescription:
      typeof input.panelDescription === 'string'
        ? input.panelDescription.trim().slice(0, 2500)
        : base.panelDescription,
    panelUseCard:
      typeof input.panelUseCard === 'boolean' ? input.panelUseCard : base.panelUseCard,
    panelShowAccent:
      typeof input.panelShowAccent === 'boolean' ? input.panelShowAccent : base.panelShowAccent,
    panelBannerPosition:
      input.panelBannerPosition === 'bottom' ? 'bottom' : 'top',
    panelInputType:
      input.panelInputType === 'select' ? 'select' : 'buttons',
    panelSelectPlaceholder:
      typeof input.panelSelectPlaceholder === 'string' && input.panelSelectPlaceholder.trim()
        ? input.panelSelectPlaceholder.trim().slice(0, 100)
        : base.panelSelectPlaceholder,
    accentColor: sanitizeHexColor(input.accentColor || base.accentColor),
    defaultCategoryId:
      typeof input.defaultCategoryId === 'string'
        ? input.defaultCategoryId.trim()
        : base.defaultCategoryId,
    closedCategoryId:
      typeof input.closedCategoryId === 'string'
        ? input.closedCategoryId.trim()
        : base.closedCategoryId,
    staffRoleIds: Array.isArray(input.staffRoleIds)
      ? [...new Set(input.staffRoleIds.map((id) => String(id).trim()).filter(Boolean))]
      : base.staffRoleIds,
    logChannelId:
      typeof input.logChannelId === 'string' ? input.logChannelId.trim() : base.logChannelId,
    backupChannelId:
      typeof input.backupChannelId === 'string'
        ? input.backupChannelId.trim()
        : base.backupChannelId,
    sendDmLog: typeof input.sendDmLog === 'boolean' ? input.sendDmLog : base.sendDmLog,
    maxTicketsPerType: Math.min(
      10,
      Math.max(1, Number.parseInt(input.maxTicketsPerType ?? base.maxTicketsPerType, 10) || 1)
    ),
    presence: {
      status: VALID_STATUSES.has(input.presence?.status)
        ? input.presence.status
        : base.presence.status,
      activityType: VALID_ACTIVITIES.has(input.presence?.activityType)
        ? input.presence.activityType
        : base.presence.activityType,
      activityText:
        typeof input.presence?.activityText === 'string'
          ? input.presence.activityText.trim().slice(0, 128)
          : base.presence.activityText,
    },
    controls: {
      closeLabel:
        String(input.controls?.closeLabel || base.controls.closeLabel).trim().slice(0, 40) ||
        'ปิด Ticket',
      reopenLabel:
        String(input.controls?.reopenLabel || base.controls.reopenLabel).trim().slice(0, 40) ||
        'เปิดใหม่',
      deleteLabel:
        String(input.controls?.deleteLabel || base.controls.deleteLabel).trim().slice(0, 40) ||
        'ลบห้อง',
    },
    ticketTypes: [],
  };

  const rawTypes =
    Array.isArray(input.ticketTypes) && input.ticketTypes.length > 0
      ? input.ticketTypes.slice(0, 10)
      : base.ticketTypes;

  const usedKeys = new Set();
  merged.ticketTypes = rawTypes.map((item, idx) => {
    let key = sanitizeKey(item.key, idx);
    while (usedKeys.has(key)) {
      key = `${key.slice(0, 20)}_${idx + 1}`;
    }
    usedKeys.add(key);

    const style = VALID_STYLES.has(item.style) ? item.style : 'Secondary';
    return {
      key,
      label: String(item.label || 'เปิด Ticket').trim().slice(0, 80) || 'เปิด Ticket',
      emoji: typeof item.emoji === 'string' ? item.emoji.trim().slice(0, 64) : '',
      emojiKey: typeof item.emojiKey === 'string' ? item.emojiKey.trim() : '',
      style,
      channelPrefix: sanitizePrefix(item.channelPrefix, key),
      categoryId: typeof item.categoryId === 'string' ? item.categoryId.trim() : '',
      title: String(item.title || item.label || 'Ticket').trim().slice(0, 100) || 'Ticket',
      description: String(
        item.description ||
          'ขอบคุณที่ติดต่อเราครับ กรุณาพิมพ์รายละเอียดทิ้งไว้ได้เลย ทีมงานจะรีบเข้ามาดูแลให้ครับ'
      )
        .trim()
        .slice(0, 1500),
    };
  });

  return merged;
}

// state แยกตาม guildId + globalPresence
const storeState = loadLocalStore();

function loadLocalStore() {
  const initial = {
    guilds: {},
    globalPresence: {
      status: 'online',
      activityType: 'Watching',
      activityText: 'WINSKY FLOW · Support',
    },
  };
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        if (parsed.guilds && typeof parsed.guilds === 'object') {
          for (const [gid, data] of Object.entries(parsed.guilds)) {
            initial.guilds[gid] = normalizeSettings(data, gid);
          }
        }
        if (parsed.globalPresence) {
          initial.globalPresence = {
            ...initial.globalPresence,
            ...parsed.globalPresence,
          };
        }
      }
    }
  } catch (err) {
    console.warn('[Store] อ่านไฟล์ settings-by-guild.json ไม่สำเร็จ:', err.message);
  }
  return initial;
}

function saveLocalStore() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(storeState, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Store] บันทึก settings-by-guild.json ไม่สำเร็จ:', err.message);
  }
}

function findAutoDbChannel(guild) {
  if (!guild) return null;
  const channels = [...guild.channels.cache.values()].filter(
    (c) => c.type === ChannelType.GuildText
  );
  return (
    channels.find((c) => c.topic?.includes('winsky_ticket_settings_store')) ||
    channels.find((c) => c.name === DB_CHANNEL_NAME) ||
    null
  );
}

async function ensureGuildBackupChannel(guild, preferredChannelId, client) {
  if (!guild || !client?.user) return null;

  // 1. ถ้าผู้ใช้เลือกห้องสำรองเองไว้ในเซิร์ฟเวอร์นี้ ให้ใช้ห้องนั้น
  if (preferredChannelId) {
    const ch = guild.channels.cache.get(preferredChannelId);
    if (ch && ch.isTextBased()) return ch;
  }

  // 2. ถ้ามีห้อง #ticket-settings-db อยู่แล้วในเซิร์ฟเวอร์นี้ ให้ใช้ต่อ
  const existing = findAutoDbChannel(guild);
  if (existing) return existing;

  // 3. ถ้ายังไม่มี ให้สร้างห้องลับอัตโนมัติ (ซ่อนจาก @everyone เห็นเฉพาะบอท/แอดมิน)
  try {
    const created = await guild.channels.create({
      name: DB_CHANNEL_NAME,
      type: ChannelType.GuildText,
      topic: DB_CHANNEL_TOPIC,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel],
        },
        {
          id: client.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.ManageMessages,
          ],
        },
      ],
      reason: 'Auto-created private storage channel for WINSKY FLOW Ticket Bot settings',
    });
    console.log(`[Store] สร้างห้องเก็บค่าตั้งค่าลับ #${created.name} ใน ${guild.name} เรียบร้อย`);
    return created;
  } catch (err) {
    console.warn(`[Store] สร้างห้องเก็บค่าตั้งค่าอัตโนมัติใน ${guild.name} ไม่สำเร็จ:`, err.message || err);
    return null;
  }
}

async function backupGuildSettingsToDiscord(guildId, client, settings) {
  if (!guildId || !client?.isReady?.()) {
    return { backedUp: false, reason: 'bot_not_ready' };
  }

  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    return { backedUp: false, reason: 'guild_not_found' };
  }

  const channel = await ensureGuildBackupChannel(guild, settings.backupChannelId, client);
  if (!channel) {
    return { backedUp: false, reason: 'no_backup_channel' };
  }

  try {
    // อัปเดต backupChannelId ใน memory ด้วยถ้าเป็นการสร้างห้องอัตโนมัติ
    if (!settings.backupChannelId) {
      settings.backupChannelId = channel.id;
      storeState.guilds[guildId] = settings;
      saveLocalStore();
    }

    const marker = `${BACKUP_MARKER_PREFIX}${guildId}]`;
    const payloadJson = JSON.stringify(settings, null, 2);
    const attachment = new AttachmentBuilder(Buffer.from(payloadJson, 'utf8'), {
      name: `winsky-settings-${guildId}.json`,
    });

    // ลบข้อความสำรองเก่าของเซิร์ฟนี้ในห้องนั้นออกเพื่อไม่ให้รก
    const recent = await channel.messages.fetch({ limit: 15 }).catch(() => null);
    if (recent) {
      const oldBackups = recent.filter(
        (m) =>
          m.author?.id === client.user.id &&
          (m.content?.startsWith(marker) || m.content?.startsWith('[WINSKY_SETTINGS_BACKUP]'))
      );
      for (const oldMsg of oldBackups.values()) {
        await oldMsg.delete().catch(() => {});
      }
    }

    await channel.send({
      content: `${marker} อัปเดตเมื่อ ${new Date().toISOString()}`,
      files: [attachment],
    });

    return { backedUp: true, channelId: channel.id, channelName: channel.name };
  } catch (err) {
    console.warn(`[Store Backup Error ${guildId}]`, err.message || err);
    return { backedUp: false, reason: err.message || 'error' };
  }
}

async function loadGuildSettingsFromDiscord(guild, client) {
  if (!guild || !client?.isReady?.()) return false;

  const candidates = [];
  const autoCh = findAutoDbChannel(guild);
  if (autoCh) candidates.push(autoCh);

  const savedChId = storeState.guilds[guild.id]?.backupChannelId;
  if (savedChId && guild.channels.cache.has(savedChId)) {
    const ch = guild.channels.cache.get(savedChId);
    if (ch && !candidates.some((c) => c.id === ch.id)) candidates.push(ch);
  }

  if (config.backupChannelId && guild.channels.cache.has(config.backupChannelId)) {
    const ch = guild.channels.cache.get(config.backupChannelId);
    if (ch && !candidates.some((c) => c.id === ch.id)) candidates.push(ch);
  }

  const marker = `${BACKUP_MARKER_PREFIX}${guild.id}]`;

  for (const channel of candidates) {
    if (!channel?.isTextBased?.()) continue;
    try {
      const recent = await channel.messages.fetch({ limit: 20 });
      const latestBackup = recent.find(
        (m) =>
          m.author?.id === client.user.id &&
          (m.content?.startsWith(marker) || m.content?.startsWith('[WINSKY_SETTINGS_BACKUP]')) &&
          m.attachments?.size > 0
      );

      if (!latestBackup) continue;

      const att = latestBackup.attachments.first();
      const res = await fetch(att.url);
      if (!res.ok) continue;

      const parsed = await res.json();
      const normalized = normalizeSettings(
        {
          ...parsed,
          backupChannelId: parsed.backupChannelId || channel.id,
        },
        guild.id
      );

      storeState.guilds[guild.id] = normalized;
      if (normalized.presence) {
        storeState.globalPresence = { ...normalized.presence };
      }
      saveLocalStore();
      console.log(
        `[Store] โหลดค่าตั้งค่าของเซิร์ฟเวอร์ ${guild.name} (${guild.id}) จาก #${channel.name} เรียบร้อยแล้ว`
      );
      return true;
    } catch (err) {
      console.warn(`[Store Load Error ${guild.name}]`, err.message || err);
    }
  }

  return false;
}

async function loadAllGuildSettingsFromDiscord(client) {
  if (!client?.isReady?.()) return;
  for (const guild of client.guilds.cache.values()) {
    await loadGuildSettingsFromDiscord(guild, client);
  }
}

function getSettings(guildId) {
  const key = String(guildId || '').trim();
  if (!key) {
    return buildDefaultSettings('');
  }
  if (!storeState.guilds[key]) {
    storeState.guilds[key] = buildDefaultSettings(key);
  }
  return storeState.guilds[key];
}

function getTicketType(guildId, typeKey) {
  const settings = getSettings(guildId);
  return settings.ticketTypes.find((t) => t.key === typeKey) || null;
}

function getGlobalPresence() {
  return storeState.globalPresence;
}

async function updateSettings(guildId, patch, client) {
  const key = String(guildId || '').trim();
  if (!key) {
    throw new Error('กรุณาระบุเซิร์ฟเวอร์ที่ต้องการบันทึกการตั้งค่า');
  }

  const prev = getSettings(key);
  const next = normalizeSettings(
    {
      ...prev,
      ...patch,
      presence: {
        ...prev.presence,
        ...(patch.presence || {}),
      },
      controls: {
        ...prev.controls,
        ...(patch.controls || {}),
      },
    },
    key
  );

  storeState.guilds[key] = next;
  if (patch.presence) {
    storeState.globalPresence = { ...next.presence };
  }
  saveLocalStore();

  const backupResult = await backupGuildSettingsToDiscord(key, client, next);
  return { settings: next, backupResult };
}

module.exports = {
  DB_CHANNEL_NAME,
  getSettings,
  getTicketType,
  getGlobalPresence,
  updateSettings,
  loadGuildSettingsFromDiscord,
  loadAllGuildSettingsFromDiscord,
  normalizeSettings,
  buildDefaultSettings,
};
