import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { logAudit } from '../utils/audit.js';

const router = Router();

const updatePatientSchema = z.object({
  fullName: z.string().trim().min(2).max(160).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  gender: z.string().max(32).nullable().optional(),
  bloodGroup: z.string().max(10).nullable().optional(),
  address: z.string().max(300).nullable().optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  pincode: z.string().max(12).nullable().optional(),
  existingConditions: z.string().max(1000).nullable().optional(),
  allergies: z.string().max(1000).nullable().optional(),
  medicalHistory: z.string().max(3000).nullable().optional(),
  emergencyContactName: z.string().max(160).nullable().optional(),
  emergencyContactPhone: z.string().max(24).nullable().optional(),
});

const labRequestSchema = z.object({
  testName: z.string().trim().min(2).max(160),
  testCategory: z.string().trim().min(2).max(80).default('Pathology'),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  collectionMode: z.enum(['clinic_visit', 'home_sample']).default('clinic_visit'),
  hospitalId: z.string().uuid().nullable().optional(),
  notes: z.string().max(500).optional(),
});

const pharmacyRequestSchema = z.object({
  prescriptionId: z.string().uuid().nullable().optional(),
  pharmacyName: z.string().trim().min(2).max(200),
  city: z.string().max(100).default('Mangaluru'),
  items: z.array(z.object({ name: z.string().min(1), quantity: z.string().min(1) })).min(1),
  fulfillmentMode: z.enum(['pickup', 'local_delivery']).default('pickup'),
  notes: z.string().max(500).optional(),
});

