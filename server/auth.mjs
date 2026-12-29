import crypto from 'node:crypto';
import { config } from './config.mjs';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
export const SESSION_COOKIE_NAME = 'boond_sid';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  }).toString('hex');
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, nStr, rStr, pStr, salt, expectedHex] = parts;
  try {
    const derived = crypto.scryptSync(String(password), salt, KEY_LEN, {
      N: Number(nStr),
      r: Number(rStr),
      p: Number(pStr),
    });
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      cookies[k] = decodeURIComponent(v);
    } catch {
      cookies[k] = v;
    }
  }
  return cookies;
}

export function extractSessionToken(req) {
  const cookies = parseCookies(req.headers?.cookie);
  let rawToken = cookies[SESSION_COOKIE_NAME] || '';
  if (!rawToken) {
    const auth = String(req.headers?.authorization || '');
    if (auth.startsWith('Bearer ')) rawToken = auth.slice(7).trim();
  }
  return rawToken;
}

export function isHttpsRequest(req = null) {
  if (config.cookieSecure) return true;
  if (!req) return false;
  const proto = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

export function buildSessionCookie(token, maxAgeSec = Math.floor(config.sessionTtlMs / 1000), req = null) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, maxAgeSec)}`,
  ];
  if (isHttpsRequest(req)) attrs.push('Secure');
  return attrs.join('; ');
}

export function clearSessionCookie(req = null) {
  return buildSessionCookie('', 0, req);
}

// Fixed-window in-memory rate limiter for auth, uploads, quotes, orders & contact endpoints
const buckets = new Map();
export function checkRateLimit(key, maxHits = 20, windowMs = 60_000) {
  const now = Date.now();
  let entry = buckets.get(key);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    buckets.set(key, entry);
  }
  entry.count += 1;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets.entries()) {
      if (now > v.resetAt) buckets.delete(k);
    }
  }
  return entry.count <= maxHits;
}

export async function getSessionUser(repos, req) {
  const rawToken = extractSessionToken(req);
  if (!rawToken || rawToken.length < 20) return null;

  const tokenHash = hashToken(rawToken);
  const session = await repos.sessions.findByTokenHash(tokenHash);
  if (!session) return null;

  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await repos.sessions.deleteById(session.id);
    return null;
  }

  const user = await repos.users.findById(session.user_id);
  if (!user) {
    await repos.sessions.deleteById(session.id);
    return null;
  }

  return {
    id: Number(user.id),
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    must_change_password: Boolean(user.must_change_password),
    created_at: user.created_at,
    token_hash: tokenHash,
  };
}

export async function createSession(repos, userId, req) {
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + config.sessionTtlMs).toISOString();
  const ua = String(req.headers?.['user-agent'] || '').slice(0, 240);
  const ip = String(req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim().slice(0, 64);

  await repos.sessions.create({
    token_hash: tokenHash,
    user_id: userId,
    user_agent: ua,
    ip_address: ip,
    expires_at: expiresAt,
  });

  // Occasional opportunistic pruning of expired sessions
  if (Math.random() < 0.05) {
    repos.sessions.pruneExpired().catch(() => {});
  }

  return rawToken;
}

export async function destroySession(repos, req) {
  const rawToken = extractSessionToken(req);
  if (!rawToken) return;
  await repos.sessions.deleteByTokenHash(hashToken(rawToken));
}
