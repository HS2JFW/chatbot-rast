const fs = require('fs');
const path = require('path');

function getEnvFilePath() {
  const candidates = [
    '/config/.env',
    '/app/.env',
    path.join(__dirname, '../.env'),
    path.join(__dirname, '.env'),
    path.join(__dirname, '../.env.example'),
    path.join(__dirname, '.env.example')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && !fs.statSync(p).isDirectory()) {
        return p;
      }
    } catch (e) {}
  }
  return null;
}

const detectedEnv = getEnvFilePath();
if (detectedEnv) {
  require('dotenv').config({ path: detectedEnv });
} else {
  require('dotenv').config();
}

const express = require('express');
const session = require('express-session');
const connectMongo = require('connect-mongo');
const MongoStore = connectMongo.default || connectMongo.MongoStore || connectMongo;
const rateLimit = require('express-rate-limit');
const https = require('https');
const http = require('http');
const { exec } = require('child_process');
const multer = require('multer');
const core = require('./core');
const lineAdapter = require('./line_adapter');
const telegramAdapter = require('./telegram_adapter');
const { createProxyMiddleware, fixRequestBody } = require('http-proxy-middleware');
const auth = require('./auth');

const upload = multer({ storage: multer.memoryStorage() });

const app = express();
const PORT = process.env.PORT || 3000;
const BOT_PLATFORM = (process.env.BOT_PLATFORM || 'line').toLowerCase();

// Trust reverse proxy (Caddy) for secure cookies and correct IP/Host headers
app.set('trust proxy', 1);

// Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  next();
});

// Express Session Middleware with MongoDB persistence
const mongoUri = process.env.MONGODB_URI || 'mongodb://admin:password@mongodb:27017/chatbot?authSource=admin';
const sessionStore = MongoStore.create({
  mongoUrl: mongoUri,
  collectionName: 'admin_sessions',
  ttl: 8 * 60 * 60, // 8 hours in seconds
  autoRemove: 'native'
});
sessionStore.on('error', (err) => {
  console.error('[Session Store Error]:', err.message);
});

app.use(session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET || 'km_bu_admin_session_secret_2026_secure',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: 'auto', // Sends Secure cookie if HTTPS, allows HTTP on localhost
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000 // 8 hours
  }
}));

// Protected LightRAG KM Proxy (Mounted before body parsers to prevent request stream consumption)
const kmProxyMiddleware = createProxyMiddleware({
  target: process.env.LIGHTRAG_API_URL || 'http://lightrag:9621',
  changeOrigin: true,
  ws: true,
  on: {
    proxyReq: fixRequestBody,
    error: (err, req, res) => {
      console.error('[KM Proxy Error]:', err.message);
      if (!res.headersSent) {
        res.status(502).send('KM Service (LightRAG) is currently unreachable. Please check container status.');
      }
    }
  }
});

// Forward /km and /manage/km requests directly to LightRAG
app.get('/km', auth.requireAuth, (req, res) => res.redirect(req.headers.referer?.includes('/manage') ? '/manage/?tab=km' : '/?tab=km'));
app.get('/manage/km', auth.requireAuth, (req, res) => res.redirect('/manage/?tab=km'));
app.use('/km', auth.requireAuth, kmProxyMiddleware);
app.use('/manage/km', auth.requireAuth, kmProxyMiddleware);

// Body Parsers (For bot webhook and management APIs)
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false }));

// ─── Embeddable Web Chat Widget Routes ──────────────────────────────────────
const widgetRouter = require('./widget_routes');
app.use('/api/widget', widgetRouter);
app.use('/manage/api/widget', widgetRouter);

app.get(['/widget.js', '/manage/widget.js'], (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.sendFile(path.join(__dirname, 'public', 'widget.js'));
});

app.get(['/widget-demo', '/manage/widget-demo'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'widget-demo.html'));
});

// ─── Admin Router (Supports both /manage subpath and root /) ─────────────────
const adminRouter = express.Router();

