const { ChannelType, MessageFlags, PermissionFlagsBits } = require('discord.js');
const store = require('./store');
const {
  buildTicketWelcomePayload,
  buildTicketClosedPayload,
  buildTicketDmLogPayload,
  buildTicketReopenedPayload,
  buildDeleteConfirmPayload,
} = require('./panel');
const { getEmoji } = require('./emojis');
const { fetchTicketMessages, buildReadableTranscript } = require('./transcript');

function sanitizeChannelSlug(name) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 20);
  return slug || 'user';
}

function encodeTicketTopic({ ownerId, typeKey, status = 'open' }) {
  return `ticket_owner:${ownerId} | ticket_type:${typeKey} | ticket_status:${status}`;
}

function parseTicketTopic(topic) {
  if (!topic || !topic.includes('ticket_owner:')) return null;
  const ownerMatch = topic.match(/ticket_owner:(\d+)/);
  const typeMatch = topic.match(/ticket_type:([a-z0-9_-]+)/i);
  const statusMatch = topic.match(/ticket_status:(open|closed)/i);

  if (!ownerMatch) return null;
  return {
    ownerId: ownerMatch[1],
    typeKey: typeMatch ? typeMatch[1] : 'question',
    status: statusMatch ? statusMatch[1].toLowerCase() : 'open',
  };
}

function isStaffOrAdmin(member, guildId) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions?.has(PermissionFlagsBits.ManageChannels)) return true;
  const settings = store.getSettings(guildId || member.guild?.id);
  return settings.staffRoleIds.some((roleId) => member.roles?.cache?.has(roleId));
}

function listGuildTickets(guild) {
  if (!guild) return [];
  const settings = store.getSettings(guild.id);
  const tickets = [];

  for (const ch of guild.channels.cache.values()) {
    if (ch.type !== ChannelType.GuildText) continue;
    const meta = parseTicketTopic(ch.topic);
    if (!meta) continue;
    const typeObj = settings.ticketTypes.find((t) => t.key === meta.typeKey);
    tickets.push({
      id: ch.id,
      name: ch.name,
      ownerId: meta.ownerId,
      typeKey: meta.typeKey,
      typeLabel: typeObj?.label || meta.typeKey,
      status: meta.status,
      parentId: ch.parentId || null,
      parentName: ch.parent?.name || null,
      createdAt: ch.createdAt?.toISOString() || null,
    });
  }

  tickets.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return tickets;
}

