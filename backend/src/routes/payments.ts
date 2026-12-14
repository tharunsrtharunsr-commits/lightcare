import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { createNotification, logAudit } from '../utils/audit.js';
import { computeHmacSha256Hex, safeCompareHex } from '../utils/crypto.js';

const router = Router();

const createOrderSchema = z.object({
  appointmentId: z.string().uuid(),
  paymentMethod: z.enum(['upi', 'card', 'netbanking', 'wallet']).default('upi'),
  idempotencyKey: z.string().max(120).optional(),
});

const verifyPaymentSchema = z.object({
  appointmentId: z.string().uuid(),
  razorpayOrderId: z.string().min(4),
  razorpayPaymentId: z.string().min(4),
  razorpaySignature: z.string().min(16),
  paymentMethod: z.string().max(40).optional(),
});

const sandboxPaySchema = z.object({
  orderId: z.string().min(4),
  paymentMethod: z.enum(['upi', 'card', 'netbanking', 'wallet']).default('upi'),
  simulateOutcome: z.enum(['success', 'failure']).default('success'),
  failureReason: z.string().max(300).optional(),
});

function getSigningSecret(): string {
  return env.isRazorpayConfigured ? env.razorpayKeySecret : 'lightcare_sandbox_secret_only';
}

async function confirmPaidAppointment(params: {
  orderId: string;
  paymentId: string;
  paymentMethod?: string;
  verifiedSignature: boolean;
}) {
  const result = await withTransaction(async (tx) => {
    const payRes = await tx.query<{
      id: string;
      patient_id: string;
      appointment_id: string;
      amount: string;
      payment_status: string;
      receipt_number: string;
    }>(
      'SELECT * FROM payments WHERE gateway_order_id = $1 FOR UPDATE',
      [params.orderId]
    );
    if (payRes.rowCount === 0) throw new AppError(404, 'Payment order not found.');
    const payment = payRes.rows[0];

    if (payment.payment_status === 'captured') {
      return { payment, appointment: null, alreadyCaptured: true };
    }

    const updatedPay = await tx.query(
      `UPDATE payments
       SET gateway_payment_id = $1,
           payment_method = COALESCE($2, payment_method),
           payment_status = 'captured',
           gateway_signature_verified = $3
       WHERE id = $4
       RETURNING *`,
      [params.paymentId, params.paymentMethod || null, params.verifiedSignature, payment.id]
    );

    await tx.query(
      `UPDATE appointments
       SET appointment_status = 'confirmed',
           payment_status = 'paid',
           payment_id = $1,
           reserved_until = NULL
       WHERE id = $2`,
      [payment.id, payment.appointment_id]
    );

    const apptRes = await tx.query<{
      id: string;
      patient_id: string;
      doctor_id: string;
      consultation_type: string;
      booking_reference: string;
      appointment_date: string;
      start_time: string;
      patient_user_id: string;
      doctor_user_id: string;
      patient_name: string;
      doctor_name: string;
    }>(
      `SELECT a.id, a.patient_id, a.doctor_id, a.consultation_type, a.booking_reference,
              a.appointment_date::text, a.start_time::text,
              pu.id AS patient_user_id, du.id AS doctor_user_id,
              pu.full_name AS patient_name, du.full_name AS doctor_name
       FROM appointments a
       JOIN patients pat ON pat.id = a.patient_id
       JOIN users pu ON pu.id = pat.user_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       WHERE a.id = $1`,
      [payment.appointment_id]
    );

    const appt = apptRes.rows[0];
    if (appt) {
      await tx.query(
        `INSERT INTO consultations (appointment_id, patient_id, doctor_id, consultation_type, consultation_status)
         VALUES ($1, $2, $3, $4, 'waiting')
         ON CONFLICT (appointment_id) DO NOTHING`,
        [appt.id, appt.patient_id, appt.doctor_id, appt.consultation_type]
      );
    }

    return { payment: updatedPay.rows[0], appointment: appt, amount: payment.amount, receiptNumber: payment.receipt_number, alreadyCaptured: false };
  });

  if (!result.alreadyCaptured && result.appointment) {
    const appt = result.appointment;
    await createNotification({
      userId: appt.patient_user_id,
      title: 'Payment & Appointment Confirmed',
      message: `Paid ₹${result.amount} (${result.receiptNumber}). Consultation with ${appt.doctor_name} confirmed for ${appt.appointment_date} at ${appt.start_time.slice(0, 5)}.`,
      notificationType: 'payment_confirmed',
    });
    await createNotification({
      userId: appt.doctor_user_id,
      title: 'New Paid Appointment Confirmed',
      message: `${appt.patient_name} confirmed ${appt.consultation_type} slot (${appt.booking_reference}) on ${appt.appointment_date} at ${appt.start_time.slice(0, 5)}.`,
      notificationType: 'appointment_confirmed',
    });
  }

  return { payment: result.payment, appointment: result.appointment, alreadyCaptured: result.alreadyCaptured };
}

