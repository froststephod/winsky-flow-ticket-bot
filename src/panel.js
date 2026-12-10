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
  TextDisplayBuilder,
} = require('discord.js');
const config = require('./config');
const { getEmoji } = require('./emojis');

/**
 * สร้างข้อความ Ticket Panel แบบ Discord Components V2
 * เลย์เอาต์เหมือนในรูป: แบนเนอร์เต็มกรอบ + เส้นคั่น + ปุ่ม Secondary 3 ปุ่ม
 */
function buildTicketPanelPayload() {
  const files = [];
  let mediaUrl = config.bannerUrl;

  if (!mediaUrl && fs.existsSync(config.defaultBannerPath)) {
    files.push(new AttachmentBuilder(config.defaultBannerPath, { name: 'ticket-banner.png' }));
    mediaUrl = 'attachment://ticket-banner.png';
  }

  const components = [];

  if (mediaUrl) {
    const gallery = new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder()
        .setURL(mediaUrl)
        .setDescription('Ticket Panel Banner')
    );
    components.push(gallery);
  } else {
    components.push(
      new TextDisplayBuilder().setContent('## TICKET PANEL\nเลือกหัวข้อด้านล่างเพื่อเปิดห้อง Ticket')
    );
  }

  // เส้นคั่นแนวนอนระหว่างแบนเนอร์กับปุ่ม
  components.push(
    new SeparatorBuilder()
      .setDivider(true)
      .setSpacing(SeparatorSpacingSize.Small)
  );

  // ปุ่ม 3 ปุ่มเรียงในแถวเดียวแบบ Secondary (สีเทาเข้มขอบบาง)
  const buttons = Object.values(config.ticketTypes).map((type) => {
    const btn = new ButtonBuilder()
      .setCustomId(`ticket:open:${type.key}`)
      .setLabel(type.label)
      .setStyle(ButtonStyle.Secondary);

    const emoji = getEmoji(type.emojiKey);
    if (emoji) {
      btn.setEmoji(emoji);
    }

    return btn;
  });

  components.push(new ActionRowBuilder().addComponents(buttons));

  return {
    flags: MessageFlags.IsComponentsV2,
    components,
    files,
  };
}

/**
 * สร้างข้อความต้อนรับภายในห้อง Ticket (Components V2 Container)
 */
function buildTicketWelcomePayload({ user, ticketType, staffRoleIds }) {
  const staffMentions = staffRoleIds.length
    ? staffRoleIds.map((id) => `<@&${id}>`).join(' ')
    : 'ทีมงาน';

  const typeEmoji = getEmoji(ticketType.emojiKey);
  const closeEmoji = getEmoji('close');
  const deleteEmoji = getEmoji('delete');

  const closeBtn = new ButtonBuilder()
    .setCustomId('ticket:close')
    .setLabel('ปิด Ticket')
    .setStyle(ButtonStyle.Secondary);
  if (closeEmoji) closeBtn.setEmoji(closeEmoji);

  const deleteBtn = new ButtonBuilder()
    .setCustomId('ticket:delete:ask')
    .setLabel('ลบห้อง')
    .setStyle(ButtonStyle.Danger);
  if (deleteEmoji) deleteBtn.setEmoji(deleteEmoji);

  const container = new ContainerBuilder()
    .setAccentColor(0xd4d4d8)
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
 * ข้อความเมื่อปิด Ticket (ให้เลือก Reopen หรือ Delete)
 */
function buildTicketClosedPayload({ closedById, ownerId, dmSent }) {
  const closeEmoji = getEmoji('close');
  const reopenEmoji = getEmoji('reopen');
  const deleteEmoji = getEmoji('delete');

  const reopenBtn = new ButtonBuilder()
    .setCustomId('ticket:reopen')
    .setLabel('เปิดใหม่')
    .setStyle(ButtonStyle.Secondary);
  if (reopenEmoji) reopenBtn.setEmoji(reopenEmoji);

  const deleteBtn = new ButtonBuilder()
    .setCustomId('ticket:delete:confirm')
    .setLabel('ลบห้อง')
    .setStyle(ButtonStyle.Danger);
  if (deleteEmoji) deleteBtn.setEmoji(deleteEmoji);

  const dmLine = dmSent
    ? `\nส่งประวัติแชทเข้า DM ส่วนตัวของ <@${ownerId}> เรียบร้อยแล้ว`
    : `\n*(ไม่สามารถส่ง DM ให้ <@${ownerId}> ได้ — ผู้ใช้อาจปิดรับข้อความส่วนตัว)*`;

  const container = new ContainerBuilder()
    .setAccentColor(0x71717a)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### ${closeEmoji ? `${closeEmoji} ` : ''}ปิด Ticket แล้ว\n` +
          `ห้องนี้ถูกปิดโดย <@${closedById}> ผู้เปิด Ticket จะไม่สามารถมองเห็นหรือส่งข้อความได้แล้ว` +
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
  guildName,
  channelName,
  ticketTypeLabel,
  closedByTag,
  messageCount,
  inlineText,
  truncated,
  txtFilename,
  txtBuffer,
}) {
  const closeEmoji = getEmoji('close');
  const closedAt = new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(new Date());

  const container = new ContainerBuilder()
    .setAccentColor(0xd4d4d8)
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
    )
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small)
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `-# ปิดโดย ${closedByTag}  •  ${closedAt}  •  ${messageCount} ข้อความ`
      )
    );

  const files = [];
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
function buildTicketReopenedPayload({ reopenedById, ownerId }) {
  const reopenEmoji = getEmoji('reopen');
  const container = new ContainerBuilder()
    .setAccentColor(0xd4d4d8)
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
