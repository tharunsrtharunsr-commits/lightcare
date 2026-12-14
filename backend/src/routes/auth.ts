import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { env } from '../config/env.js';
import {
  generateRefreshToken,
  hashToken,
  signAccessToken,
  type UserRole,
} from '../utils/crypto.js';
import { createNotification, logAudit } from '../utils/audit.js';
import { authenticate } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';

const router = Router();

const patientRegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().regex(/^[0-9+\-\s]{8,18}$/, 'Invalid phone number'),
  password: z.string().min(8).max(128),
  dateOfBirth: z.string().optional(),
  gender: z.string().max(32).optional(),
  bloodGroup: z.string().max(10).optional(),
  address: z.string().max(300).optional(),
  city: z.string().max(100).default('Mangaluru'),
  state: z.string().max(100).default('Karnataka'),
  pincode: z.string().max(12).optional(),
  existingConditions: z.string().max(1000).optional(),
  allergies: z.string().max(1000).optional(),
  emergencyContactName: z.string().max(160).optional(),
  emergencyContactPhone: z.string().max(24).optional(),
});

const doctorRegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().regex(/^[0-9+\-\s]{8,18}$/, 'Invalid phone number'),
  password: z.string().min(8).max(128),
  medicalRegistrationNumber: z.string().trim().min(4).max(100),
  qualifications: z.string().trim().min(2).max(255),
  specializationId: z.string().uuid(),
  experienceYears: z.coerce.number().int().min(0).max(70),
  consultationFee: z.coerce.number().min(0).max(50000),
  languages: z.array(z.string().trim().min(2)).min(1).default(['English', 'Kannada']),
  bio: z.string().max(1500).optional(),
  hospitalId: z.string().uuid().nullable().optional(),
});

const hospitalRegisterSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().regex(/^[0-9+\-\s]{8,18}$/, 'Invalid phone number'),
  password: z.string().min(8).max(128),
  hospitalName: z.string().trim().min(2).max(200),
  address: z.string().trim().min(4).max(400),
  city: z.string().trim().min(2).max(100).default('Mangaluru'),
  state: z.string().trim().min(2).max(100).default('Karnataka'),
  pincode: z.string().max(12).optional(),
  hospitalPhone: z.string().max(40).optional(),
  website: z.string().url().optional().or(z.literal('')),
  hospitalType: z.string().max(64).default('multi_specialty'),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(255),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(16),
});

