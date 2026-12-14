import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { query } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import {
  cleanupLegacySampleAccounts,
  seedDemoDataset,
  seedPublicMangaluruDirectory,
  seedSpecializations,
} from './db/seed.js';
import { createNotification } from './utils/audit.js';
import { attachSignalingServer } from './ws/signaling.js';

async function startBackgroundJobs() {
  // Every 5 minutes: expire unpaid slot reservations & dispatch upcoming appointment reminders
  const runTick = async () => {
    try {
      await query(
        `UPDATE appointments
         SET appointment_status = 'expired'
         WHERE appointment_status IN ('reserved', 'pending_payment')
           AND reserved_until IS NOT NULL
           AND reserved_until < NOW()`
      );

      // Dispatch reminder notifications for today's confirmed appointments once
      const upcoming = await query<{
        id: string;
        booking_reference: string;
        start_time: string;
        patient_user_id: string;
        doctor_name: string;
      }>(
        `SELECT a.id, a.booking_reference, a.start_time::text, pu.id AS patient_user_id, du.full_name AS doctor_name
         FROM appointments a
         JOIN patients pat ON pat.id = a.patient_id
         JOIN users pu ON pu.id = pat.user_id
         JOIN doctors d ON d.id = a.doctor_id
         JOIN users du ON du.id = d.user_id
         WHERE a.appointment_status = 'confirmed'
           AND a.appointment_date = CURRENT_DATE
           AND NOT EXISTS (
             SELECT 1 FROM notifications n
             WHERE n.user_id = pu.id AND n.notification_type = 'appointment_reminder'
               AND n.metadata->>'appointmentId' = a.id::text
           )`
      );

      for (const row of upcoming.rows) {
        await createNotification({
          userId: row.patient_user_id,
          title: 'Consultation Today',
          message: `Reminder: Your consultation (${row.booking_reference}) with ${row.doctor_name} is scheduled today at ${row.start_time.slice(0, 5)}.`,
          notificationType: 'appointment_reminder',
          metadata: { appointmentId: row.id },
        });
      }
    } catch (err) {
      console.error('[BackgroundJob]', (err as Error).message);
    }
  };

  setInterval(runTick, 5 * 60 * 1000).unref();
}

async function bootstrap() {
  console.log('[LightCare] Bootstrapping...', {
    port: env.port,
    nodeEnv: env.nodeEnv,
    dataDir: process.env.DATA_DIR ? 'configured' : 'unset',
    dbEngine: env.dbEngine,
  });
  await runMigrations();
  await seedSpecializations();
  await seedPublicMangaluruDirectory();
  if (process.env.ALLOW_DEMO_SEED === 'true') {
    await seedDemoDataset();
  } else {
    await cleanupLegacySampleAccounts();
  }

  const app = createApp();

  // Serve built frontend if present (single-server / cloud deployments)
  const frontendDist = path.join(env.projectRoot, 'frontend/dist');
  if (fs.existsSync(frontendDist)) {
    app.use(
      express.static(frontendDist, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith(`${path.sep}sw.js`) ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  const server = http.createServer(app);
  attachSignalingServer(server);

  server.listen(env.port, '0.0.0.0', () => {
    console.log(`[LightCare] Backend API + WebRTC Signaling running on http://localhost:${env.port}`);
    console.log(`[LightCare] OpenAPI Docs: http://localhost:${env.port}/api/docs`);
  });

  await startBackgroundJobs();
}

bootstrap().catch((err) => {
  console.error('[LightCare] Startup failed:', err);
  process.exit(1);
});
