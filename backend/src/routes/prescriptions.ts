import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { createNotification, logAudit } from '../utils/audit.js';
import { signFileAccessToken } from '../utils/crypto.js';
import { generatePrescriptionPdfBuffer } from '../utils/pdf.js';
import { savePrivateFile } from '../utils/storage.js';

const router = Router();

const medicationSchema = z.object({
  name: z.string().trim().min(1).max(200),
  dosage: z.string().trim().min(1).max(120),
  frequency: z.string().trim().min(1).max(160),
  duration: z.string().trim().min(1).max(100),
});

const createPrescriptionSchema = z.object({
  consultationId: z.string().uuid(),
  diagnosis: z.string().trim().min(2).max(1000),
  medications: z.array(medicationSchema).min(1).max(25),
  instructions: z.string().max(2000).optional(),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const updatePrescriptionSchema = z.object({
  diagnosis: z.string().trim().min(2).max(1000),
  medications: z.array(medicationSchema).min(1).max(25),
  instructions: z.string().max(2000).optional(),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

async function persistPrescriptionPdf(prescriptionId: string) {
  const rowRes = await query<{
    id: string;
    version: number;
    created_at: string;
    diagnosis: string;
    medication_details: Array<{ name: string; dosage: string; frequency: string; duration: string }>;
    instructions: string | null;
    follow_up_date: string | null;
    doctor_digital_signature: string;
    patient_id: string;
    patient_name: string;
    doctor_name: string;
    medical_registration_number: string;
    qualifications: string;
    specialization_name: string;
  }>(
    `SELECT px.*, pu.full_name AS patient_name, du.full_name AS doctor_name,
            d.medical_registration_number, d.qualifications, s.name AS specialization_name
     FROM prescriptions px
     JOIN patients pat ON pat.id = px.patient_id
     JOIN users pu ON pu.id = pat.user_id
     JOIN doctors d ON d.id = px.doctor_id
     JOIN users du ON du.id = d.user_id
     JOIN specializations s ON s.id = d.specialization_id
     WHERE px.id = $1`,
    [prescriptionId]
  );

  const row = rowRes.rows[0];
  const pdfBuf = await generatePrescriptionPdfBuffer({
    prescriptionId: row.id,
    version: row.version,
    issuedAt: row.created_at,
    patientName: row.patient_name,
    patientId: row.patient_id,
    doctorName: row.doctor_name,
    doctorRegNo: row.medical_registration_number,
    doctorQualifications: row.qualifications,
    specialization: row.specialization_name,
    diagnosis: row.diagnosis,
    medications: row.medication_details,
    instructions: row.instructions,
    followUpDate: row.follow_up_date ? String(row.follow_up_date).slice(0, 10) : null,
    digitalSignature: row.doctor_digital_signature,
  });

  const relPath = savePrivateFile('prescriptions', pdfBuf, 'application/pdf');
  await query('UPDATE prescriptions SET prescription_pdf_path = $1 WHERE id = $2', [relPath, row.id]);
  return relPath;
}

router.post(
  '/',
  authenticate,
  requireRole('doctor'),
  validateBody(createPrescriptionSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof createPrescriptionSchema>;

      const consultRes = await query<{
        id: string;
        patient_id: string;
        doctor_id: string;
        patient_user_id: string;
        doctor_user_id: string;
        doctor_name: string;
        medical_registration_number: string;
        verification_status: string;
      }>(
        `SELECT c.id, c.patient_id, c.doctor_id, pu.id AS patient_user_id, du.id AS doctor_user_id,
                du.full_name AS doctor_name, d.medical_registration_number, d.verification_status
         FROM consultations c
         JOIN patients pat ON pat.id = c.patient_id
         JOIN users pu ON pu.id = pat.user_id
         JOIN doctors d ON d.id = c.doctor_id
         JOIN users du ON du.id = d.user_id
         WHERE c.id = $1`,
        [b.consultationId]
      );
      if (consultRes.rowCount === 0) throw new AppError(404, 'Consultation not found.');
      const c = consultRes.rows[0];
      if (c.doctor_user_id !== req.user!.sub) {
        throw new AppError(403, 'Only the consulting doctor may issue prescriptions for this consultation.');
      }
      if (c.verification_status !== 'approved') {
        throw new AppError(403, 'Unverified doctors cannot issue digital prescriptions.');
      }

      const signature = `${c.doctor_name} (${c.medical_registration_number})`;
      const created = await withTransaction(async (tx) => {
        // Determine next version if a prescription already exists for this consultation
        const prev = await tx.query<{ id: string; version: number }>(
          'SELECT id, version FROM prescriptions WHERE consultation_id = $1 AND is_latest = TRUE ORDER BY version DESC LIMIT 1',
          [c.id]
        );
        const nextVersion = prev.rowCount > 0 ? prev.rows[0].version + 1 : 1;
        const parentId = prev.rowCount > 0 ? prev.rows[0].id : null;

        if (prev.rowCount > 0) {
          await tx.query('UPDATE prescriptions SET is_latest = FALSE WHERE consultation_id = $1', [c.id]);
        }

        const ins = await tx.query<{ id: string }>(
          `INSERT INTO prescriptions (
             consultation_id, patient_id, doctor_id, diagnosis, medication_details,
             instructions, follow_up_date, doctor_digital_signature, version, parent_prescription_id, is_latest
           )
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::date, $8, $9, $10, TRUE)
           RETURNING *`,
          [
            c.id,
            c.patient_id,
            c.doctor_id,
            b.diagnosis,
            JSON.stringify(b.medications),
            b.instructions || null,
            b.followUpDate || null,
            signature,
            nextVersion,
            parentId,
          ]
        );
        return ins.rows[0];
      });

      const pdfPath = await persistPrescriptionPdf(created.id);

      await createNotification({
        userId: c.patient_user_id,
        title: 'New Digital Prescription Ready',
        message: `${c.doctor_name} issued your digital prescription (${b.diagnosis}). Download PDF securely from Prescriptions.`,
        notificationType: 'prescription_issued',
      });

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'PRESCRIPTION_ISSUED',
        entityType: 'prescription',
        entityId: created.id,
        ipAddress: req.ip,
        metadata: { consultationId: c.id },
      });

      res.status(201).json({
        prescription: { ...created, prescription_pdf_path: pdfPath },
      });
    } catch (err) {
      next(err);
    }
  }
);

// Create a new versioned revision instead of mutating historical prescription records
router.put(
  '/:id',
  authenticate,
  requireRole('doctor'),
  validateBody(updatePrescriptionSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof updatePrescriptionSchema>;
      const existing = await query<{
        id: string;
        consultation_id: string;
        patient_id: string;
        doctor_id: string;
        doctor_user_id: string;
        patient_user_id: string;
        doctor_name: string;
        medical_registration_number: string;
        version: number;
      }>(
        `SELECT px.*, du.id AS doctor_user_id, pu.id AS patient_user_id,
                du.full_name AS doctor_name, d.medical_registration_number
         FROM prescriptions px
         JOIN doctors d ON d.id = px.doctor_id
         JOIN users du ON du.id = d.user_id
         JOIN patients pat ON pat.id = px.patient_id
         JOIN users pu ON pu.id = pat.user_id
         WHERE px.id = $1`,
        [req.params.id]
      );
      if (existing.rowCount === 0) throw new AppError(404, 'Prescription not found.');
      const prev = existing.rows[0];
      if (prev.doctor_user_id !== req.user!.sub) {
        throw new AppError(403, 'Only the issuing doctor may amend this prescription.');
      }

      const revised = await withTransaction(async (tx) => {
        const maxVer = await tx.query<{ max_ver: number }>(
          'SELECT MAX(version)::int AS max_ver FROM prescriptions WHERE consultation_id = $1',
          [prev.consultation_id]
        );
        const nextVersion = (maxVer.rows[0]?.max_ver || prev.version) + 1;
        await tx.query('UPDATE prescriptions SET is_latest = FALSE WHERE consultation_id = $1', [
          prev.consultation_id,
        ]);

        const ins = await tx.query<{ id: string }>(
          `INSERT INTO prescriptions (
             consultation_id, patient_id, doctor_id, diagnosis, medication_details,
             instructions, follow_up_date, doctor_digital_signature, version, parent_prescription_id, is_latest
           )
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::date, $8, $9, $10, TRUE)
           RETURNING *`,
          [
            prev.consultation_id,
            prev.patient_id,
            prev.doctor_id,
            b.diagnosis,
            JSON.stringify(b.medications),
            b.instructions || null,
            b.followUpDate || null,
            `${prev.doctor_name} (${prev.medical_registration_number})`,
            nextVersion,
            prev.id,
          ]
        );
        return ins.rows[0];
      });

      const pdfPath = await persistPrescriptionPdf(revised.id);

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'PRESCRIPTION_VERSION_CREATED',
        entityType: 'prescription',
        entityId: revised.id,
        ipAddress: req.ip,
        metadata: { parentPrescriptionId: prev.id },
      });

      res.status(201).json({ prescription: { ...revised, prescription_pdf_path: pdfPath } });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/', authenticate, requireRole('patient', 'doctor'), async (req, res, next) => {
  try {
    const includeHistory = req.query.includeHistory === 'true';
    const whereUser = req.user!.role === 'patient' ? 'pu.id = $1' : 'du.id = $1';
    const rows = await query(
      `SELECT px.*, du.full_name AS doctor_name, d.medical_registration_number,
              d.qualifications, s.name AS specialization_name,
              pu.full_name AS patient_name
       FROM prescriptions px
       JOIN doctors d ON d.id = px.doctor_id
       JOIN users du ON du.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       JOIN patients pat ON pat.id = px.patient_id
       JOIN users pu ON pu.id = pat.user_id
       WHERE ${whereUser} ${includeHistory ? '' : 'AND px.is_latest = TRUE'}
       ORDER BY px.created_at DESC, px.version DESC
       LIMIT 50`,
      [req.user!.sub]
    );
    res.json({ prescriptions: rows.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/pdf', authenticate, requireRole('patient', 'doctor'), async (req, res, next) => {
  try {
    const pxRes = await query<{
      id: string;
      prescription_pdf_path: string | null;
      patient_user_id: string;
      doctor_user_id: string;
      version: number;
    }>(
      `SELECT px.id, px.prescription_pdf_path, px.version, pu.id AS patient_user_id, du.id AS doctor_user_id
       FROM prescriptions px
       JOIN patients pat ON pat.id = px.patient_id
       JOIN users pu ON pu.id = pat.user_id
       JOIN doctors d ON d.id = px.doctor_id
       JOIN users du ON du.id = d.user_id
       WHERE px.id = $1`,
      [req.params.id]
    );
    if (pxRes.rowCount === 0) throw new AppError(404, 'Prescription not found.');
    const px = pxRes.rows[0];
    if (req.user!.sub !== px.patient_user_id && req.user!.sub !== px.doctor_user_id) {
      throw new AppError(403, 'Access denied to this prescription.');
    }

    const pdfPath = px.prescription_pdf_path || (await persistPrescriptionPdf(px.id));
    const token = signFileAccessToken({
      storagePath: pdfPath,
      userId: req.user!.sub,
      downloadName: `lightcare-prescription-v${px.version}.pdf`,
      mimeType: 'application/pdf',
    });

    await logAudit({
      actorUserId: req.user!.sub,
      action: 'PRESCRIPTION_PDF_SIGNED_URL_ISSUED',
      entityType: 'prescription',
      entityId: px.id,
      ipAddress: req.ip,
    });

    res.json({ signedUrl: `/api/v1/files/signed/${token}` });
  } catch (err) {
    next(err);
  }
});

export default router;
