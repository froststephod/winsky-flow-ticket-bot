const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const EMOJI_DIR = path.resolve(__dirname, '..', 'assets', 'emojis');

const EMOJI_DEFS = {
  question: { name: 'ticket_question', file: 'ticket_question.png', fallback: '❓' },
  purchase: { name: 'ticket_purchase', file: 'ticket_purchase.png', fallback: '🛒' },
  close: { name: 'ticket_close', file: 'ticket_close.png', fallback: '🔒' },
  reopen: { name: 'ticket_reopen', file: 'ticket_reopen.png', fallback: '🔓' },
  delete: { name: 'ticket_delete', file: 'ticket_delete.png', fallback: '🗑️' },
};

const syncedEmojis = {};

async function syncApplicationEmojis(client) {
  try {
    const existing = await client.application.emojis.fetch();
    let uploadedCount = 0;

    for (const [key, def] of Object.entries(EMOJI_DEFS)) {
      let emoji = existing.find((e) => e.name === def.name);

      if (!emoji) {
        const filePath = path.join(EMOJI_DIR, def.file);
        if (fs.existsSync(filePath)) {
          emoji = await client.application.emojis.create({
            attachment: filePath,
            name: def.name,
          });
          uploadedCount += 1;
        }
      }

      if (emoji) {
        syncedEmojis[key] = `<:${emoji.name}:${emoji.id}>`;
      }
    }

    console.log(
      `[Emojis] พร้อมใช้งานอิโมจิเมทัลลิกครบ ${Object.keys(syncedEmojis).length} ตัว` +
        (uploadedCount > 0 ? ` (อัปโหลดใหม่ ${uploadedCount} ตัว)` : ' (โหลดจาก Application Emojis)')
    );
  } catch (err) {
    console.error('[Emojis Sync Error]', err.message || err);
  }
}

function getEmoji(key) {
  const override = config.emojiOverrides?.[key];
  if (override) return override;
  if (syncedEmojis[key]) return syncedEmojis[key];
  return EMOJI_DEFS[key]?.fallback || '';
}

module.exports = {
  EMOJI_DEFS,
  syncApplicationEmojis,
  getEmoji,
};
