const fs = require('node:fs');
const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
} = require('discord.js');
const config = require('./config');
const store = require('./store');
const { getEmoji } = require('./emojis');

const STYLE_MAP = {
  Secondary: ButtonStyle.Secondary,
  Primary: ButtonStyle.Primary,
  Success: ButtonStyle.Success,
  Danger: ButtonStyle.Danger,
};

function parseAccentColor(hex, fallback = 0xd4d4d8) {
  const clean = String(hex || '').replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return Number.parseInt(clean, 16);
  }
  return fallback;
}

function resolveTypeEmoji(type) {
  if (type.emoji && type.emoji.trim()) return type.emoji.trim();
  if (type.emojiKey) return getEmoji(type.emojiKey);
  return '';
}

/**
 * สร้างข้อความ Ticket Panel แบบ Discord Components V2 จากค่าตั้งค่าของเซิร์ฟเวอร์นั้น
 * รองรับหัวข้อ + ข้อความรายละเอียด + เลือกตำแหน่งแบนเนอร์ (บน/ล่าง) + เลือกใส่กรอบการ์ด + ปุ่ม/Dropdown
 */
function buildTicketPanelPayload(guildId, settingsOverride = null) {
  const settings = settingsOverride || store.getSettings(guildId);
  const files = [];
  let mediaUrl = settings.bannerUrl;

  if (!mediaUrl && fs.existsSync(config.defaultBannerPath)) {
    files.push(new AttachmentBuilder(config.defaultBannerPath, { name: 'ticket-banner.png' }));
    mediaUrl = 'attachment://ticket-banner.png';
  }

  // สร้างบล็อกข้อความ (ถ้าผู้ใช้กรอกหัวข้อหรือรายละเอียดไว้)
  const titleText = (settings.panelTitle || '').trim();
  const descText = (settings.panelDescription || '').trim();
  let combinedText = '';
  if (titleText && descText) {
    combinedText = `### ${titleText}\n${descText}`;
  } else if (titleText) {
    combinedText = `### ${titleText}`;
  } else if (descText) {
    combinedText = descText;
  }

  const textBlock = combinedText ? new TextDisplayBuilder().setContent(combinedText) : null;
  const mediaBlock = mediaUrl
    ? new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder()
          .setURL(mediaUrl)
          .setDescription('Ticket Panel Banner')
      )
    : null;

  // Fallback กรณีไม่มีทั้งข้อความและรูป
  const fallbackBlock =
    !textBlock && !mediaBlock
      ? new TextDisplayBuilder().setContent('## TICKET PANEL\nเลือกหัวข้อด้านล่างเพื่อเปิดห้อง Ticket')
      : null;

  // สร้างตัวเลือกเปิด Ticket (แบบปุ่มกด หรือ แบบเมนู Dropdown)
  const actionRows = [];
  if (settings.panelInputType === 'select') {
    const select = new StringSelectMenuBuilder()
      .setCustomId('ticket:select')
      .setPlaceholder(settings.panelSelectPlaceholder || 'เลือกหัวข้อที่ต้องการติดต่อแอดมิน');

    for (const type of settings.ticketTypes) {
      const opt = new StringSelectMenuOptionBuilder()
        .setLabel(type.label)
        .setValue(type.key);

      if (type.title && type.title !== type.label) {
        opt.setDescription(type.title.slice(0, 100));
      }

      const emoji = resolveTypeEmoji(type);
      if (emoji) {
        try {
          opt.setEmoji(emoji);
        } catch {
          // ข้ามหากใส่อิโมจิผิดรูปแบบ
        }
      }
      select.addOptions(opt);
    }
    actionRows.push(new ActionRowBuilder().addComponents(select));
  } else {
    const allButtons = settings.ticketTypes.map((type) => {
      const btn = new ButtonBuilder()
        .setCustomId(`ticket:open:${type.key}`)
        .setLabel(type.label)
        .setStyle(STYLE_MAP[type.style] || ButtonStyle.Secondary);

      const emoji = resolveTypeEmoji(type);
      if (emoji) {
        try {
          btn.setEmoji(emoji);
        } catch {
          // ข้ามหากใส่อิโมจิผิดรูปแบบ
        }
      }

      return btn;
    });

    for (let i = 0; i < allButtons.length; i += 5) {
      actionRows.push(new ActionRowBuilder().addComponents(allButtons.slice(i, i + 5)));
    }
  }

  const separator = new SeparatorBuilder()
    .setDivider(true)
    .setSpacing(SeparatorSpacingSize.Small);

  const bannerAtBottom = settings.panelBannerPosition === 'bottom';

  // โหมดเปิดกรอบการ์ด (ContainerBuilder)
  if (settings.panelUseCard) {
    const container = new ContainerBuilder();
    if (settings.panelShowAccent) {
      container.setAccentColor(parseAccentColor(settings.accentColor, 0xd4d4d8));
    }

    if (bannerAtBottom) {
      if (textBlock) container.addTextDisplayComponents(textBlock);
      if (mediaBlock) container.addMediaGalleryComponents(mediaBlock);
    } else {
      if (mediaBlock) container.addMediaGalleryComponents(mediaBlock);
      if (textBlock) container.addTextDisplayComponents(textBlock);
    }

    if (fallbackBlock) container.addTextDisplayComponents(fallbackBlock);

    // วางปุ่ม/เมนูไว้นอกกรอบด้านล่างเหมือนรูป Demoshop (สะอาดตา)
    return {
      flags: MessageFlags.IsComponentsV2,
      components: [container, ...actionRows],
      files,
    };
  }

  // โหมดปิดกรอบ (เรียบหรูไม่มีกรอบ)
  const components = [];
  if (bannerAtBottom) {
    if (textBlock) components.push(textBlock);
    if (mediaBlock) components.push(mediaBlock);
  } else {
    if (mediaBlock) components.push(mediaBlock);
    if (textBlock) components.push(textBlock);
  }
  if (fallbackBlock) components.push(fallbackBlock);

  components.push(separator);
  for (const row of actionRows) {
    components.push(row);
  }

  return {
    flags: MessageFlags.IsComponentsV2,
    components,
    files,
  };
}