// Static Assets (Without serving index.html automatically so authentication works)
adminRouter.use(express.static(path.join(__dirname, 'public'), { index: false }));

// Detect installed release version (Cascading: package.json -> Git Tag -> .version -> .env)
function getAppVersion() {
  // 1. Primary: package.json (Always in sync with deployed codebase)
  try {
    const pkg = require('./package.json');
    if (pkg && pkg.version) {
      const v = pkg.version.trim();
      return v.startsWith('v') ? v : `v${v}`;
    }
  } catch (e) {}

  // 2. Try reading .version file
  try {
    const versionPath = path.join(__dirname, '.version');
    if (fs.existsSync(versionPath)) {
      const v = fs.readFileSync(versionPath, 'utf8').trim();
      if (v) return v.startsWith('v') ? v : `v${v}`;
    }
  } catch (e) {}

  // 3. Try git describe if git and .git are accessible
  try {
    const { execSync } = require('child_process');
    const gitTag = execSync('git config --global --add safe.directory /app 2>/dev/null; git describe --tags --always', {
      timeout: 1500,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (gitTag) {
      return gitTag.startsWith('v') ? gitTag : `v${gitTag}`;
    }
  } catch (e) {}

  // 4. Fallback to process.env if explicitly set
  if (process.env.APP_VERSION) {
    const v = process.env.APP_VERSION.trim();
    return v.startsWith('v') ? v : `v${v}`;
  }
  if (process.env.RELEASE_VERSION) {
    const v = process.env.RELEASE_VERSION.trim();
    return v.startsWith('v') ? v : `v${v}`;
  }

  return 'v1.1.1';
}

// Public Info API (Returns system name, version, and feature flags for brand display on all pages)
adminRouter.get('/api/info', async (req, res) => {
  let sysName = process.env.SYSTEM_NAME || 'BU TechBot';
  try {
    const dbSettings = await core.getSystemSettings();
    if (dbSettings && dbSettings.SYSTEM_NAME) {
      sysName = dbSettings.SYSTEM_NAME;
    }
  } catch (e) {}

  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  res.json({
    systemName: sysName,
    version: getAppVersion(),
    enableLiveSupport: (process.env.ENABLE_LIVE_SUPPORT || 'true').toLowerCase() !== 'false'
  });
});

// ─── Authentication & SSO Routes ─────────────────────────────────────────────

async function handleKeycloakCallback(req, res) {
  const baseUrl = req.baseUrl || (req.originalUrl?.startsWith('/manage') ? '/manage' : '');
  try {
    const { code, state, error, error_description } = req.query;
    if (error) {
      return res.redirect(`${baseUrl}/login?error=oauth_error&msg=${encodeURIComponent(error_description || error)}`);
    }
    if (!code) {
      return res.redirect(`${baseUrl}/login?error=oauth_error&msg=No+authorization+code+received`);
    }

    delete req.session.oauthState;
    const redirectUri = auth.getRedirectUri(req);
    const user = await auth.exchangeCodeForUser(code, redirectUri);

    if (!auth.isEmailAllowed(user.email)) {
      console.warn(`[AUTH] Access denied for: ${user.email} (not in ADMIN_EMAILS)`);
      return res.redirect(`${baseUrl}/access-denied?email=${encodeURIComponent(user.email)}`);
    }

    const returnTo = req.session.returnTo || (baseUrl ? `${baseUrl}/` : '/');

    // Regenerate session ID upon successful Keycloak login (Prevents Session Fixation)
    req.session.regenerate((err) => {
      if (err) console.error('[AUTH] Session regeneration error:', err);
      req.session.user = {
        email: user.email,
        name: user.name,
        username: user.username,
        idToken: user.idToken,
        type: 'keycloak'
      };
      res.redirect(returnTo);
    });
  } catch (err) {
    console.error('[AUTH] Keycloak callback error:', err.response?.data || err.message);
    const errorMsg = err.response?.data?.error_description || err.response?.data?.error || err.message;
    res.redirect(`${baseUrl}/login?error=oauth_error&msg=${encodeURIComponent(errorMsg)}`);
  }
}

adminRouter.get('/login', (req, res) => {
  const baseUrl = req.baseUrl || (req.originalUrl?.startsWith('/manage') ? '/manage' : '');
  // If Keycloak redirected back to /login with OAuth code or OAuth IDP error, handle callback
  const isKeycloakCallback = Boolean(
    req.query.code ||
    (req.query.error && req.query.state && req.query.error !== 'invalid_password' && req.query.error !== 'oauth_error')
  );
  if (isKeycloakCallback) {
    return handleKeycloakCallback(req, res);
  }
  if (req.session && req.session.user) {
    return res.redirect(baseUrl ? `${baseUrl}/` : '/');
  }
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Rate limiter for Local Admin Login (Defense against brute force attacks)
const localLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 failed login attempts per windowMs
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable `X-RateLimit-*` headers
  skip: (req) => {
    // If the user supplies the correct password, skip rate limiting so they are never locked out
    const { password } = req.body || {};
    return Boolean(password && auth.verifyLocalPassword(password));
  },
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => {
    return Boolean(res.locals && res.locals.authSuccess);
  },
  handler: (req, res) => {
    const baseUrl = req.baseUrl || (req.originalUrl?.startsWith('/manage') ? '/manage' : '');
    return res.redirect(303, `${baseUrl}/login?error=too_many_attempts`);
  }
});

adminRouter.post('/login/local', localLoginLimiter, (req, res) => {
  const baseUrl = req.baseUrl || (req.originalUrl?.startsWith('/manage') ? '/manage' : '');
  const { password } = req.body;
  if (auth.verifyLocalPassword(password)) {
    res.locals.authSuccess = true;
    
    // Clear rate limiter hit count for this IP upon successful login
    try {
      const clientKey = req.ip;
      if (clientKey && typeof localLoginLimiter.resetKey === 'function') {
        localLoginLimiter.resetKey(clientKey);
      }
    } catch (e) {}

    const returnTo = req.session.returnTo || (baseUrl ? `${baseUrl}/` : '/');
    
    // Regenerate session ID upon successful local login (Prevents Session Fixation)
    req.session.regenerate((err) => {
      if (err) console.error('[AUTH] Local session regeneration error:', err);
      req.session.user = {
        email: 'local-admin@bu.ac.th',
        name: 'Local Admin (Emergency)',
        type: 'local'
      };
      return res.redirect(303, returnTo);
    });
    return;
  }
  return res.redirect(303, `${baseUrl}/login?error=invalid_password`);
});

adminRouter.get('/auth/keycloak', (req, res) => {
  const state = auth.generateState();
  req.session.oauthState = state;
  const url = auth.getAuthorizationUrl(req, state);
  res.redirect(url);
});

adminRouter.get('/auth/callback', handleKeycloakCallback);

adminRouter.get('/access-denied', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'access-denied.html'));
});

