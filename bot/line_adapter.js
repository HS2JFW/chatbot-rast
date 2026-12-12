const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const core = require('./core');

// LINE MCP Client State
let mcpClient = null;
let cachedMcpTools = [];

/**
 * Initialize the LINE MCP Client and cache available tools
 */
async function initLineMcp() {
  console.log("Initializing LINE MCP Client...");
  const transport = new StdioClientTransport({
    command: 'npx',
    args: ['-y', '@line/line-bot-mcp-server'],
    env: process.env // uses updated process.env
  });

  const client = new Client({ name: 'linemcp-bot', version: '1.0.0' }, { capabilities: {} });
  await client.connect(transport);
  mcpClient = client;

  // Cache tools at startup to save 100-200ms per message
  const toolsList = await mcpClient.listTools();
  cachedMcpTools = toolsList.tools.map(tool => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema
    }
  }));

  console.log("LINE MCP Client Connected and tools cached!");
}

/**
 * Get custom LLM tools for LINE platform (replacing MCP tools to enforce Reply API)
 */
function getLineTools() {
  return [
    {
      type: 'function',
      function: {
        name: 'reply_line_message',
        description: 'Send a text message to the user via LINE. You MUST use this tool to reply to the user.',
        parameters: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: 'The text message to send to the user.'
            }
          },
          required: ['text']
        }
      }
    }
  ];
}

/**
 * Show LINE loading animation (typing indicator)
 */
async function showLoadingAnimation(userId) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return;
  try {
    await core.apiAxios.post('https://api.line.me/v2/bot/chat/loading/start', {
      chatId: userId,
      loadingSeconds: 60
    }, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });
  } catch (err) {
    console.error("Failed to show loading animation:", err.message);
  }
}

/**
 * Smart API selection: Attempt Reply API, fallback to Push API if elapsed time >= 55s or API fails.
 */
