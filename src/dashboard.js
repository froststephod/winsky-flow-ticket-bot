const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { ActivityType, ChannelType } = require('discord.js');
const config = require('./config');
const store = require('./store');
const { buildTicketPanelPayload } = require('./panel');
const { listGuildTickets, closeTicketChannel } = require('./tickets');

const COOKIE_NAME = 'wf_dash_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 วัน

function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function signSession(exp) {
  const payload = String(exp);
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifySession(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  const exp = Number.parseInt(expStr, 10);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;

  const expected = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(expStr)
    .digest('hex');

  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyPassword(input) {
  const a = Buffer.from(String(input || ''), 'utf8');
  const b = Buffer.from(String(config.dashboardPassword || ''), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthenticated(req) {
  const cookies = parseCookies(req.headers.cookie);
  return verifySession(cookies[COOKIE_NAME]);
}

function requireAuth(req, res, next) {
  if (!isAuthenticated(req)) {
    return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน' });
  }
  return next();
}

function applyBotPresence(client, presence) {
  if (!client?.user) return;
  const p = presence || store.getGlobalPresence() || {};
  const status = p.status || 'online';
  const type = p.activityType || 'None';
  const text = (p.activityText || '').trim();

  const activities = [];
  if (type !== 'None' && text) {
    if (type === 'Custom') {
      activities.push({ name: 'status', state: text, type: ActivityType.Custom });
    } else if (ActivityType[type] !== undefined) {
      activities.push({ name: text, type: ActivityType[type] });
    }
  }

  client.user.setPresence({ status, activities });
}

function resolveImageInput(input) {
  const val = String(input || '').trim();
  if (!val) return null;
  if (val.startsWith('data:image/')) {
    return val;
  }
  if (/^https?:\/\//i.test(val)) {
    return val;
  }
  throw new Error('รูปภาพต้องเป็นไฟล์ที่อัปโหลด หรือ URL ที่ขึ้นต้นด้วย http:// หรือ https://');
}

function attachDashboard(app, getClient, getRuntimeState) {
  app.use(express.json({ limit: '12mb' }));

  const publicDir = path.resolve(__dirname, '..', 'public');
  const assetsDir = path.resolve(__dirname, '..', 'assets');

  // เสิร์ฟรูปแบนเนอร์และอิโมจิสำหรับ Live Preview บนหน้าเว็บ
  app.use('/assets', express.static(assetsDir));
  app.use(express.static(publicDir));

  // Health Check JSON สำหรับตรวจสอบสถานะบอทและ Uptime Monitor
  app.get('/health', (_req, res) => {
    const client = getClient();
    const runtime = getRuntimeState();
    res.status(200).json({
      status: 'ok',
      bot: client?.user?.tag || 'starting',
      state: runtime.botState,
      gatewayCheck: runtime.gatewayCheck,
      guilds: client?.guilds?.cache?.map((g) => ({ id: g.id, name: g.name })) || [],
      lastError: runtime.lastError,
    });
  });

  // ==========================================
  // Auth API
  // ==========================================
  app.get('/api/me', (req, res) => {
    res.json({ authenticated: isAuthenticated(req) });
  });

  app.post('/api/login', (req, res) => {
    const password = req.body?.password;
    if (!verifyPassword(password)) {
      return res.status(401).json({ error: 'รหัสผ่านไม่ถูกต้อง' });
    }

    const token = signSession(Date.now() + SESSION_TTL_MS);
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
    );
    return res.json({ ok: true });
  });

  app.post('/api/logout', (_req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });

  // ==========================================
  // Protected Admin API
  // ==========================================
  app.get('/api/overview', requireAuth, (_req, res) => {
    const client = getClient();
    const runtime = getRuntimeState();
    const guilds = client?.guilds?.cache
      ? [...client.guilds.cache.values()].map((g) => ({
          id: g.id,
          name: g.name,
          iconUrl: g.iconURL({ extension: 'png', size: 64 }) || null,
          memberCount: g.memberCount || 0,
        }))
      : [];

    res.json({
      bot: {
        tag: client?.user?.tag || 'กำลังเชื่อมต่อ...',
        id: client?.user?.id || null,
        avatarUrl: client?.user?.displayAvatarURL?.({ extension: 'png', size: 128 }) || null,
        online: Boolean(client?.isReady?.()),
        state: runtime.botState,
        uptimeMs: client?.uptime || 0,
        lastError: runtime.lastError,
      },
      guilds,
      storage: store.getStorageStatus(),
    });
  });

  app.get('/api/guild/:guildId/resources', requireAuth, async (req, res) => {
    const client = getClient();
    if (!client?.isReady?.()) {
      return res.status(503).json({ error: 'บอทยังไม่เชื่อมต่อกับ Discord' });
    }

    const guild = client.guilds.cache.get(req.params.guildId);
    if (!guild) {
      return res.status(404).json({ error: 'ไม่พบเซิร์ฟเวอร์นี้ในรายชื่อเซิร์ฟของบอท' });
    }

    const channels = [...guild.channels.cache.values()];

    const categories = channels
      .filter((c) => c.type === ChannelType.GuildCategory)
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((c) => ({ id: c.id, name: c.name }));

    const textChannels = channels
      .filter(
        (c) =>
          c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement
      )
      .sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition)
      .map((c) => ({
        id: c.id,
        name: c.name,
        parentName: c.parent?.name || null,
      }));

    const roles = [...guild.roles.cache.values()]
      .filter((r) => r.id !== guild.roles.everyone.id && !r.managed)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.hexColor && r.hexColor !== '#000000' ? r.hexColor : '#a1a1aa',
      }));

    const tickets = listGuildTickets(guild);

    res.json({
      guild: { id: guild.id, name: guild.name },
      categories,
      textChannels,
      roles,
      tickets,
      settings: store.getSettings(guild.id),
    });
  });

  app.get('/api/guild/:guildId/settings', requireAuth, (req, res) => {
    res.json({ settings: store.getSettings(req.params.guildId) });
  });

  app.put('/api/guild/:guildId/settings', requireAuth, async (req, res) => {
    try {
      const result = await store.updateSettings(req.params.guildId, req.body || {});
      res.json({
        ok: true,
        settings: result.settings,
        syncResult: result.syncResult,
        storage: store.getStorageStatus(),
      });
    } catch (err) {
      console.error('[Dashboard Save Settings Error]', err);
      res.status(400).json({ error: err.message || 'บันทึกการตั้งค่าไม่สำเร็จ' });
    }
  });

  app.post('/api/panel/send', requireAuth, async (req, res) => {
    const client = getClient();
    if (!client?.isReady?.()) {
      return res.status(503).json({ error: 'บอทยังไม่พร้อมเชื่อมต่อกับ Discord' });
    }

    const { guildId, channelId } = req.body || {};
    if (!guildId || !channelId) {
      return res.status(400).json({ error: 'กรุณาเลือกเซิร์ฟเวอร์และห้องที่จะส่ง Panel' });
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      return res.status(404).json({ error: 'ไม่พบเซิร์ฟเวอร์นี้' });
    }

    const channel = guild.channels.cache.get(channelId);
    if (!channel || !channel.isTextBased()) {
      return res.status(404).json({ error: 'ไม่พบห้องข้อความที่เลือก' });
    }

    try {
      const sent = await channel.send(buildTicketPanelPayload(guildId));
      return res.json({
        ok: true,
        channelName: channel.name,
        messageId: sent.id,
      });
    } catch (err) {
      console.error('[Dashboard Send Panel Error]', err);
      return res.status(500).json({
        error: `ส่ง Panel ไม่สำเร็จ: ${err.message || 'กรุณาเช็กสิทธิ์ Send Messages / Attach Files ของบอท'}`,
      });
    }
  });

  app.post('/api/tickets/:guildId/:channelId/close', requireAuth, async (req, res) => {
    const client = getClient();
    if (!client?.isReady?.()) {
      return res.status(503).json({ error: 'บอทยังไม่พร้อมเชื่อมต่อกับ Discord' });
    }

    const guild = client.guilds.cache.get(req.params.guildId);
    const channel = guild?.channels?.cache?.get(req.params.channelId);
    if (!guild || !channel) {
      return res.status(404).json({ error: 'ไม่พบห้อง Ticket นี้' });
    }

    try {
      const result = await closeTicketChannel({
        client,
        guild,
        channel,
        closedByTag: 'Admin (Web Dashboard)',
        closedByLabel: '**แอดมิน (Web Dashboard)**',
      });
      return res.json({ ok: true, ...result });
    } catch (err) {
      console.error('[Dashboard Close Ticket Error]', err);
      return res.status(500).json({ error: err.message || 'ปิดห้อง Ticket ไม่สำเร็จ' });
    }
  });

  app.delete('/api/tickets/:guildId/:channelId', requireAuth, async (req, res) => {
    const client = getClient();
    if (!client?.isReady?.()) {
      return res.status(503).json({ error: 'บอทยังไม่พร้อมเชื่อมต่อกับ Discord' });
    }

    const guild = client.guilds.cache.get(req.params.guildId);
    const channel = guild?.channels?.cache?.get(req.params.channelId);
    if (!guild || !channel) {
      return res.status(404).json({ error: 'ไม่พบห้อง Ticket นี้' });
    }

    try {
      await channel.delete('Deleted via Web Dashboard');
      return res.json({ ok: true });
    } catch (err) {
      console.error('[Dashboard Delete Ticket Error]', err);
      return res.status(500).json({ error: err.message || 'ลบห้อง Ticket ไม่สำเร็จ' });
    }
  });

  // ==========================================
  // Bot Profile API (Avatar / Banner / Name / Bio / Presence)
  // ==========================================
  app.get('/api/bot/profile', requireAuth, async (req, res) => {
    const client = getClient();
    if (!client?.isReady?.()) {
      return res.status(503).json({ error: 'บอทยังไม่พร้อมเชื่อมต่อกับ Discord' });
    }

    try {
      const freshUser = await client.user.fetch(true).catch(() => client.user);
      const freshApp = await client.application.fetch().catch(() => client.application);
      const guildId = String(req.query.guildId || '').trim();
      const guild = guildId ? client.guilds.cache.get(guildId) : null;
      const me = guild ? await guild.members.fetchMe().catch(() => guild.members.me) : null;

      return res.json({
        profile: {
          username: freshUser.username || '',
          tag: freshUser.tag || '',
          avatarUrl: freshUser.displayAvatarURL({ extension: 'png', size: 256 }),
          bannerUrl: freshUser.bannerURL({ size: 1024 }) || '',
          description: freshApp?.description || '',
          nickname: me?.nickname || '',
          presence: store.getGlobalPresence(),
        },
      });
    } catch (err) {
      console.error('[Dashboard Get Profile Error]', err);
      return res.status(500).json({ error: err.message || 'ดึงข้อมูลโปรไฟล์บอทไม่สำเร็จ' });
    }
  });

  app.post('/api/bot/profile', requireAuth, async (req, res) => {
    const client = getClient();
    if (!client?.isReady?.()) {
      return res.status(503).json({ error: 'บอทยังไม่พร้อมเชื่อมต่อกับ Discord' });
    }

    const {
      guildId,
      username,
      nickname,
      description,
      avatarData,
      clearAvatar,
      bannerData,
      clearBanner,
      presence,
    } = req.body || {};

    const updated = [];
    const warnings = [];

    // 1. รูปโปรไฟล์ (Avatar)
    try {
      if (clearAvatar) {
        await client.user.setAvatar(null);
        updated.push('ลบรูปโปรไฟล์แล้ว');
      } else if (avatarData) {
        await client.user.setAvatar(resolveImageInput(avatarData));
        updated.push('เปลี่ยนรูปโปรไฟล์แล้ว');
      }
    } catch (err) {
      warnings.push(`เปลี่ยนรูปโปรไฟล์ไม่สำเร็จ: ${err.message || err}`);
    }

    // 2. แบนเนอร์โปรไฟล์ (Banner)
    try {
      if (clearBanner) {
        await client.user.setBanner(null);
        updated.push('ลบแบนเนอร์โปรไฟล์แล้ว');
      } else if (bannerData) {
        await client.user.setBanner(resolveImageInput(bannerData));
        updated.push('เปลี่ยนแบนเนอร์โปรไฟล์แล้ว');
      }
    } catch (err) {
      warnings.push(`เปลี่ยนแบนเนอร์โปรไฟล์ไม่สำเร็จ: ${err.message || err}`);
    }

    // 3. ชื่อบอท (Global Username)
    if (typeof username === 'string' && username.trim() && username.trim() !== client.user.username) {
      try {
        await client.user.setUsername(username.trim());
        updated.push('เปลี่ยนชื่อบอทแล้ว');
      } catch (err) {
        warnings.push(`เปลี่ยนชื่อบอทไม่สำเร็จ (Discord จำกัด 2 ครั้ง/ชม.): ${err.message || err}`);
      }
    }

    // 4. ชื่อเล่นในเซิร์ฟเวอร์ (Server Nickname)
    if (guildId && typeof nickname === 'string') {
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        try {
          const me = await guild.members.fetchMe().catch(() => guild.members.me);
          const nextNick = nickname.trim() || null;
          if (me && (me.nickname || null) !== nextNick) {
            await me.setNickname(nextNick);
            updated.push('เปลี่ยนชื่อเล่นในเซิร์ฟเวอร์แล้ว');
          }
        } catch (err) {
          warnings.push(`เปลี่ยนชื่อเล่นในเซิร์ฟเวอร์ไม่สำเร็จ: ${err.message || err}`);
        }
      }
    }

    // 5. คำอธิบายบอท (About Me / Bio)
    if (typeof description === 'string') {
      try {
        const freshApp = await client.application.fetch().catch(() => client.application);
        if ((freshApp?.description || '') !== description.trim()) {
          await client.application.edit({ description: description.trim() });
          updated.push('อัปเดตคำอธิบายเกี่ยวกับบอทแล้ว');
        }
      } catch (err) {
        warnings.push(`อัปเดต Bio ไม่สำเร็จ: ${err.message || err}`);
      }
    }

    // 6. สถานะและกิจกรรมบอท (Presence)
    if (presence && typeof presence === 'object') {
      try {
        const targetGuildId = guildId || [...client.guilds.cache.keys()][0] || '';
        if (targetGuildId) {
          const saved = await store.updateSettings(targetGuildId, { presence });
          applyBotPresence(client, saved.settings.presence);
        } else {
          applyBotPresence(client, presence);
        }
        updated.push('อัปเดตสถานะบอทแล้ว');
      } catch (err) {
        warnings.push(`อัปเดตสถานะบอทไม่สำเร็จ: ${err.message || err}`);
      }
    }

    const freshUser = await client.user.fetch(true).catch(() => client.user);
    const freshApp = await client.application.fetch().catch(() => client.application);
    const guild = guildId ? client.guilds.cache.get(guildId) : null;
    const me = guild ? await guild.members.fetchMe().catch(() => guild.members.me) : null;

    return res.json({
      ok: warnings.length === 0,
      updated,
      warnings,
      profile: {
        username: freshUser.username || '',
        tag: freshUser.tag || '',
        avatarUrl: freshUser.displayAvatarURL({ extension: 'png', size: 256 }),
        bannerUrl: freshUser.bannerURL({ size: 1024 }) || '',
        description: freshApp?.description || '',
        nickname: me?.nickname || '',
        presence: store.getGlobalPresence(),
      },
    });
  });

  // เสิร์ฟหน้าเว็บ Dashboard หลักที่ /
  app.get('/', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });
}

module.exports = {
  attachDashboard,
  applyBotPresence,
};
