import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { createNotification, logAudit } from '../utils/audit.js';
import { signFileAccessToken } from '../utils/crypto.js';

const router = Router();

const bookingMemberSchema = z
  .object({
    memberName: z.string().trim().min(2).max(160).optional(),
    relation: z.string().trim().min(2).max(40).default('Self'),
    memberAge: z.coerce.number().int().min(0).max(120).nullable().optional(),
    memberGender: z.string().max(32).nullable().optional(),
    memberPhone: z.string().max(24).nullable().optional(),
    villageTown: z.string().max(120).nullable().optional(),
  })
  .optional();

const reserveSchema = z.object({
  doctorId: z.string().uuid(),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  consultationType: z.enum(['audio', 'video', 'text']).default('audio'),
  chiefComplaint: z.string().max(1000).optional(),
  idempotencyKey: z.string().max(120).optional(),
  member: bookingMemberSchema,
});

const rescheduleSchema = z.object({
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
});

const cancelSchema = z.object({
  reason: z.string().trim().min(3).max(500).default('Cancelled by user'),
});

const offlineSyncSchema = z.object({
  requests: z
    .array(
      reserveSchema.extend({
        idempotencyKey: z.string().min(6).max(120),
        consentConfirmed: z.literal(true),
      })
    )
    .max(10),
});

function genBookingRef(): string {
  return `LC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

async function saveBookingMember(
  tx: { query: typeof query },
  opts: {
    appointmentId?: string;
    specialistBookingId?: string;
    fallbackName: string;
    fallbackPhone?: string | null;
    fallbackCity?: string | null;
    member?: z.infer<typeof bookingMemberSchema>;
  }
) {
  const m = opts.member;
  const memberName = (m?.memberName && m.memberName.trim()) || opts.fallbackName;
  const relation = (m?.relation && m.relation.trim()) || 'Self';
  await tx.query(
    `INSERT INTO booking_members (
       id, appointment_id, specialist_booking_id, member_name, relation, member_age, member_gender, member_phone, village_town
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      crypto.randomUUID(),
      opts.appointmentId || null,
      opts.specialistBookingId || null,
      memberName,
      relation,
      m?.memberAge ?? null,
      m?.memberGender || null,
      m?.memberPhone || opts.fallbackPhone || null,
      m?.villageTown || opts.fallbackCity || null,
    ]
  );
  return { memberName, relation };
}

