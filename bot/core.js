require('dotenv').config({ path: '/config/.env' });
const axios = require('axios');
const OpenAI = require('openai');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { MongoClient, ObjectId } = require('mongodb');

// HTTP/HTTPS Keep-Alive Agents for performance
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 100 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 100 });
const apiAxios = axios.create({ httpAgent, httpsAgent });

// Conversation Memory Session Manager
const sessionCache = new Map();

// MongoDB Integration
let mongoClient;
let sessionsCollection;
let attachmentsCollection;
let queryLogsCollection;
let systemSettingsCollection;

const DYNAMIC_SETTING_KEYS = [
  'SYSTEM_NAME',
  'ENABLE_LIVE_SUPPORT',
  'BOT_PLATFORM',
  'LINE_CHANNEL_ACCESS_TOKEN',
  'LINE_CHANNEL_SECRET',
  'TELEGRAM_BOT_TOKEN',
  'CHATBOT_LLM_BASE_URL',
  'CHATBOT_LLM_API_KEY',
  'CHATBOT_MODEL_NAME',
  'BYPASS_AGENT_LLM',
  'LIGHTRAG_API_URL',
  'LIGHTRAG_LLM_BINDING',
  'LIGHTRAG_LLM_BASE_URL',
  'LIGHTRAG_LLM_API_KEY',
  'LIGHTRAG_LLM_MODEL',
  'LIGHTRAG_EMBEDDING_BINDING',
  'LIGHTRAG_EMBEDDING_MODEL',
  'LIGHTRAG_EMBEDDING_DIM',
  'LIGHTRAG_SUMMARY_LANGUAGE',
  'LIGHTRAG_QUERY_MODE',
  'LIGHTRAG_RESPONSE_TYPE',
  'LIGHTRAG_WORKSPACE',
  'ADMIN_EMAILS',
  'LOCAL_ADMIN_PASSWORD'
];

const STATIC_SETTING_KEYS = [
  'PORT',
  'HTTP_PORT',
  'ADMIN_PORT',
  'DOMAIN_NAME',
  'SESSION_SECRET',
  'KEYCLOAK_BASE_URL',
  'KEYCLOAK_REALM',
  'KEYCLOAK_CLIENT_ID',
  'KEYCLOAK_CLIENT_SECRET',
  'KEYCLOAK_REDIRECT_PATH',
  'KEYCLOAK_REDIRECT_URI',
  'MONGODB_URI',
  'MONGODB_USERNAME',
  'MONGODB_PASSWORD',
  'LIGHTRAG_NEO4J_URI',
  'LIGHTRAG_NEO4J_USERNAME',
  'LIGHTRAG_NEO4J_PASSWORD',
  'LIGHTRAG_QDRANT_URL',
  'NEO4J_HTTP_PORT',
  'NEO4J_IMAGE',
  'QDRANT_IMAGE',
  'MONGODB_IMAGE'
];

async function loadAndSyncSystemSettings() {
  if (!systemSettingsCollection) return;
  try {
    const count = await systemSettingsCollection.countDocuments();
    if (count === 0) {
      // First boot: Seed MongoDB with initial values from process.env / .env
      console.log('[MongoDB Settings] No existing settings found in MongoDB. Seeding initial settings from environment...');
      const seedDocs = [];
      for (const key of DYNAMIC_SETTING_KEYS) {
        if (process.env[key] !== undefined && process.env[key] !== '') {
          seedDocs.push({
            _id: key,
            key: key,
            value: process.env[key],
            updatedAt: new Date()
          });
        }
      }
      if (seedDocs.length > 0) {
        await systemSettingsCollection.insertMany(seedDocs);
        console.log(`[MongoDB Settings] Seeded ${seedDocs.length} dynamic settings into MongoDB.`);
      }
    } else {
      // Load all settings from MongoDB and apply to process.env in memory
      const docs = await systemSettingsCollection.find({}).toArray();
      let loadedCount = 0;
      for (const doc of docs) {
        if (doc._id && doc.value !== undefined) {
          process.env[doc._id] = doc.value;
          loadedCount++;
        }
      }
      console.log(`[MongoDB Settings] Applied ${loadedCount} dynamic settings from MongoDB to runtime environment.`);
    }
  } catch (err) {
    console.error('[MongoDB Settings] Error syncing system settings:', err.message);
  }
}

