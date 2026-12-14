import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { getDbEngineName, query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { createNotification, logAudit } from '../utils/audit.js';
import { signFileAccessToken } from '../utils/crypto.js';

const router = Router();
router.use(authenticate, requireRole('admin'));

const verifyDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  rejectionReason: z.string().max(1000).optional(),
  emergencyVerified: z.boolean().optional(),
});

const userStatusSchema = z.object({
  accountStatus: z.enum(['active', 'suspended', 'deactivated']),
});

const specializationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/),
  description: z.string().trim().min(4).max(500),
  icon: z.string().trim().max(64).default('Stethoscope'),
  isActive: z.boolean().default(true),
});

const reviewModSchema = z.object({
  moderationStatus: z.enum(['approved', 'rejected']),
});

const ticketUpdateSchema = z.object({
  status: z.enum(['open', 'in_review', 'resolved', 'closed']),
  adminNotes: z.string().max(2000).optional(),
});

const broadcastNotifSchema = z.object({
  role: z.enum(['all', 'patient', 'doctor', 'hospital_admin']).default('all'),
  title: z.string().trim().min(2).max(200),
  message: z.string().trim().min(4).max(1000),
});

router.get('/analytics', async (_req, res, next) => {
  try {
    const [patients, doctorsBreakdown, apptsBreakdown, paymentsBreakdown, popularSpecs, recentActivity] =
      await Promise.all([
        query<{ count: string }>('SELECT COUNT(*)::text AS count FROM patients'),
        query<{ verification_status: string; count: string }>(
          'SELECT verification_status, COUNT(*)::text AS count FROM doctors WHERE deleted_at IS NULL GROUP BY verification_status'
        ),
        query<{ appointment_status: string; count: string }>(
          'SELECT appointment_status, COUNT(*)::text AS count FROM appointments WHERE deleted_at IS NULL GROUP BY appointment_status'
        ),
        query<{
          total_payments: string;
          captured_count: string;
          failed_count: string;
          total_revenue: string;
        }>(
          `SELECT COUNT(*)::text AS total_payments,
                  COUNT(CASE WHEN payment_status = 'captured' THEN 1 END)::text AS captured_count,
                  COUNT(CASE WHEN payment_status = 'failed' THEN 1 END)::text AS failed_count,
                  COALESCE(SUM(CASE WHEN payment_status = 'captured' THEN amount ELSE 0 END), 0)::numeric(10,2)::text AS total_revenue
           FROM payments`
        ),
        query<{ name: string; appointment_count: number }>(
          `SELECT s.name, COUNT(a.id)::int AS appointment_count
           FROM specializations s
           LEFT JOIN doctors d ON d.specialization_id = s.id
           LEFT JOIN appointments a ON a.doctor_id = d.id AND a.deleted_at IS NULL
           GROUP BY s.id, s.name
           ORDER BY appointment_count DESC, s.name ASC
           LIMIT 8`
        ),
        query(
          `SELECT al.id, al.action, al.entity_type, al.entity_id, al.ip_address, al.created_at,
                  u.full_name AS actor_name, u.role AS actor_role
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.actor_user_id
           ORDER BY al.created_at DESC
           LIMIT 15`
        ),
      ]);

    const docCounts = { pending: 0, under_review: 0, approved: 0, rejected: 0, total: 0 };
    for (const row of doctorsBreakdown.rows) {
      const n = Number(row.count);
      docCounts.total += n;
      if (row.verification_status in docCounts) {
        (docCounts as Record<string, number>)[row.verification_status] = n;
      }
    }

    const apptCounts = { total: 0, completed: 0, cancelled: 0, confirmed: 0, reserved: 0 };
    for (const row of apptsBreakdown.rows) {
      const n = Number(row.count);
      apptCounts.total += n;
      if (row.appointment_status in apptCounts) {
        (apptCounts as Record<string, number>)[row.appointment_status] = n;
      }
    }

    const pay = paymentsBreakdown.rows[0];
    const totalPay = Number(pay?.total_payments || 0);
    const capturedPay = Number(pay?.captured_count || 0);
    const successRate = totalPay > 0 ? Number(((capturedPay / totalPay) * 100).toFixed(1)) : 0;

    res.json({
      totals: {
        registeredPatients: Number(patients.rows[0]?.count || 0),
        registeredDoctors: docCounts.total,
        verifiedDoctors: docCounts.approved,
        pendingDoctorVerifications: docCounts.pending + docCounts.under_review,
        rejectedDoctors: docCounts.rejected,
        totalAppointments: apptCounts.total,
        completedConsultations: apptCounts.completed,
        cancelledAppointments: apptCounts.cancelled,
        totalPayments: totalPay,
        capturedPayments: capturedPay,
        failedPayments: Number(pay?.failed_count || 0),
        totalRevenueInr: Number(pay?.total_revenue || 0),
        paymentSuccessRate: successRate,
      },
      popularSpecializations: popularSpecs.rows,
      recentActivity: recentActivity.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/verifications/doctors', async (_req, res, next) => {
  try {
    const doctors = await query(
      `SELECT d.id, d.medical_registration_number, d.qualifications, d.experience_years,
              d.consultation_fee, d.verification_status, d.created_at,
              u.id AS user_id, u.full_name, u.email, u.phone,
              s.name AS specialization_name
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       WHERE d.deleted_at IS NULL
       ORDER BY CASE d.verification_status WHEN 'under_review' THEN 0 WHEN 'pending' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, d.created_at DESC`
    );

    const docs = await query<{
      id: string;
      doctor_id: string;
      document_type: string;
      secure_storage_path: string;
      original_filename: string | null;
      mime_type: string | null;
      verification_status: string;
      rejection_reason: string | null;
      uploaded_at: string;
    }>('SELECT * FROM doctor_documents ORDER BY uploaded_at DESC');

    const docsByDoctor = new Map<string, unknown[]>();
    for (const doc of docs.rows) {
      const list = docsByDoctor.get(doc.doctor_id) || [];
      list.push({
        ...doc,
        signedUrl: doc.secure_storage_path.startsWith('seed-')
          ? null
          : `/api/v1/files/signed/${signFileAccessToken({
              storagePath: doc.secure_storage_path,
              userId: 'admin',
              downloadName: doc.original_filename || 'doctor-doc.pdf',
              mimeType: doc.mime_type || 'application/pdf',
            })}`,
      });
      docsByDoctor.set(doc.doctor_id, list);
    }

    res.json({
      doctors: doctors.rows.map((d) => ({
        ...d,
        documents: docsByDoctor.get((d as { id: string }).id) || [],
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/verifications/doctors/:doctorId/decision',
  validateBody(verifyDecisionSchema),
  async (req, res, next) => {
    try {
      const { decision, rejectionReason } = req.body as z.infer<typeof verifyDecisionSchema>;
      const doctorId = String(req.params.doctorId);

      if (decision === 'rejected' && !rejectionReason?.trim()) {
        throw new AppError(400, 'Please provide a rejection reason.');
      }

      const updated = await withTransaction(async (tx) => {
        const docRes = await tx.query<{ id: string; user_id: string }>(
          `UPDATE doctors SET verification_status = $1 WHERE id = $2 AND deleted_at IS NULL RETURNING id, user_id`,
          [decision, doctorId]
        );
        if (docRes.rowCount === 0) throw new AppError(404, 'Doctor not found.');

        await tx.query(
          `UPDATE doctor_documents
           SET verification_status = $1,
               reviewed_by = $2,
               reviewed_at = NOW(),
               rejection_reason = $3
           WHERE doctor_id = $4`,
          [decision, req.user!.sub, decision === 'rejected' ? rejectionReason : null, doctorId]
        );

        return docRes.rows[0];
      });

      await createNotification({
        userId: updated.user_id,
        title: decision === 'approved' ? 'Doctor Verification Approved' : 'Verification Requires Attention',
        message:
          decision === 'approved'
            ? 'Your medical registration has been verified by LightCare Admin. You can now accept appointments.'
            : `Your verification was rejected: ${rejectionReason}`,
        notificationType: 'doctor_verification',
      });

      await logAudit({
        actorUserId: req.user!.sub,
        action: decision === 'approved' ? 'DOCTOR_VERIFIED' : 'DOCTOR_REJECTED',
        entityType: 'doctor',
        entityId: doctorId,
        ipAddress: req.ip,
        metadata: { rejectionReason },
      });

      res.json({ doctorId, verificationStatus: decision });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/verifications/hospitals', async (_req, res, next) => {
  try {
    const rows = await query(
      `SELECT h.*, u.full_name AS admin_name, u.email AS admin_email
       FROM hospitals h
       LEFT JOIN users u ON u.id = h.admin_user_id
       WHERE h.deleted_at IS NULL AND h.google_place_id IS NULL
       ORDER BY CASE h.verification_status WHEN 'under_review' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, h.created_at DESC`
    );
    res.json({ hospitals: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/verifications/hospitals/:hospitalId/decision',
  validateBody(verifyDecisionSchema),
  async (req, res, next) => {
    try {
      const { decision, rejectionReason, emergencyVerified } = req.body as z.infer<typeof verifyDecisionSchema>;
      const hospitalId = String(req.params.hospitalId);

      const updated = await withTransaction(async (tx) => {
        const r = await tx.query<{ id: string; admin_user_id: string | null }>(
          `UPDATE hospitals
           SET verification_status = $1,
               emergency_verified = COALESCE($2, emergency_verified)
           WHERE id = $3 AND deleted_at IS NULL
           RETURNING id, admin_user_id`,
          [decision, emergencyVerified ?? null, hospitalId]
        );
        if (r.rowCount === 0) throw new AppError(404, 'Hospital not found.');
        await tx.query(
          `UPDATE hospital_documents
           SET verification_status = $1, reviewed_by = $2, reviewed_at = NOW(), rejection_reason = $3
           WHERE hospital_id = $4`,
          [decision, req.user!.sub, rejectionReason || null, hospitalId]
        );
        return r.rows[0];
      });

      if (updated.admin_user_id) {
        await createNotification({
          userId: updated.admin_user_id,
          title: `Hospital Verification ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
          message:
            decision === 'approved'
              ? 'Your hospital is now verified on LightCare.'
              : `Verification update: ${rejectionReason || 'Documents did not pass review'}`,
          notificationType: 'hospital_verification',
        });
      }

      await logAudit({
        actorUserId: req.user!.sub,
        action: `HOSPITAL_${decision.toUpperCase()}`,
        entityType: 'hospital',
        entityId: hospitalId,
        ipAddress: req.ip,
      });

      res.json({ hospitalId, verificationStatus: decision });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/users', async (req, res, next) => {
  try {
    const role = typeof req.query.role === 'string' ? req.query.role : '';
    const params: unknown[] = [];
    let where = 'deleted_at IS NULL';
    if (role) {
      params.push(role);
      where += ` AND role = $1`;
    }
    const users = await query(
      `SELECT id, full_name, email, phone, role, account_status, failed_login_attempts, last_login, created_at
       FROM users WHERE ${where} ORDER BY created_at DESC LIMIT 100`,
      params
    );
    res.json({ users: users.rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/users/:id/status', validateBody(userStatusSchema), async (req, res, next) => {
  try {
    const { accountStatus } = req.body as z.infer<typeof userStatusSchema>;
    if (req.params.id === req.user!.sub && accountStatus !== 'active') {
      throw new AppError(400, 'You cannot suspend your own active admin account.');
    }
    const updated = await query(
      `UPDATE users SET account_status = $1 WHERE id = $2 AND deleted_at IS NULL RETURNING id, full_name, role, account_status`,
      [accountStatus, req.params.id]
    );
    if (updated.rowCount === 0) throw new AppError(404, 'User not found.');
    if (accountStatus !== 'active') {
      await query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1', [req.params.id]);
    }
    await logAudit({
      actorUserId: req.user!.sub,
      action: 'USER_ACCOUNT_STATUS_CHANGED',
      entityType: 'user',
      entityId: String(req.params.id),
      ipAddress: req.ip,
      metadata: { accountStatus },
    });
    res.json({ user: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/payments', async (_req, res, next) => {
  try {
    const rows = await query(
      `SELECT p.*, a.booking_reference, pu.full_name AS patient_name, du.full_name AS doctor_name
       FROM payments p
       JOIN appointments a ON a.id = p.appointment_id
       JOIN patients pat ON pat.id = p.patient_id
       JOIN users pu ON pu.id = pat.user_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       ORDER BY p.created_at DESC LIMIT 100`
    );
    res.json({ payments: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post('/specializations', validateBody(specializationSchema), async (req, res, next) => {
  try {
    const b = req.body as z.infer<typeof specializationSchema>;
    const ins = await query(
      `INSERT INTO specializations (name, slug, description, icon, is_active)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [b.name, b.slug, b.description, b.icon, b.isActive]
    );
    res.status(201).json({ specialization: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/reviews', async (_req, res, next) => {
  try {
    const rows = await query(
      `SELECT r.*, SPLIT_PART(pu.full_name, ' ', 1) AS patient_first_name, du.full_name AS doctor_name
       FROM doctor_reviews r
       JOIN patients pat ON pat.id = r.patient_id
       JOIN users pu ON pu.id = pat.user_id
       JOIN doctors d ON d.id = r.doctor_id
       JOIN users du ON du.id = d.user_id
       ORDER BY r.created_at DESC LIMIT 100`
    );
    res.json({ reviews: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/reviews/:id/moderate', validateBody(reviewModSchema), async (req, res, next) => {
  try {
    const { moderationStatus } = req.body as z.infer<typeof reviewModSchema>;
    const updated = await query(
      `UPDATE doctor_reviews SET moderation_status = $1 WHERE id = $2 RETURNING *`,
      [moderationStatus, req.params.id]
    );
    if (updated.rowCount === 0) throw new AppError(404, 'Review not found.');
    res.json({ review: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/tickets', async (_req, res, next) => {
  try {
    const rows = await query(
      `SELECT t.*, u.full_name AS user_name, u.role AS user_role
       FROM support_tickets t
       LEFT JOIN users u ON u.id = t.user_id
       ORDER BY t.created_at DESC LIMIT 100`
    );
    res.json({ tickets: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.patch('/tickets/:id', validateBody(ticketUpdateSchema), async (req, res, next) => {
  try {
    const b = req.body as z.infer<typeof ticketUpdateSchema>;
    const updated = await query(
      `UPDATE support_tickets
       SET status = $1, admin_notes = COALESCE($2, admin_notes), resolved_by = $3
       WHERE id = $4 RETURNING *`,
      [b.status, b.adminNotes || null, req.user!.sub, req.params.id]
    );
    if (updated.rowCount === 0) throw new AppError(404, 'Support ticket not found.');
    res.json({ ticket: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/notifications/broadcast', validateBody(broadcastNotifSchema), async (req, res, next) => {
  try {
    const b = req.body as z.infer<typeof broadcastNotifSchema>;
    const users = await query<{ id: string }>(
      b.role === 'all'
        ? "SELECT id FROM users WHERE account_status = 'active' AND deleted_at IS NULL"
        : "SELECT id FROM users WHERE role = $1 AND account_status = 'active' AND deleted_at IS NULL",
      b.role === 'all' ? [] : [b.role]
    );
    for (const u of users.rows) {
      await createNotification({
        userId: u.id,
        title: b.title,
        message: b.message,
        notificationType: 'admin_announcement',
      });
    }
    res.json({ sentCount: users.rowCount });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const suspiciousOnly = req.query.suspiciousOnly === 'true';
    const logs = await query(
      `SELECT al.*, u.full_name AS actor_name, u.email AS actor_email, u.role AS actor_role
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_user_id
       ${suspiciousOnly ? "WHERE al.action LIKE 'SUSPICIOUS_%' OR al.action LIKE '%FAILED%'" : ''}
       ORDER BY al.created_at DESC
       LIMIT 100`
    );
    res.json({ auditLogs: logs.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/operations', async (_req, res, next) => {
  try {
    const [backups, suspiciousCount] = await Promise.all([
      query('SELECT * FROM system_backups ORDER BY created_at DESC LIMIT 10'),
      query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM audit_logs WHERE action LIKE 'SUSPICIOUS_%' AND created_at > NOW() - INTERVAL '24 hours'"
      ),
    ]);

    res.json({
      dbEngine: getDbEngineName(),
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      suspiciousEvents24h: Number(suspiciousCount.rows[0]?.count || 0),
      backups: backups.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/backups', async (req, res, next) => {
  try {
    const tables = [
      'users',
      'patients',
      'doctors',
      'specializations',
      'appointments',
      'availability',
      'consultations',
      'prescriptions',
      'payments',
      'hospitals',
      'audit_logs',
    ];
    const rowCounts: Record<string, number> = {};
    for (const t of tables) {
      const r = await query<{ c: string }>(`SELECT COUNT(*)::text AS c FROM ${t}`);
      rowCounts[t] = Number(r.rows[0]?.c || 0);
    }

    fs.mkdirSync(env.backupStorageDir, { recursive: true });
    const filename = `lightcare-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    const filePath = path.join(env.backupStorageDir, filename);
    const snapshot = {
      generatedAt: new Date().toISOString(),
      dbEngine: getDbEngineName(),
      rowCounts,
    };
    const serialized = JSON.stringify(snapshot, null, 2);
    fs.writeFileSync(filePath, serialized, 'utf8');

    const ins = await query(
      `INSERT INTO system_backups (triggered_by, backup_type, tables_count, row_counts, file_path, file_size, status)
       VALUES ($1, 'logical_snapshot', $2, $3::jsonb, $4, $5, 'completed') RETURNING *`,
      [req.user!.sub, tables.length, JSON.stringify(rowCounts), filename, Buffer.byteLength(serialized)]
    );

    await logAudit({
      actorUserId: req.user!.sub,
      action: 'DATABASE_BACKUP_CREATED',
      entityType: 'system_backup',
      entityId: (ins.rows[0] as { id: string }).id,
      ipAddress: req.ip,
    });

    res.status(201).json({ backup: ins.rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
