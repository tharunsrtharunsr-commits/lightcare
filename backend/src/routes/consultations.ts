import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query, withTransaction } from '../db/index.js';
import { authenticate } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { logAudit } from '../utils/audit.js';
import { signFileAccessToken } from '../utils/crypto.js';

const router = Router();

const sendMessageSchema = z.object({
  text: z.string().trim().min(1).max(1500),
  modeHint: z.enum(['audio', 'video', 'text']).optional(),
  attachmentRecordId: z.string().uuid().optional(),
});

const consentSchema = z.object({
  consent: z.boolean(),
});

const notesSchema = z.object({
  consultationNotes: z.string().max(4000),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

async function assertConsultationParticipant(consultationId: string, userId: string) {
  const res = await query<{
    id: string;
    appointment_id: string;
    patient_id: string;
    doctor_id: string;
    patient_user_id: string;
    doctor_user_id: string;
    patient_name: string;
    doctor_name: string;
    consultation_type: 'audio' | 'video' | 'text';
    consultation_status: string;
    started_at: string | null;
    ended_at: string | null;
    consultation_notes: string | null;
    follow_up_date: string | null;
    recording_consent_patient: boolean;
    recording_consent_doctor: boolean;
    messages: unknown[];
    booking_reference: string;
    appointment_date: string;
    start_time: string;
    qualifications: string;
    medical_registration_number: string;
    specialization_name: string;
  }>(
    `SELECT c.*, pu.id AS patient_user_id, du.id AS doctor_user_id,
            pu.full_name AS patient_name, du.full_name AS doctor_name,
            a.booking_reference, a.appointment_date, a.start_time,
            d.qualifications, d.medical_registration_number, s.name AS specialization_name
     FROM consultations c
     JOIN appointments a ON a.id = c.appointment_id
     JOIN patients pat ON pat.id = c.patient_id
     JOIN users pu ON pu.id = pat.user_id
     JOIN doctors d ON d.id = c.doctor_id
     JOIN users du ON du.id = d.user_id
     JOIN specializations s ON s.id = d.specialization_id
     WHERE c.id = $1`,
    [consultationId]
  );

  if (res.rowCount === 0) throw new AppError(404, 'Consultation room not found.');
  const c = res.rows[0];
  if (userId !== c.patient_user_id && userId !== c.doctor_user_id) {
    throw new AppError(403, 'Access denied: you are not a participant of this consultation.');
  }
  return c;
}

router.get('/ice-config', authenticate, (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: env.webrtcStunUrls },
  ];
  if (env.isTurnConfigured) {
    iceServers.push({
      urls: env.webrtcTurnUrl,
      username: env.webrtcTurnUsername,
      credential: env.webrtcTurnCredential,
    });
  }
  res.json({
    iceServers,
    turnConfigured: env.isTurnConfigured,
  });
});

