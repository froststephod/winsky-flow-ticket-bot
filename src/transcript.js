function formatTimeOnly(date) {
  return new Intl.DateTimeFormat('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Bangkok',
  }).format(date);
}

function formatDateTime(date) {
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(date);
}

function formatAttachmentLabel(att) {
  const name = (att.name || '').toLowerCase();
  const type = (att.contentType || '').toLowerCase();

  if (type === 'image/gif' || name.endsWith('.gif')) return 'ดู GIF';
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/.test(name)) return 'ดูรูปภาพ';
  if (type.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/.test(name)) return 'ดูวิดีโอ';
  if (type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/.test(name)) return 'ฟังไฟล์เสียง';

  // ถ้าชื่อไฟล์สั้นและอ่านง่ายให้แสดงชื่อไฟล์ ถ้าเป็นรหัสยาวๆ ให้ย่อเป็นคำสั้น
  if (att.name && att.name.length <= 24 && !/^[a-f0-9_-]{16,}\./i.test(att.name)) {
    return att.name;
  }
  return 'เปิดไฟล์แนบ';
}

function quoteLines(text) {
  return text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
}

async function fetchTicketMessages(channel, maxMessages = 500) {
  const collected = [];
  let before;

  while (collected.length < maxMessages) {
    const remaining = Math.min(100, maxMessages - collected.length);
    const batch = await channel.messages.fetch({
      limit: remaining,
      ...(before ? { before } : {}),
    });

    if (batch.size === 0) break;

    for (const msg of batch.values()) {
      collected.push(msg);
    }

    before = batch.last().id;
    if (batch.size < remaining) break;
  }

  return collected.reverse();
}

/**
 * สร้างประวัติแชทแบบโปร่ง สบายตา จัดกลุ่มคนพิมพ์เดียวกัน และย่อชื่อไฟล์ยาวๆ
 * พร้อมไฟล์ .txt สำรองเฉพาะกรณีแชทยาวเกินความยาวของข้อความ Discord
 */
function buildReadableTranscript({
  channel,
  guild,
  ownerTag,
  ownerId,
  closedByTag,
  ticketTypeLabel,
  messages,
  botUserId,
}) {
  // กรองข้อความระบบของบอทเองออก เหลือเฉพาะบทสนทนาจริง
  const chatMessages = messages.filter((msg) => {
    if (botUserId && msg.author?.id === botUserId) return false;
    return true;
  });

  // จัดกลุ่มข้อความที่ส่งติดกันจากคนเดียวกันภายใน 5 นาที
  const groups = [];
  const plainLines = [];

  for (const msg of chatMessages) {
    const time = formatTimeOnly(msg.createdAt);
    const fullTime = formatDateTime(msg.createdAt);
    const authorId = msg.author?.id || 'unknown';
    const displayName = msg.author?.globalName || msg.author?.username || 'Unknown';
    const content = (msg.content || '').trim();

    const attachmentParts = [];
    const plainAttParts = [];
    if (msg.attachments?.size > 0) {
      for (const att of msg.attachments.values()) {
        const label = formatAttachmentLabel(att);
        attachmentParts.push(`[${label}](${att.url})`);
        plainAttParts.push(`[${label}] ${att.url}`);
      }
    }

    const parts = [];
    if (content) parts.push(content);
    if (attachmentParts.length > 0) parts.push(attachmentParts.join(' · '));

    const entryText =
      parts.join('\n') || '*(ไม่มีข้อความ — กรุณาเปิดสิทธิ์เนื้อหาข้อความ)*';

    const lastGroup = groups[groups.length - 1];
    const within5Min =
      lastGroup &&
      msg.createdTimestamp - lastGroup.lastTimestamp <= 5 * 60 * 1000;

    if (lastGroup && lastGroup.authorId === authorId && within5Min) {
      lastGroup.entries.push(entryText);
      lastGroup.lastTimestamp = msg.createdTimestamp;
    } else {
      groups.push({
        authorId,
        displayName,
        time,
        lastTimestamp: msg.createdTimestamp,
        entries: [entryText],
      });
    }

    const plainBody =
      [content, ...plainAttParts].filter(Boolean).join(' ') || '(ไม่มีข้อความ)';
    plainLines.push(`[${fullTime}] ${displayName}: ${plainBody}`);
  }

  // แปลงแต่ละกลุ่มให้ดูสะอาด สบายตา
  const formattedBlocks = groups.map((g) => {
    const body = g.entries.map((entry) => quoteLines(entry)).join('\n');
    return `**${g.displayName}**  ·  ${g.time}\n${body}`;
  });

  const MAX_INLINE_CHARS = 3000;
  let inlineText = '';
  let truncated = false;

  if (formattedBlocks.length === 0) {
    inlineText = '-# ไม่มีข้อความสนทนาในห้องนี้';
  } else {
    const fullInline = formattedBlocks.join('\n\n');
    if (fullInline.length <= MAX_INLINE_CHARS) {
      inlineText = fullInline;
    } else {
      truncated = true;
      const picked = [];
      let len = 0;
      for (let i = formattedBlocks.length - 1; i >= 0; i -= 1) {
        const block = formattedBlocks[i];
        if (len + block.length + 2 > MAX_INLINE_CHARS) break;
        picked.unshift(block);
        len += block.length + 2;
      }
      inlineText = `-# แสดงข้อความล่าสุด (ดูประวัติทั้งหมดได้จากไฟล์ .txt ด้านล่าง)\n\n${picked.join('\n\n')}`;
    }
  }

  const safeName = channel.name.replace(/[^a-z0-9-_]/gi, '-');
  const txtHeader = [
    `Ticket Transcript — #${channel.name}`,
    `เซิร์ฟเวอร์: ${guild?.name || 'Discord Server'}`,
    `หมวดหมู่: ${ticketTypeLabel}`,
    `ผู้เปิด: ${ownerTag} (${ownerId})`,
    `ปิดโดย: ${closedByTag}`,
    `จำนวนข้อความ: ${chatMessages.length} ข้อความ`,
    `เวลาที่ปิด: ${formatDateTime(new Date())}`,
    `----------------------------------------`,
    '',
  ].join('\n');

  const txtBuffer = Buffer.from(
    txtHeader + (plainLines.join('\n') || 'ไม่มีข้อความสนทนาในห้องนี้'),
    'utf8'
  );

  return {
    inlineText,
    truncated,
    txtBuffer,
    txtFilename: `transcript-${safeName}.txt`,
    messageCount: chatMessages.length,
  };
}

module.exports = {
  fetchTicketMessages,
  buildReadableTranscript,
};
