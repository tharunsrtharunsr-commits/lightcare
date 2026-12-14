import dotenv from 'dotenv';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../../..');

dotenv.config({ path: path.join(projectRoot, '.env') });

const persistentBaseDir = (() => {
  if (process.env.DATA_DIR?.trim()) return path.resolve(process.env.DATA_DIR.trim());
  const localDir = path.join(projectRoot, 'storage');
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    return path.join(os.tmpdir(), 'lightcare-storage');
  }
})();

const embarkoOrigin = process.env.APP_NAME?.trim()
  ? `https://${process.env.APP_NAME.trim()}.embarko.app`
  : '';

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3001),
  projectRoot,
  appUrl: process.env.APP_URL || embarkoOrigin || 'http://localhost:5173',
  apiPublicUrl: process.env.API_PUBLIC_URL || embarkoOrigin || 'http://localhost:3001',
  corsOrigins: Array.from(
    new Set(
      [
        ...(process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:4173')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        ...(embarkoOrigin ? [embarkoOrigin] : []),
      ]
    )
  ),

  // Database
  databaseUrl: process.env.DATABASE_URL?.trim() || '',
  databaseSsl: process.env.DATABASE_SSL === 'true',
  pgliteDataDir: process.env.PGLITE_DATA_DIR
    ? path.resolve(projectRoot, process.env.PGLITE_DATA_DIR)
    : path.join(persistentBaseDir, 'pglite'),
  sqlitePath: process.env.SQLITE_PATH
    ? path.resolve(projectRoot, process.env.SQLITE_PATH)
    : path.join(persistentBaseDir, 'lightcare.db'),

  // Storage (Private, never publicly served)
  privateStorageDir: path.join(persistentBaseDir, 'private'),
  backupStorageDir: path.join(persistentBaseDir, 'backups'),

  // Auth & Signing
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET || 'lightcare_dev_access_secret_change_in_production_32chars',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET || 'lightcare_dev_refresh_secret_change_in_production_32chars',
  fileSigningSecret:
    process.env.FILE_SIGNING_SECRET || 'lightcare_dev_file_signing_secret_change_in_prod_32',
  jwtAccessTtl: process.env.JWT_ACCESS_TTL || '15m',
  jwtRefreshTtlDays: Number(process.env.JWT_REFRESH_TTL_DAYS || 7),

  // Integrations
  razorpayKeyId: process.env.RAZORPAY_KEY_ID?.trim() || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET?.trim() || '',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '',
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY?.trim() || '',

  webrtcStunUrls: (process.env.WEBRTC_STUN_URLS || 'stun:stun.l.google.com:19302')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  webrtcTurnUrl: process.env.WEBRTC_TURN_URL?.trim() || '',
  webrtcTurnUsername: process.env.WEBRTC_TURN_USERNAME?.trim() || '',
  webrtcTurnCredential: process.env.WEBRTC_TURN_CREDENTIAL?.trim() || '',

  smtpHost: process.env.SMTP_HOST?.trim() || '',
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpUser: process.env.SMTP_USER?.trim() || '',
  smtpPass: process.env.SMTP_PASS?.trim() || '',
  smtpFrom: process.env.SMTP_FROM?.trim() || 'no-reply@lightcare.in',
  smsProvider: process.env.SMS_PROVIDER?.trim() || '',
  smsApiKey: process.env.SMS_API_KEY?.trim() || '',

  get isExternalPostgres(): boolean {
    return Boolean(this.databaseUrl);
  },
  get dbEngine(): 'pg' | 'sqlite' | 'pglite' {
    if (this.isExternalPostgres) return 'pg';
    if (
      process.env.DB_ENGINE === 'sqlite' ||
      (Boolean(process.env.DATA_DIR?.trim()) && process.env.DB_ENGINE !== 'pglite') ||
      (this.nodeEnv === 'production' && process.env.DB_ENGINE !== 'pglite')
    ) {
      return 'sqlite';
    }
    return 'pglite';
  },
  get isRazorpayConfigured(): boolean {
    return Boolean(this.razorpayKeyId && this.razorpayKeySecret);
  },
  get isGooglePlacesConfigured(): boolean {
    return Boolean(this.googleMapsApiKey);
  },
  get isSmtpConfigured(): boolean {
    return Boolean(this.smtpHost && this.smtpUser && this.smtpPass);
  },
  get isTurnConfigured(): boolean {
    return Boolean(this.webrtcTurnUrl && this.webrtcTurnUsername);
  },
};