async function closeTicketChannel({ client, guild, channel, closedByTag, closedByLabel }) {
  const meta = parseTicketTopic(channel.topic);
  if (!meta) {
    throw new Error('ห้องนี้ไม่ใช่ห้อง Ticket');
  }
  if (meta.status === 'closed') {
    return { alreadyClosed: true, meta, dmSent: false };
  }

  const guildId = guild?.id || channel.guildId;
  const settings = store.getSettings(guildId);
  const ticketType = store.getTicketType(guildId, meta.typeKey);
  const ticketTypeLabel = ticketType?.label || meta.typeKey;
  const originalChannelName = channel.name;

  // 1. ดึงข้อความและรูปภาพ จัดรูปแบบให้อ่านใน DM ได้ทันที
  const messages = await fetchTicketMessages(channel, 500);
  const ownerUser = await client.users.fetch(meta.ownerId).catch(() => null);
  const transcript = await buildReadableTranscript({
    channel,
    guild,
    ownerTag: ownerUser?.tag || ownerUser?.username || meta.ownerId,
    ownerId: meta.ownerId,
    closedByTag,
    ticketTypeLabel,
    messages,
    botUserId: client.user.id,
  });

  const dmPayload = buildTicketDmLogPayload({
    guildId,
    guildName: guild?.name || 'Discord Server',
    channelName: originalChannelName,
    ticketTypeLabel,
    closedByTag,
    messageCount: transcript.messageCount,
    inlineText: transcript.inlineText,
    mediaItems: transcript.mediaItems,
    extraImageCount: transcript.extraImageCount,
    truncated: transcript.truncated,
    txtFilename: transcript.txtFilename,
    txtBuffer: transcript.txtBuffer,
  });

  // 2. ส่งประวัติแชทเข้า DM ส่วนตัวของผู้เปิด Ticket (ถ้าเปิดใช้งาน)
  let dmSent = false;
  if (settings.sendDmLog && ownerUser) {
    try {
      await ownerUser.send(dmPayload);
      dmSent = true;
    } catch (dmErr) {
      console.warn(`[Ticket DM Log] ส่ง DM ให้ ${meta.ownerId} ไม่สำเร็จ:`, dmErr.message || dmErr);
    }
  }

  // (เสริม) ส่งสำเนา Log เข้าห้องแอดมินหากตั้งค่าไว้
  if (settings.logChannelId) {
    const logChannel = guild?.channels?.cache?.get(settings.logChannelId);
    if (logChannel?.isTextBased?.()) {
      await logChannel.send(dmPayload).catch((logErr) => {
        console.warn('[Ticket Log Channel Error]', logErr.message || logErr);
      });
    }
  }

  // 3. ตัดสิทธิ์การมองเห็นและพิมพ์ของเจ้าของ Ticket
  await channel.permissionOverwrites.edit(meta.ownerId, {
    ViewChannel: false,
    SendMessages: false,
  });

  const newName = channel.name.startsWith('closed-')
    ? channel.name
    : `closed-${channel.name}`.slice(0, 100);

  await channel.edit({
    name: newName,
    topic: encodeTicketTopic({
      ownerId: meta.ownerId,
      typeKey: meta.typeKey,
      status: 'closed',
    }),
    reason: `Ticket closed by ${closedByTag}`,
  });

  // ย้ายห้องที่ปิดแล้วไปหมวดหมู่เก็บประวัติ (ถ้าตั้งค่า closedCategoryId ไว้) โดยคงสิทธิ์เดิมไว้
  if (settings.closedCategoryId && channel.parentId !== settings.closedCategoryId) {
    const closedCategory = guild?.channels?.cache?.get(settings.closedCategoryId);
    if (closedCategory && closedCategory.type === ChannelType.GuildCategory) {
      await channel
        .setParent(closedCategory.id, {
          lockPermissions: false,
          reason: `Move closed ticket to ${closedCategory.name}`,
        })
        .catch((err) => {
          console.warn('[Ticket Move Closed Category Error]', err.message || err);
        });
    }
  }

  await channel.send(
    buildTicketClosedPayload({
      guildId,
      closedByLabel,
      ownerId: meta.ownerId,
      dmSent,
      dmEnabled: settings.sendDmLog,
    })
  );

  return { alreadyClosed: false, meta, dmSent, dmEnabled: settings.sendDmLog };
}

