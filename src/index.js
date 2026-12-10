const express = require('express');
const {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  TextDisplayBuilder,
} = require('discord.js');
const config = require('./config');
const store = require('./store');
const { attachDashboard, applyBotPresence } = require('./dashboard');
const { registerSlashCommands, registerSlashCommandsForGuild } = require('./commands');
const { syncApplicationEmojis } = require('./emojis');
const { buildTicketPanelPayload } = require('./panel');
const {
  handleOpenTicket,
  handleCloseTicket,
  handleReopenTicket,
  handleAskDeleteTicket,
  handleConfirmDeleteTicket,
  handleAddUserToTicket,
  handleRemoveUserFromTicket,
} = require('./tickets');

if (!config.token) {
  console.error('❌ ไม่พบ DISCORD_TOKEN ในไฟล์ .env หรือ Environment Variables');
  process.exit(1);
}

let client;
let botState = 'starting';
let lastError = null;
let gatewayCheck = null;

// Web Dashboard + Health-check web server สำหรับ Render (Web Service)
if (config.enableWebServer) {
  const app = express();
  attachDashboard(
    app,
    () => client,
    () => ({ botState, lastError, gatewayCheck })
  );

  app.listen(config.port, () => {
    console.log(`[Web] Dashboard & Health check listening on port ${config.port}`);
  });
}

function createBotClient(withMessageContent) {
  const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages];
  if (withMessageContent) {
    intents.push(GatewayIntentBits.MessageContent);
  }

  const bot = new Client({ intents });

  bot.rest.on('rateLimited', (info) => {
    const msg = `REST rateLimited: route=${info.route} retryAfter=${info.retryAfter}ms global=${info.global}`;
    console.warn('[Discord REST]', msg);
    lastError = msg;
  });

  bot.on('error', (err) => {
    console.error('[Discord Client Error]', err.message || err);
    lastError = String(err.message || err);
  });

  bot.on('shardError', (err) => {
    console.error('[Discord Shard Error]', err.message || err);
    lastError = String(err.message || err);
  });

  bot.on('shardDisconnect', (event) => {
    console.warn('[Discord Shard Disconnect]', event?.code, event?.reason || '');
  });

  bot.once(Events.ClientReady, async (readyClient) => {
    botState = 'online';
    lastError = null;
    console.log(`[Bot] ออนไลน์แล้วในชื่อ ${readyClient.user.tag}`);
    if (!withMessageContent) {
      console.warn(
        '[Warning] ยังไม่ได้เปิด Message Content Intent ใน Discord Developer Portal -> ไฟล์ Log แชทจะไม่เห็นข้อความที่ลูกค้าพิมพ์'
      );
    }

    await store.loadAllGuildSettingsFromDiscord(readyClient);
    applyBotPresence(readyClient, store.getGlobalPresence());
    await syncApplicationEmojis(readyClient);

    const appId = config.clientId || readyClient.application.id;
    await registerSlashCommands(appId, readyClient.guilds.cache);
  });

  bot.on(Events.GuildCreate, async (guild) => {
    console.log(`[Bot] เข้าร่วมเซิร์ฟเวอร์ ${guild.name} (${guild.id})`);
    await store.loadGuildSettingsFromDiscord(guild, bot);
    const appId = config.clientId || bot.application.id;
    try {
      await registerSlashCommandsForGuild(appId, guild.id, guild.name);
    } catch (err) {
      console.error('[Commands Register Error]', err.message || err);
    }
  });

  bot.on(Events.InteractionCreate, handleInteraction);
  return bot;
}

