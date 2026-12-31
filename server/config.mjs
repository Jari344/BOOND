import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

function resolvePath(p, fallback) {
  const chosen = p && p.trim() ? p.trim() : fallback;
  return path.isAbsolute(chosen) ? chosen : path.join(ROOT_DIR, chosen);
}

const isVercel = Boolean(process.env.VERCEL);
const defaultBaseUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : `http://localhost:${process.env.PORT || 3000}`;

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || defaultBaseUrl).replace(/\/+$/, ''),
  cookieSecure: String(process.env.COOKIE_SECURE || '').toLowerCase() === 'true' || isVercel,
  dbPath: resolvePath(process.env.DATABASE_PATH, isVercel ? '/tmp/boond.db' : 'data/boond.db'),
  uploadsDir: resolvePath(process.env.UPLOADS_DIR, isVercel ? '/tmp/uploads' : 'data/uploads'),
  publicDir: path.join(ROOT_DIR, 'public'),
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  sessionTtlMs: Math.max(1, Number(process.env.SESSION_TTL_HOURS || 168)) * 3600 * 1000,
  paymentMode: process.env.PAYMENT_MODE || 'test',
  paymentProviderName: process.env.PAYMENT_PROVIDER_NAME || 'boond_test_gateway',
  paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || 'boond-dev-test-webhook-secret-change-in-prod',
  paymentKeyId: process.env.PAYMENT_KEY_ID || 'rzp_test_boond_demo_key',
  adminName: process.env.ADMIN_NAME || 'BOOND Admin',
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@boond.in').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  analyticsMeasurementId: process.env.ANALYTICS_MEASUREMENT_ID || '',
};
