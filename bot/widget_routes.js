const express = require('express');
const path = require('path');
const rateLimit = require('express-rate-limit');
const OpenAI = require('openai');
const core = require('./core');

const router = express.Router();

/**
 * CORS Middleware with Origin Allowlist (*.bu.ac.th, localhost, plus WIDGET_ALLOWED_ORIGINS)
 */
const extraAllowedOrigins = (process.env.WIDGET_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (
    origin.endsWith('.bu.ac.th') ||
    origin === 'https://bu.ac.th' ||
    origin === 'http://bu.ac.th' ||
    /^https?:\/\/localhost(:\d+)?$/.test(origin) ||
    /^https?:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)
  ) {
    return true;
  }

  let hostname = '';
  try {
    hostname = new URL(origin).hostname;
  } catch (e) {
    return false;
  }

  return extraAllowedOrigins.some((entry) => {
    if (entry.startsWith('*.')) {
      const domain = entry.slice(2);
      return hostname === domain || hostname.endsWith('.' + domain);
    }
    if (entry.startsWith('.')) {
      const domain = entry.slice(1);
      return hostname === domain || hostname.endsWith(entry);
    }
    return origin === entry || hostname === entry;
  });
}

function widgetCors(req, res, next) {
  const origin = req.headers.origin || '';
  const allowed = isOriginAllowed(origin);

  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  if (req.method === 'OPTIONS') {
    return res.sendStatus(allowed ? 204 : 403);
  }

  next();
}

router.use(widgetCors);

/**
 * Rate Limiter for Widget Chat API: 15 queries per minute per IP / Session
 */
const widgetRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const sessionId = req.body?.sessionId || req.query?.sessionId;
    return sessionId ? `widget_${sessionId}` : req.ip;
  },
  handler: (req, res) => {
    if (req.headers.accept?.includes('text/event-stream')) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.write(`data: ${JSON.stringify({ error: 'คุณส่งคำถามถี่เกินไป กรุณารอ 1 นาทีแล้วลองใหม่อีกครั้งครับ' })}\n\n`);
      return res.end();
    }
    return res.status(429).json({
      error: 'Too many requests. Please wait a minute before asking again.'
    });
  }
});

/**
 * GET /api/widget/config
 * Default configuration for client widget initialization
 */
router.get('/config', (req, res) => {
  const systemName = process.env.SYSTEM_NAME || 'Chat.RAST';
  res.json({
    title: systemName,
    subtitle: 'ผู้ช่วยอัจฉริยะ สมาคมวิทยุสมัครเล่นแห่งประเทศไทย ในพระบรมราชูปถัมภ์ (RAST)',
    welcomeMessage: `สวัสดีครับ! ผมคือ ${systemName} ผู้ช่วยอัจฉริยะของสมาคมวิทยุสมัครเล่นแห่งประเทศไทย ในพระบรมราชูปถัมภ์ (RAST) สามารถเลือกหัวข้อคำถามด้านล่าง หรือพิมพ์คำถามที่ต้องการได้เลยครับ`,
    suggestionChips: [
      'การสมัครสมาชิก RAST',
      'การต่ออายุใบอนุญาต',
      'ตารางความถี่และรีพีทเตอร์',
      'ติดต่อสมาคม'
    ],
    themeColor: '#003366',
    logoUrl: '/favicon.ico'
  });
});

/**
 * POST /api/widget/chat
 * Server-Sent Events (SSE) streaming chat endpoint
 */