async function saveSystemSettings(newSettings) {
  if (!systemSettingsCollection) {
    throw new Error("MongoDB system settings collection not initialized");
  }
  const updatedKeys = [];
  for (const [key, value] of Object.entries(newSettings)) {
    if (DYNAMIC_SETTING_KEYS.includes(key)) {
      const cleanVal = typeof value === 'string' ? value.trim() : String(value);
      await systemSettingsCollection.updateOne(
        { _id: key },
        { $set: { _id: key, key: key, value: cleanVal, updatedAt: new Date() } },
        { upsert: true }
      );
      process.env[key] = cleanVal;
      updatedKeys.push(key);
    }
  }
  console.log(`[MongoDB Settings] Updated ${updatedKeys.length} settings in MongoDB and runtime memory.`);
  return { updatedKeys };
}

async function getSystemSettings() {
  const settings = {};
  if (systemSettingsCollection) {
    const docs = await systemSettingsCollection.find({}).toArray();
    for (const doc of docs) {
      if (doc._id && doc.value !== undefined) {
        settings[doc._id] = doc.value;
      }
    }
  }
  return settings;
}

let isMongoConnecting = false;

async function initMongoDB(retries = 15, delayMs = 3000) {
  if (isMongoConnecting) return;
  isMongoConnecting = true;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const uri = process.env.MONGODB_URI || 'mongodb://admin:password@mongodb:27017/chatbot?authSource=admin';
      mongoClient = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
      await mongoClient.connect();
      const db = mongoClient.db();
      sessionsCollection = db.collection('sessions');
      attachmentsCollection = db.collection('attachments');
      queryLogsCollection = db.collection('query_logs');
      systemSettingsCollection = db.collection('system_settings');
      
      // Load and sync dynamic configuration from MongoDB
      await loadAndSyncSystemSettings();
      
      // Create performance indexes for analytics and audit queries
      queryLogsCollection.createIndex({ timestamp: -1 }).catch(e => console.error('[MongoDB Index Error]:', e.message));
      queryLogsCollection.createIndex({ platform: 1, timestamp: -1 }).catch(e => console.error('[MongoDB Index Error]:', e.message));
      queryLogsCollection.createIndex({ userId: 1, timestamp: -1 }).catch(e => console.error('[MongoDB Index Error]:', e.message));
      queryLogsCollection.createIndex({ "rag.foundAnswer": 1, timestamp: -1 }).catch(e => console.error('[MongoDB Index Error]:', e.message));

      const allSessions = await sessionsCollection.find({}).toArray();
      for (const session of allSessions) {
        delete session._id;
        sessionCache.set(session.userId, session);
      }
      console.log(`[MongoDB] Connected successfully and loaded ${allSessions.length} sessions into memory.`);
      isMongoConnecting = false;
      return;
    } catch (e) {
      console.error(`[MongoDB] Connection attempt ${attempt}/${retries} failed:`, e.message);
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, delayMs));
      }
    }
  }
  isMongoConnecting = false;
}
initMongoDB();

function syncSessionToMongo(userId) {
  if (!sessionsCollection) return;
  const session = sessionCache.get(userId);
  if (session) {
    const doc = { ...session, userId };
    sessionsCollection.updateOne(
      { userId: userId },
      { $set: doc },
      { upsert: true }
    ).catch(e => console.error('[MongoDB] Sync error:', e.message));
  }
}

async function saveAttachment(filename, contentType, buffer) {
  if (!attachmentsCollection) throw new Error("MongoDB not initialized");
  const doc = {
    filename,
    contentType,
    size: buffer.length,
    buffer, // Stored as BSON Binary automatically by the Node driver
    createdAt: new Date()
  };
  const result = await attachmentsCollection.insertOne(doc);
  return result.insertedId.toString();
}

async function getAttachment(id) {
  if (!attachmentsCollection) throw new Error("MongoDB not initialized");
  let objectId;
  try {
    objectId = new ObjectId(id);
  } catch (e) {
    return null;
  }
  return await attachmentsCollection.findOne({ _id: objectId });
}

function getHistory(userId) {
  const session = sessionCache.get(userId);
  if (session) {
    return session.history || [];
  }
  return [];
}

function getSessionMode(userId) {
  const session = sessionCache.get(userId);
  if (session) {
    return session.mode || 'bot';
  }
  return 'bot';
}

