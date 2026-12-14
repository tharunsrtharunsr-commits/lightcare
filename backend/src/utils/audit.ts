import { query } from '../db/index.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'razorpay_signature',
  'cvv',
  'pin',
  'upiPin',
  'authorization',
]);

export function sanitizeMetadata(obj: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!obj) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key)) {
      clean[key] = '[REDACTED]';
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      clean[key] = sanitizeMetadata(val as Record<string, unknown>);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

export interface AuditInput {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export async function logAudit(input: AuditInput): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, ip_address, user_agent, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        input.actorUserId ?? null,
        input.action,
        input.entityType,
        input.entityId ?? null,
        input.ipAddress ?? null,
        input.userAgent ?? null,
        JSON.stringify(sanitizeMetadata(input.metadata)),
      ]
    );
  } catch (err) {
    console.error('[AuditLog] Failed to record audit entry:', (err as Error).message);
  }
}

export async function createNotification(params: {
  userId: string;
  title: string;
  message: string;
  notificationType: string;
  channel?: 'in_app' | 'email' | 'sms';
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await query(
      `INSERT INTO notifications (user_id, title, message, notification_type, channel, delivery_status, metadata)
       VALUES ($1, $2, $3, $4, $5, 'delivered', $6::jsonb)`,
      [
        params.userId,
        params.title,
        params.message,
        params.notificationType,
        params.channel || 'in_app',
        JSON.stringify(sanitizeMetadata(params.metadata)),
      ]
    );
  } catch (err) {
    console.error('[Notification] Failed to queue notification:', (err as Error).message);
  }
}