async function handleOpenTicket(interaction, typeKey) {
  const guildId = interaction.guildId;
  const settings = store.getSettings(guildId);
  const ticketType = store.getTicketType(guildId, typeKey);
  if (!ticketType) {
    return interaction.reply({
      content: '❌ ไม่พบหมวดหมู่ Ticket นี้ในระบบ (อาจถูกลบจากหน้า Dashboard แล้ว)',
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const { guild, user } = interaction;

  // ตรวจสอบว่าผู้ใช้เปิด Ticket ประเภทนี้ค้างอยู่แล้วหรือไม่
  const existingTickets = guild.channels.cache.filter((ch) => {
    if (ch.type !== ChannelType.GuildText) return false;
    const meta = parseTicketTopic(ch.topic);
    return (
      meta &&
      meta.ownerId === user.id &&
      meta.typeKey === typeKey &&
      meta.status === 'open'
    );
  });

  if (existingTickets.size >= settings.maxTicketsPerType) {
    const first = existingTickets.first();
    return interaction.editReply({
      content: `⚠️ คุณมีห้อง Ticket หมวด **${ticketType.label}** เปิดอยู่แล้วที่ <#${first.id}>`,
    });
  }

  // ตั้งค่าสิทธิ์เฉพาะคนเปิดห้อง + Staff/Admin + บอท
  const permissionOverwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
    {
      id: user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    },
    {
      id: interaction.client.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    },
  ];

  // เพิ่มสิทธิ์ให้ Role แอดมิน/ทีมงานที่มีอยู่จริงในเซิร์ฟเวอร์
  const validStaffRoleIds = [];
  for (const roleId of settings.staffRoleIds) {
    if (guild.roles.cache.has(roleId)) {
      validStaffRoleIds.push(roleId);
      permissionOverwrites.push({
        id: roleId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ManageMessages,
        ],
      });
    }
  }

  // ตรวจสอบ Category ID (เฉพาะปุ่ม -> Category เริ่มต้น -> นอกหมวดหมู่)
  let parentId = null;
  const targetCategoryId = ticketType.categoryId || settings.defaultCategoryId || null;
  if (targetCategoryId) {
    const category = guild.channels.cache.get(targetCategoryId);
    if (category && category.type === ChannelType.GuildCategory) {
      parentId = category.id;
    }
  }

  const slug = sanitizeChannelSlug(user.username);
  const channelName = `${ticketType.channelPrefix}-${slug}`;

  try {
    const channel = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildText,
      parent: parentId || undefined,
      topic: encodeTicketTopic({ ownerId: user.id, typeKey, status: 'open' }),
      permissionOverwrites,
      reason: `Ticket opened by ${user.tag} (${ticketType.label})`,
    });

    await channel.send(
      buildTicketWelcomePayload({
        guildId: guild.id,
        user,
        ticketType,
        staffRoleIds: validStaffRoleIds,
      })
    );

    return interaction.editReply({
      content: `✅ เปิดห้อง Ticket เรียบร้อยแล้ว: <#${channel.id}>`,
    });
  } catch (err) {
    console.error('[Ticket Open Error]', err);
    return interaction.editReply({
      content:
        '❌ ไม่สามารถสร้างห้อง Ticket ได้ กรุณาตรวจสอบว่าบอทมีสิทธิ์ **Manage Channels** และ **Manage Roles** ในเซิร์ฟเวอร์นี้ครับ',
    });
  }
}

