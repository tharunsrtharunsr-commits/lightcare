import fs from 'node:fs';
import type { Pool, PoolClient } from 'pg';
import type { PGlite } from '@electric-sql/pglite';
import type { DatabaseSync } from 'node:sqlite';
import { env } from '../config/env.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface RlsContext {
  userId?: string | null;
  role?: string | null;
  bypassRls?: boolean;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
}

let pgPool: Pool | null = null;
let pgliteInstance: PGlite | null = null;
let sqliteDb: DatabaseSync | null = null;
let sqliteExec: DbExecutor | null = null;
let initPromise: Promise<void> | null = null;
let overrideDataDir: string | null = null;
let sqliteTxQueue: Promise<void> = Promise.resolve();

export function setDbDataDirForTest(dir: string) {
  overrideDataDir = dir;
}

export function isSqliteMode(): boolean {
  if (overrideDataDir === 'memory://' && process.env.DB_ENGINE === 'sqlite') return true;
  if (overrideDataDir === 'memory://') return false;
  return env.dbEngine === 'sqlite';
}

export async function initDb(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (env.isExternalPostgres && overrideDataDir !== 'memory://') {
      const { Pool: PgPool } = await import('pg');
      pgPool = new PgPool({
        connectionString: env.databaseUrl,
        ssl: env.databaseSsl ? { rejectUnauthorized: false } : undefined,
        max: 20,
        idleTimeoutMillis: 30000,
      });
      await pgPool.query('SELECT 1');
    } else if (isSqliteMode()) {
      const { openSqliteDb, createSqliteExecutor } = await import('./sqlite.js');
      const targetPath = overrideDataDir === 'memory://' ? ':memory:' : env.sqlitePath;
      sqliteDb = await openSqliteDb(targetPath);
      sqliteExec = createSqliteExecutor(sqliteDb);
      await sqliteExec.query('SELECT 1');
    } else {
      const { PGlite: PGliteClass } = await import('@electric-sql/pglite');
      const targetDir = overrideDataDir || env.pgliteDataDir;
      if (targetDir !== 'memory://') {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      pgliteInstance = new PGliteClass(targetDir === 'memory://' ? undefined : targetDir);
      await pgliteInstance.waitReady;
      await pgliteInstance.query('SELECT 1');
    }
  })();
  return initPromise;
}

export async function closeDb(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteInstance) {
    await pgliteInstance.close();
    pgliteInstance = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
    sqliteExec = null;
  }
  initPromise = null;
}

export async function query<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  await initDb();
  if (pgPool) {
    const res = await pgPool.query(sql, params);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  }
  if (sqliteExec) {
    return sqliteExec.query<T>(sql, params);
  }
  if (pgliteInstance) {
    const res = await pgliteInstance.query<T>(sql, params);
    return { rows: res.rows, rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0) };
  }
  throw new Error('Database not initialized');
}

export async function execSql(sql: string): Promise<void> {
  await initDb();
  if (pgPool) {
    await pgPool.query(sql);
    return;
  }
  if (sqliteExec) {
    await sqliteExec.exec(sql);
    return;
  }
  if (pgliteInstance) {
    await pgliteInstance.exec(sql);
    return;
  }
  throw new Error('Database not initialized');
}

export async function withTransaction<T>(
  fn: (tx: DbExecutor) => Promise<T>,
  rlsContext?: RlsContext
): Promise<T> {
  await initDb();

  const applyRls = async (execFn: (s: string, p?: unknown[]) => Promise<unknown>) => {
    if (!rlsContext) return;
    if (rlsContext.bypassRls) {
      await execFn("SELECT set_config('app.bypass_rls', 'true', true)");
    } else {
      await execFn("SELECT set_config('app.bypass_rls', 'false', true)");
    }
    if (rlsContext.userId) {
      await execFn("SELECT set_config('app.current_user_id', $1, true)", [rlsContext.userId]);
    }
    if (rlsContext.role) {
      await execFn("SELECT set_config('app.current_user_role', $1, true)", [rlsContext.role]);
    }
  };

  if (pgPool) {
    const client: PoolClient = await pgPool.connect();
    try {
      await client.query('BEGIN');
      await applyRls((s, p) => client.query(s, p));
      const executor: DbExecutor = {
        async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await client.query(sql, params);
          return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
        },
        async exec(sql: string) {
          await client.query(sql);
        },
      };
      const result = await fn(executor);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  if (sqliteDb && sqliteExec) {
    const prev = sqliteTxQueue;
    let release!: () => void;
    sqliteTxQueue = new Promise<void>((res) => {
      release = res;
    });
    await prev;
    try {
      sqliteDb.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(sqliteExec);
        sqliteDb.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          sqliteDb.exec('ROLLBACK');
        } catch {
          // Ignore rollback errors if transaction was already aborted
        }
        throw err;
      }
    } finally {
      release();
    }
  }

  if (pgliteInstance) {
    return pgliteInstance.transaction(async (tx) => {
      await applyRls((s, p) => tx.query(s, p));
      const executor: DbExecutor = {
        async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
          const res = await tx.query<R>(sql, params);
          return { rows: res.rows, rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0) };
        },
        async exec(sql: string) {
          await tx.exec(sql);
        },
      };
      return fn(executor);
    });
  }

  throw new Error('Database not initialized');
}

export function getDbEngineName(): string {
  if (env.isExternalPostgres && overrideDataDir !== 'memory://') {
    return 'PostgreSQL (External / Supabase)';
  }
  if (isSqliteMode()) {
    return 'SQLite (Embedded WAL)';
  }
  return 'PostgreSQL (Embedded PGlite)';
}