async function issueSessionTokens(
  user: { id: string; role: UserRole; email: string; full_name: string },
  reqInfo: { ip?: string; userAgent?: string }
) {
  const refreshToken = generateRefreshToken();
  const refreshHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + env.jwtRefreshTtlDays * 86400_000);

  const sessRes = await query<{ id: string }>(
    `INSERT INTO user_sessions (user_id, refresh_token_hash, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [user.id, refreshHash, reqInfo.ip || null, reqInfo.userAgent || null, expiresAt.toISOString()]
  );

  const accessToken = signAccessToken({
    sub: user.id,
    role: user.role,
    email: user.email,
    sid: sessRes.rows[0].id,
  });

  return { accessToken, refreshToken, expiresAt: expiresAt.toISOString() };
}

router.post('/register/patient', validateBody(patientRegisterSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof patientRegisterSchema>;
    const normalizedPhone = body.phone.replace(/\s+/g, '');

    const dup = await query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1 OR phone = $2',
      [body.email, normalizedPhone]
    );
    if (dup.rowCount > 0) {
      throw new AppError(409, 'An account with this email or mobile number already exists.');
    }

    const passwordHash = await bcrypt.hash(body.password, 10);

    const created = await withTransaction(async (tx) => {
      const uRes = await tx.query<{ id: string; email: string; role: UserRole; full_name: string }>(
        `INSERT INTO users (full_name, email, phone, password_hash, role, account_status)
         VALUES ($1, $2, $3, $4, 'patient', 'active')
         RETURNING id, email, role, full_name`,
        [body.fullName, body.email, normalizedPhone, passwordHash]
      );
      const user = uRes.rows[0];

      const pRes = await tx.query<{ id: string }>(
        `INSERT INTO patients (user_id, date_of_birth, gender, blood_group, address, city, state, pincode, existing_conditions, allergies, emergency_contact_name, emergency_contact_phone)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id`,
        [
          user.id,
          body.dateOfBirth || null,
          body.gender || null,
          body.bloodGroup || null,
          body.address || null,
          body.city,
          body.state,
          body.pincode || null,
          body.existingConditions || null,
          body.allergies || null,
          body.emergencyContactName || null,
          body.emergencyContactPhone || null,
        ]
      );

      return { user, patientId: pRes.rows[0].id };
    });

    const tokens = await issueSessionTokens(created.user, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    await logAudit({
      actorUserId: created.user.id,
      action: 'PATIENT_REGISTERED',
      entityType: 'user',
      entityId: created.user.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    await createNotification({
      userId: created.user.id,
      title: 'Welcome to LightCare',
      message: 'Your patient account is active. You can book verified doctors and manage records securely.',
      notificationType: 'account',
    });

    res.status(201).json({
      user: {
        id: created.user.id,
        fullName: created.user.full_name,
        email: created.user.email,
        role: created.user.role,
        patientId: created.patientId,
      },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register/doctor', validateBody(doctorRegisterSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof doctorRegisterSchema>;
    const normalizedPhone = body.phone.replace(/\s+/g, '');

    const dup = await query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1 OR phone = $2',
      [body.email, normalizedPhone]
    );
    if (dup.rowCount > 0) {
      throw new AppError(409, 'An account with this email or mobile number already exists.');
    }

    const dupReg = await query<{ id: string }>(
      'SELECT id FROM doctors WHERE medical_registration_number = $1',
      [body.medicalRegistrationNumber]
    );
    if (dupReg.rowCount > 0) {
      throw new AppError(409, 'This medical registration number is already registered.');
    }

    const specCheck = await query<{ id: string }>(
      'SELECT id FROM specializations WHERE id = $1 AND is_active = TRUE',
      [body.specializationId]
    );
    if (specCheck.rowCount === 0) {
      throw new AppError(400, 'Selected medical specialization does not exist.');
    }

    const passwordHash = await bcrypt.hash(body.password, 10);

    const created = await withTransaction(async (tx) => {
      const uRes = await tx.query<{ id: string; email: string; role: UserRole; full_name: string }>(
        `INSERT INTO users (full_name, email, phone, password_hash, role, account_status)
         VALUES ($1, $2, $3, $4, 'doctor', 'active')
         RETURNING id, email, role, full_name`,
        [body.fullName, body.email, normalizedPhone, passwordHash]
      );
      const user = uRes.rows[0];

      const dRes = await tx.query<{ id: string }>(
        `INSERT INTO doctors (user_id, medical_registration_number, qualifications, specialization_id, experience_years, consultation_fee, languages, bio, hospital_id, verification_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
         RETURNING id`,
        [
          user.id,
          body.medicalRegistrationNumber,
          body.qualifications,
          body.specializationId,
          body.experienceYears,
          body.consultationFee,
          body.languages,
          body.bio || null,
          body.hospitalId || null,
        ]
      );
      return { user, doctorId: dRes.rows[0].id };
    });

    const tokens = await issueSessionTokens(created.user, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    await logAudit({
      actorUserId: created.user.id,
      action: 'DOCTOR_REGISTERED',
      entityType: 'doctor',
      entityId: created.doctorId,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { registrationNumber: body.medicalRegistrationNumber },
    });

    await createNotification({
      userId: created.user.id,
      title: 'Verification Required',
      message: 'Upload your Medical Council registration document in your Doctor Portal. Appointments unlock after Admin approval.',
      notificationType: 'verification',
    });

    res.status(201).json({
      user: {
        id: created.user.id,
        fullName: created.user.full_name,
        email: created.user.email,
        role: created.user.role,
        doctorId: created.doctorId,
        verificationStatus: 'pending',
      },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/register/hospital', validateBody(hospitalRegisterSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof hospitalRegisterSchema>;
    const normalizedPhone = body.phone.replace(/\s+/g, '');

    const dup = await query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1 OR phone = $2',
      [body.email, normalizedPhone]
    );
    if (dup.rowCount > 0) {
      throw new AppError(409, 'An account with this email or mobile number already exists.');
    }

    const passwordHash = await bcrypt.hash(body.password, 10);

    const created = await withTransaction(async (tx) => {
      const uRes = await tx.query<{ id: string; email: string; role: UserRole; full_name: string }>(
        `INSERT INTO users (full_name, email, phone, password_hash, role, account_status)
         VALUES ($1, $2, $3, $4, 'hospital_admin', 'active')
         RETURNING id, email, role, full_name`,
        [body.fullName, body.email, normalizedPhone, passwordHash]
      );
      const user = uRes.rows[0];

      const hRes = await tx.query<{ id: string }>(
        `INSERT INTO hospitals (admin_user_id, name, address, city, state, pincode, phone, website, hospital_type, verification_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
         RETURNING id`,
        [
          user.id,
          body.hospitalName,
          body.address,
          body.city,
          body.state,
          body.pincode || null,
          body.hospitalPhone || normalizedPhone,
          body.website || null,
          body.hospitalType,
        ]
      );
      return { user, hospitalId: hRes.rows[0].id };
    });

    const tokens = await issueSessionTokens(created.user, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    await logAudit({
      actorUserId: created.user.id,
      action: 'HOSPITAL_REGISTERED',
      entityType: 'hospital',
      entityId: created.hospitalId,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.status(201).json({
      user: {
        id: created.user.id,
        fullName: created.user.full_name,
        email: created.user.email,
        role: created.user.role,
        hospitalId: created.hospitalId,
        verificationStatus: 'pending',
      },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const { identifier, password } = req.body as z.infer<typeof loginSchema>;
    const normalized = identifier.toLowerCase().trim();
    const phoneNorm = identifier.replace(/\s+/g, '');

    const uRes = await query<{
      id: string;
      full_name: string;
      email: string;
      phone: string;
      password_hash: string | null;
      role: UserRole;
      account_status: string;
      failed_login_attempts: number;
      locked_until: string | null;
    }>(
      `SELECT id, full_name, email, phone, password_hash, role, account_status, failed_login_attempts, locked_until
       FROM users
       WHERE (LOWER(email) = $1 OR phone = $2) AND deleted_at IS NULL`,
      [normalized, phoneNorm]
    );

    if (uRes.rowCount === 0) {
      await logAudit({
        action: 'LOGIN_FAILED_UNKNOWN_USER',
        entityType: 'auth',
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { identifierHint: normalized.slice(0, 4) + '***' },
      });
      throw new AppError(401, 'Invalid email/phone or password.');
    }

    const user = uRes.rows[0];
    if (user.account_status !== 'active') {
      throw new AppError(403, `Account is ${user.account_status}. Please contact support.`);
    }

    if (user.locked_until && new Date(user.locked_until) > new Date()) {
      await logAudit({
        actorUserId: user.id,
        action: 'SUSPICIOUS_LOGIN_LOCKED_ATTEMPT',
        entityType: 'auth',
        entityId: user.id,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
      throw new AppError(429, 'Account temporarily locked due to repeated failed login attempts. Try again in 15 minutes.');
    }

    const valid = user.password_hash ? await bcrypt.compare(password, user.password_hash) : false;
    if (!valid) {
      const nextAttempts = user.failed_login_attempts + 1;
      const shouldLock = nextAttempts >= 5;
      await query(
        `UPDATE users
         SET failed_login_attempts = $1,
             locked_until = CASE WHEN $2 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
         WHERE id = $3`,
        [nextAttempts, shouldLock, user.id]
      );

      await logAudit({
        actorUserId: user.id,
        action: nextAttempts >= 3 ? 'SUSPICIOUS_LOGIN_FAILED' : 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: user.id,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { attemptCount: nextAttempts, locked: shouldLock },
      });

      throw new AppError(401, 'Invalid email/phone or password.');
    }

    // Check if IP/UA changed noticeably from last active session
    const prevSess = await query<{ ip_address: string | null; user_agent: string | null }>(
      'SELECT ip_address, user_agent FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [user.id]
    );

    if (
      prevSess.rowCount > 0 &&
      prevSess.rows[0].user_agent &&
      req.get('user-agent') &&
      prevSess.rows[0].user_agent !== req.get('user-agent')
    ) {
      await logAudit({
        actorUserId: user.id,
        action: 'SUSPICIOUS_LOGIN_NEW_DEVICE',
        entityType: 'auth',
        entityId: user.id,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });
    }

    await query(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login = NOW() WHERE id = $1`,
      [user.id]
    );

    const tokens = await issueSessionTokens(user, {
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    await logAudit({
      actorUserId: user.id,
      action: 'USER_LOGIN',
      entityType: 'auth',
      entityId: user.id,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    // Attach role profile ID
    let roleMeta: Record<string, unknown> = {};
    if (user.role === 'patient') {
      const p = await query<{ id: string }>('SELECT id FROM patients WHERE user_id = $1', [user.id]);
      roleMeta = { patientId: p.rows[0]?.id };
    } else if (user.role === 'doctor') {
      const d = await query<{ id: string; verification_status: string }>(
        'SELECT id, verification_status FROM doctors WHERE user_id = $1',
        [user.id]
      );
      roleMeta = {
        doctorId: d.rows[0]?.id,
        verificationStatus: d.rows[0]?.verification_status,
      };
    } else if (user.role === 'hospital_admin') {
      const h = await query<{ id: string; verification_status: string }>(
        'SELECT id, verification_status FROM hospitals WHERE admin_user_id = $1',
        [user.id]
      );
      roleMeta = {
        hospitalId: h.rows[0]?.id,
        verificationStatus: h.rows[0]?.verification_status,
      };
    }

    res.json({
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        ...roleMeta,
      },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', validateBody(refreshSchema), async (req, res, next) => {
  try {
    const { refreshToken } = req.body as z.infer<typeof refreshSchema>;
    const tokenHash = hashToken(refreshToken);

    const existing = await query<{
      session_id: string;
      user_id: string;
      role: UserRole;
      email: string;
      full_name: string;
      account_status: string;
    }>(
      `SELECT s.id AS session_id, u.id AS user_id, u.role, u.email, u.full_name, u.account_status
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.refresh_token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW() AND u.deleted_at IS NULL`,
      [tokenHash]
    );

    if (existing.rowCount === 0) {
      throw new AppError(401, 'Invalid or expired refresh token.');
    }
    const row = existing.rows[0];
    if (row.account_status !== 'active') {
      throw new AppError(403, 'Account is not active.');
    }

    // Rotate refresh token
    await query('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1', [row.session_id]);
    const tokens = await issueSessionTokens(
      { id: row.user_id, role: row.role, email: row.email, full_name: row.full_name },
      { ip: req.ip, userAgent: req.get('user-agent') }
    );

    res.json(tokens);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    await query('UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1', [req.user!.sid]);
    await logAudit({
      actorUserId: req.user!.sub,
      action: 'USER_LOGOUT',
      entityType: 'auth',
      entityId: req.user!.sub,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.json({ message: 'Logged out successfully.' });
  } catch (err) {
    next(err);
  }
});

router.post('/logout-all', authenticate, async (req, res, next) => {
  try {
    await query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
      req.user!.sub,
    ]);
    await logAudit({
      actorUserId: req.user!.sub,
      action: 'USER_LOGOUT_ALL',
      entityType: 'auth',
      entityId: req.user!.sub,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });
    res.json({ message: 'All active sessions revoked.' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    const uRes = await query<{
      id: string;
      full_name: string;
      email: string;
      phone: string;
      role: UserRole;
      account_status: string;
      last_login: string | null;
      created_at: string;
    }>(
      `SELECT id, full_name, email, phone, role, account_status, last_login, created_at
       FROM users WHERE id = $1 AND deleted_at IS NULL`,
      [req.user!.sub]
    );
    if (uRes.rowCount === 0) {
      throw new AppError(404, 'User not found');
    }
    const u = uRes.rows[0];
    let profile: Record<string, unknown> | null = null;

    if (u.role === 'patient') {
      const p = await query('SELECT * FROM patients WHERE user_id = $1', [u.id]);
      profile = p.rows[0] || null;
    } else if (u.role === 'doctor') {
      const d = await query(
        `SELECT d.*, s.name AS specialization_name
         FROM doctors d
         JOIN specializations s ON s.id = d.specialization_id
         WHERE d.user_id = $1`,
        [u.id]
      );
      profile = d.rows[0] || null;
    } else if (u.role === 'hospital_admin') {
      const h = await query('SELECT * FROM hospitals WHERE admin_user_id = $1', [u.id]);
      profile = h.rows[0] || null;
    }

    res.json({
      user: {
        id: u.id,
        fullName: u.full_name,
        email: u.email,
        phone: u.phone,
        role: u.role,
        accountStatus: u.account_status,
        lastLogin: u.last_login,
        createdAt: u.created_at,
      },
      profile,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