adminRouter.get('/auth/logout', (req, res) => {
  const baseUrl = req.baseUrl || (req.originalUrl?.startsWith('/manage') ? '/manage' : '');
  const idToken = req.session?.user?.idToken;
  const isKeycloak = req.session?.user?.type === 'keycloak';
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    if (isKeycloak) {
      return res.redirect(auth.getLogoutUrl(req, idToken));
    }
    res.redirect(`${baseUrl}/login`);
  });
});

adminRouter.get('/api/me', (req, res) => {
  if (req.session && req.session.user) {
    return res.json({
      authenticated: true,
      user: req.session.user
    });
  }
  res.status(401).json({ authenticated: false });
});

// ─── Protected Dashboard Pages ───────────────────────────────────────────────

adminRouter.get('/', auth.requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

adminRouter.get('/chat', auth.requireAuth, (req, res) => {
  const baseUrl = req.baseUrl || (req.originalUrl?.startsWith('/manage') ? '/manage' : '');
  if ((process.env.ENABLE_LIVE_SUPPORT || 'true').toLowerCase() === 'false') {
    return res.redirect(baseUrl || '/');
  }
  res.sendFile(path.join(__dirname, 'public', 'chat.html'));
});

adminRouter.get('/audit', auth.requireAuth, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'audit.html'));
});