async function handleInteraction(interaction) {
  try {
    // 1. Slash Commands
    if (interaction.isChatInputCommand()) {
      switch (interaction.commandName) {
        case 'ticket-panel': {
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            return interaction.reply({
              content: '❌ คำสั่งนี้ใช้ได้เฉพาะผู้ดูแลเซิร์ฟเวอร์ (Administrator) เท่านั้น',
              flags: MessageFlags.Ephemeral,
            });
          }

          const targetChannel =
            interaction.options.getChannel('channel') || interaction.channel;

          await interaction.deferReply({ flags: MessageFlags.Ephemeral });

          await targetChannel.send(buildTicketPanelPayload(interaction.guildId));

          return interaction.editReply({
            content: `✅ ส่ง Ticket Panel ไปที่ <#${targetChannel.id}> เรียบร้อยแล้ว`,
          });
        }

        case 'ticket-close':
          return handleCloseTicket(interaction);

        case 'ticket-delete':
          return handleAskDeleteTicket(interaction);

        case 'ticket-add':
          return handleAddUserToTicket(interaction);

        case 'ticket-remove':
          return handleRemoveUserFromTicket(interaction);

        default:
          return;
      }
    }

    // 2. Select Menu Interactions (Dropdown เปิด Ticket)
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === 'ticket:select') {
        const typeKey = interaction.values?.[0];
        if (typeKey) {
          return handleOpenTicket(interaction, typeKey);
        }
      }
    }

    // 3. Button Interactions
    if (interaction.isButton()) {
      const id = interaction.customId;

      if (id.startsWith('ticket:open:')) {
        const typeKey = id.slice('ticket:open:'.length);
        return handleOpenTicket(interaction, typeKey);
      }

      if (id === 'ticket:close') {
        return handleCloseTicket(interaction);
      }

      if (id === 'ticket:reopen') {
        return handleReopenTicket(interaction);
      }

      if (id === 'ticket:delete:ask') {
        return handleAskDeleteTicket(interaction);
      }

      if (id === 'ticket:delete:confirm') {
        return handleConfirmDeleteTicket(interaction);
      }

      if (id === 'ticket:delete:cancel') {
        return interaction.update({
          components: [
            new TextDisplayBuilder().setContent('ยกเลิกการลบห้องแล้วครับ'),
          ],
          flags: MessageFlags.IsComponentsV2,
        }).catch(() =>
          interaction.reply({
            content: 'ยกเลิกการลบห้องแล้วครับ',
            flags: MessageFlags.Ephemeral,
          })
        );
      }
    }
  } catch (err) {
    console.error('[Interaction Error]', err);
    if (interaction.isRepliable()) {
      const payload = {
        content: '❌ เกิดข้อผิดพลาดในการทำงาน กรุณาลองใหม่อีกครั้งครับ',
        flags: MessageFlags.Ephemeral,
      };
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
  }
}

async function checkDiscordGateway() {
  try {
    const res = await fetch('https://discord.com/api/v10/gateway/bot', {
      headers: { Authorization: `Bot ${config.token}` },
    });
    const retryAfter = res.headers.get('retry-after');
    gatewayCheck = {
      httpStatus: res.status,
      retryAfter: retryAfter || null,
    };
    console.log('[Discord Gateway Check]', JSON.stringify(gatewayCheck));
    if (res.status === 429) {
      const text = await res.text().catch(() => '');
      lastError = `Discord HTTP 429 (retry-after: ${retryAfter || 'unknown'}s) ${text.slice(0, 120)}`;
    }
  } catch (err) {
    gatewayCheck = { error: String(err?.message || err) };
    console.error('[Discord Gateway Check Error]', err);
  }
}

async function startBot() {
  botState = 'checking_gateway';
  console.log('[Bot] กำลังตรวจสอบและเชื่อมต่อ Discord Gateway (Node ' + process.version + ')...');
  await checkDiscordGateway();

  botState = 'connecting_with_message_content';
  client = createBotClient(true);
  try {
    await client.login(config.token);
  } catch (err) {
    const errMsg = String(err?.message || err);
    console.warn('[Bot Login Attempt 1]', errMsg);
    lastError = errMsg;
    if (errMsg.includes('disallowed intents')) {
      botState = 'connecting_fallback_intents';
      await client.destroy().catch(() => {});
      client = createBotClient(false);
      await client.login(config.token);
    } else {
      botState = 'login_failed';
      throw err;
    }
  }
}

startBot().catch((err) => {
  console.error('[Bot Login Error]', err);
  lastError = String(err?.message || err);
  botState = 'error';
});
