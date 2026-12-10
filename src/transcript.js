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

function isImageAttachment(att) {
  const name = (att.name || '').toLowerCase();
  const type = (att.contentType || '').toLowerCase();
  return (
    type.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/.test(name)
  );
}

function formatAttachmentLabel(att) {
  const name = (att.name || '').toLowerCase();
  const type = (att.contentType || '').toLowerCase();

  if (type === 'image/gif' || name.endsWith('.gif')) return 'ดู GIF';
  if (type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/.test(name)) return 'ดูรูปภาพ';
  if (type.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/.test(name)) return 'ดูวิดีโอ';
  if (type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/.test(name)) return 'ฟังไฟล์เสียง';

  if (att.name && att.name.length <= 24 && !/^[a-f0-9_-]{16,}\./i.test(att.name)) {
    return att.name;
  }
  return 'เปิดไฟล์แนบ';
}

function getSafeImageExt(att) {
  const name = (att.name || '').toLowerCase();
  const match = name.match(/\.(png|jpe?g|webp|gif)$/);
  if (match) return match[1] === 'jpeg' ? 'jpg' : match[1];
  const type = (att.contentType || '').toLowerCase();
  if (type.includes('gif')) return 'gif';
  if (type.includes('webp')) return 'webp';
  if (type.includes('jpeg') || type.includes('jpg')) return 'jpg';
  return 'png';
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
 * ดาวน์โหลดรูปภาพที่ส่งในห้อง Ticket มาเก็บเป็น Buffer เพื่อแนบซ้ำลง DM / Log
 * (ทำให้รูปขึ้นแสดงในการ์ดทันที และไม่หายแม้ลบห้อง Ticket ทิ้งแล้ว)
 */
async function collectInlineImages(rawImageRefs) {
  const MAX_IMAGES = 9; // เผื่อ 1 ช่องให้ไฟล์ .txt กรณีแชทยาว
  const MAX_SINGLE_BYTES = 4 * 1024 * 1024; // 4 MB ต่อรูป
  const MAX_TOTAL_BYTES = 7 * 1024 * 1024; // รวมไม่เกิน 7 MB (ปลอดภัยภายใต้ลิมิต 8-10 MB ของ Discord)

  const selected = rawImageRefs.slice(0, MAX_IMAGES);
  const mediaItems = [];
  let totalBytes = 0;

  for (let i = 0; i < selected.length; i += 1) {
    const ref = selected[i];
    const filename = `ticket_img_${i + 1}.${ref.ext}`;
    const caption = `รูปจาก ${ref.displayName} · ${ref.time}`;

    let buffer = null;
    if (!ref.size || ref.size <= MAX_SINGLE_BYTES) {
      try {
        const res = await fetch(ref.url);
        if (res.ok) {
          const arrBuf = await res.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length <= MAX_SINGLE_BYTES && totalBytes + buf.length <= MAX_TOTAL_BYTES) {
            buffer = buf;
            totalBytes += buf.length;
          }
        }
      } catch {
        // หากดาวน์โหลดไม่สำเร็จ ใช้ลิงก์ URL เดิมแทน
      }
    }

    if (buffer) {
      mediaItems.push({
        url: `attachment://${filename}`,
        filename,
        buffer,
        description: caption,
      });
    } else {
      mediaItems.push({
        url: ref.url,
        filename: null,
        buffer: null,
        description: caption,
      });
    }
  }

  return mediaItems;
}

/**
 * สร้างประวัติแชทแบบโปร่ง สบายตา จัดกลุ่มคนพิมพ์เดียวกัน
 * พร้อมดึงรูปภาพที่ส่งในห้องมาแสดงในการ์ด DM / ห้อง Log ทันที
 */
async function buildReadableTranscript({
  channel,
  guild,
  ownerTag,
  ownerId,
  closedByTag,
  ticketTypeLabel,
  messages,
  botUserId,
}) {
  const chatMessages = messages.filter((msg) => {
    if (botUserId && msg.author?.id === botUserId) return false;
    return true;
  });

  const groups = [];
  const plainLines = [];
  const rawImageRefs = [];

  for (const msg of chatMessages) {
    const time = formatTimeOnly(msg.createdAt);
    const fullTime = formatDateTime(msg.createdAt);
    const authorId = msg.author?.id || 'unknown';
    const displayName = msg.author?.globalName || msg.author?.username || 'Unknown';
    const content = (msg.content || '').trim();

    const attachmentParts = [];
    const plainAttParts = [];
    let imageCountInMsg = 0;

    if (msg.attachments?.size > 0) {
      for (const att of msg.attachments.values()) {
        const label = formatAttachmentLabel(att);
        plainAttParts.push(`[${label}] ${att.url}`);

        if (isImageAttachment(att)) {
          imageCountInMsg += 1;
          rawImageRefs.push({
            url: att.url,
            ext: getSafeImageExt(att),
            size: att.size || 0,
            displayName,
            time,
          });
        } else {
          attachmentParts.push(`[${label}](${att.url})`);
        }
      }
    }

    const parts = [];
    if (content) parts.push(content);
    if (attachmentParts.length > 0) parts.push(attachmentParts.join(' · '));
    if (imageCountInMsg > 0 && parts.length === 0) {
      parts.push(imageCountInMsg > 1 ? `*(แนบรูปภาพ ${imageCountInMsg} รูปด้านล่าง)*` : '*(แนบรูปภาพด้านล่าง)*');
    }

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

  const mediaItems = await collectInlineImages(rawImageRefs);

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
    mediaItems,
    extraImageCount: Math.max(0, rawImageRefs.length - mediaItems.length),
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