router.get('/me', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const resRow = await query(
      `SELECT p.*, u.full_name, u.email, u.phone
       FROM patients p
       JOIN users u ON u.id = p.user_id
       WHERE p.user_id = $1`,
      [req.user!.sub]
    );
    if (resRow.rowCount === 0) throw new AppError(404, 'Patient profile not found.');
    res.json({ patient: resRow.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/me',
  authenticate,
  requireRole('patient'),
  validateBody(updatePatientSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof updatePatientSchema>;
      if (b.fullName) {
        await query('UPDATE users SET full_name = $1 WHERE id = $2', [b.fullName, req.user!.sub]);
      }
      const updated = await query(
        `UPDATE patients
         SET date_of_birth = COALESCE($1::date, date_of_birth),
             gender = COALESCE($2, gender),
             blood_group = COALESCE($3, blood_group),
             address = COALESCE($4, address),
             city = COALESCE($5, city),
             state = COALESCE($6, state),
             pincode = COALESCE($7, pincode),
             existing_conditions = COALESCE($8, existing_conditions),
             allergies = COALESCE($9, allergies),
             medical_history = COALESCE($10, medical_history),
             emergency_contact_name = COALESCE($11, emergency_contact_name),
             emergency_contact_phone = COALESCE($12, emergency_contact_phone)
         WHERE user_id = $13
         RETURNING *`,
        [
          b.dateOfBirth ?? null,
          b.gender ?? null,
          b.bloodGroup ?? null,
          b.address ?? null,
          b.city ?? null,
          b.state ?? null,
          b.pincode ?? null,
          b.existingConditions ?? null,
          b.allergies ?? null,
          b.medicalHistory ?? null,
          b.emergencyContactName ?? null,
          b.emergencyContactPhone ?? null,
          req.user!.sub,
        ]
      );
      await logAudit({
        actorUserId: req.user!.sub,
        action: 'PATIENT_PROFILE_UPDATED',
        entityType: 'patient',
        entityId: (updated.rows[0] as { id: string }).id,
        ipAddress: req.ip,
      });
      res.json({ patient: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

// Doctor-authorized access to patient medical summary (only when care relationship exists)
router.get('/:patientId/medical-summary', authenticate, async (req, res, next) => {
  try {
    const patientId = String(req.params.patientId);
    if (req.user!.role === 'patient') {
      const own = await query('SELECT id FROM patients WHERE id = $1 AND user_id = $2', [
        patientId,
        req.user!.sub,
      ]);
      if (own.rowCount === 0) throw new AppError(403, 'Access denied to another patient profile.');
    } else if (req.user!.role === 'doctor') {
      const care = await query(
        `SELECT a.id
         FROM appointments a
         JOIN doctors d ON d.id = a.doctor_id
         WHERE a.patient_id = $1 AND d.user_id = $2
           AND a.appointment_status IN ('confirmed', 'in_progress', 'completed')
         LIMIT 1`,
        [patientId, req.user!.sub]
      );
      if (care.rowCount === 0) {
        throw new AppError(403, 'Authorization denied: no active or past care relationship with this patient.');
      }
    } else {
      throw new AppError(403, 'Admins and hospitals cannot directly inspect patient medical histories.');
    }

    const summary = await query(
      `SELECT p.id, u.full_name, p.date_of_birth, p.gender, p.blood_group, p.city,
              p.existing_conditions, p.allergies, p.medical_history,
              p.emergency_contact_name, p.emergency_contact_phone
       FROM patients p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = $1`,
      [patientId]
    );
    if (summary.rowCount === 0) throw new AppError(404, 'Patient not found.');

    await logAudit({
      actorUserId: req.user!.sub,
      action: 'PATIENT_MEDICAL_SUMMARY_ACCESSED',
      entityType: 'patient',
      entityId: patientId,
      ipAddress: req.ip,
    });

    res.json({ summary: summary.rows[0] });
  } catch (err) {
    next(err);
  }
});

// Lab Test Booking Requests
router.get('/me/lab-tests', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    const rows = await query(
      `SELECT lt.*, h.name AS hospital_name
       FROM lab_test_requests lt
       LEFT JOIN hospitals h ON h.id = lt.hospital_id
       WHERE lt.patient_id = $1
       ORDER BY lt.created_at DESC`,
      [pat.rows[0].id]
    );
    res.json({ labTests: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/me/lab-tests',
  authenticate,
  requireRole('patient'),
  validateBody(labRequestSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof labRequestSchema>;
      const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
      const fees: Record<string, number> = {
        'Complete Blood Count (CBC)': 300,
        'Fasting Blood Sugar & HbA1c': 450,
        'Lipid Profile': 600,
        'Thyroid Profile (T3, T4, TSH)': 550,
        'Dengue & Malaria Screening': 750,
      };
      const estimatedFee = fees[b.testName] ?? 400;

      const created = await query(
        `INSERT INTO lab_test_requests (patient_id, hospital_id, test_name, test_category, preferred_date, collection_mode, notes, estimated_fee)
         VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8)
         RETURNING *`,
        [
          pat.rows[0].id,
          b.hospitalId || null,
          b.testName,
          b.testCategory,
          b.preferredDate,
          b.collectionMode,
          b.notes || null,
          estimatedFee,
        ]
      );
      res.status(201).json({ labTest: created.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

// Pharmacy Support Requests
router.get('/me/pharmacy-requests', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    const rows = await query(
      `SELECT pr.*, px.diagnosis
       FROM pharmacy_requests pr
       LEFT JOIN prescriptions px ON px.id = pr.prescription_id
       WHERE pr.patient_id = $1
       ORDER BY pr.created_at DESC`,
      [pat.rows[0].id]
    );
    res.json({ pharmacyRequests: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/me/pharmacy-requests',
  authenticate,
  requireRole('patient'),
  validateBody(pharmacyRequestSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof pharmacyRequestSchema>;
      const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
      const created = await query(
        `INSERT INTO pharmacy_requests (patient_id, prescription_id, pharmacy_name, city, items, fulfillment_mode, notes)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
         RETURNING *`,
        [
          pat.rows[0].id,
          b.prescriptionId || null,
          b.pharmacyName,
          b.city,
          JSON.stringify(b.items),
          b.fulfillmentMode,
          b.notes || null,
        ]
      );
      res.status(201).json({ pharmacyRequest: created.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
