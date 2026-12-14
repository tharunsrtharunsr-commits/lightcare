import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';

export const MAX_MEDICAL_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function detectMagicMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PDF: %PDF-
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function validateMedicalUpload(buffer: Buffer, declaredMime: string): {
  valid: boolean;
  detectedMime?: string;
  error?: string;
} {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (buffer.length > MAX_MEDICAL_FILE_BYTES) {
    return { valid: false, error: 'File exceeds maximum allowed size of 5 MB.' };
  }
  if (!ALLOWED_MIME_TYPES.has(declaredMime)) {
    return {
      valid: false,
      error: 'Unsupported file type. Allowed formats: PDF, JPEG, PNG, WebP.',
    };
  }
  const detected = detectMagicMime(buffer);
  if (!detected || detected !== declaredMime) {
    return {
      valid: false,
      error: 'File signature mismatch. Upload rejected for security.',
    };
  }
  return { valid: true, detectedMime: detected };
}

const EXT_BY_MIME: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function savePrivateFile(
  subfolder: 'records' | 'doctor_docs' | 'hospital_docs' | 'prescriptions',
  buffer: Buffer,
  mimeType: string
): string {
  const dir = path.resolve(env.privateStorageDir, subfolder);
  fs.mkdirSync(dir, { recursive: true });
  const ext = EXT_BY_MIME[mimeType] || '.bin';
  const filename = `${crypto.randomUUID()}${ext}`;
  const relativePath = path.join(subfolder, filename);
  const fullPath = resolvePrivatePath(relativePath);
  fs.writeFileSync(fullPath, buffer);
  return relativePath;
}

export function resolvePrivatePath(relativePath: string): string {
  const base = path.resolve(env.privateStorageDir);
  const target = path.resolve(base, relativePath);
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Invalid private storage path');
  }
  return target;
}