async function handleCloseTicket(interaction) {
  const { channel, user, member } = interaction;
  const meta = parseTicketTopic(channel.topic);

  if (!meta) {
    return interaction.reply({
      content: '❌ คำสั่งหรือปุ่มนี้ใช้ได้เฉพาะในห้อง Ticket เท่านั้น',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (meta.ownerId !== user.id && !isStaffOrAdmin(member)) {
    return interaction.reply({
      content: '❌ เฉพาะผู้เปิด Ticket หรือแอดมินเท่านั้นที่ปิดห้องนี้ได้',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (meta.status === 'closed') {
    return interaction.reply({
      content: 'ℹ️ ห้อง Ticket นี้ถูกปิดอยู่แล้วครับ',
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const res = await closeTicketChannel({
      client: interaction.client,
      guild: interaction.guild,
      channel,
      closedByTag: user.tag || user.username,
      closedByLabel: `<@${user.id}>`,
    });

    if (!res.dmEnabled) {
      return interaction.editReply({
        content: `${getEmoji('close')} ปิดห้อง Ticket เรียบร้อยแล้ว`,
      });
    }

    return interaction.editReply({
      content: res.dmSent
        ? `${getEmoji('close')} ปิดห้อง Ticket และส่ง Log ประวัติแชทเข้า DM ของ <@${meta.ownerId}> เรียบร้อยแล้ว`
        : `${getEmoji('close')} ปิดห้อง Ticket เรียบร้อยแล้ว (ไม่สามารถส่ง DM ให้ <@${meta.ownerId}> ได้เนื่องจากผู้ใช้ปิดรับข้อความส่วนตัว)`,
    });
  } catch (err) {
    console.error('[Ticket Close Error]', err);
    return interaction.editReply({
      content: '❌ เกิดข้อผิดพลาดในการปิดห้อง Ticket กรุณาตรวจสอบสิทธิ์ของบอทครับ',
    });
  }
}

async function handleReopenTicket(interaction) {
  const { channel, user, member } = interaction;
  const meta = parseTicketTopic(channel.topic);

  if (!meta) {
    return interaction.reply({
      content: '❌ ห้องนี้ไม่ใช่ห้อง Ticket',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!isStaffOrAdmin(member)) {
    return interaction.reply({
      content: '❌ เฉพาะแอดมินหรือทีมงานเท่านั้นที่สามารถเปิด Ticket กลับมาใหม่ได้',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (meta.status === 'open') {
    return interaction.reply({
      content: 'ℹ️ ห้อง Ticket นี้เปิดใช้งานอยู่แล้วครับ',
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    await channel.permissionOverwrites.edit(meta.ownerId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
      EmbedLinks: true,
    });

    const reopenedName = channel.name.replace(/^closed-/, '');

    await channel.edit({
      name: reopenedName,
      topic: encodeTicketTopic({
        ownerId: meta.ownerId,
        typeKey: meta.typeKey,
        status: 'open',
      }),
      reason: `Ticket reopened by ${user.tag}`,
    });

    // ย้ายห้องกลับไปหมวดหมู่เปิดใช้งานเดิม (หากเคยถูกย้ายไปหมวดหมู่ปิด)
    const guildId = interaction.guildId;
    const settings = store.getSettings(guildId);
    const ticketType = store.getTicketType(guildId, meta.typeKey);
    const openCategoryId = ticketType?.categoryId || settings.defaultCategoryId || null;
    if (openCategoryId && channel.parentId !== openCategoryId) {
      const openCategory = interaction.guild?.channels?.cache?.get(openCategoryId);
      if (openCategory && openCategory.type === ChannelType.GuildCategory) {
        await channel
          .setParent(openCategory.id, {
            lockPermissions: false,
            reason: `Move reopened ticket back to ${openCategory.name}`,
          })
          .catch((err) => {
            console.warn('[Ticket Move Reopen Category Error]', err.message || err);
          });
      }
    }

    if (interaction.message?.deletable) {
      await interaction.message.delete().catch(() => {});
    }

    await channel.send(
      buildTicketReopenedPayload({
        guildId,
        reopenedById: user.id,
        ownerId: meta.ownerId,
      })
    );

    return interaction.editReply({
      content: `${getEmoji('reopen')} เปิดห้อง Ticket กลับมาใช้งานเรียบร้อยแล้ว`,
    });
  } catch (err) {
    console.error('[Ticket Reopen Error]', err);
    return interaction.editReply({
      content: '❌ ไม่สามารถเปิดห้อง Ticket กลับมาใหม่ได้',
    });
  }
}

async function handleAskDeleteTicket(interaction) {
  const { channel, member } = interaction;
  const meta = parseTicketTopic(channel.topic);

  if (!meta) {
    return interaction.reply({
      content: '❌ ห้องนี้ไม่ใช่ห้อง Ticket',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!isStaffOrAdmin(member)) {
    return interaction.reply({
      content: '❌ เฉพาะแอดมินหรือทีมงานเท่านั้นที่สามารถลบห้อง Ticket ได้ (คุณสามารถกดปุ่มปิด Ticket แทนได้ครับ)',
      flags: MessageFlags.Ephemeral,
    });
  }

  return interaction.reply(buildDeleteConfirmPayload());
}

async function handleConfirmDeleteTicket(interaction) {
  const { channel, user, member } = interaction;
  const meta = parseTicketTopic(channel.topic);

  if (!meta) {
    return interaction.reply({
      content: '❌ ห้องนี้ไม่ใช่ห้อง Ticket',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!isStaffOrAdmin(member)) {
    return interaction.reply({
      content: '❌ เฉพาะแอดมินหรือทีมงานเท่านั้นที่สามารถลบห้อง Ticket ได้',
      flags: MessageFlags.Ephemeral,
    });
  }

  await interaction.reply({
    content: `${getEmoji('delete')} กำลังลบห้อง Ticket นี้ภายใน 3 วินาที... (ดำเนินการโดย <@${user.id}>)`,
  });

  setTimeout(async () => {
    try {
      await channel.delete(`Ticket deleted by ${user.tag}`);
    } catch (err) {
      console.error('[Ticket Delete Error]', err);
    }
  }, 3000);
}

async function handleAddUserToTicket(interaction) {
  const { channel, member } = interaction;
  const meta = parseTicketTopic(channel.topic);

  if (!meta) {
    return interaction.reply({
      content: '❌ ใช้คำสั่งนี้ได้เฉพาะในห้อง Ticket เท่านั้น',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!isStaffOrAdmin(member)) {
    return interaction.reply({
      content: '❌ เฉพาะแอดมินหรือทีมงานเท่านั้นที่ใช้คำสั่งนี้ได้',
      flags: MessageFlags.Ephemeral,
    });
  }

  const targetUser = interaction.options.getUser('user', true);

  try {
    await channel.permissionOverwrites.edit(targetUser.id, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
      EmbedLinks: true,
    });

    return interaction.reply({
      content: `✅ เพิ่ม <@${targetUser.id}> เข้ามาในห้อง Ticket นี้เรียบร้อยแล้ว`,
    });
  } catch (err) {
    console.error('[Ticket Add User Error]', err);
    return interaction.reply({
      content: '❌ ไม่สามารถเพิ่มสมาชิกเข้าห้อง Ticket ได้',
      flags: MessageFlags.Ephemeral,
    });
  }
}

async function handleRemoveUserFromTicket(interaction) {
  const { channel, member } = interaction;
  const meta = parseTicketTopic(channel.topic);

  if (!meta) {
    return interaction.reply({
      content: '❌ ใช้คำสั่งนี้ได้เฉพาะในห้อง Ticket เท่านั้น',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (!isStaffOrAdmin(member)) {
    return interaction.reply({
      content: '❌ เฉพาะแอดมินหรือทีมงานเท่านั้นที่ใช้คำสั่งนี้ได้',
      flags: MessageFlags.Ephemeral,
    });
  }

  const targetUser = interaction.options.getUser('user', true);

  if (targetUser.id === meta.ownerId) {
    return interaction.reply({
      content: '⚠️ ไม่สามารถลบเจ้าของ Ticket ออกจากห้องได้ (ให้ใช้ปุ่มปิด Ticket แทน)',
      flags: MessageFlags.Ephemeral,
    });
  }

  try {
    await channel.permissionOverwrites.delete(targetUser.id);
    return interaction.reply({
      content: `✅ นำ <@${targetUser.id}> ออกจากห้อง Ticket นี้เรียบร้อยแล้ว`,
    });
  } catch (err) {
    console.error('[Ticket Remove User Error]', err);
    return interaction.reply({
      content: '❌ ไม่สามารถนำสมาชิกออกจากห้อง Ticket ได้',
      flags: MessageFlags.Ephemeral,
    });
  }
}

module.exports = {
  parseTicketTopic,
  listGuildTickets,
  closeTicketChannel,
  handleOpenTicket,
  handleCloseTicket,
  handleReopenTicket,
  handleAskDeleteTicket,
  handleConfirmDeleteTicket,
  handleAddUserToTicket,
  handleRemoveUserFromTicket,
};
