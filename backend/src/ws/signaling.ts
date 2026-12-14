import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { verifyAccessToken } from '../utils/crypto.js';
import { query } from '../db/index.js';

interface RoomPeer {
  ws: WebSocket;
  userId: string;
  role: string;
  consultationId: string;
}

const rooms = new Map<string, Set<RoomPeer>>();

export function attachSignalingServer(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/ws/signaling' });

  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const token = url.searchParams.get('token');
      const consultationId = url.searchParams.get('consultationId');
      if (!token || !consultationId) {
        ws.close(4001, 'Missing token or consultationId');
        return;
      }

      const payload = verifyAccessToken(token);
      const check = await query<{ patient_user_id: string; doctor_user_id: string }>(
        `SELECT pu.id AS patient_user_id, du.id AS doctor_user_id
         FROM consultations c
         JOIN patients pat ON pat.id = c.patient_id
         JOIN users pu ON pu.id = pat.user_id
         JOIN doctors d ON d.id = c.doctor_id
         JOIN users du ON du.id = d.user_id
         WHERE c.id = $1`,
        [consultationId]
      );

      if (
        check.rowCount === 0 ||
        (payload.sub !== check.rows[0].patient_user_id && payload.sub !== check.rows[0].doctor_user_id)
      ) {
        ws.close(4003, 'Unauthorized consultation participant');
        return;
      }

      const peer: RoomPeer = { ws, userId: payload.sub, role: payload.role, consultationId };
      if (!rooms.has(consultationId)) rooms.set(consultationId, new Set());
      const peers = rooms.get(consultationId)!;
      peers.add(peer);

      // Notify existing peer(s) that participant joined
      for (const other of peers) {
        if (other !== peer && other.ws.readyState === other.ws.OPEN) {
          other.ws.send(JSON.stringify({ type: 'peer-joined', role: peer.role, userId: peer.userId }));
          peer.ws.send(JSON.stringify({ type: 'peer-present', role: other.role, userId: other.userId }));
        }
      }

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string };
          if (!msg || typeof msg.type !== 'string') return;
          for (const other of peers) {
            if (other !== peer && other.ws.readyState === other.ws.OPEN) {
              other.ws.send(JSON.stringify({ ...msg, fromRole: peer.role, fromUserId: peer.userId }));
            }
          }
        } catch {
          // Ignore malformed JSON frames
        }
      });

      ws.on('close', () => {
        peers.delete(peer);
        for (const other of peers) {
          if (other.ws.readyState === other.ws.OPEN) {
            other.ws.send(JSON.stringify({ type: 'peer-left', role: peer.role }));
          }
        }
        if (peers.size === 0) rooms.delete(consultationId);
      });
    } catch {
      ws.close(4002, 'Authentication failed');
    }
  });

  return wss;
}
