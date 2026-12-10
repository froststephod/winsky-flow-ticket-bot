const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings-by-guild.json');
const GIST_FILENAME = 'winsky-ticket-settings.json';
const UPSTASH_KEY = 'winsky:ticket:settings:v1';

const VALID_STYLES = new Set(['Secondary', 'Primary', 'Success', 'Danger']);
const VALID_STATUSES = new Set(['online', 'idle', 'dnd', 'invisible']);
const VALID_ACTIVITIES = new Set(['Custom', 'Playing', 'Watching', 'Listening', 'Competing', 'None']);

function buildDefaultSettings(guildId = '') {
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

function getStorageProvider() {
  if (config.upstashRedisUrl && config.upstashRedisToken) {
    return 'upstash_redis';
  }
  if (config.githubGistToken && config.githubGistId) {
    return 'github_gist';
  }
  return 'local_only';
}

const storeState = loadLocalStore();
let lastSyncAt = null;
let lastSyncError = null;

function hydrateStoreObject(parsed) {
  if (!parsed || typeof parsed !== 'object') return;
  if (parsed.guilds && typeof parsed.guilds === 'object') {
    for (const [gid, data] of Object.entries(parsed.guilds)) {
      storeState.guilds[gid] = normalizeSettings(data, gid);
    }
  }
  if (parsed.globalPresence && typeof parsed.globalPresence === 'object') {
    storeState.globalPresence = {
      ...storeState.globalPresence,
      ...parsed.globalPresence,
    };
  }
}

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
      if (parsed?.guilds && typeof parsed.guilds === 'object') {
        for (const [gid, data] of Object.entries(parsed.guilds)) {
          initial.guilds[gid] = normalizeSettings(data, gid);
        }
      }
      if (parsed?.globalPresence) {
        initial.globalPresence = { ...initial.globalPresence, ...parsed.globalPresence };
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

async function loadFromExternalDb() {
  const provider = getStorageProvider();
  if (provider === 'local_only') {
    console.log('[Store] ใช้ไฟล์ในเครื่อง (ยังไม่ได้ตั้งค่าฐานข้อมูลภายนอก)');
    return false;
  }

  try {
    if (provider === 'upstash_redis') {
      const res = await fetch(`${config.upstashRedisUrl}/get/${encodeURIComponent(UPSTASH_KEY)}`, {
        headers: { Authorization: `Bearer ${config.upstashRedisToken}` },
      });
      if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
      const json = await res.json();
      if (json?.result) {
        const parsed = typeof json.result === 'string' ? JSON.parse(json.result) : json.result;
        hydrateStoreObject(parsed);
        saveLocalStore();
        lastSyncAt = new Date().toISOString();
        lastSyncError = null;
        console.log(`[Store] โหลดค่าตั้งค่า ${Object.keys(storeState.guilds).length} เซิร์ฟเวอร์จาก Upstash Redis เรียบร้อย`);
        return true;
      }
      return false;
    }

    if (provider === 'github_gist') {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(config.githubGistId)}`, {
        headers: {
          Authorization: `Bearer ${config.githubGistToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'winsky-flow-ticket-bot',
        },
      });
      if (!res.ok) throw new Error(`GitHub Gist HTTP ${res.status}`);
      const gist = await res.json();
      const file = gist?.files?.[GIST_FILENAME] || Object.values(gist?.files || {})[0];
      if (file?.content) {
        const parsed = JSON.parse(file.content);
        hydrateStoreObject(parsed);
        saveLocalStore();
        lastSyncAt = new Date().toISOString();
        lastSyncError = null;
        console.log(`[Store] โหลดค่าตั้งค่า ${Object.keys(storeState.guilds).length} เซิร์ฟเวอร์จาก Private GitHub Gist เรียบร้อย`);
        return true;
      }
      return false;
    }
  } catch (err) {
    lastSyncError = String(err?.message || err);
    console.warn(`[Store External Load Error (${provider})]`, lastSyncError);
  }
  return false;
}

async function saveToExternalDb() {
  const provider = getStorageProvider();
  if (provider === 'local_only') {
    return { synced: false, provider, reason: 'not_configured' };
  }

  const serialized = JSON.stringify(
    {
      updatedAt: new Date().toISOString(),
      globalPresence: storeState.globalPresence,
      guilds: storeState.guilds,
    },
    null,
    2
  );

  try {
    if (provider === 'upstash_redis') {
      const res = await fetch(`${config.upstashRedisUrl}/set/${encodeURIComponent(UPSTASH_KEY)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.upstashRedisToken}`,
          'Content-Type': 'application/json',
        },
        body: serialized,
      });
      if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
      lastSyncAt = new Date().toISOString();
      lastSyncError = null;
      return { synced: true, provider };
    }

    if (provider === 'github_gist') {
      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(config.githubGistId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${config.githubGistToken}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'winsky-flow-ticket-bot',
        },
        body: JSON.stringify({
          files: {
            [GIST_FILENAME]: { content: serialized },
          },
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`GitHub Gist HTTP ${res.status} ${detail.slice(0, 120)}`);
      }
      lastSyncAt = new Date().toISOString();
      lastSyncError = null;
      return { synced: true, provider };
    }
  } catch (err) {
    lastSyncError = String(err?.message || err);
    console.warn(`[Store External Save Error (${provider})]`, lastSyncError);
    return { synced: false, provider, reason: lastSyncError };
  }

  return { synced: false, provider };
}

function getStorageStatus() {
  const provider = getStorageProvider();
  return {
    provider,
    connected: provider !== 'local_only' && !lastSyncError,
    guildCount: Object.keys(storeState.guilds).length,
    lastSyncAt,
    lastSyncError,
  };
}

function getSettings(guildId) {
  const key = String(guildId || '').trim();
  if (!key) return buildDefaultSettings('');
  if (!storeState.guilds[key]) {
    storeState.guilds[key] = buildDefaultSettings(key);
  }
  return storeState.guilds[key];
}

function getTicketType(guildId, typeKey) {
  return getSettings(guildId).ticketTypes.find((t) => t.key === typeKey) || null;
}

function getGlobalPresence() {
  return storeState.globalPresence;
}

async function updateSettings(guildId, patch) {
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

  const syncResult = await saveToExternalDb();
  return { settings: next, syncResult };
}

module.exports = {
  getSettings,
  getTicketType,
  getGlobalPresence,
  getStorageStatus,
  updateSettings,
  loadFromExternalDb,
  saveToExternalDb,
  normalizeSettings,
  buildDefaultSettings,
};