async function smartSendLineMessages(messages, replyToken, userId, startTime) {
  const elapsed = Date.now() - startTime;
  const isTimeout = elapsed >= 55000;
  
  // Prepend indicator to the first text message
  let firstTextFound = false;
  for (const msg of messages) {
    if (msg.type === 'text' && !firstTextFound) {
      msg.text = (isTimeout ? '🚀 ' : '💬 ') + msg.text;
      firstTextFound = true;
    }
  }

  const headers = {
    'Authorization': `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
    'Content-Type': 'application/json'
  };

  try {
    if (isTimeout) {
      console.log(`[LINE] Elapsed ${elapsed}ms (>= 55s). Using Push API for userId: ${userId}`);
      await core.apiAxios.post('https://api.line.me/v2/bot/message/push', {
        to: userId,
        messages: messages
      }, { headers });
    } else {
      console.log(`[LINE] Elapsed ${elapsed}ms (< 55s). Using Reply API for replyToken: ${replyToken}`);
      await core.apiAxios.post('https://api.line.me/v2/bot/message/reply', {
        replyToken: replyToken,
        messages: messages
      }, { headers });
    }
  } catch (err) {
    // If Reply API fails (e.g., token already used or expired early), auto-fallback to Push API
    if (!isTimeout && err.response && err.response.status === 400) {
      console.warn(`[LINE] Reply API failed (400), Auto-fallback to Push API... Error:`, err.response.data);
      
      // Update text indicators to 🚀 since it's now Push
      for (const msg of messages) {
        if (msg.type === 'text' && msg.text.startsWith('💬 ')) {
          msg.text = msg.text.replace('💬 ', '🚀 ');
        }
      }

      await core.apiAxios.post('https://api.line.me/v2/bot/message/push', {
        to: userId,
        messages: messages
      }, { headers });
      console.log(`[LINE] Fallback Push API successful.`);
    } else {
      throw err;
    }
  }
}

/**
 * Register the LINE webhook route on the Express app
 */
function setupLineWebhook(app) {
  app.post('/webhook', async (req, res) => {
    const signature = req.headers['x-line-signature'];
    const channelSecret = process.env.LINE_CHANNEL_SECRET;

    if (!channelSecret) {
      console.error("[LINE Security Error]: LINE_CHANNEL_SECRET is not configured. Rejecting webhook request.");
      return res.status(500).send('Webhook verification secret not configured');
    }

    if (!signature) {
      console.warn("[LINE Security Warning]: Missing x-line-signature header. Rejecting webhook request.");
      return res.status(401).send('Missing signature');
    }

    const hash = crypto
      .createHmac('SHA256', channelSecret)
      .update(req.rawBody || '')
      .digest('base64');

    try {
      const hashBuf = Buffer.from(hash);
      const sigBuf = Buffer.from(signature);
      if (hashBuf.length !== sigBuf.length || !crypto.timingSafeEqual(hashBuf, sigBuf)) {
        console.error("[LINE Security Error]: Webhook signature mismatch.");
        return res.status(401).send('Invalid signature');
      }
    } catch (err) {
      console.error("[LINE Security Error]: Signature verification exception:", err.message);
      return res.status(401).send('Invalid signature');
    }

    // Acknowledge immediately
    res.status(200).send('OK');

    const events = req.body.events;
    if (events && Array.isArray(events)) {
      for (const event of events) {
        if (event.type !== 'message') continue;
        if (!['text', 'image', 'video', 'audio', 'file'].includes(event.message.type)) continue;

        const startTime = Date.now(); // Record start time
        const replyToken = event.replyToken;
        const userId = event.source.userId;
        
        let userText = '';
        let attachmentUrl = null;
        let contentType = null;

        if (event.message.type === 'text') {
          userText = event.message.text;
        } else {
          // Download attachment
          const messageId = event.message.id;
          const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
          try {
            const response = await core.apiAxios.get(`https://api-data.line.me/v2/bot/message/${messageId}/content`, {
              headers: { 'Authorization': `Bearer ${token}` },
              responseType: 'arraybuffer'
            });
            const buffer = Buffer.from(response.data);
            contentType = response.headers['content-type'] || 'application/octet-stream';
            
            // Generate filename based on type and id
            let extension = '';
            if (contentType === 'image/jpeg') extension = '.jpg';
            else if (contentType === 'image/png') extension = '.png';
            else if (contentType === 'video/mp4') extension = '.mp4';
            else if (contentType === 'audio/mp4') extension = '.m4a';
            
            const filename = event.message.fileName || `${event.message.type}-${messageId}${extension}`;
            
            const attachmentId = await core.saveAttachment(filename, contentType, buffer);
            attachmentUrl = `/api/attachments/${attachmentId}`;
            userText = `[ผู้ใช้ส่งไฟล์: ${filename}]`;
          } catch (e) {
            console.error("Failed to download LINE attachment:", e.message);
            // We can still proceed with just a placeholder text if download fails
            userText = `[ผู้ใช้พยายามส่งไฟล์ แต่ดาวน์โหลดไม่สำเร็จ]`;
          }
        }

        // Fetch user profile if not cached
        const activeSessions = core.getActiveSessions();
        const existingSession = activeSessions.find(s => s.userId === userId);
        if (!existingSession || !existingSession.userName) {
          try {
            const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
            const profileRes = await core.apiAxios.get(`https://api.line.me/v2/bot/profile/${userId}`, {
              headers: { 'Authorization': `Bearer ${token}` }
            });
            core.setSessionMetadata(userId, {
              userName: profileRes.data.displayName,
              pictureUrl: profileRes.data.pictureUrl
            });
          } catch (e) {
            console.error("Failed to fetch LINE profile:", e.message);
          }
        }

        // Build platform context for LINE
        const platformCtx = {
          platformName: 'LINE',
          tools: getLineTools(),
          userPromptSuffix: `Please reply to this message. You MUST use the reply_line_message tool to send your response back to the user.`,

          executeTool: async (name, args) => {
            if (name === 'reply_line_message') {
              await platformCtx.sendDirectReply(args.text);
              return { success: true };
            }
            return { error: `Unknown tool: ${name}` };
          },

          isMessageSendTool: (name) => {
            return name === 'reply_line_message';
          },

          getMessageText: (name, args) => {
            return args.text || "Sent message";
          },

          sendDirectReply: async (text) => {
            await smartSendLineMessages([{ type: 'text', text: text }], replyToken, userId, startTime);
          },

          sendFallback: async () => {
            const flexFallback = JSON.parse(fs.readFileSync(path.join(__dirname, 'flex_fallback.json'), 'utf8'));
            const sysName = process.env.SYSTEM_NAME || 'BU IT Support';
            flexFallback.altText = `ช่องทางการติดต่อ ${sysName}`;
            if (flexFallback.contents?.header?.contents?.[0]) {
              flexFallback.contents.header.contents[0].text = `${sysName}`;
            }
            if (flexFallback.contents?.body?.contents?.[0]) {
              flexFallback.contents.body.contents[0].text = `คุณสามารถติดต่อทีมงาน ${sysName} ได้ 2 ช่องทางคือ:`;
            }
            await smartSendLineMessages([flexFallback], replyToken, userId, startTime);
            core.setSessionMode(userId, 'human');
            console.log(`[LINE] Changed mode to 'human' for user ${userId}`);
          }
        };

        // Pass message to core logic
        await core.processUserMessage(userId, userText, {
          ...platformCtx,
          attachmentUrl,
          contentType
        });
      }
    }
  });

  console.log("LINE Webhook route registered at POST /webhook");
}

module.exports = {
  initLineMcp,
  getLineTools,
  showLoadingAnimation,
  setupLineWebhook
};