/**
 * สร้างข้อความต้อนรับภายในห้อง Ticket (Components V2 Container)
 */
function buildTicketWelcomePayload({ guildId, user, ticketType, staffRoleIds }) {
  const settings = store.getSettings(guildId);
  const staffMentions = staffRoleIds.length
    ? staffRoleIds.map((id) => `<@&${id}>`).join(' ')
    : 'ทีมงาน';

  const typeEmoji = resolveTypeEmoji(ticketType);
  const closeEmoji = getEmoji('close');
  const deleteEmoji = getEmoji('delete');

  const closeBtn = new ButtonBuilder()
    .setCustomId('ticket:close')
    .setLabel(settings.controls.closeLabel || 'ปิด Ticket')
    .setStyle(ButtonStyle.Secondary);
  if (closeEmoji) closeBtn.setEmoji(closeEmoji);

  const deleteBtn = new ButtonBuilder()
    .setCustomId('ticket:delete:ask')
    .setLabel(settings.controls.deleteLabel || 'ลบห้อง')
    .setStyle(ButtonStyle.Danger);
  if (deleteEmoji) deleteBtn.setEmoji(deleteEmoji);

  const container = new ContainerBuilder()
    .setAccentColor(parseAccentColor(settings.accentColor, 0xd4d4d8))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ${typeEmoji ? `${typeEmoji} ` : ''}${ticketType.title}\n` +
          `สวัสดี <@${user.id}> (${staffMentions})\n\n` +
          `${ticketType.description}`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small)
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(closeBtn, deleteBtn)
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: {
      users: [user.id],
      roles: staffRoleIds,
    },
  };
}

/**
 * ข้อความเมื่อปิด Ticket (ให้เลือก เปิดใหม่ หรือ ลบห้อง)
 */
function buildTicketClosedPayload({ guildId, closedByLabel, ownerId, dmSent, dmEnabled }) {
  const settings = store.getSettings(guildId);
  const closeEmoji = getEmoji('close');
  const reopenEmoji = getEmoji('reopen');
  const deleteEmoji = getEmoji('delete');

  const reopenBtn = new ButtonBuilder()
    .setCustomId('ticket:reopen')
    .setLabel(settings.controls.reopenLabel || 'เปิดใหม่')
    .setStyle(ButtonStyle.Secondary);
  if (reopenEmoji) reopenBtn.setEmoji(reopenEmoji);

  const deleteBtn = new ButtonBuilder()
    .setCustomId('ticket:delete:confirm')
    .setLabel(settings.controls.deleteLabel || 'ลบห้อง')
    .setStyle(ButtonStyle.Danger);
  if (deleteEmoji) deleteBtn.setEmoji(deleteEmoji);

  let dmLine = '';
  if (dmEnabled) {
    dmLine = dmSent
      ? `\nส่งประวัติแชทเข้า DM ส่วนตัวของ <@${ownerId}> เรียบร้อยแล้ว`
      : `\n*(ไม่สามารถส่ง DM ให้ <@${ownerId}> ได้ — ผู้ใช้อาจปิดรับข้อความส่วนตัว)*`;
  }

  const container = new ContainerBuilder()
    .setAccentColor(0x71717a)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ${closeEmoji ? `${closeEmoji} ` : ''}ปิด Ticket แล้ว\n` +
          `ห้องนี้ถูกปิดโดย ${closedByLabel} ผู้เปิด Ticket จะไม่สามารถมองเห็นหรือส่งข้อความได้แล้ว` +
          dmLine
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small)
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(reopenBtn, deleteBtn)
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