function setSessionMode(userId, mode) {
  let session = sessionCache.get(userId) || { history: [], lastAccess: Date.now() };
  session.mode = mode;
  session.lastAccess = Date.now();
  sessionCache.set(userId, session);
  syncSessionToMongo(userId);
}

function setSessionMetadata(userId, metadata) {
  let session = sessionCache.get(userId) || { history: [], lastAccess: Date.now() };
  Object.assign(session, metadata);
  sessionCache.set(userId, session);
  syncSessionToMongo(userId);
}

function getActiveSessions() {
  const sessions = [];
  for (const [userId, session] of sessionCache.entries()) {
    sessions.push({
      userId,
      mode: session.mode || 'bot',
      userName: session.userName,
      pictureUrl: session.pictureUrl,
      platform: session.platform,
      lastAccess: session.lastAccess,
      messageCount: (session.history || []).length
    });
  }
  return sessions;
}

function updateHistory(userId, newMessages) {
  let history = getHistory(userId);
  const now = new Date();
  const stampedMessages = (newMessages || []).map(m => {
    let msgTime;
    if (m.timestamp) {
      msgTime = (m.timestamp instanceof Date) ? m.timestamp : new Date(m.timestamp);
      if (isNaN(msgTime.getTime())) msgTime = now;
    } else {
      msgTime = now;
    }
    return {
      ...m,
      timestamp: msgTime
    };
  });

  history.push(...stampedMessages);
  if (history.length > 100) history = history.slice(-100); // Keep last 50 pairs (100 messages)
  
  let session = sessionCache.get(userId) || {};
  session.history = history;
  session.lastAccess = Date.now();
  sessionCache.set(userId, session);
  syncSessionToMongo(userId);
}

/**
 * Detect whether LightRAG or LLM successfully found an answer in the knowledge base,
 * or if it was a negative / fallback / out-of-context response.
 */
function detectRagFoundAnswer(ragContext, finalAnswer) {
  if (!finalAnswer || typeof finalAnswer !== 'string') return false;

  const lowerAnswer = finalAnswer.toLowerCase();
  
  const lackOfKnowledgePhrases = [
    'do not have enough information',
    "don't have enough information",
    'does not have enough information',
    'not enough information to answer',
    'no relevant context found',
    'i do not have access',
    'i cannot answer',
    'ไม่พบข้อมูลในเอกสาร',
    'ไม่พบข้อมูล',
    'ไม่มีข้อมูลเกี่ยวกับ',
    'ไม่มีข้อมูลในระบบ',
    'ไม่มีข้อมูลที่เพียงพอ',
    'ขออภัย ไม่พบข้อมูล',
    'ขออภัย ฉันไม่มีข้อมูล',
    'ส่งการ์ดข้อมูลการติดต่อ it support',
    'ส่งข้อมูลการติดต่อและรอเจ้าหน้าที่ตอบกลับ'
  ];

  if (lackOfKnowledgePhrases.some(phrase => lowerAnswer.includes(phrase))) {
    return false;
  }

  return true;
}

/**
 * Append-only permanent audit and analytics transaction logger
 */
function logQueryTransaction(data) {
  if (!queryLogsCollection) return;

  try {
    const session = sessionCache.get(data.userId) || {};
    const doc = {
      timestamp: data.timestamp ? (data.timestamp instanceof Date ? data.timestamp : new Date(data.timestamp)) : new Date(),
      userId: data.userId,
      userName: data.userName || session.userName || data.userId,
      platform: data.platform || session.platform || (data.userId?.startsWith('web_') || data.userId?.startsWith('widget_') ? 'Widget' : (data.userId?.startsWith('tg_') ? 'Telegram' : (data.userId?.startsWith('webui_') ? 'OpenWebUI' : 'LINE'))),
      query: data.query || '',
      answer: data.answer || '',
      responseTimeMs: Number(data.responseTimeMs) || 0,
      rag: {
        foundAnswer: data.rag?.foundAnswer !== false,
        hasContext: Boolean(data.rag?.hasContext),
        durationMs: Number(data.rag?.durationMs) || 0
      },
      resolution: data.resolution || 'bot_rag',
      attachment: data.attachment || null,
      createdAt: new Date()
    };

    queryLogsCollection.insertOne(doc).catch(err => {
      console.error('[MongoDB query_logs Insert Error]:', err.message);
    });
  } catch (err) {
    console.error('[logQueryTransaction Error]:', err.message);
  }
}