async function reserveAppointmentInternal(params: {
  patientUserId: string;
  body: z.infer<typeof reserveSchema>;
  ip?: string;
}) {
  const { patientUserId, body, ip } = params;

  const txResult = await withTransaction(async (tx) => {
    const patRes = await tx.query<{ id: string; full_name: string; phone: string | null; city: string | null }>(
      `SELECT p.id, u.full_name, u.phone, p.city FROM patients p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1`,
      [patientUserId]
    );
    if (patRes.rowCount === 0) throw new AppError(404, 'Patient profile not found.');
    const patient = patRes.rows[0];

    // Idempotency check (prevents duplicate bookings during PWA offline retry)
    if (body.idempotencyKey) {
      const existingIdem = await tx.query(
        `SELECT * FROM appointments WHERE idempotency_key = $1 AND patient_id = $2`,
        [body.idempotencyKey, patient.id]
      );
      if (existingIdem.rowCount > 0) {
        return { appointment: existingIdem.rows[0], deduplicated: true, isFree: false, notify: null };
      }
    }

    // Lock doctor row to serialize concurrent slot reservations
    const docRes = await tx.query<{
      id: string;
      user_id: string;
      full_name: string;
      verification_status: string;
      consultation_fee: string;
      is_online_available: boolean;
    }>(
      `SELECT d.id, d.user_id, u.full_name, d.verification_status, d.consultation_fee, d.is_online_available
       FROM doctors d
       JOIN users u ON u.id = d.user_id
       WHERE d.id = $1 AND d.deleted_at IS NULL
       FOR UPDATE OF d`,
      [body.doctorId]
    );
    if (docRes.rowCount === 0) throw new AppError(404, 'Doctor not found.');
    const doctor = docRes.rows[0];

    if (doctor.verification_status !== 'approved') {
      throw new AppError(403, 'This doctor is not yet verified by an administrator and cannot accept appointments.');
    }

    // Expire stale unpaid holds for this doctor
    await tx.query(
      `UPDATE appointments
       SET appointment_status = 'expired'
       WHERE doctor_id = $1
         AND appointment_status IN ('reserved', 'pending_payment')
         AND reserved_until IS NOT NULL
         AND reserved_until < NOW()`,
      [doctor.id]
    );

    // Verify requested slot matches doctor's configured availability
    const dow = new Date(`${body.appointmentDate}T00:00:00Z`).getUTCDay();
    const availCheck = await tx.query<{ id: string }>(
      `SELECT id FROM availability
       WHERE doctor_id = $1 AND day_of_week = $2 AND is_available = TRUE
         AND start_time <= $3::time AND end_time >= $4::time
       LIMIT 1`,
      [doctor.id, dow, body.startTime, body.endTime]
    );
    if (availCheck.rowCount === 0) {
      throw new AppError(400, 'Selected time slot is outside the doctor available schedule.');
    }

    // Check active conflict explicitly
    const conflict = await tx.query<{ id: string }>(
      `SELECT id FROM appointments
       WHERE doctor_id = $1 AND appointment_date = $2::date AND start_time = $3::time
         AND appointment_status NOT IN ('cancelled', 'expired') AND deleted_at IS NULL`,
      [doctor.id, body.appointmentDate, body.startTime]
    );
    if (conflict.rowCount > 0) {
      throw new AppError(409, 'This consultation slot has already been booked or reserved.');
    }

    const fee = Number(doctor.consultation_fee);
    const isFree = fee === 0;
    const status = isFree ? 'confirmed' : 'reserved';
    const paymentStatus = isFree ? 'paid' : 'unpaid';
    const reservedUntil = isFree ? null : new Date(Date.now() + 15 * 60_000).toISOString();

    const apptRes = await tx.query<{ id: string; booking_reference: string }>(
      `INSERT INTO appointments (
         patient_id, doctor_id, appointment_date, start_time, end_time,
         consultation_type, appointment_status, payment_status, consultation_fee,
         booking_reference, idempotency_key, chief_complaint, reserved_until
       )
       VALUES ($1, $2, $3::date, $4::time, $5::time, $6, $7, $8, $9, $10, $11, $12, $13::timestamptz)
       RETURNING *`,
      [
        patient.id,
        doctor.id,
        body.appointmentDate,
        body.startTime,
        body.endTime,
        body.consultationType,
        status,
        paymentStatus,
        fee,
        genBookingRef(),
        body.idempotencyKey || null,
        body.chiefComplaint || null,
        reservedUntil,
      ]
    );
    const appt = apptRes.rows[0];

    const savedMember = await saveBookingMember(tx, {
      appointmentId: appt.id,
      fallbackName: patient.full_name,
      fallbackPhone: patient.phone,
      fallbackCity: patient.city,
      member: body.member,
    });

    if (isFree) {
      await tx.query(
        `INSERT INTO consultations (appointment_id, patient_id, doctor_id, consultation_type, consultation_status)
         VALUES ($1, $2, $3, $4, 'waiting')
         ON CONFLICT (appointment_id) DO NOTHING`,
        [appt.id, patient.id, doctor.id, body.consultationType]
      );
    }

    return {
      appointment: {
        ...appt,
        booked_member_name: savedMember.memberName,
        booked_member_relation: savedMember.relation,
      },
      deduplicated: false,
      isFree,
      notify: {
        doctorUserId: doctor.user_id,
        doctorName: doctor.full_name,
        doctorId: doctor.id,
        patientName: savedMember.memberName,
      },
    };
  });

  if (!txResult.deduplicated && txResult.notify) {
    if (txResult.isFree) {
      await createNotification({
        userId: txResult.notify.doctorUserId,
        title: 'New Appointment Confirmed',
        message: `${txResult.notify.patientName} booked an ${body.consultationType} consultation on ${body.appointmentDate} at ${body.startTime}.`,
        notificationType: 'appointment_confirmed',
      });
      await createNotification({
        userId: patientUserId,
        title: 'Appointment Confirmed',
        message: `Booking ${txResult.appointment.booking_reference} with ${txResult.notify.doctorName} on ${body.appointmentDate} at ${body.startTime} is confirmed.`,
        notificationType: 'appointment_confirmed',
      });
    }
    await logAudit({
      actorUserId: patientUserId,
      action: txResult.isFree ? 'APPOINTMENT_CONFIRMED_FREE' : 'APPOINTMENT_RESERVED',
      entityType: 'appointment',
      entityId: txResult.appointment.id,
      ipAddress: ip,
      metadata: { doctorId: txResult.notify.doctorId, date: body.appointmentDate, startTime: body.startTime },
    });
  }

  return { appointment: txResult.appointment, deduplicated: txResult.deduplicated };
}