router.post('/chat', widgetRateLimiter, async (req, res) => {
  const startTime = Date.now();
  const { sessionId, message, metadata } = req.body || {};

  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }

  const cleanSessionId = (sessionId && typeof sessionId === 'string')
    ? sessionId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
    : `anon_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

  const internalUserId = `web_${cleanSessionId}`;
  const userText = message.trim();

  // Set up SSE streaming headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Prevents Caddy/Nginx buffer delays
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  // Track if client aborted connection
  let clientDisconnected = false;
  req.on('close', () => {
    clientDisconnected = true;
  });

  const sendToken = (token) => {
    if (!clientDisconnected) {
      res.write(`data: ${JSON.stringify({ token })}\n\n`);
    }
  };

  const sendDone = (fullText, extra = {}) => {
    if (!clientDisconnected) {
      res.write(`data: ${JSON.stringify({ done: true, fullText, ...extra })}\n\n`);
      res.end();
    }
  };

  const sendError = (errMsg) => {
    if (!clientDisconnected) {
      res.write(`data: ${JSON.stringify({ error: errMsg })}\n\n`);
      res.end();
    }
  };

  try {
    core.setSessionMetadata(internalUserId, {
      platform: 'Widget',
      origin: req.headers.origin || req.headers.referer || 'unknown',
      userAgent: req.headers['user-agent'] || '',
      ...(metadata && typeof metadata === 'object' ? metadata : {})
    });

    const userHistory = core.getHistory(internalUserId);
    const ragStartTime = Date.now();
    let ragContext = null;

    try {
      ragContext = await core.queryLightRAG(userText, userHistory);
    } catch (ragErr) {
      console.warn('[Widget] LightRAG query warning:', ragErr.message);
    }

    const ragDurationMs = Date.now() - ragStartTime;
    const hasContext = Boolean(ragContext && ragContext.response && ragContext.response.trim().length > 0);

    const systemName = process.env.SYSTEM_NAME || 'Chat.RAST';
    const fallbackContact = process.env.FALLBACK_CONTACT_TEXT || 'เว็บไซต์สมาคมวิทยุสมัครเล่นแห่งประเทศไทย ในพระบรมราชูปถัมภ์ (https://www.rast.or.th)';
    let systemPrompt = `You are "${systemName}", an intelligent assistant for the Radio Amateur Society of Thailand under the Royal Patronage of His Majesty the King (RAST / สมาคมวิทยุสมัครเล่นแห่งประเทศไทย ในพระบรมราชูปถัมภ์).
Your role is to answer member and visitor questions clearly, politely, and accurately.
Guidelines:
1. ALWAYS respond in the same language as the user query (primarily Thai).
2. Format answers with clear paragraphs, friendly tone, bullet points, and markdown for readability.
3. If external URLs or email addresses are provided, format them as standard Markdown links.
4. Do NOT include reference markers like [1], [2] or a trailing Reference section in your answer.
5. If the provided context is completely empty or does not answer the question, politely inform the user that the information is not currently in the knowledge base and suggest checking or contacting: ${fallbackContact}.`;

    if (hasContext) {
      const cleanContext = core.cleanRagResponse(ragContext.response);
      systemPrompt += `\n\nContext from Knowledge Base:\n${cleanContext}`;
    }

    const messages = [
      { role: 'system', content: systemPrompt },
      ...userHistory.slice(-8).map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: userText }
    ];

    const baseURL = process.env.CHATBOT_LLM_BASE_URL || process.env.OPENAI_BASE_URL;
    const openai = new OpenAI({
      baseURL: baseURL,
      apiKey: process.env.CHATBOT_LLM_API_KEY || process.env.OPENAI_API_KEY,
      httpAgent: (baseURL && baseURL.startsWith('https')) ? core.httpsAgent : core.httpAgent,
    });
    const modelName = process.env.CHATBOT_MODEL_NAME || process.env.MODEL_NAME || 'gpt-4o-mini';

    // Stream LLM Completion
    const stream = await openai.chat.completions.create({
      model: modelName,
      messages: messages,
      stream: true,
      temperature: 0.3
    });

    let fullAnswer = '';
    for await (const chunk of stream) {
      if (clientDisconnected) break;
      const content = chunk.choices[0]?.delta?.content || '';
      if (content) {
        fullAnswer += content;
        sendToken(content);
      }
    }

    if (!fullAnswer && !clientDisconnected) {
      // Fallback if empty stream
      fullAnswer = `ขออภัยครับ ขณะนี้ระบบไม่สามารถประมวลผลคำตอบได้ กรุณาลองใหม่อีกครั้ง หรือดูข้อมูลเพิ่มเติมได้ที่ ${fallbackContact} ครับ`;
      sendToken(fullAnswer);
    }

    const responseTimeMs = Date.now() - startTime;
    const foundAnswer = core.detectRagFoundAnswer(ragContext, fullAnswer);

    // Save history in memory & MongoDB
    core.updateHistory(internalUserId, [
      { role: 'user', content: userText, timestamp: new Date(startTime) },
      { role: 'assistant', content: fullAnswer, timestamp: new Date() }
    ]);

    // Audit and analytics log
    core.logQueryTransaction({
      userId: internalUserId,
      userName: `Guest (${cleanSessionId.slice(0, 8)})`,
      platform: 'Widget',
      query: userText,
      answer: fullAnswer,
      responseTimeMs,
      rag: {
        foundAnswer,
        hasContext,
        durationMs: ragDurationMs
      },
      resolution: foundAnswer ? 'bot_rag' : 'bot_fallback'
    });

    sendDone(fullAnswer, { sessionId: cleanSessionId, responseTimeMs });

  } catch (err) {
    console.error('[Widget Chat Error]:', err.message);
    sendError('เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่อีกครั้ง');
  }
});

/**
 * GET /api/widget/history
 * Retrieve session conversation history
 */
router.get('/history', (req, res) => {
  const { sessionId } = req.query;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required.' });
  }
  const cleanSessionId = sessionId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const internalUserId = `web_${cleanSessionId}`;
  const history = core.getHistory(internalUserId);
  res.json({
    sessionId: cleanSessionId,
    messages: history.map(m => ({
      role: m.role,
      content: m.content,
      timestamp: m.timestamp
    }))
  });
});

/**
 * POST /api/widget/clear
 * Clear conversation history for this guest session
 */
router.post('/clear', (req, res) => {
  const { sessionId } = req.body || {};
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required.' });
  }
  const cleanSessionId = sessionId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const internalUserId = `web_${cleanSessionId}`;
  core.updateHistory(internalUserId, []);
  res.json({ success: true, message: 'Session history cleared successfully.' });
});

module.exports = router;