// Removed automatic memory cleanup because we want all sessions from DB to persist in memory
// Reload .env file manually and update process.env
function reloadEnv() {
  try {
    const candidates = ['/config/.env', '/app/.env', path.join(__dirname, '../.env'), path.join(__dirname, '.env')];
    for (const p of candidates) {
      if (fs.existsSync(p) && !fs.statSync(p).isDirectory()) {
        const envConfig = require('dotenv').parse(fs.readFileSync(p));
        for (const k in envConfig) {
          process.env[k] = envConfig[k];
        }
        console.log("Environment variables reloaded in memory from:", p);
        return;
      }
    }
  } catch (e) {
    console.error("Error reloading .env:", e);
  }
}

async function queryLightRAG(query, history = []) {
  try {
    const lightragApiUrl = process.env.LIGHTRAG_API_URL || 'http://localhost:8000';
    const queryMode = process.env.LIGHTRAG_QUERY_MODE || "hybrid";
    // Using apiAxios for Keep-Alive connection
    const response = await apiAxios.post(`${lightragApiUrl}/query`, {
      query: query,
      mode: queryMode,
      enable_rerank: false,
      response_type: process.env.LIGHTRAG_RESPONSE_TYPE || 'Multiple Paragraphs',
      include_references: false,
      conversation_history: history.length > 0 ? history : undefined
    });
    return response.data;
  } catch (error) {
    console.error("Error querying LightRAG:", error.message);
    return null;
  }
}

/**
 * Clean inline references and trailing Reference sections from LightRAG response
 */
function cleanRagResponse(responseText) {
  let cleanResponse = responseText.replace(/\[\d+(?:,\s*\d+)*\]/g, '');
  const refIndex = cleanResponse.search(/\n+References?:?/i);
  if (refIndex !== -1) {
    cleanResponse = cleanResponse.substring(0, refIndex).trim();
  }
  return cleanResponse.trim();
}

/**
 * Platform-agnostic message processing — core LLM agent loop
 *
 * @param {string} userId - User identifier (prefixed by platform, e.g. "tg_12345")
 * @param {string} userText - User's message text
 * @param {object} platformCtx - Platform context object
 * @param {string}   platformCtx.platformName - 'LINE' or 'Telegram'
 * @param {Array}    platformCtx.tools - Tools array for OpenAI (MCP tools or custom tools)
 * @param {string}   platformCtx.userPromptSuffix - Platform-specific instructions appended to user prompt
 * @param {Function} platformCtx.executeTool - async (name, args) => result
 * @param {Function} platformCtx.isMessageSendTool - (name) => boolean — does this tool send a message?
 * @param {Function} platformCtx.getMessageText - (name, args) => string — extract sent text for history
 * @param {Function} platformCtx.sendDirectReply - async (text) => void — for bypass mode
 * @param {Function} platformCtx.sendFallback - async () => void — IT support fallback
 * @param {string}   platformCtx.attachmentUrl - Optional url of attachment
 * @param {string}   platformCtx.contentType - Optional mime type of attachment
 */
