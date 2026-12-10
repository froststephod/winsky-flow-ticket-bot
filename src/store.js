const fs = require('node:fs');
const path = require('node:path');
const { AttachmentBuilder } = require('discord.js');
const config = require('./config');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const BACKUP_MARKER = '[WINSKY_SETTINGS_BACKUP]';
const VALID_STYLES = new Set(['Secondary', 'Primary', 'Success', 'Danger']);
const VALID_STATUSES = new Set(['online', 'idle', 'dnd', 'invisible']);
const VALID_ACTIVITIES = new Set(['Custom', 'Playing', 'Watching', 'Listening', 'Competing', 'None']);

function buildDefaultSettings() {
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
    defaultCategoryId: config.defaultCategoryId || '',
    closedCategoryId: config.closedCategoryId || '',
    staffRoleIds: [...config.staffRoleIds],
    logChannelId: config.logChannelId || '',
    backupChannelId: config.backupChannelId || '',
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
    ticketTypes: config.defaultTicketTypes.map((t) => ({ ...t })),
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

function normalizeSettings(input = {}) {
  const base = buildDefaultSettings();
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

  const rawTypes = Array.isArray(input.ticketTypes) && input.ticketTypes.length > 0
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
      description:
        String(
          item.description ||
            'ขอบคุณที่ติดต่อเราครับ กรุณาพิมพ์รายละเอียดทิ้งไว้ได้เลย ทีมงานจะรีบเข้ามาดูแลให้ครับ'
        )
          .trim()
          .slice(0, 1500),
    };
  });

  return merged;
}

let currentSettings = loadLocalSettings();

function loadLocalSettings() {
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
      return normalizeSettings(parsed);
    }
  } catch (err) {
    console.warn('[Store] อ่านไฟล์ settings.json ไม่สำเร็จ ใช้ค่าเริ่มต้นแทน:', err.message);
  }
  return buildDefaultSettings();
}

function saveLocalSettings(settings) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
  } catch (err) {
    console.warn('[Store] บันทึก settings.json ไม่สำเร็จ:', err.message);
  }
}

async function backupSettingsToDiscord(client, settings) {
  const channelId = settings.backupChannelId || config.backupChannelId;
  if (!channelId || !client?.isReady?.()) {
    return { backedUp: false, reason: 'no_channel' };
  }

  try {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
      return { backedUp: false, reason: 'invalid_channel' };
    }

    const payloadJson = JSON.stringify(settings, null, 2);
    const attachment = new AttachmentBuilder(Buffer.from(payloadJson, 'utf8'), {
      name: 'winsky-ticket-settings.json',
    });

    // ลบข้อความสำรองเก่าของบอทออกเพื่อไม่ให้รกห้อง
    const recent = await channel.messages.fetch({ limit: 15 }).catch(() => null);
    if (recent) {
      const oldBackups = recent.filter(
        (m) => m.author?.id === client.user.id && m.content?.startsWith(BACKUP_MARKER)
      );
      for (const oldMsg of oldBackups.values()) {
        await oldMsg.delete().catch(() => {});
      }
    }

    await channel.send({
      content: `${BACKUP_MARKER} อัปเดตเมื่อ ${new Date().toISOString()}`,
      files: [attachment],
    });

    return { backedUp: true };
  } catch (err) {
    console.warn('[Store Discord Backup Error]', err.message || err);
    return { backedUp: false, reason: err.message || 'error' };
  }
}

async function loadSettingsFromDiscord(client) {
  const channelId = currentSettings.backupChannelId || config.backupChannelId;
  if (!channelId || !client?.isReady?.()) return false;

  try {
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return false;

    const recent = await channel.messages.fetch({ limit: 20 });
    const latestBackup = recent.find(
      (m) =>
        m.author?.id === client.user.id &&
        m.content?.startsWith(BACKUP_MARKER) &&
        m.attachments?.size > 0
    );

    if (!latestBackup) return false;

    const att = latestBackup.attachments.first();
    const res = await fetch(att.url);
    if (!res.ok) return false;

    const parsed = await res.json();
    currentSettings = normalizeSettings({
      ...parsed,
      backupChannelId: parsed.backupChannelId || channelId,
    });
    saveLocalSettings(currentSettings);
    console.log(`[Store] โหลดค่าตั้งค่าสำรองจากห้อง Discord (${channelId}) เรียบร้อยแล้ว`);
    return true;
  } catch (err) {
    console.warn('[Store Load Discord Backup Error]', err.message || err);
    return false;
  }
}

function getSettings() {
  return currentSettings;
}

function getTicketType(typeKey) {
  return currentSettings.ticketTypes.find((t) => t.key === typeKey) || null;
}

async function updateSettings(patch, client) {
  const next = normalizeSettings({
    ...currentSettings,
    ...patch,
    presence: {
      ...currentSettings.presence,
      ...(patch.presence || {}),
    },
    controls: {
      ...currentSettings.controls,
      ...(patch.controls || {}),
    },
  });

  currentSettings = next;
  saveLocalSettings(currentSettings);
  const backupResult = await backupSettingsToDiscord(client, currentSettings);
  return { settings: currentSettings, backupResult };
}

module.exports = {
  getSettings,
  getTicketType,
  updateSettings,
  loadSettingsFromDiscord,
  normalizeSettings,
  buildDefaultSettings,
};