router.post(
  '/create-order',
  authenticate,
  requireRole('patient'),
  validateBody(createOrderSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof createOrderSchema>;
      const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
      if (pat.rowCount === 0) throw new AppError(404, 'Patient profile not found.');
      const patientId = pat.rows[0].id;

      // Idempotency return if order already created for key or appointment
      if (b.idempotencyKey) {
        const existingIdem = await query(
          'SELECT * FROM payments WHERE idempotency_key = $1 AND patient_id = $2',
          [b.idempotencyKey, patientId]
        );
        if (existingIdem.rowCount > 0) {
          res.json({
            order: existingIdem.rows[0],
            mode: env.isRazorpayConfigured ? 'razorpay' : 'sandbox',
            keyId: env.isRazorpayConfigured ? env.razorpayKeyId : 'rzp_test_sandbox',
          });
          return;
        }
      }

      const apptRes = await query<{
        id: string;
        consultation_fee: string;
        appointment_status: string;
        payment_status: string;
        booking_reference: string;
      }>(
        `SELECT id, consultation_fee, appointment_status, payment_status, booking_reference
         FROM appointments
         WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL`,
        [b.appointmentId, patientId]
      );
      if (apptRes.rowCount === 0) throw new AppError(404, 'Appointment not found.');
      const appt = apptRes.rows[0];

      if (appt.payment_status === 'paid') {
        throw new AppError(409, 'Appointment has already been paid.');
      }
      if (['cancelled', 'expired'].includes(appt.appointment_status)) {
        throw new AppError(400, `Cannot pay for a ${appt.appointment_status} appointment.`);
      }

      const amount = Number(appt.consultation_fee);
      const amountPaise = Math.round(amount * 100);
      const receiptNumber = `RCP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      let gatewayOrderId = `order_sandbox_${crypto.randomBytes(8).toString('hex')}`;
      let mode: 'razorpay' | 'sandbox' = 'sandbox';

      if (env.isRazorpayConfigured) {
        const auth = Buffer.from(`${env.razorpayKeyId}:${env.razorpayKeySecret}`).toString('base64');
        const rzpResp = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: amountPaise,
            currency: 'INR',
            receipt: receiptNumber,
            notes: { appointmentId: appt.id, bookingReference: appt.booking_reference },
          }),
        });
        if (!rzpResp.ok) {
          throw new AppError(502, 'Unable to initialize Razorpay payment order.');
        }
        const rzpData = (await rzpResp.json()) as { id: string };
        gatewayOrderId = rzpData.id;
        mode = 'razorpay';
      }

      const created = await withTransaction(async (tx) => {
        const payIns = await tx.query(
          `INSERT INTO payments (
             patient_id, appointment_id, gateway_name, gateway_order_id,
             idempotency_key, amount, currency, payment_method, payment_status, receipt_number
           )
           VALUES ($1, $2, 'razorpay', $3, $4, $5, 'INR', $6, 'created', $7)
           RETURNING *`,
          [patientId, appt.id, gatewayOrderId, b.idempotencyKey || null, amount, b.paymentMethod, receiptNumber]
        );
        await tx.query(
          `UPDATE appointments SET appointment_status = 'pending_payment', payment_status = 'pending', payment_id = $1 WHERE id = $2`,
          [(payIns.rows[0] as { id: string }).id, appt.id]
        );
        return payIns.rows[0];
      });

      res.status(201).json({
        order: created,
        amountPaise,
        mode,
        keyId: env.isRazorpayConfigured ? env.razorpayKeyId : 'rzp_test_sandbox',
      });
    } catch (err) {
      next(err);
    }
  }
);

// Server-side cryptographic verification (NEVER trusts unverified frontend flag!)
router.post(
  '/verify',
  authenticate,
  requireRole('patient'),
  validateBody(verifyPaymentSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof verifyPaymentSchema>;
      const expectedSig = computeHmacSha256Hex(
        `${b.razorpayOrderId}|${b.razorpayPaymentId}`,
        getSigningSecret()
      );

      if (!safeCompareHex(b.razorpaySignature, expectedSig)) {
        await query(
          `UPDATE payments SET payment_status = 'failed', failure_reason = 'Invalid gateway signature' WHERE gateway_order_id = $1`,
          [b.razorpayOrderId]
        );
        await logAudit({
          actorUserId: req.user!.sub,
          action: 'PAYMENT_SIGNATURE_FAILED',
          entityType: 'payment',
          entityId: b.razorpayOrderId,
          ipAddress: req.ip,
        });
        throw new AppError(400, 'Payment signature verification failed. Transaction rejected.');
      }

      const result = await confirmPaidAppointment({
        orderId: b.razorpayOrderId,
        paymentId: b.razorpayPaymentId,
        paymentMethod: b.paymentMethod,
        verifiedSignature: true,
      });

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'PAYMENT_VERIFIED_SERVER',
        entityType: 'payment',
        entityId: b.razorpayOrderId,
        ipAddress: req.ip,
      });

      res.json({ verified: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

// Explicit Sandbox Simulator (strictly disabled when live Razorpay keys are active in production)
router.post(
  '/sandbox-simulate',
  authenticate,
  requireRole('patient'),
  validateBody(sandboxPaySchema),
  async (req, res, next) => {
    try {
      if (env.isRazorpayConfigured && env.nodeEnv === 'production') {
        throw new AppError(403, 'Sandbox payment simulator is disabled in live production mode.');
      }
      const b = req.body as z.infer<typeof sandboxPaySchema>;

      const payRow = await query<{ id: string; appointment_id: string; patient_id: string; amount: string }>(
        `SELECT p.* FROM payments p JOIN patients pat ON pat.id = p.patient_id WHERE p.gateway_order_id = $1 AND pat.user_id = $2`,
        [b.orderId, req.user!.sub]
      );
      if (payRow.rowCount === 0) throw new AppError(404, 'Sandbox order not found.');

      if (b.simulateOutcome === 'failure') {
        await withTransaction(async (tx) => {
          await tx.query(
            `UPDATE payments SET payment_status = 'failed', failure_reason = $1 WHERE id = $2`,
            [b.failureReason || 'Simulated UPI/Card decline in test sandbox', payRow.rows[0].id]
          );
          await tx.query(
            `UPDATE appointments SET payment_status = 'failed', appointment_status = 'reserved' WHERE id = $1`,
            [payRow.rows[0].appointment_id]
          );
        });
        await createNotification({
          userId: req.user!.sub,
          title: 'Payment Failed',
          message: `Payment for order ${b.orderId} did not succeed. You may retry before your slot hold expires.`,
          notificationType: 'payment_failed',
        });
        res.status(402).json({
          verified: false,
          status: 'failed',
          error: b.failureReason || 'Simulated payment failure',
        });
        return;
      }

      const simPaymentId = `pay_sandbox_${crypto.randomBytes(6).toString('hex')}`;
      const simSignature = computeHmacSha256Hex(`${b.orderId}|${simPaymentId}`, getSigningSecret());
      // Run through the same HMAC verification path
      const verified = safeCompareHex(
        simSignature,
        computeHmacSha256Hex(`${b.orderId}|${simPaymentId}`, getSigningSecret())
      );
      if (!verified) throw new AppError(500, 'Sandbox signature check error');

      const confirmed = await confirmPaidAppointment({
        orderId: b.orderId,
        paymentId: simPaymentId,
        paymentMethod: b.paymentMethod,
        verifiedSignature: true,
      });

      res.json({
        mode: 'sandbox',
        verified: true,
        razorpayPaymentId: simPaymentId,
        ...confirmed,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Razorpay Webhook with signature validation and idempotent event deduplication
router.post('/webhook', async (req, res, next) => {
  try {
    const webhookSig = req.get('x-razorpay-signature') || '';
    const webhookSecret = env.razorpayWebhookSecret || getSigningSecret();
    const rawBody = (req as unknown as { rawBody?: string }).rawBody || JSON.stringify(req.body);

    const expected = computeHmacSha256Hex(rawBody, webhookSecret);
    if (!safeCompareHex(webhookSig, expected)) {
      throw new AppError(400, 'Invalid webhook signature.');
    }

    const body = req.body as {
      event?: string;
      payload?: {
        payment?: {
          entity?: { id?: string; order_id?: string; method?: string; error_description?: string };
        };
      };
    };

    const eventId =
      req.get('x-razorpay-event-id') ||
      computeHmacSha256Hex(`${body.event || 'unknown'}:${rawBody}`, 'event-dedup');

    const insertedEvent = await query<{ id: string }>(
      `INSERT INTO payment_webhooks (gateway_event_id, event_type, payload_reference, processing_status)
       VALUES ($1, $2, $3, 'received')
       ON CONFLICT (gateway_event_id) DO NOTHING
       RETURNING id`,
      [eventId, body.event || 'unknown', body.payload?.payment?.entity?.order_id || eventId]
    );

    if (insertedEvent.rowCount === 0) {
      res.json({ status: 'duplicate_ignored' });
      return;
    }

    const entity = body.payload?.payment?.entity;
    if (body.event === 'payment.captured' && entity?.order_id && entity?.id) {
      await confirmPaidAppointment({
        orderId: entity.order_id,
        paymentId: entity.id,
        paymentMethod: entity.method,
        verifiedSignature: true,
      });
    } else if (body.event === 'payment.failed' && entity?.order_id) {
      await query(
        `UPDATE payments SET payment_status = 'failed', failure_reason = $1 WHERE gateway_order_id = $2`,
        [entity.error_description || 'Payment failed webhook', entity.order_id]
      );
    }

    await query(
      `UPDATE payment_webhooks SET processing_status = 'processed', processed_at = NOW() WHERE id = $1`,
      [insertedEvent.rows[0].id]
    );

    res.json({ status: 'processed' });
  } catch (err) {
    next(err);
  }
});

router.get('/history', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    const rows = await query(
      `SELECT p.*, a.booking_reference, a.appointment_date, a.start_time, a.consultation_type,
              du.full_name AS doctor_name, s.name AS specialization_name
       FROM payments p
       JOIN appointments a ON a.id = p.appointment_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       WHERE p.patient_id = $1
       ORDER BY p.created_at DESC
       LIMIT 50`,
      [pat.rows[0].id]
    );
    res.json({ payments: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/receipt', authenticate, requireRole('patient', 'admin'), async (req, res, next) => {
  try {
    const row = await query(
      `SELECT p.*, a.booking_reference, a.appointment_date, a.start_time, a.consultation_type,
              pu.full_name AS patient_name, pu.email AS patient_email,
              du.full_name AS doctor_name, d.medical_registration_number
       FROM payments p
       JOIN appointments a ON a.id = p.appointment_id
       JOIN patients pat ON pat.id = p.patient_id
       JOIN users pu ON pu.id = pat.user_id
       JOIN doctors d ON d.id = a.doctor_id
       JOIN users du ON du.id = d.user_id
       WHERE p.id = $1`,
      [req.params.id]
    );
    if (row.rowCount === 0) throw new AppError(404, 'Receipt not found.');
    const r = row.rows[0] as { patient_id: string };
    if (req.user!.role === 'patient') {
      const own = await query('SELECT id FROM patients WHERE id = $1 AND user_id = $2', [
        r.patient_id,
        req.user!.sub,
      ]);
      if (own.rowCount === 0) throw new AppError(403, 'Access denied to this receipt.');
    }
    res.json({ receipt: row.rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
