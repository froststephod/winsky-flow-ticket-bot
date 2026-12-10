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
const { registerSlashCommands } = require('./commands');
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

// Health-check web server สำหรับ Render (Web Service)
if (config.enableWebServer) {
  const app = express();
  app.get('/', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      bot: client?.user?.tag || 'starting',
    });
  });

  app.listen(config.port, () => {
    console.log(`[Web] Health check server listening on port ${config.port}`);
  });
}

function createBotClient(withMessageContent) {
  const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages];
  if (withMessageContent) {
    intents.push(GatewayIntentBits.MessageContent);
  }

  const bot = new Client({ intents });

  bot.once(Events.ClientReady, async (readyClient) => {
    console.log(`[Bot] ออนไลน์แล้วในชื่อ ${readyClient.user.tag}`);
    if (!withMessageContent) {
      console.warn(
        '[Warning] ยังไม่ได้เปิด Message Content Intent ใน Discord Developer Portal -> ไฟล์ Transcript จะไม่เห็นข้อความที่ลูกค้าพิมพ์ (ไปเปิดที่ Bot -> Privileged Gateway Intents -> Message Content Intent แล้วรีสตาร์ทบอท)'
      );
    }

    await syncApplicationEmojis(readyClient);

    const appId = config.clientId || readyClient.application.id;
    try {
      await registerSlashCommands(appId);
    } catch (err) {
      console.error('[Commands Register Error]', err.message || err);
    }
  });

  bot.on(Events.GuildCreate, async (guild) => {
    console.log(`[Bot] เข้าร่วมเซิร์ฟเวอร์ ${guild.name} (${guild.id})`);
    if (!config.guildId || guild.id === config.guildId) {
      const appId = config.clientId || bot.application.id;
      try {
        await registerSlashCommands(appId);
      } catch (err) {
        console.error('[Commands Register Error]', err.message || err);
      }
    }
  });

  bot.on(Events.InteractionCreate, handleInteraction);
  return bot;
}

let client;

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

          await targetChannel.send(buildTicketPanelPayload());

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

    // 2. Button Interactions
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

async function startBot() {
  client = createBotClient(true);
  try {
    await client.login(config.token);
  } catch (err) {
    if (String(err?.message || '').includes('disallowed intents')) {
      client.destroy();
      client = createBotClient(false);
      await client.login(config.token);
    } else {
      throw err;
    }
  }
}

startBot().catch((err) => {
  console.error('[Bot Login Error]', err);
  process.exit(1);
});
