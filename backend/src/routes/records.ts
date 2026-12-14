import { Router } from 'express';
import multer from 'multer';
import { query } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError } from '../middleware/validate.js';
import { logAudit } from '../utils/audit.js';
import { signFileAccessToken } from '../utils/crypto.js';
import { MAX_MEDICAL_FILE_BYTES, savePrivateFile, validateMedicalUpload } from '../utils/storage.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MEDICAL_FILE_BYTES },
});

async function resolveAuthorizedPatientId(user: Express.Request['user'], requestedPatientId?: string): Promise<string> {
  if (!user) throw new AppError(401, 'Authentication required.');

  if (user.role === 'patient') {
    const p = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [user.sub]);
    if (p.rowCount === 0) throw new AppError(404, 'Patient profile not found.');
    if (requestedPatientId && requestedPatientId !== p.rows[0].id) {
      throw new AppError(403, 'Patients can only access their own medical records.');
    }
    return p.rows[0].id;
  }

  if (user.role === 'doctor') {
    if (!requestedPatientId) {
      throw new AppError(400, 'patientId query parameter is required for doctor access.');
    }
    const care = await query(
      `SELECT a.id
       FROM appointments a
       JOIN doctors d ON d.id = a.doctor_id
       WHERE a.patient_id = $1 AND d.user_id = $2
         AND a.appointment_status IN ('confirmed', 'in_progress', 'completed')
       LIMIT 1`,
      [requestedPatientId, user.sub]
    );
    if (care.rowCount === 0) {
      throw new AppError(403, 'Authorization denied: doctors can only access records for patients in an active or completed consultation.');
    }
    return requestedPatientId;
  }

  // Strictly block admins and hospital_admins from unrestricted access to private patient medical records
  throw new AppError(403, 'Administrators do not have unrestricted access to private medical documents.');
}

router.get('/', authenticate, async (req, res, next) => {
  try {
    const requestedPatientId = typeof req.query.patientId === 'string' ? req.query.patientId : undefined;
    const patientId = await resolveAuthorizedPatientId(req.user, requestedPatientId);

    const rows = await query<{
      id: string;
      patient_id: string;
      uploaded_by: string;
      record_type: string;
      title: string;
      description: string | null;
      secure_file_path: string;
      file_type: string;
      file_size: number;
      uploaded_at: string;
      uploader_name: string;
      uploader_role: string;
    }>(
      `SELECT m.*, u.full_name AS uploader_name, u.role AS uploader_role
       FROM medical_records m
       JOIN users u ON u.id = m.uploaded_by
       WHERE m.patient_id = $1 AND m.deleted_at IS NULL
       ORDER BY m.uploaded_at DESC
       LIMIT 50`,
      [patientId]
    );

    await logAudit({
      actorUserId: req.user!.sub,
      action: 'MEDICAL_RECORDS_LISTED',
      entityType: 'medical_record',
      entityId: patientId,
      ipAddress: req.ip,
    });

    const records = rows.rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      recordType: r.record_type,
      title: r.title,
      description: r.description,
      fileType: r.file_type,
      fileSize: Number(r.file_size),
      uploadedAt: r.uploaded_at,
      uploaderName: r.uploader_name,
      uploaderRole: r.uploader_role,
      signedUrl: `/api/v1/files/signed/${signFileAccessToken({
        storagePath: r.secure_file_path,
        userId: req.user!.sub,
        downloadName: `${r.title.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        mimeType: r.file_type,
      })}`,
    }));

    res.json({ records });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  authenticate,
  requireRole('patient', 'doctor'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'Medical file is required.');
      const validation = validateMedicalUpload(req.file.buffer, req.file.mimetype);
      if (!validation.valid) {
        throw new AppError(400, validation.error || 'Invalid file upload.');
      }

      const requestedPatientId =
        typeof req.body.patientId === 'string' && req.body.patientId.trim()
          ? req.body.patientId.trim()
          : undefined;
      const patientId = await resolveAuthorizedPatientId(req.user, requestedPatientId);

      const title = String(req.body.title || req.file.originalname || 'Medical Report').trim().slice(0, 200);
      const recordType = String(req.body.recordType || 'lab_report').trim().slice(0, 64);
      const description = typeof req.body.description === 'string' ? req.body.description.trim().slice(0, 1000) : null;

      const relPath = savePrivateFile('records', req.file.buffer, validation.detectedMime!);
      const ins = await query<{ id: string }>(
        `INSERT INTO medical_records (patient_id, uploaded_by, record_type, title, description, secure_file_path, file_type, file_size)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          patientId,
          req.user!.sub,
          recordType,
          title,
          description,
          relPath,
          validation.detectedMime!,
          req.file.size,
        ]
      );

      await logAudit({
        actorUserId: req.user!.sub,
        action: 'MEDICAL_RECORD_UPLOADED',
        entityType: 'medical_record',
        entityId: ins.rows[0].id,
        ipAddress: req.ip,
        metadata: { recordType, fileSize: req.file.size },
      });

      res.status(201).json({
        record: {
          ...ins.rows[0],
          signedUrl: `/api/v1/files/signed/${signFileAccessToken({
            storagePath: relPath,
            userId: req.user!.sub,
            downloadName: title.replace(/[^a-zA-Z0-9_-]/g, '_'),
            mimeType: validation.detectedMime!,
          })}`,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.delete('/:id', authenticate, requireRole('patient'), async (req, res, next) => {
  try {
    const pat = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [req.user!.sub]);
    const updated = await query(
      `UPDATE medical_records SET deleted_at = NOW() WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL RETURNING id`,
      [req.params.id, pat.rows[0].id]
    );
    if (updated.rowCount === 0) throw new AppError(404, 'Medical record not found.');
    await logAudit({
      actorUserId: req.user!.sub,
      action: 'MEDICAL_RECORD_DELETED',
      entityType: 'medical_record',
      entityId: String(req.params.id),
      ipAddress: req.ip,
    });
    res.json({ message: 'Medical record removed.' });
  } catch (err) {
    next(err);
  }
});

export default router;
