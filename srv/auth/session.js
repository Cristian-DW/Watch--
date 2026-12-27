/**
 * Gestión de sesiones firmadas (JWT HS256 compacto) en cookie HttpOnly + SameSite=Lax.
 * Implementado únicamente con el módulo nativo `crypto` de Node.js.
 */
const crypto = require('crypto');

const COOKIE_NAME = 'watch_session';
const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 días

let devSecretFallback = null;
let warnedProdSecret = false;

function getSessionSecret() {
  const configured = process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === 'production' && !warnedProdSecret) {
    warnedProdSecret = true;
    console.warn(
      '[WATCH auth] ADVERTENCIA: SESSION_SECRET no está definido en producción. ' +
      'Genera uno con `openssl rand -hex 32` para sesiones persistentes entre reinicios.'
    );
  }
  if (!devSecretFallback) {
    // Estable dentro del proceso actual en dev/test si no hay variable de entorno.
    devSecretFallback = crypto.randomBytes(32).toString('hex');
  }
  return devSecretFallback;
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

function signToken({ sub, email, name }, { ttlSeconds = DEFAULT_TTL_SECONDS, secret } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({
    sub: String(sub),
    email: String(email || ''),
    name: String(name || ''),
    iat: nowSec,
    exp: nowSec + ttlSeconds
  }));
  const signingInput = `${header}.${payload}`;
  const sig = crypto
    .createHmac('sha256', secret || getSessionSecret())
    .update(signingInput)
    .digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

function verifyToken(token, { secret } = {}) {
  if (typeof token !== 'string' || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header;
  try {
    header = JSON.parse(base64UrlDecode(headerB64));
  } catch {
    return null;
  }
  if (!header || header.alg !== 'HS256') return null;

  const expectedSig = base64UrlEncode(
    crypto
      .createHmac('sha256', secret || getSessionSecret())
      .update(`${headerB64}.${payloadB64}`)
      .digest()
  );

  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const actualBuf = Buffer.from(sigB64, 'utf8');
  if (expectedBuf.length !== actualBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, actualBuf)) return null;

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    return null;
  }

  if (!payload || !payload.sub || typeof payload.exp !== 'number') return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp <= nowSec) return null;

  return payload;
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function getSessionFromRequest(req) {
  const cookies = parseCookies(req && req.headers ? req.headers.cookie : '');
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  return verifyToken(token);
}

function shouldUseSecureCookie(req) {
  if (process.env.COOKIE_SECURE === 'true') return true;
  if (process.env.COOKIE_SECURE === 'false') return false;
  if (process.env.NODE_ENV !== 'production') return false;
  const proto = req && req.headers ? String(req.headers['x-forwarded-proto'] || '') : '';
  return Boolean((req && req.secure) || proto.split(',')[0].trim() === 'https');
}

function setSessionCookie(req, res, token, ttlSeconds = DEFAULT_TTL_SECONDS) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${ttlSeconds}`,
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [
    `${COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'SameSite=Lax'
  ];
  if (shouldUseSecureCookie(req)) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

module.exports = {
  COOKIE_NAME,
  DEFAULT_TTL_SECONDS,
  signToken,
  verifyToken,
  parseCookies,
  getSessionFromRequest,
  setSessionCookie,
  clearSessionCookie
};