async function processUserMessage(userId, userText, platformCtx) {
  const startTime = Date.now();
  console.log(`[${platformCtx.platformName}] Received message from ${userId}: ${userText}`);

  const attachmentInfo = platformCtx.attachmentUrl ? {
    hasAttachment: true,
    url: platformCtx.attachmentUrl,
    contentType: platformCtx.contentType
  } : null;

  try {
    if (platformCtx.platformName) {
      setSessionMetadata(userId, { platform: platformCtx.platformName });
    }

    // Record user message in history immediately
    const userHistory = getHistory(userId);
    
    // Ensure we don't query LLM with pure empty text unless we have an attachment, 
    // but the bot expects some text, so we'll use userText.
    let llmPrompt = userText;
    if (platformCtx.attachmentUrl) {
      llmPrompt += `\n[The user has sent an attachment, it is available to admins but the LLM cannot see it.]`;
    }

    // Check mode before continuing
    const mode = getSessionMode(userId);
    if (mode === 'human') {
      console.log(`[${platformCtx.platformName}] User ${userId} is in HUMAN mode. Suppressing LLM.`);
      
      const messageObj = { role: 'user', content: userText, timestamp: new Date() };
      if (platformCtx.attachmentUrl) {
        messageObj.attachment = platformCtx.attachmentUrl;
        messageObj.contentType = platformCtx.contentType;
      }
      
      // Still need to update history for human mode so Admin UI sees it
      updateHistory(userId, [messageObj]);
      return; // Stop processing, wait for human reply via Admin UI
    }

    // Intercept explicit intent to talk to a human
    const handoverKeywords = ['ติดต่อเจ้าหน้าที่', 'ติดต่อแอดมิน', 'คุยกับคน', 'แอดมิน', 'เจ้าหน้าที่', 'contact admin', 'contact support'];
    const lowerUserText = userText.toLowerCase();
    if (handoverKeywords.some(kw => lowerUserText.includes(kw))) {
      console.log(`[${platformCtx.platformName}] User requested human via keyword: ${userText}`);
      const responseTimeMs = Date.now() - startTime;
      await platformCtx.sendFallback();
      const handoverAnswer = "ส่งข้อมูลการติดต่อและรอเจ้าหน้าที่ตอบกลับครับ";
      updateHistory(userId, [
        { role: 'user', content: userText, timestamp: new Date(startTime) },
        { role: 'assistant', content: handoverAnswer, timestamp: new Date() }
      ]);
      logQueryTransaction({
        userId,
        platform: platformCtx.platformName,
        query: userText,
        answer: handoverAnswer,
        responseTimeMs,
        rag: { foundAnswer: false, hasContext: false, durationMs: 0 },
        resolution: 'handover_intent',
        attachment: attachmentInfo
      });
      return;
    }

    const ragStartTime = Date.now();
    const ragContext = await queryLightRAG(userText, userHistory);
    const ragDurationMs = Date.now() - ragStartTime;
    const hasContext = Boolean(ragContext && (ragContext.response || typeof ragContext === 'string'));

    // Bypass Agent LLM if enabled in .env
    if (String(process.env.BYPASS_AGENT_LLM).toLowerCase() === 'true' && ragContext && ragContext.response) {
      console.log("Bypassing Agent LLM. Sending LightRAG response directly.");
      try {
        const cleanResponse = cleanRagResponse(ragContext.response);
        const responseTimeMs = Date.now() - startTime;
        const foundAnswer = detectRagFoundAnswer(ragContext, cleanResponse);
        await platformCtx.sendDirectReply(cleanResponse);
        updateHistory(userId, [
          { role: 'user', content: userText, timestamp: new Date(startTime) },
          { role: 'assistant', content: cleanResponse, timestamp: new Date() }
        ]);
        logQueryTransaction({
          userId,
          platform: platformCtx.platformName,
          query: userText,
          answer: cleanResponse,
          responseTimeMs,
          rag: { foundAnswer, hasContext, durationMs: ragDurationMs },
          resolution: 'bot_bypass',
          attachment: attachmentInfo
        });
        return;
      } catch (bypassErr) {
        console.error("Failed direct bypass reply, falling back to Agent LLM:", bypassErr.message);
      }
    }

    const systemName = process.env.SYSTEM_NAME || 'BU TechBot';
    let systemPrompt = `You are "${systemName}", an intelligent assistant specialized in Knowledge Management. First, you MUST try your best to answer the user's question using ONLY the provided context. If the context contains relevant information, you MUST answer the question. If and ONLY IF the provided context is completely empty or completely irrelevant to the user's question, then you should call the \`send_it_support_card\` tool. IMPORTANT: 1) ALWAYS respond in the exact same language that the user used in their query. 2) Format your answer clearly using multiple paragraphs for readability. 3) Do NOT include any reference numbers like [1], [2] or a Reference section in your answer.`;

    if (ragContext) {
      systemPrompt += `\n\nContext from Knowledge Base:\n${ragContext.response || JSON.stringify(ragContext)}`;
    }

    const messages = [
      { role: 'system', content: systemPrompt },
      ...userHistory,
      { role: 'user', content: `User Message: ${userText}\n\n${platformCtx.userPromptSuffix}` }
    ];

    const baseURL = process.env.CHATBOT_LLM_BASE_URL || process.env.OPENAI_BASE_URL;
    const openai = new OpenAI({
      baseURL: baseURL,
      apiKey: process.env.CHATBOT_LLM_API_KEY || process.env.OPENAI_API_KEY,
      httpAgent: (baseURL && baseURL.startsWith('https')) ? httpsAgent : httpAgent,
    });

    const modelName = process.env.CHATBOT_MODEL_NAME || process.env.MODEL_NAME || 'gpt-4o-mini';

    const customTools = [
      ...platformCtx.tools,
      {
        type: "function",
        function: {
          name: "send_it_support_card",
          description: "Call this tool ONLY as a last resort when the provided context does absolutely NOT contain the answer to the user's question. If the context has the answer, DO NOT call this tool.",
          parameters: { type: "object", properties: {}, required: [] }
        }
      }
    ];

    let response = await openai.chat.completions.create({
      model: modelName,
      messages: messages,
      tools: customTools,
      tool_choice: "auto"
    });

    while (response.choices[0].message.tool_calls) {
      const message = response.choices[0].message;
      messages.push(message);

      for (const toolCall of message.tool_calls) {
        if (toolCall.type === 'function') {
          const functionName = toolCall.function.name;
          const functionArgs = JSON.parse(toolCall.function.arguments);

          try {
            console.log(`Executing Tool ${functionName} with args:`, JSON.stringify(functionArgs, null, 2));

            // Intercept fallback tool (platform-agnostic)
            if (functionName === 'send_it_support_card') {
              await platformCtx.sendFallback();
              console.log("LLM successfully sent fallback via send_it_support_card. Terminating early.");
              const responseTimeMs = Date.now() - startTime;
              const fallbackText = "ส่งการ์ดข้อมูลการติดต่อ IT Support ให้เรียบร้อยครับ";
              updateHistory(userId, [
                { role: 'user', content: userText, timestamp: new Date(startTime) },
                { role: 'assistant', content: fallbackText, timestamp: new Date() }
              ]);
              logQueryTransaction({
                userId,
                platform: platformCtx.platformName,
                query: userText,
                answer: fallbackText,
                responseTimeMs,
                rag: { foundAnswer: false, hasContext, durationMs: ragDurationMs },
                resolution: 'bot_fallback',
                attachment: attachmentInfo
              });
              return; // Exit completely
            }

            // Execute platform-specific tool
            const result = await platformCtx.executeTool(functionName, functionArgs);

            // Early Termination: Break LLM loop if message is already sent to the user
            if (platformCtx.isMessageSendTool(functionName)) {
              console.log(`LLM successfully sent message via ${functionName}. Terminating early to save time.`);
              const textSent = platformCtx.getMessageText(functionName, functionArgs);
              const responseTimeMs = Date.now() - startTime;
              const foundAnswer = detectRagFoundAnswer(ragContext, textSent);
              updateHistory(userId, [
                { role: 'user', content: userText, timestamp: new Date(startTime) },
                { role: 'assistant', content: textSent, timestamp: new Date() }
              ]);
              logQueryTransaction({
                userId,
                platform: platformCtx.platformName,
                query: userText,
                answer: textSent,
                responseTimeMs,
                rag: { foundAnswer, hasContext, durationMs: ragDurationMs },
                resolution: 'bot_rag',
                attachment: attachmentInfo
              });
              return; // Exit completely
            }

            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: JSON.stringify(result)
            });
          } catch (toolError) {
            messages.push({
              role: 'tool',
              tool_call_id: toolCall.id,
              content: JSON.stringify({ error: toolError.message })
            });
          }
        }
      }

      response = await openai.chat.completions.create({
        model: modelName,
        messages: messages,
        tools: customTools,
        tool_choice: "auto"
      });
    }

    console.log("LLM Final Response:", response.choices[0].message.content);
    const responseTimeMs = Date.now() - startTime;

    if (response.choices[0].message.content) {
      const finalAnswer = response.choices[0].message.content;
      const foundAnswer = detectRagFoundAnswer(ragContext, finalAnswer);

      const userMessageObj = { role: 'user', content: userText, timestamp: new Date(startTime) };
      if (platformCtx.attachmentUrl) {
        userMessageObj.attachment = platformCtx.attachmentUrl;
        userMessageObj.contentType = platformCtx.contentType;
      }
      
      updateHistory(userId, [
        userMessageObj,
        { role: 'assistant', content: finalAnswer, timestamp: new Date() }
      ]);

      logQueryTransaction({
        userId,
        platform: platformCtx.platformName,
        query: userText,
        answer: finalAnswer,
        responseTimeMs,
        rag: { foundAnswer, hasContext, durationMs: ragDurationMs },
        resolution: 'bot_rag',
        attachment: attachmentInfo
      });
    } else {
      // Tool executed but no final text content from LLM
      const userMessageObj = { role: 'user', content: userText, timestamp: new Date(startTime) };
      if (platformCtx.attachmentUrl) {
        userMessageObj.attachment = platformCtx.attachmentUrl;
        userMessageObj.contentType = platformCtx.contentType;
      }
      updateHistory(userId, [userMessageObj]);
    }

  } catch (err) {
    console.error(`[${platformCtx.platformName}] Error processing message:`, err);
  }
}

