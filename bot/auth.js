require('dotenv').config({ path: '/config/.env' });
require('dotenv').config();
const axios = require('axios');
const crypto = require('crypto');

function getRedirectUri(req) {
  if (process.env.KEYCLOAK_REDIRECT_URI) return process.env.KEYCLOAK_REDIRECT_URI;
  const forwardedProto = req?.headers?.['x-forwarded-proto'];
  const forwardedHost = req?.headers?.['x-forwarded-host'];
  const protocol = forwardedProto || req?.protocol || 'https';
  const baseUrl = req?.baseUrl || (req?.originalUrl?.startsWith('/manage') ? '/manage' : '');
  let defaultHost = process.env.DOMAIN_NAME || 'your_domain';
  if (process.env.DOMAIN_NAME) {
    defaultHost = baseUrl ? process.env.DOMAIN_NAME : (process.env.ADMIN_PORT ? `${process.env.DOMAIN_NAME}:${process.env.ADMIN_PORT}` : process.env.DOMAIN_NAME);
  }
  const host = forwardedHost || req?.headers?.host || defaultHost;
  const redirectPath = process.env.KEYCLOAK_REDIRECT_PATH || `${baseUrl}/login`;
  return `${protocol}://${host}${redirectPath}`;
}

function getKeycloakConfig() {
  const baseUrl = (process.env.KEYCLOAK_BASE_URL || 'http://oauth.bu.ac.th').replace(/\/+$/, '');
  const realm = process.env.KEYCLOAK_REALM || 'bu';
  const clientId = process.env.KEYCLOAK_CLIENT_ID || 'bu-techbot-admin';
  const clientSecret = process.env.KEYCLOAK_CLIENT_SECRET || '';

  const realmUrl = `${baseUrl}/realms/${realm}`;
  return {
    baseUrl,
    realm,
    clientId,
    clientSecret,
    authUrl: `${realmUrl}/protocol/openid-connect/auth`,
    tokenUrl: `${realmUrl}/protocol/openid-connect/token`,
    userInfoUrl: `${realmUrl}/protocol/openid-connect/userinfo`,
    logoutUrl: `${realmUrl}/protocol/openid-connect/logout`
  };
}

function generateState() {
  return crypto.randomBytes(16).toString('hex');
}

function getAuthorizationUrl(req, state) {
  const config = getKeycloakConfig();
  const redirectUri = getRedirectUri(req);
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    scope: 'openid profile email',
    redirect_uri: redirectUri,
    state: state
  });
  return `${config.authUrl}?${params.toString()}`;
}

async function exchangeCodeForUser(code, redirectUri) {
  const config = getKeycloakConfig();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.clientId,
    code: code,
    redirect_uri: redirectUri
  });

  if (config.clientSecret) {
    body.append('client_secret', config.clientSecret);
  }

  const tokenRes = await axios.post(config.tokenUrl, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 10000
  });

  const { access_token, id_token } = tokenRes.data;

  // Fetch user info from Keycloak userinfo endpoint
  let userInfo = {};
  try {
    const userRes = await axios.get(config.userInfoUrl, {
      headers: { Authorization: `Bearer ${access_token}` },
      timeout: 10000
    });
    userInfo = userRes.data;
  } catch (e) {
    // If userinfo endpoint fails, fallback to decoding JWT id_token
    if (id_token) {
      const payloadBase64 = id_token.split('.')[1];
      userInfo = JSON.parse(Buffer.from(payloadBase64, 'base64').toString('utf8'));
    }
  }

  return {
    email: userInfo.email || userInfo.preferred_username || '',
    name: userInfo.name || userInfo.preferred_username || 'BU User',
    username: userInfo.preferred_username || userInfo.email || '',
    idToken: id_token
  };
}

function isEmailAllowed(email) {
  if (!email) return false;
  const adminEmailsRaw = process.env.ADMIN_EMAILS || '';
  const allowedList = adminEmailsRaw
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);

  if (allowedList.length === 0) return false;
  const lower = email.trim().toLowerCase();
  return allowedList.includes(lower) || allowedList.includes(`${lower}@bu.ac.th`);
}

function verifyLocalPassword(inputPassword) {
  const configuredPassword = process.env.LOCAL_ADMIN_PASSWORD;
  if (!configuredPassword || !inputPassword) return false;
  try {
    const inputBuf = crypto.createHash('sha256').update(String(inputPassword)).digest();
    const targetBuf = crypto.createHash('sha256').update(String(configuredPassword)).digest();
    return crypto.timingSafeEqual(inputBuf, targetBuf);
  } catch (e) {
    return false;
  }
}

function requireAuth(req, res, next) {
  // Always permit static public assets, login routes, webhook, and attachments
  const path = req.path;
  const baseUrl = req.baseUrl || (req.originalUrl?.startsWith('/manage') ? '/manage' : '');
  if (
    path === '/login' ||
    path === '/login/local' ||
    path === '/auth-status' ||
    path === '/access-denied' ||
    path.startsWith('/auth/') ||
    path.startsWith('/webhook') ||
    path.startsWith('/api/internal/') ||
    path.startsWith('/api/attachments/') ||
    path.startsWith('/api/widget/') ||
    path === '/widget.js' ||
    path === '/widget-demo' ||
    path.endsWith('.css') ||
    path.endsWith('.js') ||
    path.endsWith('.png') ||
    path.endsWith('.jpg') ||
    path.endsWith('.jpeg') ||
    path.endsWith('.webp') ||
    path.endsWith('.ico') ||
    path.endsWith('.svg') ||
    path.endsWith('.woff') ||
    path.endsWith('.woff2') ||
    path.endsWith('.ttf')
  ) {
    return next();
  }

  if (req.session && req.session.user) {
    return next();
  }

  // If request is API or AJAX, return JSON 401
  if (path.startsWith('/api/') || req.xhr || req.headers.accept?.includes('application/json')) {
    return res.status(401).json({ error: 'Unauthorized', redirect: `${baseUrl}/login` });
  }

  // Otherwise redirect browser to login page
  req.session.returnTo = req.originalUrl;
  return res.redirect(`${baseUrl}/login`);
}

function getLogoutUrl(req, idToken) {
  const config = getKeycloakConfig();
  const forwardedProto = req?.headers?.['x-forwarded-proto'];
  const forwardedHost = req?.headers?.['x-forwarded-host'];
  const protocol = forwardedProto || req?.protocol || 'https';
  const baseUrl = req?.baseUrl || (req?.originalUrl?.startsWith('/manage') ? '/manage' : '');
  let defaultHost = process.env.DOMAIN_NAME || 'your_domain';
  if (process.env.DOMAIN_NAME) {
    defaultHost = baseUrl ? process.env.DOMAIN_NAME : (process.env.ADMIN_PORT ? `${process.env.DOMAIN_NAME}:${process.env.ADMIN_PORT}` : process.env.DOMAIN_NAME);
  }
  const host = forwardedHost || req?.headers?.host || defaultHost;
  const postLogoutRedirect = `${protocol}://${host}${baseUrl}/login`;

  const params = new URLSearchParams({
    post_logout_redirect_uri: postLogoutRedirect
  });

  if (idToken) {
    params.append('id_token_hint', idToken);
  }

  return `${config.logoutUrl}?${params.toString()}`;
}

module.exports = {
  getRedirectUri,
  getKeycloakConfig,
  generateState,
  getAuthorizationUrl,
  exchangeCodeForUser,
  isEmailAllowed,
  verifyLocalPassword,
  requireAuth,
  getLogoutUrl
};

