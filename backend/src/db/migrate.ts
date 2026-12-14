import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { env } from '../config/env.js';
import { execSql, initDb, isSqliteMode, query, withTransaction } from './index.js';

export async function runMigrations(): Promise<{ applied: string[] }> {
  await initDb();

  if (isSqliteMode()) {
    await execSql(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `);

    const sqliteMigrationsDir = path.join(env.projectRoot, 'database/migrations/sqlite');
    const sqliteFiles = fs
      .readdirSync(sqliteMigrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const existing = await query<{ filename: string }>('SELECT filename FROM schema_migrations');
    const appliedSet = new Set(existing.rows.map((r) => r.filename));
    const newlyApplied: string[] = [];

    for (const file of sqliteFiles) {
      if (appliedSet.has(file)) continue;
      const sql = fs.readFileSync(path.join(sqliteMigrationsDir, file), 'utf8');
      await withTransaction(async (tx) => {
        await tx.exec(sql);
        await tx.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      });
      newlyApplied.push(file);
    }
    return { applied: newlyApplied };
  }

  await execSql(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const migrationsDir = path.join(env.projectRoot, 'database/migrations');
  const rlsDir = path.join(env.projectRoot, 'database/rls');

  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const existing = await query<{ filename: string }>('SELECT filename FROM schema_migrations');
  const appliedSet = new Set(existing.rows.map((r) => r.filename));
  const newlyApplied: string[] = [];

  for (const file of migrationFiles) {
    if (appliedSet.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await withTransaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    });
    newlyApplied.push(file);
  }

  if (fs.existsSync(rlsDir)) {
    const rlsFiles = fs
      .readdirSync(rlsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of rlsFiles) {
      const sql = fs.readFileSync(path.join(rlsDir, file), 'utf8');
      await execSql(sql);
    }
  }

  return { applied: newlyApplied };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigrations()
    .then((res) => {
      console.log('[LightCare Migrate] Completed. Newly applied:', res.applied);
      process.exit(0);
    })
    .catch((err) => {
      console.error('[LightCare Migrate] Failed:', err);
      process.exit(1);
    });
}
