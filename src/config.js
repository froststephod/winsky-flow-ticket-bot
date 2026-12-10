const path = require('node:path');
require('dotenv').config();

function parseIdList(value) {
  if (!value) return [];
  return value
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}

const DEFAULT_BANNER_PATH = path.resolve(__dirname, '..', 'assets', 'ticket-banner.png');

const TICKET_TYPES = {
  question: {
    key: 'question',
    label: 'สอบถามทั่วไป',
    emojiKey: 'question',
    channelPrefix: 'question',
    categoryId: process.env.CATEGORY_QUESTION_ID || process.env.CATEGORY_DEFAULT_ID || null,
    title: 'สอบถามทั่วไป',
    description:
      'ขอบคุณที่ติดต่อเราครับ กรุณาพิมพ์คำถามหรือรายละเอียดที่ต้องการสอบถามทิ้งไว้ได้เลย ทีมงานจะเข้ามาดูแลให้เร็วที่สุดครับ',
  },
  purchase: {
    key: 'purchase',
    label: 'สั่งซื้อสินค้า',
    emojiKey: 'purchase',
    channelPrefix: 'purchase',
    categoryId: process.env.CATEGORY_PURCHASE_ID || process.env.CATEGORY_DEFAULT_ID || null,
    title: 'สั่งซื้อสินค้า',
    description:
      'ขอบคุณที่สนใจสั่งซื้อสินค้า/บริการครับ กรุณาแจ้งรายการที่ต้องการสั่งซื้อและจำนวนไว้ได้เลย ทีมงานจะรีบเข้ามาดำเนินการให้ครับ',
  },
};

const emojiOverrides = {
  question: (process.env.EMOJI_QUESTION || '').trim(),
  purchase: (process.env.EMOJI_PURCHASE || '').trim(),
  close: (process.env.EMOJI_CLOSE || '').trim(),
  reopen: (process.env.EMOJI_REOPEN || '').trim(),
  delete: (process.env.EMOJI_DELETE || '').trim(),
};

module.exports = {
  token: process.env.DISCORD_TOKEN || '',
  clientId: process.env.CLIENT_ID || '',
  guildId: process.env.GUILD_ID || '',
  staffRoleIds: parseIdList(process.env.STAFF_ROLE_IDS),
  logChannelId: (process.env.LOG_CHANNEL_ID || '').trim(),
  bannerUrl: (process.env.BANNER_URL || '').trim(),
  defaultBannerPath: DEFAULT_BANNER_PATH,
  maxTicketsPerType: Math.max(1, Number.parseInt(process.env.MAX_TICKETS_PER_TYPE || '1', 10) || 1),
  port: Number.parseInt(process.env.PORT || '3000', 10) || 3000,
  enableWebServer: process.env.ENABLE_WEB_SERVER !== 'false',
  emojiOverrides,
  ticketTypes: TICKET_TYPES,
};
