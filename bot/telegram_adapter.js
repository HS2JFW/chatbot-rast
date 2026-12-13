const TelegramBot = require('node-telegram-bot-api');
const core = require('./core');

// Telegram Bot State
let bot = null;

// Plain-text fallback message (equivalent to LINE's Flex Message card)
function getFallbackText() {
  const sysName = process.env.SYSTEM_NAME || 'Chat.RAST';
  const fallbackContact = process.env.FALLBACK_CONTACT_TEXT || 'เว็บไซต์สมาคมวิทยุสมัครเล่นแห่งประเทศไทย ในพระบรมราชูปถัมภ์ (https://www.rast.or.th)';
  return `📞 ช่องทางการติดต่อ ${sysName}

ยังไม่พบข้อมูลที่ตรงกับคำถามในระบบความรู้ สามารถดูข้อมูลเพิ่มเติมหรือติดต่อสมาคมได้ที่:
👉 ${fallbackContact}`;
}

/**
 * Get custom LLM tools for Telegram platform
 */
function getTelegramTools() {
  return [
    {
      type: 'function',
      function: {
        name: 'send_telegram_message',
        description: 'Send a text message to the user via Telegram. You MUST use this tool to reply to the user.',
        parameters: {
          type: 'object',
          properties: {
            chat_id: {
              type: 'string',
              description: 'The Telegram chat ID of the user.'
            },
            text: {
              type: 'string',
              description: 'The text message to send to the user.'
            }
          },
          required: ['chat_id', 'text']
        }
      }
    }
  ];
}

/**
 * Send a text message via Telegram Bot API
 * Handles Telegram's 4096-character limit by splitting long messages
 */
async function sendTelegramMessage(chatId, text) {
  if (!bot) throw new Error('Telegram bot not initialized');

  const MAX_LENGTH = 4096;
  if (text.length > MAX_LENGTH) {
    // Split long messages at newlines when possible
    const chunks = [];
    let remaining = text;
    while (remaining.length > 0) {
      if (remaining.length <= MAX_LENGTH) {
        chunks.push(remaining);
        break;
      }
      // Try to split at last newline within limit
      let splitIdx = remaining.lastIndexOf('\n', MAX_LENGTH);
      if (splitIdx <= 0) splitIdx = MAX_LENGTH;
      chunks.push(remaining.substring(0, splitIdx));
      remaining = remaining.substring(splitIdx).trimStart();
    }
    for (const chunk of chunks) {
      await bot.sendMessage(chatId, chunk);
    }
  } else {
    await bot.sendMessage(chatId, text);
  }
}

/**
 * Initialize the Telegram bot in polling mode and register message handler
 */
function initTelegramBot() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.warn("TELEGRAM_BOT_TOKEN is not set. Telegram bot will not start.");
    return;
  }

  bot = new TelegramBot(token, { polling: true });

  // Handle incoming messages
  bot.on('message', async (msg) => {
    const chatId = String(msg.chat.id);
    const userText = msg.text || msg.caption || '';
    // Prefix userId with 'tg_' to avoid collision with LINE user IDs in session cache
    const userId = `tg_${msg.from.id}`;
    
    const userName = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ');
    core.setSessionMetadata(userId, { userName: userName });

    // Handle /start command
    if (userText === '/start') {
      bot.sendMessage(chatId, '👋 สวัสดีครับ! ผมเป็น Knowledge Management Bot\nสามารถถามคำถามได้เลยครับ');
      return;
    }

    let finalUserText = userText;
    let attachmentUrl = null;
    let contentType = null;

    if (msg.photo || msg.document || msg.video || msg.audio) {
      try {
        let fileId;
        let originalFileName = 'file';
        
        if (msg.photo) {
          // Get highest resolution photo
          const photo = msg.photo[msg.photo.length - 1];
          fileId = photo.file_id;
          originalFileName = `photo_${fileId}.jpg`;
          contentType = 'image/jpeg';
        } else if (msg.document) {
          fileId = msg.document.file_id;
          originalFileName = msg.document.file_name;
          contentType = msg.document.mime_type || 'application/octet-stream';
        } else if (msg.video) {
          fileId = msg.video.file_id;
          originalFileName = msg.video.file_name || `video_${fileId}.mp4`;
          contentType = msg.video.mime_type || 'video/mp4';
        } else if (msg.audio) {
          fileId = msg.audio.file_id;
          originalFileName = msg.audio.file_name || `audio_${fileId}.mp3`;
          contentType = msg.audio.mime_type || 'audio/mpeg';
        }

        const fileLink = await bot.getFileLink(fileId);
        const response = await core.apiAxios.get(fileLink, { responseType: 'arraybuffer' });
        const buffer = Buffer.from(response.data);
        
        const attachmentId = await core.saveAttachment(originalFileName, contentType, buffer);
        attachmentUrl = `/api/attachments/${attachmentId}`;
        finalUserText = userText ? `${userText}\n[ผู้ใช้ส่งไฟล์: ${originalFileName}]` : `[ผู้ใช้ส่งไฟล์: ${originalFileName}]`;
      } catch (e) {
        console.error("Failed to download Telegram attachment:", e.message);
        finalUserText = userText ? `${userText}\n[ผู้ใช้พยายามส่งไฟล์ แต่ดาวน์โหลดไม่สำเร็จ]` : `[ผู้ใช้พยายามส่งไฟล์ แต่ดาวน์โหลดไม่สำเร็จ]`;
      }
    } else if (!userText) {
      return; // Skip if no text and no supported attachment
    }

    // Build platform context for Telegram
    const platformCtx = {
      platformName: 'Telegram',
      tools: getTelegramTools(),
      userPromptSuffix: `Please reply to this message. You MUST use the send_telegram_message tool to send your response back to the user. The chat_id is: ${chatId}.`,

      executeTool: async (name, args) => {
        if (name === 'send_telegram_message') {
          await sendTelegramMessage(args.chat_id, args.text);
          return { success: true };
        }
        return { error: `Unknown tool: ${name}` };
      },

      isMessageSendTool: (name) => {
        return name === 'send_telegram_message';
      },

      getMessageText: (name, args) => {
        return args.text || 'Sent message';
      },

      sendDirectReply: async (text) => {
        await sendTelegramMessage(chatId, text);
      },

      sendFallback: async () => {
        await sendTelegramMessage(chatId, getFallbackText());
        core.setSessionMode(userId, 'human');
        console.log(`[Telegram] Changed mode to 'human' for user ${userId}`);
      }
    };

    // Process message asynchronously
    await core.processUserMessage(userId, finalUserText, {
      ...platformCtx,
      attachmentUrl,
      contentType
    });
  });

  // Log polling errors but don't crash
  bot.on('polling_error', (error) => {
    console.error('Telegram polling error:', error.message);
  });

  console.log("Telegram Bot started in polling mode!");
}

/**
 * Stop Telegram bot polling gracefully
 */
function stopTelegramBot() {
  if (bot) {
    bot.stopPolling();
    bot = null;
    console.log("Telegram Bot stopped.");
  }
}

module.exports = {
  initTelegramBot,
  sendTelegramMessage,
  getTelegramTools,
  stopTelegramBot
};