router.post(
  '/reserve',
  authenticate,
  requireRole('patient'),
  validateBody(reserveSchema),
  async (req, res, next) => {
    try {
      const result = await reserveAppointmentInternal({
        patientUserId: req.user!.sub,
        body: req.body as z.infer<typeof reserveSchema>,
        ip: req.ip,
      });
      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      // Unique partial index violation fallback
      if ((err as { code?: string }).code === '23505') {
        next(new AppError(409, 'This consultation slot has already been booked or reserved.'));
        return;
      }
      next(err);
    }
  }
);

// Consent-based offline PWA sync queue endpoint
router.post(
  '/sync-offline',
  authenticate,
  requireRole('patient'),
  validateBody(offlineSyncSchema),
  async (req, res, next) => {
    try {
      const { requests } = req.body as z.infer<typeof offlineSyncSchema>;
      const results: Array<{
        idempotencyKey: string;
        status: 'synced' | 'deduplicated' | 'failed';
        appointment?: unknown;
        error?: string;
      }> = [];

      for (const item of requests) {
        try {
          const r = await reserveAppointmentInternal({
            patientUserId: req.user!.sub,
            body: item,
            ip: req.ip,
          });
          results.push({
            idempotencyKey: item.idempotencyKey,
            status: r.deduplicated ? 'deduplicated' : 'synced',
            appointment: r.appointment,
          });
        } catch (err) {
          results.push({
            idempotencyKey: item.idempotencyKey,
            status: 'failed',
            error: (err as Error).message,
          });
        }
      }

      res.json({ results });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/', authenticate, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';

    const params: unknown[] = [];
    const where: string[] = ['a.deleted_at IS NULL'];

    if (req.user!.role === 'patient') {
      params.push(req.user!.sub);
      where.push(`pu.id = $${params.length}`);
    } else if (req.user!.role === 'doctor') {
      params.push(req.user!.sub);
      where.push(`du.id = $${params.length}`);
    } else if (req.user!.role !== 'admin') {
      throw new AppError(403, 'Role cannot list appointments.');
    }

    if (statusFilter) {
      params.push(statusFilter);
      where.push(`a.appointment_status = $${params.length}`);
    }

    params.push(limit, offset);
    const rows = await query(
      `SELECT a.*,
              du.full_name AS doctor_name, d.qualifications AS doctor_qualifications,
              d.medical_registration_number, s.name AS specialization_name,
              pu.full_name AS patient_name, pu.phone AS patient_phone,
              pat.city AS patient_city, pat.blood_group AS patient_blood_group,
              pat.allergies AS patient_allergies, pat.existing_conditions AS patient_existing_conditions,
              COALESCE(bm.member_name, pu.full_name) AS booked_member_name,
              COALESCE(bm.relation, 'Self') AS booked_member_relation,
              bm.member_age AS booked_member_age,
              bm.member_gender AS booked_member_gender,
              COALESCE(bm.member_phone, pu.phone) AS booked_member_phone,
              COALESCE(bm.village_town, pat.city) AS booked_member_village,
              c.id AS consultation_id, c.consultation_status
       FROM appointments a
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       JOIN patients pat ON pat.id = a.patient_id
       JOIN users pu ON pu.id = pat.user_id
       LEFT JOIN booking_members bm ON bm.appointment_id = a.id
       LEFT JOIN consultations c ON c.appointment_id = a.id
       WHERE ${where.join(' AND ')}
       ORDER BY a.appointment_date DESC, a.start_time DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({ appointments: rows.rows, page, limit });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/:id/reschedule',
  authenticate,
  requireRole('patient', 'doctor'),
  validateBody(rescheduleSchema),
  async (req, res, next) => {
    try {
      const { appointmentDate, startTime, endTime } = req.body as z.infer<typeof rescheduleSchema>;
      const apptId = String(req.params.id);

      const updated = await withTransaction(async (tx) => {
        const existing = await tx.query<{
          id: string;
          doctor_id: string;
          patient_user_id: string;
          doctor_user_id: string;
          appointment_status: string;
          booking_reference: string;
        }>(
          `SELECT a.*, pu.id AS patient_user_id, du.id AS doctor_user_id
           FROM appointments a
           JOIN patients pat ON pat.id = a.patient_id
           JOIN users pu ON pu.id = pat.user_id
           JOIN doctors d ON d.id = a.doctor_id
           JOIN users du ON du.id = d.user_id
           WHERE a.id = $1 AND a.deleted_at IS NULL
           FOR UPDATE OF a`,
          [apptId]
        );
        if (existing.rowCount === 0) throw new AppError(404, 'Appointment not found.');
        const appt = existing.rows[0];

        if (req.user!.sub !== appt.patient_user_id && req.user!.sub !== appt.doctor_user_id) {
          throw new AppError(403, 'Not authorized to reschedule this appointment.');
        }
        if (['completed', 'cancelled', 'expired'].includes(appt.appointment_status)) {
          throw new AppError(400, `Cannot reschedule an appointment that is ${appt.appointment_status}.`);
        }

        const dow = new Date(`${appointmentDate}T00:00:00Z`).getUTCDay();
        const avail = await tx.query(
          `SELECT id FROM availability
           WHERE doctor_id = $1 AND day_of_week = $2 AND is_available = TRUE
             AND start_time <= $3::time AND end_time >= $4::time LIMIT 1`,
          [appt.doctor_id, dow, startTime, endTime]
        );
        if (avail.rowCount === 0) {
          throw new AppError(400, 'Requested slot is not within the doctor availability.');
        }

        const conflict = await tx.query(
          `SELECT id FROM appointments
           WHERE doctor_id = $1 AND appointment_date = $2::date AND start_time = $3::time
             AND id <> $4 AND appointment_status NOT IN ('cancelled', 'expired') AND deleted_at IS NULL`,
          [appt.doctor_id, appointmentDate, startTime, appt.id]
        );
        if (conflict.rowCount > 0) {
          throw new AppError(409, 'Target slot is already booked.');
        }

        const resRow = await tx.query(
          `UPDATE appointments
           SET appointment_date = $1::date, start_time = $2::time, end_time = $3::time
           WHERE id = $4 RETURNING *`,
          [appointmentDate, startTime, endTime, appt.id]
        );

        return {
          row: resRow.rows[0],
          patientUserId: appt.patient_user_id,
          doctorUserId: appt.doctor_user_id,
          bookingReference: appt.booking_reference,
        };
      });

      await createNotification({
        userId: updated.patientUserId,
        title: 'Appointment Rescheduled',
        message: `Booking ${updated.bookingReference} moved to ${appointmentDate} at ${startTime}.`,
        notificationType: 'appointment_rescheduled',
      });
      await createNotification({
        userId: updated.doctorUserId,
        title: 'Appointment Rescheduled',
        message: `Booking ${updated.bookingReference} moved to ${appointmentDate} at ${startTime}.`,
        notificationType: 'appointment_rescheduled',
      });

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'APPOINTMENT_RESCHEDULED',
        entityType: 'appointment',
        entityId: apptId,
        ipAddress: req.ip,
      });

      res.json({ appointment: updated.row });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/cancel',
  authenticate,
  requireRole('patient', 'doctor', 'admin'),
  validateBody(cancelSchema),
  async (req, res, next) => {
    try {
      const { reason } = req.body as z.infer<typeof cancelSchema>;
      const apptId = String(req.params.id);

      const cancelled = await withTransaction(async (tx) => {
        const existing = await tx.query<{
          id: string;
          patient_user_id: string;
          doctor_user_id: string;
          appointment_status: string;
          payment_status: string;
          payment_id: string | null;
          consultation_fee: string;
          booking_reference: string;
        }>(
          `SELECT a.*, pu.id AS patient_user_id, du.id AS doctor_user_id
           FROM appointments a
           JOIN patients pat ON pat.id = a.patient_id
           JOIN users pu ON pu.id = pat.user_id
           JOIN doctors d ON d.id = a.doctor_id
           JOIN users du ON du.id = d.user_id
           WHERE a.id = $1 AND a.deleted_at IS NULL
           FOR UPDATE OF a`,
          [apptId]
        );
        if (existing.rowCount === 0) throw new AppError(404, 'Appointment not found.');
        const appt = existing.rows[0];

        if (
          req.user!.role !== 'admin' &&
          req.user!.sub !== appt.patient_user_id &&
          req.user!.sub !== appt.doctor_user_id
        ) {
          throw new AppError(403, 'Not authorized to cancel this appointment.');
        }

        if (['completed', 'cancelled'].includes(appt.appointment_status)) {
          throw new AppError(400, `Appointment is already ${appt.appointment_status}.`);
        }

        const shouldRefund = appt.payment_status === 'paid' && Number(appt.consultation_fee) > 0;
        const resRow = await tx.query(
          `UPDATE appointments
           SET appointment_status = 'cancelled',
               payment_status = CASE WHEN $1 THEN 'refunded' ELSE payment_status END,
               cancellation_reason = $2
           WHERE id = $3
           RETURNING *`,
          [shouldRefund, reason, appt.id]
        );

        if (shouldRefund && appt.payment_id) {
          await tx.query(
            `UPDATE payments
             SET payment_status = 'refunded', refund_status = 'processed', refund_amount = amount
             WHERE id = $1`,
            [appt.payment_id]
          );
        }

        return {
          row: resRow.rows[0],
          patientUserId: appt.patient_user_id,
          doctorUserId: appt.doctor_user_id,
          bookingReference: appt.booking_reference,
          shouldRefund,
        };
      });

      await createNotification({
        userId: cancelled.patientUserId,
        title: 'Appointment Cancelled',
        message: `Booking ${cancelled.bookingReference} was cancelled.${cancelled.shouldRefund ? ' A refund has been initiated.' : ''}`,
        notificationType: 'appointment_cancelled',
      });
      await createNotification({
        userId: cancelled.doctorUserId,
        title: 'Appointment Cancelled',
        message: `Booking ${cancelled.bookingReference} was cancelled (${reason}).`,
        notificationType: 'appointment_cancelled',
      });

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'APPOINTMENT_CANCELLED',
        entityType: 'appointment',
        entityId: apptId,
        ipAddress: req.ip,
        metadata: { reason },
      });

      res.json({ appointment: cancelled.row });
    } catch (err) {
      next(err);
    }
  }
);

const specialistBookingSchema = z.object({
  specialistId: z.string().min(1),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  preferredTime: z.string().regex(/^\d{2}:\d{2}$/),
  consultationMode: z.enum(['audio', 'video', 'text', 'in_person']).default('audio'),
  chiefComplaint: z.string().max(1000).optional(),
  member: bookingMemberSchema,
});

const specialistChatSchema = z.object({
  text: z.string().trim().min(1).max(1500),
  attachmentRecordId: z.string().uuid().optional(),
});

router.get('/specialist-bookings', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const patRes = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    if (patRes.rowCount === 0) {
      res.json({ bookings: [] });
      return;
    }
    const bookingsRes = await query(
      `SELECT sb.*, ps.qualifications, ps.specialization_slug, ps.hospital_phone, ps.hospital_address, ps.hospital_website,
              COALESCE(bm.member_name, u.full_name) AS booked_member_name,
              COALESCE(bm.relation, 'Self') AS booked_member_relation,
              bm.member_age AS booked_member_age,
              bm.member_gender AS booked_member_gender,
              COALESCE(bm.member_phone, u.phone) AS booked_member_phone,
              COALESCE(bm.village_town, p.city) AS booked_member_village
       FROM specialist_bookings sb
       JOIN public_specialists ps ON ps.id = sb.specialist_id
       JOIN patients p ON p.id = sb.patient_id
       JOIN users u ON u.id = p.user_id
       LEFT JOIN booking_members bm ON bm.specialist_booking_id = sb.id
       WHERE sb.patient_id = $1
       ORDER BY sb.created_at DESC`,
      [patRes.rows[0].id]
    );
    res.json({ bookings: bookingsRes.rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/specialist-bookings',
  authenticate,
  requireRole('patient'),
  validateBody(specialistBookingSchema),
  async (req, res, next) => {
    try {
      const { specialistId, appointmentDate, preferredTime, consultationMode, chiefComplaint, member } =
        req.body as z.infer<typeof specialistBookingSchema>;
      const bookingId = crypto.randomUUID();
      const bookingRef = `LC-REQ-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const result = await withTransaction(async (tx) => {
        const patRes = await tx.query<{ id: string; full_name: string; phone: string | null; city: string | null }>(
          `SELECT p.id, u.full_name, u.phone, p.city FROM patients p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1`,
          [req.user!.sub]
        );
        if (patRes.rowCount === 0) throw new AppError(404, 'Patient profile not found.');
        const pat = patRes.rows[0];

        const specRes = await tx.query<{
          id: string;
          full_name: string;
          hospital_name: string;
          department_name: string;
        }>(
          `SELECT id, full_name, hospital_name, department_name
           FROM public_specialists
           WHERE (id::text = $1 OR directory_key = $1) AND is_active = TRUE
           LIMIT 1`,
          [specialistId]
        );
        if (specRes.rowCount === 0) throw new AppError(404, 'Hospital specialist not found.');
        const spec = specRes.rows[0];

        const conflict = await tx.query(
          `SELECT id FROM specialist_bookings
           WHERE specialist_id = $1 AND appointment_date = $2 AND preferred_time = $3 AND booking_status <> 'cancelled'`,
          [spec.id, appointmentDate, preferredTime]
        );
        if (conflict.rowCount > 0) {
          throw new AppError(409, 'Selected consultation slot is already reserved. Please pick another time.');
        }

        const inserted = await tx.query<{
          id: string;
          booking_reference: string;
          specialist_name: string;
          hospital_name: string;
          booking_status: string;
          [key: string]: unknown;
        }>(
          `INSERT INTO specialist_bookings (
             id, booking_reference, patient_id, specialist_id, hospital_name, specialist_name,
             department_name, appointment_date, preferred_time, consultation_mode, chief_complaint, booking_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'requested')
           RETURNING *`,
          [
            bookingId,
            bookingRef,
            pat.id,
            spec.id,
            spec.hospital_name,
            spec.full_name,
            spec.department_name,
            appointmentDate,
            preferredTime,
            consultationMode,
            chiefComplaint?.trim() || null,
          ]
        );

        const savedMember = await saveBookingMember(tx, {
          specialistBookingId: bookingId,
          fallbackName: pat.full_name,
          fallbackPhone: pat.phone,
          fallbackCity: pat.city,
          member,
        });

        await tx.query(
          `INSERT INTO specialist_booking_messages (
             id, specialist_booking_id, sender_user_id, sender_role, sender_name, text
           )
           VALUES ($1, $2, $3, 'system', $4, $5)`,
          [
            crypto.randomUUID(),
            bookingId,
            req.user!.sub,
            `${spec.full_name} Care Desk`,
            `Appointment slot ${preferredTime} on ${appointmentDate} reserved for ${savedMember.memberName} (${savedMember.relation}). Share symptoms or compressed reports/X-rays here anytime.`,
          ]
        );

        return {
          ...inserted.rows[0],
          booked_member_name: savedMember.memberName,
          booked_member_relation: savedMember.relation,
        };
      });

      await createNotification({
        userId: req.user!.sub,
        title: 'Specialist Appointment Requested',
        message: `Slot ${preferredTime} on ${appointmentDate} for ${result.booked_member_name} with ${result.specialist_name} (${result.hospital_name}) saved under ${bookingRef}.`,
        notificationType: 'appointment_confirmed',
      });

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'SPECIALIST_BOOKING_CREATED',
        entityType: 'specialist_booking',
        entityId: bookingId,
        ipAddress: req.ip,
        metadata: { bookingRef, appointmentDate, preferredTime, consultationMode },
      });

      res.status(201).json({ booking: result });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/specialist-bookings/:id/messages', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const bookingId = String(req.params.id);
    const patRes = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    if (patRes.rowCount === 0) throw new AppError(404, 'Patient profile not found.');

    const sbRes = await query<{ id: string; patient_id: string }>(
      `SELECT id, patient_id FROM specialist_bookings WHERE id = $1 AND patient_id = $2`,
      [bookingId, patRes.rows[0].id]
    );
    if (sbRes.rowCount === 0) throw new AppError(404, 'Specialist booking not found.');

    const msgsRes = await query<{
      id: string;
      sender_role: string;
      sender_name: string;
      text: string;
      attachment_record_id: string | null;
      attachment_meta: string | null;
      created_at: string;
      secure_file_path: string | null;
      record_title: string | null;
      file_type: string | null;
      file_size: number | null;
    }>(
      `SELECT m.*, mr.secure_file_path, mr.title AS record_title, mr.file_type, mr.file_size
       FROM specialist_booking_messages m
       LEFT JOIN medical_records mr ON mr.id = m.attachment_record_id AND mr.deleted_at IS NULL
       WHERE m.specialist_booking_id = $1
       ORDER BY m.created_at ASC`,
      [bookingId]
    );

    const messages = msgsRes.rows.map((r) => ({
      id: r.id,
      senderRole: r.sender_role,
      senderName: r.sender_name,
      text: r.text,
      sentAt: r.created_at,
      attachment:
        r.attachment_record_id && r.secure_file_path
          ? {
              recordId: r.attachment_record_id,
              title: r.record_title || 'Medical Report',
              fileType: r.file_type || 'application/octet-stream',
              fileSize: Number(r.file_size || 0),
              signedUrl: `/api/v1/files/signed/${signFileAccessToken({
                storagePath: r.secure_file_path,
                userId: req.user!.sub,
                downloadName: (r.record_title || 'report').replace(/[^a-zA-Z0-9_-]/g, '_'),
                mimeType: r.file_type || 'application/octet-stream',
              })}`,
            }
          : undefined,
    }));

    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/specialist-bookings/:id/messages',
  authenticate,
  requireRole('patient'),
  validateBody(specialistChatSchema),
  async (req, res, next) => {
    try {
      const bookingId = String(req.params.id);
      const { text, attachmentRecordId } = req.body as z.infer<typeof specialistChatSchema>;
      const patRes = await query<{ id: string; full_name: string }>(
        `SELECT p.id, u.full_name FROM patients p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1`,
        [req.user!.sub]
      );
      if (patRes.rowCount === 0) throw new AppError(404, 'Patient profile not found.');

      const sbRes = await query<{ id: string }>(
        `SELECT id FROM specialist_bookings WHERE id = $1 AND patient_id = $2`,
        [bookingId, patRes.rows[0].id]
      );
      if (sbRes.rowCount === 0) throw new AppError(404, 'Specialist booking not found.');

      if (attachmentRecordId) {
        const recCheck = await query(
          `SELECT id FROM medical_records WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL`,
          [attachmentRecordId, patRes.rows[0].id]
        );
        if (recCheck.rowCount === 0) throw new AppError(404, 'Attached medical report not found.');
      }

      const msgId = crypto.randomUUID();
      await query(
        `INSERT INTO specialist_booking_messages (
           id, specialist_booking_id, sender_user_id, sender_role, sender_name, text, attachment_record_id
         )
         VALUES ($1, $2, $3, 'patient', $4, $5, $6)`,
        [msgId, bookingId, req.user!.sub, patRes.rows[0].full_name, text, attachmentRecordId || null]
      );

      res.status(201).json({
        message: {
          id: msgId,
          senderRole: 'patient',
          senderName: patRes.rows[0].full_name,
          text,
          sentAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/specialist-bookings/:id/cancel', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const bookingId = String(req.params.id);
    const patRes = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    if (patRes.rowCount === 0) throw new AppError(404, 'Patient profile not found.');

    const updated = await query(
      `UPDATE specialist_bookings
       SET booking_status = 'cancelled', updated_at = NOW()
       WHERE id = $1 AND patient_id = $2 AND booking_status <> 'cancelled'
       RETURNING *`,
      [bookingId, patRes.rows[0].id]
    );
    if (updated.rowCount === 0) throw new AppError(404, 'Booking request not found or already cancelled.');

    await logAudit({
      actorUserId: req.user!.sub,
      action: 'SPECIALIST_BOOKING_CANCELLED',
      entityType: 'specialist_booking',
      entityId: bookingId,
      ipAddress: req.ip,
    });

    res.json({ booking: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