/**
 * การ์ดสรุปและประวัติแชทที่ส่งเข้า DM ส่วนตัว (ดีไซน์โปร่ง มินิมอล อ่านสบายตา)
 */
function buildTicketDmLogPayload({
  guildId,
  guildName,
  channelName,
  ticketTypeLabel,
  closedByTag,
  messageCount,
  inlineText,
  mediaItems = [],
  extraImageCount = 0,
  truncated,
  txtFilename,
  txtBuffer,
}) {
  const settings = store.getSettings(guildId);
  const closeEmoji = getEmoji('close');
  const closedAt = new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(new Date());

  const container = new ContainerBuilder()
    .setAccentColor(parseAccentColor(settings.accentColor, 0xd4d4d8))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ${closeEmoji ? `${closeEmoji} ` : ''}ปิด Ticket แล้ว\n` +
          `-# ${guildName}  •  ${ticketTypeLabel}  •  #${channelName}`
      )
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Large)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(inlineText)
    );

  const files = [];

  // แสดงรูปภาพ/สลิป/GIF ที่ส่งในห้อง Ticket ขึ้นมาในการ์ดทันที
  if (Array.isArray(mediaItems) && mediaItems.length > 0) {
    const gallery = new MediaGalleryBuilder();
    for (const item of mediaItems.slice(0, 10)) {
      const galleryItem = new MediaGalleryItemBuilder().setURL(item.url);
      if (item.description) {
        galleryItem.setDescription(item.description.slice(0, 100));
      }
      gallery.addItems(galleryItem);

      if (item.buffer && item.filename) {
        files.push(new AttachmentBuilder(item.buffer, { name: item.filename }));
      }
    }
    container.addMediaGalleryComponents(gallery);
  }

  const footerExtra =
    extraImageCount > 0 ? `  •  (+อีก ${extraImageCount} รูป)` : '';

  container
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `-# ปิดโดย ${closedByTag}  •  ${closedAt}  •  ${messageCount} ข้อความ${footerExtra}`
      )
    );

  if (truncated && txtBuffer && txtFilename) {
    container.addFileComponents(
      new FileBuilder().setURL(`attachment://${txtFilename}`)
    );
    files.push(new AttachmentBuilder(txtBuffer, { name: txtFilename }));
  }

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    files,
  };
}

/**
 * ข้อความเมื่อเปิด Ticket กลับมาใช้งานอีกครั้ง
 */
function buildTicketReopenedPayload({ guildId, reopenedById, ownerId }) {
  const settings = store.getSettings(guildId);
  const reopenEmoji = getEmoji('reopen');
  const container = new ContainerBuilder()
    .setAccentColor(parseAccentColor(settings.accentColor, 0xd4d4d8))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ${reopenEmoji ? `${reopenEmoji} ` : ''}เปิด Ticket ใหม่แล้ว\nห้อง Ticket ถูกเปิดใช้งานอีกครั้งโดย <@${reopenedById}> (แจ้งเตือน <@${ownerId}>)`
      )
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: {
      users: [ownerId],
    },
  };
}

/**
 * ข้อความยืนยันก่อนลบห้อง Ticket
 */
function buildDeleteConfirmPayload() {
  const deleteEmoji = getEmoji('delete');
  const container = new ContainerBuilder()
    .setAccentColor(0xef4444)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ${deleteEmoji ? `${deleteEmoji} ` : ''}ยืนยันการลบห้อง Ticket\nหากลบแล้วจะไม่สามารถกู้คืนแชทในห้องนี้ได้ ต้องการลบห้องนี้ใช่ไหม?`
      )
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('ticket:delete:confirm')
          .setLabel('ยืนยันลบห้อง')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId('ticket:delete:cancel')
          .setLabel('ยกเลิก')
          .setStyle(ButtonStyle.Secondary)
      )
    );

  return {
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    components: [container],
  };
}

module.exports = {
  buildTicketPanelPayload,
  buildTicketWelcomePayload,
  buildTicketClosedPayload,
  buildTicketDmLogPayload,
  buildTicketReopenedPayload,
  buildDeleteConfirmPayload,
};
