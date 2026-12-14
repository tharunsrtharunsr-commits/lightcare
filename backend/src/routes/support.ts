import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { verifyAccessToken } from '../utils/crypto.js';

const router = Router();

const ticketSchema = z.object({
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().max(24).optional(),
  category: z.enum(['general', 'technical', 'billing', 'complaint', 'doctor_report', 'privacy']).default('general'),
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(2000),
});

const feedbackSchema = z.object({
  appointmentId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comments: z.string().trim().min(3).max(1000),
});

router.post('/tickets', validateBody(ticketSchema), async (req, res, next) => {
  try {
    let userId: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        userId = verifyAccessToken(authHeader.slice(7)).sub;
      } catch {
        // Optional auth for public contact form
      }
    }
    const b = req.body as z.infer<typeof ticketSchema>;
    const ins = await query(
      `INSERT INTO support_tickets (user_id, contact_email, contact_phone, category, subject, description)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [userId, b.contactEmail || null, b.contactPhone || null, b.category, b.subject, b.description]
    );
    res.status(201).json({ ticket: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/tickets/mine', authenticate, async (req, res, next) => {
  try {
    const rows = await query(
      'SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30',
      [req.user!.sub]
    );
    res.json({ tickets: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/feedback', authenticate, requireRole('patient'), validateBody(feedbackSchema), async (req, res, next) => {
  try {
    const b = req.body as z.infer<typeof feedbackSchema>;
    const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    const patientId = pat.rows[0].id;

    const appt = await query<{ id: string; doctor_id: string; appointment_status: string }>(
      'SELECT id, doctor_id, appointment_status FROM appointments WHERE id = $1 AND patient_id = $2',
      [b.appointmentId, patientId]
    );
    if (appt.rowCount === 0) throw new AppError(404, 'Appointment not found.');
    if (appt.rows[0].appointment_status !== 'completed') {
      throw new AppError(400, 'Feedback can only be submitted after completing the consultation.');
    }

    const saved = await withTransaction(async (tx) => {
      const f = await tx.query(
        `INSERT INTO feedback (patient_id, doctor_id, appointment_id, rating, comments)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (appointment_id) DO UPDATE SET rating = EXCLUDED.rating, comments = EXCLUDED.comments
         RETURNING *`,
        [patientId, appt.rows[0].doctor_id, appt.rows[0].id, b.rating, b.comments]
      );
      await tx.query(
        `INSERT INTO doctor_reviews (patient_id, doctor_id, appointment_id, rating, review, moderation_status)
         VALUES ($1, $2, $3, $4, $5, 'approved')
         ON CONFLICT (appointment_id) DO UPDATE SET rating = EXCLUDED.rating, review = EXCLUDED.review`,
        [patientId, appt.rows[0].doctor_id, appt.rows[0].id, b.rating, b.comments]
      );
      return f.rows[0];
    });

    res.status(201).json({ feedback: saved });
  } catch (err) {
    next(err);
  }
});

export default router;
