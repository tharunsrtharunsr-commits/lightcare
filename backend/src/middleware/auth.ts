import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken, type AccessTokenPayload, type UserRole } from '../utils/crypto.js';
import { query } from '../db/index.js';

declare global {
  namespace Express {
    interface Request {
      user?: AccessTokenPayload;
    }
  }
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyAccessToken(token);

    // Ensure session has not been revoked & user is active
    const sess = await query<{ id: string; account_status: string }>(
      `SELECT s.id, u.account_status
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW() AND u.deleted_at IS NULL`,
      [payload.sid, payload.sub]
    );
    if (sess.rowCount === 0) {
      res.status(401).json({ error: 'Session expired or revoked. Please login again.' });
      return;
    }
    if (sess.rows[0].account_status !== 'active') {
      res.status(403).json({ error: 'Account is suspended or inactive.' });
      return;
    }

    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired access token' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action' });
      return;
    }
    next();
  };
}
