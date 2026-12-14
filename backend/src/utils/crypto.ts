import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export type UserRole = 'patient' | 'doctor' | 'admin' | 'hospital_admin';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  sid: string;
}

export interface SignedFilePayload {
  storagePath: string;
  userId: string;
  downloadName: string;
  mimeType: string;
  exp: number;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessTtl as jwt.SignOptions['expiresIn'],
    issuer: 'lightcare-api',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.jwtAccessSecret, {
    issuer: 'lightcare-api',
  });
  return decoded as AccessTokenPayload;
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function signFileAccessToken(
  payload: Omit<SignedFilePayload, 'exp'>,
  ttlSeconds = 300
): string {
  const fullPayload: SignedFilePayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', env.fileSigningSecret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyFileAccessToken(token: string): SignedFilePayload {
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw new Error('Invalid file access token format');
  }
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', env.fileSigningSecret)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Invalid file access signature');
  }

  const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedFilePayload;
  if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
    throw new Error('Signed file URL has expired');
  }
  return parsed;
}

export function computeHmacSha256Hex(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function safeCompareHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}