async function generateFallbackAnswer(userText, userHistory = []) {
  try {
    const systemName = process.env.SYSTEM_NAME || 'BU TechBot';
    const systemPrompt = `You are "${systemName}", an intelligent assistant specialized in IT Support and Knowledge Management for Bangkok University (มหาวิทยาลัยกรุงเทพ).
The internal knowledge base did not return specific documentation for the user's inquiry.
Provide a polite, helpful, and concise answer to guide the user.

Key BU IT Support Information to provide when relevant:
1. สำหรับเรื่องรหัสผ่าน (Password/Account):
   - นักศึกษาสามารถรีเซ็ตรหัสผ่านด้วยตนเองได้ที่เว็บไซต์ URSA: https://ursa.bu.ac.th (คลิก Forget Password)
   - หากยังไม่ได้ลงทะเบียนอีเมลสำรอง หรือจำรหัสผ่านเดิมไม่ได้ สามารถติดต่อขอรีเซ็ตรหัสผ่านได้ที่ อาคาร B4 ชั้น 5 ห้อง B4-504 (ศูนย์คอมพิวเตอร์) โดยนำบัตรนักศึกษาหรือบัตรประชาชนไปแสดง
   - หรือติดต่อผ่าน Line OA: @snz0536j (ส่งภาพถ่ายเซลฟี่พร้อมบัตรประจำตัวประชาชน/บัตรนักศึกษาเพื่อยืนยันตัวตน)
2. ช่องทางติดต่อ BU IT Support / Helpdesk:
   - Line OA: @snz0536j (https://line.me/R/ti/p/@snz0536j)
   - สถานที่: อาคาร B4 ชั้น 5 (ศูนย์คอมพิวเตอร์)
   - เบอร์โทรศัพท์: 02-407-3888 ต่อ 2710, 2602, 2603
   - เวลาทำการ: วันจันทร์ - วันเสาร์ เวลา 08:30 - 17:00 น. (เว้นวันหยุดนักขัตฤกษ์)

IMPORTANT RULES:
1) Respond in the exact same language as the user query (Thai for Thai, English for English).
2) Format your answer clearly with friendly tone, bullet points, and line breaks.
3) Do not invent nonexistent university policies.`;

    const baseURL = process.env.CHATBOT_LLM_BASE_URL || process.env.OPENAI_BASE_URL;
    const openai = new OpenAI({
      baseURL: baseURL,
      apiKey: process.env.CHATBOT_LLM_API_KEY || process.env.OPENAI_API_KEY,
      httpAgent: (baseURL && baseURL.startsWith('https')) ? httpsAgent : httpAgent,
    });

    const modelName = process.env.CHATBOT_MODEL_NAME || process.env.MODEL_NAME || 'gpt-4o-mini';

    const response = await openai.chat.completions.create({
      model: modelName,
      messages: [
        { role: 'system', content: systemPrompt },
        ...userHistory.slice(-4),
        { role: 'user', content: userText }
      ],
      temperature: 0.7
    });

    return response.choices[0]?.message?.content || null;
  } catch (err) {
    console.error("[generateFallbackAnswer Error]:", err.message);
    return null;
  }
}

module.exports = {
  apiAxios,
  httpAgent,
  httpsAgent,
  getHistory,
  updateHistory,
  getSessionMode,
  setSessionMode,
  setSessionMetadata,
  getActiveSessions,
  queryLightRAG,
  cleanRagResponse,
  processUserMessage,
  generateFallbackAnswer,
  reloadEnv,
  saveAttachment,
  getAttachment,
  detectRagFoundAnswer,
  logQueryTransaction,
  getQueryLogsCollection: () => queryLogsCollection,
  DYNAMIC_SETTING_KEYS,
  STATIC_SETTING_KEYS,
  loadAndSyncSystemSettings,
  saveSystemSettings,
  getSystemSettings
};
