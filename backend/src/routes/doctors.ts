import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { logAudit } from '../utils/audit.js';
import { signFileAccessToken } from '../utils/crypto.js';
import { MAX_MEDICAL_FILE_BYTES, savePrivateFile, validateMedicalUpload } from '../utils/storage.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MEDICAL_FILE_BYTES },
});

const updateDoctorProfileSchema = z.object({
  qualifications: z.string().trim().min(2).max(255).optional(),
  experienceYears: z.coerce.number().int().min(0).max(70).optional(),
  consultationFee: z.coerce.number().min(0).max(50000).optional(),
  languages: z.array(z.string().trim().min(2)).min(1).optional(),
  bio: z.string().max(1500).optional(),
  isOnlineAvailable: z.boolean().optional(),
  hospitalId: z.string().uuid().nullable().optional(),
});

const availabilitySchema = z.object({
  slots: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        endTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
        slotDuration: z.number().int().min(5).max(120).default(15),
        isAvailable: z.boolean().default(true),
      })
    )
    .max(50),
});

function toMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

function formatTime(totalMins: number): string {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// Doctor Portal Protected Routes (placed before /:id to avoid param collision)
router.get('/me/profile', authenticate, requireRole('doctor'), async (req, res, next) => {
  try {
    const result = await query(
      `SELECT d.*, u.full_name, u.email, u.phone, s.name AS specialization_name, s.slug AS specialization_slug,
              h.name AS hospital_name
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       LEFT JOIN hospitals h ON h.id = d.hospital_id
       WHERE d.user_id = $1 AND d.deleted_at IS NULL`,
      [req.user!.sub]
    );
    if (result.rowCount === 0) throw new AppError(404, 'Doctor profile not found.');
    res.json({ doctor: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/me/profile',
  authenticate,
  requireRole('doctor'),
  validateBody(updateDoctorProfileSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof updateDoctorProfileSchema>;
      const updated = await query(
        `UPDATE doctors
         SET qualifications = COALESCE($1, qualifications),
             experience_years = COALESCE($2, experience_years),
             consultation_fee = COALESCE($3, consultation_fee),
             languages = COALESCE($4, languages),
             bio = COALESCE($5, bio),
             is_online_available = COALESCE($6, is_online_available),
             hospital_id = CASE WHEN $7::boolean THEN $8::uuid ELSE hospital_id END
         WHERE user_id = $9 AND deleted_at IS NULL
         RETURNING *`,
        [
          b.qualifications ?? null,
          b.experienceYears ?? null,
          b.consultationFee ?? null,
          b.languages ?? null,
          b.bio ?? null,
          b.isOnlineAvailable ?? null,
          b.hospitalId !== undefined,
          b.hospitalId ?? null,
          req.user!.sub,
        ]
      );
      if (updated.rowCount === 0) throw new AppError(404, 'Doctor profile not found.');
      await logAudit({
        actorUserId: req.user!.sub,
        action: 'DOCTOR_PROFILE_UPDATED',
        entityType: 'doctor',
        entityId: (updated.rows[0] as { id: string }).id,
        ipAddress: req.ip,
      });
      res.json({ doctor: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/me/availability', authenticate, requireRole('doctor'), async (req, res, next) => {
  try {
    const doc = await query<{ id: string }>('SELECT id FROM doctors WHERE user_id = $1', [req.user!.sub]);
    if (doc.rowCount === 0) throw new AppError(404, 'Doctor not found.');
    const slots = await query(
      'SELECT * FROM availability WHERE doctor_id = $1 ORDER BY day_of_week ASC, start_time ASC',
      [doc.rows[0].id]
    );
    res.json({ availability: slots.rows });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/me/availability',
  authenticate,
  requireRole('doctor'),
  validateBody(availabilitySchema),
  async (req, res, next) => {
    try {
      const { slots } = req.body as z.infer<typeof availabilitySchema>;
      const doc = await query<{ id: string }>('SELECT id FROM doctors WHERE user_id = $1', [req.user!.sub]);
      if (doc.rowCount === 0) throw new AppError(404, 'Doctor not found.');
      const doctorId = doc.rows[0].id;

      for (const s of slots) {
        if (toMinutes(s.endTime) <= toMinutes(s.startTime)) {
          throw new AppError(400, `End time must be after start time (${s.startTime} - ${s.endTime}).`);
        }
      }

      const saved = await withTransaction(async (tx) => {
        await tx.query('DELETE FROM availability WHERE doctor_id = $1', [doctorId]);
        const inserted = [];
        for (const s of slots) {
          const r = await tx.query(
            `INSERT INTO availability (doctor_id, day_of_week, start_time, end_time, slot_duration, is_available)
             VALUES ($1, $2, $3::time, $4::time, $5, $6) RETURNING *`,
            [doctorId, s.dayOfWeek, s.startTime, s.endTime, s.slotDuration, s.isAvailable]
          );
          inserted.push(r.rows[0]);
        }
        return inserted;
      });

      res.json({ availability: saved });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/me/documents',
  authenticate,
  requireRole('doctor'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'Document file is required.');
      const docType = String(req.body.documentType || 'medical_registration_certificate').slice(0, 80);

      const validation = validateMedicalUpload(req.file.buffer, req.file.mimetype);
      if (!validation.valid) {
        throw new AppError(400, validation.error || 'Invalid file upload.');
      }

      const docRow = await query<{ id: string; verification_status: string }>(
        'SELECT id, verification_status FROM doctors WHERE user_id = $1',
        [req.user!.sub]
      );
      if (docRow.rowCount === 0) throw new AppError(404, 'Doctor profile not found.');

      const storagePath = savePrivateFile('doctor_docs', req.file.buffer, validation.detectedMime!);
      const saved = await withTransaction(async (tx) => {
        const ins = await tx.query(
          `INSERT INTO doctor_documents (doctor_id, document_type, secure_storage_path, original_filename, mime_type, file_size, verification_status)
           VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING *`,
          [
            docRow.rows[0].id,
            docType,
            storagePath,
            req.file!.originalname.slice(0, 200),
            validation.detectedMime,
            req.file!.size,
          ]
        );
        if (docRow.rows[0].verification_status === 'pending' || docRow.rows[0].verification_status === 'rejected') {
          await tx.query(
            "UPDATE doctors SET verification_status = 'under_review' WHERE id = $1",
            [docRow.rows[0].id]
          );
        }
        return ins.rows[0];
      });

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'DOCTOR_DOCUMENT_UPLOADED',
        entityType: 'doctor_document',
        entityId: (saved as { id: string }).id,
        ipAddress: req.ip,
      });

      res.status(201).json({ document: saved });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/me/documents', authenticate, requireRole('doctor'), async (req, res, next) => {
  try {
    const docRow = await query<{ id: string }>('SELECT id FROM doctors WHERE user_id = $1', [req.user!.sub]);
    if (docRow.rowCount === 0) throw new AppError(404, 'Doctor profile not found.');

    const docs = await query<{
      id: string;
      document_type: string;
      secure_storage_path: string;
      original_filename: string | null;
      mime_type: string | null;
      verification_status: string;
      rejection_reason: string | null;
      uploaded_at: string;
    }>('SELECT * FROM doctor_documents WHERE doctor_id = $1 ORDER BY uploaded_at DESC', [
      docRow.rows[0].id,
    ]);

    const withUrls = docs.rows.map((d) => ({
      id: d.id,
      documentType: d.document_type,
      originalFilename: d.original_filename,
      mimeType: d.mime_type,
      verificationStatus: d.verification_status,
      rejectionReason: d.rejection_reason,
      uploadedAt: d.uploaded_at,
      signedUrl: d.secure_storage_path.startsWith('seed-')
        ? null
        : `/api/v1/files/signed/${signFileAccessToken({
            storagePath: d.secure_storage_path,
            userId: req.user!.sub,
            downloadName: d.original_filename || 'certificate.pdf',
            mimeType: d.mime_type || 'application/pdf',
          })}`,
    }));

    res.json({ documents: withUrls });
  } catch (err) {
    next(err);
  }
});

router.get('/me/earnings', authenticate, requireRole('doctor'), async (req, res, next) => {
  try {
    const docRow = await query<{ id: string }>('SELECT id FROM doctors WHERE user_id = $1', [req.user!.sub]);
    if (docRow.rowCount === 0) throw new AppError(404, 'Doctor profile not found.');
    const doctorId = docRow.rows[0].id;

    const summary = await query(
      `SELECT
         COALESCE(SUM(CASE WHEN p.payment_status = 'captured' THEN p.amount ELSE 0 END), 0)::numeric(10,2) AS total_earned,
         COUNT(CASE WHEN p.payment_status = 'captured' THEN 1 END)::int AS paid_consultations,
         COALESCE(SUM(CASE WHEN p.payment_status = 'refunded' THEN p.refund_amount ELSE 0 END), 0)::numeric(10,2) AS total_refunded
       FROM appointments a
       LEFT JOIN payments p ON p.appointment_id = a.id
       WHERE a.doctor_id = $1`,
      [doctorId]
    );

    const transactions = await query(
      `SELECT p.id, p.amount, p.currency, p.payment_status, p.payment_method, p.receipt_number, p.created_at,
              a.booking_reference, a.appointment_date, a.consultation_type,
              u.full_name AS patient_name
       FROM payments p
       JOIN appointments a ON a.id = p.appointment_id
       JOIN patients pat ON pat.id = a.patient_id
       JOIN users u ON u.id = pat.user_id
       WHERE a.doctor_id = $1
       ORDER BY p.created_at DESC
       LIMIT 30`,
      [doctorId]
    );

    res.json({ summary: summary.rows[0], transactions: transactions.rows });
  } catch (err) {
    next(err);
  }
});

// Public Doctor Discovery (Paginated, multi-filter)
router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(24, Math.max(1, Number(req.query.limit || 9)));
    const offset = (page - 1) * limit;

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const specialization = typeof req.query.specialization === 'string' ? req.query.specialization.trim() : '';
    const maxFee = req.query.maxFee ? Number(req.query.maxFee) : null;
    const date = typeof req.query.date === 'string' ? req.query.date.trim() : '';
    const time = typeof req.query.time === 'string' ? req.query.time.trim() : '';
    const onlineOnly = req.query.onlineOnly === 'true';
    const verifiedOnly = req.query.verifiedOnly !== 'false';
    const hospitalId = typeof req.query.hospitalId === 'string' ? req.query.hospitalId.trim() : '';
    const language = typeof req.query.language === 'string' ? req.query.language.trim() : '';
    const lite = req.query.lite === '1' || req.headers['x-lite-mode'] === '1';

    const where: string[] = ['d.deleted_at IS NULL', "u.account_status = 'active'"];
    const params: unknown[] = [];

    if (verifiedOnly) {
      where.push("d.verification_status = 'approved'");
    }
    if (onlineOnly) {
      where.push('d.is_online_available = TRUE');
    }
    if (specialization) {
      params.push(specialization);
      where.push(`(s.slug = $${params.length} OR LOWER(s.name) = LOWER($${params.length}))`);
    }
    if (maxFee !== null && !Number.isNaN(maxFee)) {
      params.push(maxFee);
      where.push(`d.consultation_fee <= $${params.length}`);
    }
    if (hospitalId) {
      params.push(hospitalId);
      where.push(`d.hospital_id = $${params.length}`);
    }
    if (language) {
      params.push(language);
      where.push(`$${params.length} = ANY(d.languages)`);
    }
    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      where.push(`(u.full_name ILIKE ${p} OR s.name ILIKE ${p} OR COALESCE(s.description, '') ILIKE ${p} OR COALESCE(h.name, '') ILIKE ${p} OR d.qualifications ILIKE ${p} OR COALESCE(d.bio, '') ILIKE ${p})`);
    }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      params.push(dow);
      if (time && /^\d{2}:\d{2}$/.test(time)) {
        params.push(time);
        where.push(
          `EXISTS (SELECT 1 FROM availability av WHERE av.doctor_id = d.id AND av.day_of_week = $${params.length - 1} AND av.is_available = TRUE AND av.start_time <= $${params.length}::time AND av.end_time > $${params.length}::time)`
        );
      } else {
        where.push(
          `EXISTS (SELECT 1 FROM availability av WHERE av.doctor_id = d.id AND av.day_of_week = $${params.length} AND av.is_available = TRUE)`
        );
      }
    }

    const whereClause = where.join(' AND ');

    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       LEFT JOIN hospitals h ON h.id = d.hospital_id
       WHERE ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0]?.total || 0);

    params.push(limit, offset);
    const rowsRes = await query(
      `SELECT d.id, u.full_name, d.medical_registration_number, d.qualifications,
              d.experience_years, d.consultation_fee, d.languages,
              ${lite ? 'NULL::text AS bio, NULL::text AS profile_image,' : 'd.bio, d.profile_image,'}
              d.verification_status, d.is_online_available,
              (d.verification_status = 'approved') AS bookable,
              s.id AS specialization_id, s.name AS specialization_name, s.slug AS specialization_slug,
              h.id AS hospital_id, h.name AS hospital_name, h.city AS hospital_city,
              COALESCE((SELECT ROUND(AVG(r.rating)::numeric, 1) FROM doctor_reviews r WHERE r.doctor_id = d.id AND r.moderation_status = 'approved'), 0)::float AS avg_rating,
              COALESCE((SELECT COUNT(*) FROM doctor_reviews r WHERE r.doctor_id = d.id AND r.moderation_status = 'approved'), 0)::int AS review_count
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       LEFT JOIN hospitals h ON h.id = d.hospital_id
       WHERE ${whereClause}
       ORDER BY (d.verification_status = 'approved') DESC, avg_rating DESC, d.experience_years DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      doctors: rowsRes.rows,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    const docRes = await query(
      `SELECT d.id, u.full_name, d.medical_registration_number, d.qualifications,
              d.experience_years, d.consultation_fee, d.languages, d.bio, d.profile_image,
              d.verification_status, d.is_online_available,
              (d.verification_status = 'approved') AS bookable,
              s.id AS specialization_id, s.name AS specialization_name, s.slug AS specialization_slug,
              h.id AS hospital_id, h.name AS hospital_name, h.address AS hospital_address, h.city AS hospital_city
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       LEFT JOIN hospitals h ON h.id = d.hospital_id
       WHERE d.id = $1 AND d.deleted_at IS NULL`,
      [id]
    );
    if (docRes.rowCount === 0) throw new AppError(404, 'Doctor not found.');

    const [availRes, reviewsRes] = await Promise.all([
      query(
        'SELECT day_of_week, start_time, end_time, slot_duration FROM availability WHERE doctor_id = $1 AND is_available = TRUE ORDER BY day_of_week, start_time',
        [id]
      ),
      query(
        `SELECT r.id, r.rating, r.review, r.created_at, SPLIT_PART(pu.full_name, ' ', 1) AS patient_first_name
         FROM doctor_reviews r
         JOIN patients p ON p.id = r.patient_id
         JOIN users pu ON pu.id = p.user_id
         WHERE r.doctor_id = $1 AND r.moderation_status = 'approved'
         ORDER BY r.created_at DESC
         LIMIT 10`,
        [id]
      ),
    ]);

    res.json({
      doctor: docRes.rows[0],
      availability: availRes.rows,
      reviews: reviewsRes.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/slots', async (req, res, next) => {
  try {
    const doctorId = req.params.id;
    const date = typeof req.query.date === 'string' ? req.query.date : new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new AppError(400, 'Invalid date format. Use YYYY-MM-DD.');
    }

    const docCheck = await query<{ id: string; verification_status: string; consultation_fee: string }>(
      'SELECT id, verification_status, consultation_fee FROM doctors WHERE id = $1 AND deleted_at IS NULL',
      [doctorId]
    );
    if (docCheck.rowCount === 0) throw new AppError(404, 'Doctor not found.');
    if (docCheck.rows[0].verification_status !== 'approved') {
      res.json({
        date,
        bookable: false,
        reason: 'Doctor verification is pending admin approval.',
        slots: [],
      });
      return;
    }

    // Expire stale unpaid reservations before checking slot availability
    await query(
      `UPDATE appointments
       SET appointment_status = 'expired'
       WHERE appointment_status IN ('reserved', 'pending_payment')
         AND reserved_until IS NOT NULL
         AND reserved_until < NOW()`
    );

    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const availRes = await query<{
      start_time: string;
      end_time: string;
      slot_duration: number;
    }>(
      `SELECT start_time::text, end_time::text, slot_duration
       FROM availability
       WHERE doctor_id = $1 AND day_of_week = $2 AND is_available = TRUE
       ORDER BY start_time ASC`,
      [doctorId, dow]
    );

    const bookedRes = await query<{ start_time: string }>(
      `SELECT start_time::text
       FROM appointments
       WHERE doctor_id = $1
         AND appointment_date = $2::date
         AND appointment_status NOT IN ('cancelled', 'expired')
         AND deleted_at IS NULL`,
      [doctorId, date]
    );
    const bookedSet = new Set(bookedRes.rows.map((r) => r.start_time.slice(0, 5)));

    const slots: Array<{ startTime: string; endTime: string; available: boolean }> = [];
    for (const block of availRes.rows) {
      let cur = toMinutes(block.start_time);
      const end = toMinutes(block.end_time);
      const dur = block.slot_duration;
      while (cur + dur <= end) {
        const startStr = formatTime(cur);
        const endStr = formatTime(cur + dur);
        slots.push({
          startTime: startStr,
          endTime: endStr,
          available: !bookedSet.has(startStr),
        });
        cur += dur;
      }
    }

    res.json({
      date,
      bookable: true,
      consultationFee: Number(docCheck.rows[0].consultation_fee),
      slots,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