router.get('/:id', authenticate, async (req, res, next) => {
  try {
    const c = await assertConsultationParticipant(String(req.params.id), req.user!.sub);
    const recRows = await query<{
      id: string;
      title: string;
      record_type: string;
      file_type: string;
      file_size: number;
      secure_file_path: string;
      uploaded_at: string;
    }>(
      `SELECT id, title, record_type, file_type, file_size, secure_file_path, uploaded_at
       FROM medical_records
       WHERE patient_id = $1 AND deleted_at IS NULL
       ORDER BY uploaded_at DESC
       LIMIT 30`,
      [c.patient_id]
    );

    const recordMap = new Map<string, { signedUrl: string; title: string; fileType: string; fileSize: number }>();
    const patientRecords = recRows.rows.map((r) => {
      const signedUrl = `/api/v1/files/signed/${signFileAccessToken({
        storagePath: r.secure_file_path,
        userId: req.user!.sub,
        downloadName: `${r.title.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        mimeType: r.file_type,
      })}`;
      recordMap.set(r.id, { signedUrl, title: r.title, fileType: r.file_type, fileSize: Number(r.file_size) });
      return {
        id: r.id,
        title: r.title,
        recordType: r.record_type,
        fileType: r.file_type,
        fileSize: Number(r.file_size),
        uploadedAt: r.uploaded_at,
        signedUrl,
      };
    });

    const hydratedMessages = (Array.isArray(c.messages) ? c.messages : []).map((raw) => {
      const m = raw as Record<string, unknown> & {
        attachment?: { recordId?: string; title?: string; fileType?: string; fileSize?: number; signedUrl?: string };
      };
      if (m.attachment?.recordId && recordMap.has(m.attachment.recordId)) {
        const info = recordMap.get(m.attachment.recordId)!;
        return {
          ...m,
          attachment: {
            recordId: m.attachment.recordId,
            title: info.title,
            fileType: info.fileType,
            fileSize: info.fileSize,
            signedUrl: info.signedUrl,
          },
        };
      }
      return m;
    });

    res.json({
      consultation: { ...c, messages: hydratedMessages },
      patientRecords,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/start', authenticate, async (req, res, next) => {
  try {
    const c = await assertConsultationParticipant(String(req.params.id), req.user!.sub);
    const updated = await withTransaction(async (tx) => {
      const r = await tx.query(
        `UPDATE consultations
         SET consultation_status = 'active',
             started_at = COALESCE(started_at, NOW())
         WHERE id = $1
         RETURNING *`,
        [c.id]
      );
      await tx.query(
        `UPDATE appointments SET appointment_status = 'in_progress' WHERE id = $1 AND appointment_status = 'confirmed'`,
        [c.appointment_id]
      );
      return r.rows[0];
    });
    res.json({ consultation: updated });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/messages', authenticate, validateBody(sendMessageSchema), async (req, res, next) => {
  try {
    const c = await assertConsultationParticipant(String(req.params.id), req.user!.sub);
    const { text, attachmentRecordId } = req.body as z.infer<typeof sendMessageSchema>;
    const senderRole = req.user!.sub === c.doctor_user_id ? 'doctor' : 'patient';
    const senderName = senderRole === 'doctor' ? c.doctor_name : c.patient_name;

    let attachment: { recordId: string; title: string; fileType: string; fileSize: number; signedUrl: string } | undefined;
    if (attachmentRecordId) {
      const recRes = await query<{
        id: string;
        title: string;
        file_type: string;
        file_size: number;
        secure_file_path: string;
      }>(
        `SELECT id, title, file_type, file_size, secure_file_path
         FROM medical_records
         WHERE id = $1 AND patient_id = $2 AND deleted_at IS NULL`,
        [attachmentRecordId, c.patient_id]
      );
      if (recRes.rowCount === 0) {
        throw new AppError(404, 'Attached medical report not found for this patient.');
      }
      const r = recRes.rows[0];
      attachment = {
        recordId: r.id,
        title: r.title,
        fileType: r.file_type,
        fileSize: Number(r.file_size),
        signedUrl: `/api/v1/files/signed/${signFileAccessToken({
          storagePath: r.secure_file_path,
          userId: req.user!.sub,
          downloadName: `${r.title.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          mimeType: r.file_type,
        })}`,
      };
    }

    const msg = {
      id: crypto.randomUUID(),
      senderRole,
      senderName,
      text,
      sentAt: new Date().toISOString(),
      ...(attachment ? { attachment } : {}),
    };

    const updated = await query(
      `UPDATE consultations
       SET messages = COALESCE(messages, '[]'::jsonb) || $1::jsonb
       WHERE id = $2
       RETURNING messages`,
      [JSON.stringify([msg]), c.id]
    );

    res.status(201).json({ message: msg, messages: updated.rows[0].messages });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/consent', authenticate, validateBody(consentSchema), async (req, res, next) => {
  try {
    const c = await assertConsultationParticipant(String(req.params.id), req.user!.sub);
    const { consent } = req.body as z.infer<typeof consentSchema>;
    const isDoctor = req.user!.sub === c.doctor_user_id;

    const updated = await query(
      isDoctor
        ? 'UPDATE consultations SET recording_consent_doctor = $1 WHERE id = $2 RETURNING recording_consent_patient, recording_consent_doctor'
        : 'UPDATE consultations SET recording_consent_patient = $1 WHERE id = $2 RETURNING recording_consent_patient, recording_consent_doctor',
      [consent, c.id]
    );

    await logAudit({
      actorUserId: req.user!.sub,
      action: 'CONSULTATION_RECORDING_CONSENT_UPDATED',
      entityType: 'consultation',
      entityId: c.id,
      ipAddress: req.ip,
      metadata: { consent },
    });

    res.json({ consentStatus: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/notes', authenticate, validateBody(notesSchema), async (req, res, next) => {
  try {
    const c = await assertConsultationParticipant(String(req.params.id), req.user!.sub);
    if (req.user!.sub !== c.doctor_user_id) {
      throw new AppError(403, 'Only the consulting doctor can edit clinical consultation notes.');
    }
    const { consultationNotes, followUpDate } = req.body as z.infer<typeof notesSchema>;
    const updated = await query(
      `UPDATE consultations
       SET consultation_notes = $1,
           follow_up_date = $2::date
       WHERE id = $3
       RETURNING *`,
      [consultationNotes, followUpDate || null, c.id]
    );
    res.json({ consultation: updated.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/end', authenticate, async (req, res, next) => {
  try {
    const c = await assertConsultationParticipant(String(req.params.id), req.user!.sub);
    const ended = await withTransaction(async (tx) => {
      const r = await tx.query(
        `UPDATE consultations
         SET consultation_status = 'ended', ended_at = COALESCE(ended_at, NOW())
         WHERE id = $1 RETURNING *`,
        [c.id]
      );
      await tx.query(
        `UPDATE appointments SET appointment_status = 'completed' WHERE id = $1`,
        [c.appointment_id]
      );
      return r.rows[0];
    });

    await logAudit({
      actorUserId: req.user!.sub,
      action: 'CONSULTATION_ENDED',
      entityType: 'consultation',
      entityId: c.id,
      ipAddress: req.ip,
    });

    res.json({ consultation: ended });
  } catch (err) {
    next(err);
  }
});

export default router;
