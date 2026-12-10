const path = require('node:path');
const crypto = require('node:crypto');
require('dotenv').config();

function parseIdList(value) {
  if (!value) return [];
  return value
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

const DEFAULT_BANNER_PATH = path.resolve(__dirname, '..', 'assets', 'ticket-banner.png');

const DEFAULT_TICKET_TYPES = [
  {
    key: 'question',
    label: 'สอบถามทั่วไป',
    emoji: '',
    emojiKey: 'question',
    style: 'Secondary',
    channelPrefix: 'question',
    categoryId: (process.env.CATEGORY_QUESTION_ID || '').trim(),
    title: 'สอบถามทั่วไป',
    description:
      'ขอบคุณที่ติดต่อเราครับ กรุณาพิมพ์คำถามหรือรายละเอียดที่ต้องการสอบถามทิ้งไว้ได้เลย ทีมงานจะเข้ามาดูแลให้เร็วที่สุดครับ',
  },
  {
    key: 'purchase',
    label: 'สั่งซื้อสินค้า',
    emoji: '',
    emojiKey: 'purchase',
    style: 'Secondary',
    channelPrefix: 'purchase',
    categoryId: (process.env.CATEGORY_PURCHASE_ID || '').trim(),
    title: 'สั่งซื้อสินค้า',
    description:
      'ขอบคุณที่สนใจสั่งซื้อสินค้า/บริการครับ กรุณาแจ้งรายการที่ต้องการสั่งซื้อและจำนวนไว้ได้เลย ทีมงานจะรีบเข้ามาดำเนินการให้ครับ',
  },
];

const emojiOverrides = {
  question: (process.env.EMOJI_QUESTION || '').trim(),
  purchase: (process.env.EMOJI_PURCHASE || '').trim(),
  close: (process.env.EMOJI_CLOSE || '').trim(),
  reopen: (process.env.EMOJI_REOPEN || '').trim(),
  delete: (process.env.EMOJI_DELETE || '').trim(),
};

const token = process.env.DISCORD_TOKEN || '';
const dashboardPassword = (process.env.DASHBOARD_PASSWORD || 'winsky2026').trim();
const sessionSecret = crypto
  .createHash('sha256')
  .update(`${token}:${dashboardPassword}:winsky-dashboard-v1`)
  .digest('hex');

module.exports = {
  token,
  clientId: (process.env.CLIENT_ID || '').trim(),
  guildId: (process.env.GUILD_ID || '').trim(),
  defaultCategoryId: (process.env.CATEGORY_DEFAULT_ID || '').trim(),
  closedCategoryId: (process.env.CATEGORY_CLOSED_ID || '').trim(),
  staffRoleIds: parseIdList(process.env.STAFF_ROLE_IDS),
  logChannelId: (process.env.LOG_CHANNEL_ID || '').trim(),
  githubGistToken: (process.env.GITHUB_GIST_TOKEN || '').trim(),
  githubGistId: (process.env.GITHUB_GIST_ID || '').trim(),
  upstashRedisUrl: (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/$/, ''),
  upstashRedisToken: (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim(),
  bannerUrl: (process.env.BANNER_URL || '').trim(),
  defaultBannerPath: DEFAULT_BANNER_PATH,
  maxTicketsPerType: Math.max(1, Number.parseInt(process.env.MAX_TICKETS_PER_TYPE || '1', 10) || 1),
  port: Number.parseInt(process.env.PORT || '3000', 10) || 3000,
  enableWebServer: process.env.ENABLE_WEB_SERVER !== 'false',
  dashboardPassword,
  sessionSecret,
  emojiOverrides,
  defaultTicketTypes: DEFAULT_TICKET_TYPES,
};