// ─── Protected Config API ───────────────────────────────────────────────────

adminRouter.get('/api/config', auth.requireAuth, async (req, res) => {
  try {
    // 1. Gather dynamic settings from MongoDB
    const dbSettings = await core.getSystemSettings();
    const config = {};

    // 2. Populate all known dynamic keys (MongoDB has precedence, fallback to process.env)
    for (const key of core.DYNAMIC_SETTING_KEYS) {
      config[key] = dbSettings[key] !== undefined ? dbSettings[key] : (process.env[key] || '');
    }

    // 3. Attach metadata (dynamicKeys only)
    config._meta = {
      dynamicKeys: core.DYNAMIC_SETTING_KEYS
    };

    res.json(config);
  } catch (e) {
    console.error('[Config GET Error]:', e.message);
    res.status(500).json({ error: e.message });
  }
});

adminRouter.post('/api/config', auth.requireAuth, async (req, res) => {
  try {
    const newConfig = req.body;
    
    // Save dynamic settings to MongoDB and hot-reload in memory
    const { updatedKeys } = await core.saveSystemSettings(newConfig);

    // Re-initialize LINE MCP if credentials changed and LINE is active
    if (newConfig.LINE_CHANNEL_ACCESS_TOKEN || newConfig.LINE_CHANNEL_SECRET) {
      const currentPlatform = (process.env.BOT_PLATFORM || 'line').toLowerCase();
      if (currentPlatform === 'line' || currentPlatform === 'both') {
        lineAdapter.initLineMcp().catch(console.error);
      }
    }

    res.json({
      success: true,
      message: 'บันทึกการตั้งค่าลงฐานข้อมูลและมีผลทันที (Hot-Reloaded เรียบร้อย)',
      updatedKeys
    });
  } catch (e) {
    console.error('[Config POST Error]:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ─── Chat Logs API ──────────────────────────────────────────────────────────────

const checkLiveSupport = (req, res, next) => {
  if ((process.env.ENABLE_LIVE_SUPPORT || 'true').toLowerCase() === 'false') {
    return res.status(403).json({ error: 'Live Support is disabled' });
  }
  next();
};

adminRouter.get('/api/chatlogs', auth.requireAuth, checkLiveSupport, (req, res) => {
  res.json(core.getActiveSessions());
});

adminRouter.get('/api/chatlogs/:userId', auth.requireAuth, checkLiveSupport, (req, res) => {
  const userId = req.params.userId;
  const history = core.getHistory(userId);
  const mode = core.getSessionMode(userId);
  res.json({ history, mode });
});

adminRouter.post('/api/chatlogs/:userId/reply', auth.requireAuth, checkLiveSupport, async (req, res) => {
  const userId = req.params.userId;
  const text = req.body.text;
  
  try {
    if (userId.startsWith('tg_')) {
      const tgId = userId.replace('tg_', '');
      await telegramAdapter.sendTelegramMessage(tgId, text);
    } else if (userId.startsWith('webui_')) {
      // Open WebUI is web-based session; log message
      console.log(`[Admin Note for WebUI user ${userId}]:`, text);
    } else {
      // For LINE, push message
      const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
      await core.apiAxios.post('https://api.line.me/v2/bot/message/push', {
        to: userId,
        messages: [{ type: 'text', text: text }]
      }, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
    }
    
    // Add to history
    core.updateHistory(userId, [{ role: 'assistant', content: text, timestamp: new Date() }]);

    // Record admin reply transaction in query_logs
    core.logQueryTransaction({
      userId,
      userName: req.session?.user?.name || 'Admin (Live Support)',
      platform: userId.startsWith('tg_') ? 'Telegram' : (userId.startsWith('webui_') ? 'OpenWebUI' : ((userId.startsWith('web_') || userId.startsWith('widget_')) ? 'Widget' : 'LINE')),
      query: '[Live Support Reply]',
      answer: text,
      responseTimeMs: 0,
      rag: { foundAnswer: true, hasContext: false, durationMs: 0 },
      resolution: 'human'
    });

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ─── Internal WebUI Chat Logging API ───────────────────────────────────────────
adminRouter.post('/api/internal/log-webui', (req, res) => {
  try {
    const { userId, userName, userEmail, chatId, userMessage, assistantMessage, messages, replace } = req.body;
    
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const sessionUserId = userId.startsWith('webui_') ? userId : `webui_${userId}`;
    const displayName = userName || userEmail || userId;

    // Ensure session metadata exists with platform = 'OpenWebUI'
    core.setSessionMetadata(sessionUserId, {
      userName: displayName,
      userEmail: userEmail || '',
      platform: 'OpenWebUI',
      lastChatId: chatId || '',
      lastAccess: Date.now()
    });

    if (replace && Array.isArray(messages)) {
      // Historical backfill or full replace
      const formatted = messages.map(m => ({
        role: m.role || 'user',
        content: m.content || '',
        timestamp: m.timestamp ? new Date(m.timestamp) : new Date()
      }));
      core.updateHistory(sessionUserId, formatted);
    } else {
      const toAppend = [];
      const now = new Date();
      if (userMessage) {
        toAppend.push({ role: 'user', content: userMessage, timestamp: now });
      }
      if (assistantMessage) {
        toAppend.push({ role: 'assistant', content: assistantMessage, timestamp: now });
      }
      if (toAppend.length > 0) {
        core.updateHistory(sessionUserId, toAppend);

        // Record permanent query log for Open WebUI
        if (userMessage || assistantMessage) {
          const foundAnswer = core.detectRagFoundAnswer(null, assistantMessage || '');
          core.logQueryTransaction({
            userId: sessionUserId,
            userName: displayName,
            platform: 'OpenWebUI',
            query: userMessage || '',
            answer: assistantMessage || '',
            responseTimeMs: 0,
            rag: {
              foundAnswer,
              hasContext: foundAnswer,
              durationMs: 0
            },
            resolution: 'webui_chat'
          });
        }
      }
    }

    res.json({ success: true, userId: sessionUserId });
  } catch (e) {
    console.error('[WebUI Log Error]:', e);
    res.status(500).json({ error: e.message });
  }
});

// ─── Internal WebUI Fallback API (Agent LLM when LightRAG has no-context) ──────
adminRouter.post('/api/internal/fallback-webui', async (req, res) => {
  try {
    const { userMessage, messages } = req.body;
    if (!userMessage) {
      return res.status(400).json({ error: 'userMessage is required' });
    }
    const history = Array.isArray(messages) ? messages : [];
    const answer = await core.generateFallbackAnswer(userMessage, history);
    res.json({ answer });
  } catch (e) {
    console.error('[WebUI Fallback Error]:', e);
    res.status(500).json({ error: e.message });
  }
});

// ─── Analytics & Audit Log APIs ───────────────────────────────────────────────

adminRouter.get('/api/analytics/kpi', auth.requireAuth, async (req, res) => {
  try {
    const col = core.getQueryLogsCollection();
    if (!col) return res.status(503).json({ error: 'Database initializing' });

    const totalQueries = await col.countDocuments();
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const queries24h = await col.countDocuments({ timestamp: { $gte: oneDayAgo } });
    
    const foundCount = await col.countDocuments({ 'rag.foundAnswer': true });
    const matchRate = totalQueries > 0 ? ((foundCount / totalQueries) * 100).toFixed(1) : '0.0';

    const latencyAgg = await col.aggregate([
      { $match: { responseTimeMs: { $gt: 0 } } },
      { $group: { _id: null, avgLatency: { $avg: '$responseTimeMs' } } }
    ]).toArray();
    const avgLatencyMs = latencyAgg.length > 0 ? Math.round(latencyAgg[0].avgLatency) : 0;

    const uniqueUsersList = await col.distinct('userId');
    const uniqueUsers = uniqueUsersList.length;

    res.json({
      totalQueries,
      queries24h,
      matchRate: Number(matchRate),
      avgLatencyMs,
      uniqueUsers
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

adminRouter.get('/api/analytics/charts', auth.requireAuth, async (req, res) => {
  try {
    const col = core.getQueryLogsCollection();
    if (!col) return res.status(503).json({ error: 'Database initializing' });

    // 1. Time Trends (Grouped by date)
    const trends = await col.aggregate([
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp' } },
          total: { $sum: 1 },
          found: { $sum: { $cond: ['$rag.foundAnswer', 1, 0] } },
          unanswered: { $sum: { $cond: ['$rag.foundAnswer', 0, 1] } }
        }
      },
      { $sort: { _id: 1 } }
    ]).toArray();

    // 2. Platform Distribution
    const platformShare = await col.aggregate([
      { $group: { _id: '$platform', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]).toArray();

    // 3. Resolution Breakdown
    const resolutionBreakdown = await col.aggregate([
      { $group: { _id: '$resolution', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]).toArray();

    // 4. Latency by Platform
    const latencyByPlatform = await col.aggregate([
      { $match: { responseTimeMs: { $gt: 0 } } },
      { $group: { _id: '$platform', avgLatency: { $avg: '$responseTimeMs' } } },
      { $sort: { avgLatency: -1 } }
    ]).toArray();

    res.json({
      trends,
      platformShare,
      resolutionBreakdown,
      latencyByPlatform
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

adminRouter.get('/api/analytics/unanswered', auth.requireAuth, async (req, res) => {
  try {
    const col = core.getQueryLogsCollection();
    if (!col) return res.status(503).json({ error: 'Database initializing' });

    const unanswered = await col.find(
      {
        $or: [
          { 'rag.foundAnswer': false },
          { resolution: 'bot_fallback' },
          { resolution: 'handover_intent' }
        ]
      },
      { projection: { query: 1, platform: 1, userName: 1, timestamp: 1, answer: 1, resolution: 1 } }
    )
    .sort({ timestamp: -1 })
    .limit(20)
    .toArray();

    // Top Active Users
    const topUsers = await col.aggregate([
      {
        $group: {
          _id: '$userId',
          userName: { $first: '$userName' },
          platform: { $first: '$platform' },
          count: { $sum: 1 },
          lastSeen: { $max: '$timestamp' }
        }
      },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]).toArray();

    res.json({ unanswered, topUsers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

adminRouter.get('/api/audit-logs', auth.requireAuth, async (req, res) => {
  try {
    const col = core.getQueryLogsCollection();
    if (!col) return res.status(503).json({ error: 'Database initializing' });

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const { search, platform, ragStatus, fromDate, toDate } = req.query;

    const filter = {};
    if (platform && platform !== 'all') {
      if (platform === 'Widget' || platform === 'WEB_WIDGET') {
        filter.platform = { $in: ['Widget', 'WEB_WIDGET', 'web', 'widget'] };
      } else {
        filter.platform = platform;
      }
    }
    if (ragStatus === 'found') {
      filter['rag.foundAnswer'] = true;
    } else if (ragStatus === 'not_found') {
      filter['rag.foundAnswer'] = false;
    } else if (ragStatus === 'human') {
      filter.resolution = 'human';
    }

    if (fromDate || toDate) {
      filter.timestamp = {};
      if (fromDate) filter.timestamp.$gte = new Date(fromDate);
      if (toDate) {
        const end = new Date(toDate);
        end.setHours(23, 59, 59, 999);
        filter.timestamp.$lte = end;
      }
    }

    if (search && search.trim()) {
      const q = search.trim();
      filter.$or = [
        { query: { $regex: q, $options: 'i' } },
        { answer: { $regex: q, $options: 'i' } },
        { userName: { $regex: q, $options: 'i' } },
        { userId: { $regex: q, $options: 'i' } }
      ];
    }

    const total = await col.countDocuments(filter);
    const logs = await col.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

    res.json({
      logs,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

adminRouter.get('/api/audit-logs/export', auth.requireAuth, async (req, res) => {
  try {
    const col = core.getQueryLogsCollection();
    if (!col) return res.status(503).json({ error: 'Database initializing' });

    const logs = await col.find({}).sort({ timestamp: -1 }).toArray();

    const escapeCsv = (val) => {
      if (val === null || val === undefined) return '""';
      let str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const rows = [
      ['Timestamp', 'Platform', 'User Name', 'User ID', 'Question', 'Answer', 'RAG Found', 'Latency (ms)', 'Resolution'].join(',')
    ];

    logs.forEach(log => {
      const timeStr = log.timestamp ? new Date(log.timestamp).toISOString() : '';
      rows.push([
        escapeCsv(timeStr),
        escapeCsv(log.platform || ''),
        escapeCsv(log.userName || ''),
        escapeCsv(log.userId || ''),
        escapeCsv(log.query || ''),
        escapeCsv(log.answer || ''),
        escapeCsv(log.rag?.foundAnswer ? 'Yes' : 'No'),
        escapeCsv(log.responseTimeMs || 0),
        escapeCsv(log.resolution || '')
      ].join(','));
    });

    const csvContent = '\uFEFF' + rows.join('\r\n'); // UTF-8 BOM for Excel Thai language support
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit_logs_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(Buffer.from(csvContent, 'utf8'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Download/View Attachment API (Supports both /manage/api/attachments and /api/attachments)
adminRouter.get('/api/attachments/:id', async (req, res) => {
  try {
    const attachment = await core.getAttachment(req.params.id);
    if (!attachment) return res.status(404).send('Not found');
    
    res.setHeader('Content-Type', attachment.contentType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(attachment.filename)}"`);
    res.send(attachment.buffer.buffer || attachment.buffer);
  } catch (e) {
    res.status(500).send(e.message);
  }
});

// ─── Mount Admin Router (Supports both /manage subpath and root /) ───────────
app.get('/manage', (req, res, next) => {
  const urlPath = req.originalUrl.split('?')[0];
  if (urlPath === '/manage') {
    const query = req.originalUrl.includes('?') ? '?' + req.originalUrl.split('?')[1] : '';
    return res.redirect(301, `/manage/${query}`);
  }
  next();
});
app.use('/manage', adminRouter);
app.use('/', adminRouter);

// Download/View Attachment API (Public for LINE/Telegram clients)
app.get('/api/attachments/:id', async (req, res) => {
  try {
    const attachment = await core.getAttachment(req.params.id);
    if (!attachment) return res.status(404).send('Not found');
    
    res.setHeader('Content-Type', attachment.contentType);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(attachment.filename)}"`);
    res.send(attachment.buffer.buffer || attachment.buffer);
  } catch (e) {
    res.status(500).send(e.message);
  }
});

// LINE Webhook Route
if (BOT_PLATFORM === 'line' || BOT_PLATFORM === 'both') {
  lineAdapter.setupLineWebhook(app);
}

// Telegram Bot initialization
if (BOT_PLATFORM === 'telegram' || BOT_PLATFORM === 'both') {
  telegramAdapter.initTelegramBot();
}

// Global Error Handler
app.use((err, req, res, next) => {
  console.error("Global express error:", err);
  res.status(500).json({ error: "Internal Server Error" });
});

// Start Server
app.listen(PORT, () => {
  console.log(`Bot server listening on port ${PORT} | Platform: ${BOT_PLATFORM.toUpperCase()}`);
  if (BOT_PLATFORM === 'line' || BOT_PLATFORM === 'both') {
    lineAdapter.initLineMcp().catch(console.error);
  }
});
