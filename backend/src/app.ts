import compression from 'compression';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { getDbEngineName, query } from './db/index.js';
import { openApiSpec } from './docs/openapi.js';
import { errorHandler } from './middleware/validate.js';
import adminRoutes from './routes/admin.js';
import appointmentRoutes from './routes/appointments.js';
import authRoutes from './routes/auth.js';
import consultationRoutes from './routes/consultations.js';
import doctorRoutes from './routes/doctors.js';
import fileRoutes from './routes/files.js';
import hospitalRoutes from './routes/hospitals.js';
import notificationRoutes from './routes/notifications.js';
import patientRoutes from './routes/patients.js';
import paymentRoutes from './routes/payments.js';
import prescriptionRoutes from './routes/prescriptions.js';
import publicRoutes from './routes/public.js';
import recordRoutes from './routes/records.js';
import supportRoutes from './routes/support.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          env.corsOrigins.includes(origin) ||
          /^https:\/\/[a-z0-9-]+\.embarko\.app$/.test(origin)
        ) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );

  // Compress responses (Brotli/Gzip via Node zlib) for 2G/3G efficiency
  app.use(
    compression({
      threshold: 512,
    })
  );

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as unknown as { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Rate limiters
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: env.nodeEnv === 'test' ? 1000 : 180,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.nodeEnv === 'test' ? 500 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Try again later.' },
  });

  app.use('/api/v1', apiLimiter);
  app.use('/api/v1/auth/login', authLimiter);
  app.use('/api/v1/auth/register', authLimiter);

  // Health & OpenAPI Docs
  app.get('/api/v1/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({
        status: 'ok',
        service: 'lightcare-api',
        dbEngine: getDbEngineName(),
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({ status: 'error', error: 'Database unavailable' });
    }
  });

  app.get('/api/docs.json', (_req, res) => res.json(openApiSpec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Domain modules
  app.use('/api/v1/public', publicRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/patients', patientRoutes);
  app.use('/api/v1/doctors', doctorRoutes);
  app.use('/api/v1/appointments', appointmentRoutes);
  app.use('/api/v1/consultations', consultationRoutes);
  app.use('/api/v1/prescriptions', prescriptionRoutes);
  app.use('/api/v1/records', recordRoutes);
  app.use('/api/v1/payments', paymentRoutes);
  app.use('/api/v1/hospitals', hospitalRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/support', supportRoutes);
  app.use('/api/v1/files', fileRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
