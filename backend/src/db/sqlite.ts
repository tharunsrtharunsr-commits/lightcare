import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { DbExecutor, QueryResult } from './index.js';

const JSON_COLUMNS = new Set([
  'languages',
  'departments',
  'messages',
  'medication_details',
  'metadata',
  'items',
  'row_counts',
]);

const BOOL_COLUMNS = new Set([
  'email_verified',
  'phone_verified',
  'is_active',
  'emergency_verified',
  'is_online_available',
  'is_available',
  'gateway_signature_verified',
  'recording_consent_patient',
  'recording_consent_doctor',
  'is_latest',
  'is_read',
  'bookable',
]);

function replaceOutsideStrings(sql: string, transformChunk: (chunk: string) => string): string {
  let out = '';
  let i = 0;
  let chunkStart = 0;
  while (i < sql.length) {
    if (sql[i] === "'") {
      if (i > chunkStart) {
        out += transformChunk(sql.slice(chunkStart, i));
      }
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") {
          j += 2;
          continue;
        }
        if (sql[j] === "'") {
          j++;
          break;
        }
        j++;
      }
      out += sql.slice(i, j);
      i = j;
      chunkStart = i;
    } else {
      i++;
    }
  }
  if (chunkStart < sql.length) {
    out += transformChunk(sql.slice(chunkStart));
  }
  return out;
}

export function translatePgToSqlite(pgSql: string): string {
  let sql = pgSql.trim();

  if (/^SELECT\s+set_config\s*\(/i.test(sql)) {
    return 'SELECT 1';
  }

  // Handle JSONB array append expression used for consultation chat messages
  sql = sql.replace(
    /COALESCE\s*\(\s*([a-zA-Z0-9_.]+)\s*,\s*'(\[\])'::jsonb\s*\)\s*\|\|\s*\$(\d+)::jsonb/gi,
    "json_insert(COALESCE($1, '$2'), '$[#]', json(json_extract(?$3, '$[0]')))"
  );

  // Handle $N = ANY(col) array membership filter
  sql = sql.replace(
    /\$(\d+)\s*=\s*ANY\s*\(\s*([a-zA-Z0-9_.]+)\s*\)/gi,
    'EXISTS (SELECT 1 FROM json_each($2) WHERE value = ?$1)'
  );

  // Handle JSONB text extraction col->>'key'
  sql = sql.replace(
    /([a-zA-Z0-9_.]+)->>'([^']+)'/g,
    "json_extract($1, '$.$2')"
  );

  // Handle PostgreSQL timestamp/date intervals
  sql = sql.replace(
    /NOW\(\)\s*-\s*INTERVAL\s*'([^']+)'\s*\+\s*INTERVAL\s*'([^']+)'/gi,
    "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-$1', '+$2')"
  );
  sql = sql.replace(
    /NOW\(\)\s*-\s*INTERVAL\s*'([^']+)'/gi,
    "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-$1')"
  );
  sql = sql.replace(
    /NOW\(\)\s*\+\s*INTERVAL\s*'([^']+)'/gi,
    "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+$1')"
  );
  sql = sql.replace(
    /CURRENT_DATE\s*\+\s*INTERVAL\s*'([^']+)'/gi,
    "date('now', '+$1')"
  );
  sql = sql.replace(
    /CURRENT_DATE\s*-\s*INTERVAL\s*'([^']+)'/gi,
    "date('now', '-$1')"
  );

  sql = replaceOutsideStrings(sql, (chunk) =>
    chunk
      .replace(/\bFOR\s+(?:UPDATE|SHARE)(?:\s+OF\s+[a-zA-Z0-9_.]+)?/gi, '')
      .replace(/\bNOW\(\)/gi, "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')")
      .replace(/\bCURRENT_DATE\b/gi, "date('now')")
      .replace(
        /::(?:timestamptz|timestamp|double\s+precision|varchar|integer|bigint|smallint|numeric(?:\(\d+,\s*\d+\))?|boolean|float|real|bool|jsonb|json|text|uuid|date|time|int)/gi,
        ''
      )
      .replace(/\bILIKE\b/gi, 'LIKE')
      .replace(/\$(\d+)\b/g, '?$1')
  );

  return sql;
}

function sanitizeParams(params: unknown[]): Array<string | number | bigint | Uint8Array | null> {
  return params.map((val) => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (val instanceof Date) return val.toISOString();
    if (val instanceof Uint8Array || Buffer.isBuffer(val)) return val;
    if (typeof val === 'object') return JSON.stringify(val);
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'bigint') return val;
    return String(val);
  });
}

function hydrateRow<T>(raw: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === null || v === undefined) {
      out[k] = v;
      continue;
    }
    if (JSON_COLUMNS.has(k) && typeof v === 'string') {
      try {
        out[k] = JSON.parse(v);
      } catch {
        out[k] = v;
      }
      continue;
    }
    if (BOOL_COLUMNS.has(k) && (v === 0 || v === 1)) {
      out[k] = Boolean(v);
      continue;
    }
    out[k] = v;
  }
  return out as T;
}

function mapSqliteError(err: unknown): never {
  const e = err as { errcode?: number; errstr?: string; message?: string; code?: string };
  const msg = `${e.errstr || ''} ${e.message || ''}`;
  if (e.errcode === 2067 || e.errcode === 1555 || msg.includes('UNIQUE constraint failed')) {
    e.code = '23505';
  }
  throw err;
}

export async function openSqliteDb(targetPath: string): Promise<DatabaseSync> {
  const { DatabaseSync } = await import('node:sqlite');
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.function('gen_random_uuid', () => crypto.randomUUID());
  db.function('split_part', (str: unknown, delim: unknown, idx: unknown) => {
    const parts = String(str ?? '').split(String(delim ?? ''));
    const i = Number(idx) - 1;
    return i >= 0 && i < parts.length ? parts[i] : '';
  });
  return db;
}

export function createSqliteExecutor(db: DatabaseSync): DbExecutor {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      try {
        const translated = translatePgToSqlite(sql);
        const bound = sanitizeParams(params);
        const stmt = db.prepare(translated);
        const returnsRows = /^\s*(?:SELECT|WITH|PRAGMA)\b/i.test(translated) || /\bRETURNING\b/i.test(translated);
        if (returnsRows) {
          const rawRows = stmt.all(...bound) as Record<string, unknown>[];
          const rows = rawRows.map((r) => hydrateRow<T>(r));
          return { rows, rowCount: rows.length };
        }
        const info = stmt.run(...bound);
        return { rows: [], rowCount: Number(info.changes ?? 0) };
      } catch (err) {
        return mapSqliteError(err);
      }
    },
    async exec(sql: string): Promise<void> {
      try {
        db.exec(translatePgToSqlite(sql));
      } catch (err) {
        return mapSqliteError(err);
      }
    },
  };
}
