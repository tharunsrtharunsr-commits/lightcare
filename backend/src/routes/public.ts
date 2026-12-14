import { Router } from 'express';
import { query } from '../db/index.js';
import { env } from '../config/env.js';

const router = Router();

router.get('/stats', async (_req, res, next) => {
  try {
    const [doctors, consultations, specs, hospitals, reviews, publicSpecialists, officialHospitals] = await Promise.all([
      query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM doctors WHERE verification_status = 'approved' AND deleted_at IS NULL"
      ),
      query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM appointments WHERE appointment_status = 'completed' AND deleted_at IS NULL"
      ),
      query<{ count: string }>('SELECT COUNT(*)::text AS count FROM specializations WHERE is_active = TRUE'),
      query<{ count: string }>(
        "SELECT COUNT(*)::text AS count FROM hospitals WHERE verification_status = 'approved' AND deleted_at IS NULL"
      ),
      query<{ avg: string | null; count: string }>(
        "SELECT ROUND(AVG(rating)::numeric, 1)::text AS avg, COUNT(*)::text AS count FROM doctor_reviews WHERE moderation_status = 'approved'"
      ),
      query<{ count: string }>('SELECT COUNT(*)::text AS count FROM public_specialists WHERE is_active = TRUE'),
      query<{ count: string }>('SELECT COUNT(*)::text AS count FROM official_hospital_directory WHERE is_active = TRUE'),
    ]);

    res.json({
      verifiedDoctors: Number(doctors.rows[0]?.count || 0),
      publicSpecialistsCount: Number(publicSpecialists.rows[0]?.count || 0),
      completedConsultations: Number(consultations.rows[0]?.count || 0),
      specializationsCount: Number(specs.rows[0]?.count || 0),
      verifiedHospitals: Number(hospitals.rows[0]?.count || 0),
      officialHospitalsCount: Number(officialHospitals.rows[0]?.count || 0),
      averageRating: reviews.rows[0]?.avg ? Number(reviews.rows[0].avg) : null,
      approvedReviewsCount: Number(reviews.rows[0]?.count || 0),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/specializations', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT s.id, s.name, s.slug, s.description, s.icon,
              COUNT(DISTINCT d.id)::int AS verified_doctor_count,
              COUNT(DISTINCT ps.id)::int AS directory_specialist_count
       FROM specializations s
       LEFT JOIN doctors d ON d.specialization_id = s.id AND d.verification_status = 'approved' AND d.deleted_at IS NULL
       LEFT JOIN public_specialists ps ON ps.specialization_slug = s.slug AND ps.is_active = TRUE
       WHERE s.is_active = TRUE
       GROUP BY s.id
       ORDER BY s.name ASC`
    );
    res.json({ specializations: result.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/specialists', async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(40, Math.max(1, Number(req.query.limit || 12)));
    const offset = (page - 1) * limit;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const specialization = typeof req.query.specialization === 'string' ? req.query.specialization.trim() : '';
    const hospital = typeof req.query.hospital === 'string' ? req.query.hospital.trim() : '';

    const where: string[] = ['ps.is_active = TRUE'];
    const params: unknown[] = [];

    if (specialization) {
      params.push(specialization);
      where.push(`ps.specialization_slug = $${params.length}`);
    }
    if (hospital) {
      params.push(hospital);
      where.push(`(ps.hospital_slug = $${params.length} OR ps.hospital_name ILIKE $${params.length})`);
    }
    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      where.push(
        `(ps.full_name ILIKE ${p} OR ps.qualifications ILIKE ${p} OR COALESCE(ps.designation, '') ILIKE ${p} OR ps.department_name ILIKE ${p} OR ps.hospital_name ILIKE ${p} OR COALESCE(sp.name, '') ILIKE ${p} OR COALESCE(sp.description, '') ILIKE ${p} OR COALESCE(k.keywords, '') ILIKE ${p})`
      );
    }

    const whereSql = where.join(' AND ');
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM public_specialists ps
       LEFT JOIN specializations sp ON sp.slug = ps.specialization_slug
       LEFT JOIN public_specialist_keywords k ON k.directory_key = ps.directory_key
       WHERE ${whereSql}`,
      params
    );
    const total = Number(countRes.rows[0]?.total || 0);

    params.push(limit, offset);
    const rowsRes = await query(
      `SELECT ps.id, ps.directory_key, ps.full_name, ps.qualifications, ps.designation,
              ps.specialization_slug, ps.department_name, ps.experience_summary,
              ps.hospital_slug, ps.hospital_name, ps.hospital_address, ps.hospital_phone,
              ps.hospital_website, ps.source_name, ps.source_url, ps.city, ps.state,
              COALESCE(sp.name, ps.department_name) AS specialization_name
       FROM public_specialists ps
       LEFT JOIN specializations sp ON sp.slug = ps.specialization_slug
       LEFT JOIN public_specialist_keywords k ON k.directory_key = ps.directory_key
       WHERE ${whereSql}
       ORDER BY ps.hospital_name ASC, ps.full_name ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    res.json({
      specialists: rowsRes.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/specialists/:id', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT ps.id, ps.directory_key, ps.full_name, ps.qualifications, ps.designation,
              ps.specialization_slug, ps.department_name, ps.experience_summary,
              ps.hospital_slug, ps.hospital_name, ps.hospital_address, ps.hospital_phone,
              ps.hospital_website, ps.source_name, ps.source_url, ps.city, ps.state,
              COALESCE(sp.name, ps.department_name) AS specialization_name,
              sp.description AS specialization_description,
              COALESCE(k.keywords, '') AS symptom_keywords
       FROM public_specialists ps
       LEFT JOIN specializations sp ON sp.slug = ps.specialization_slug
       LEFT JOIN public_specialist_keywords k ON k.directory_key = ps.directory_key
       WHERE (ps.id::text = $1 OR ps.directory_key = $1) AND ps.is_active = TRUE
       LIMIT 1`,
      [req.params.id]
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Specialist record not found.' });
      return;
    }
    res.json({ specialist: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/specialists/:id/slots', async (req, res, next) => {
  try {
    const dateParam = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

    const specRes = await query<{ id: string }>(
      `SELECT id FROM public_specialists WHERE (id::text = $1 OR directory_key = $1) AND is_active = TRUE LIMIT 1`,
      [req.params.id]
    );
    if (specRes.rowCount === 0) {
      res.status(404).json({ error: 'Specialist record not found.' });
      return;
    }

    const bookedRes = await query<{ preferred_time: string }>(
      `SELECT preferred_time
       FROM specialist_bookings
       WHERE specialist_id = $1 AND appointment_date = $2 AND booking_status <> 'cancelled'`,
      [specRes.rows[0].id, dateParam]
    );
    const taken = new Set(bookedRes.rows.map((r) => r.preferred_time.slice(0, 5)));

    const windows = [
      { startTime: '09:30', endTime: '10:00' },
      { startTime: '10:00', endTime: '10:30' },
      { startTime: '10:30', endTime: '11:00' },
      { startTime: '11:00', endTime: '11:30' },
      { startTime: '11:30', endTime: '12:00' },
      { startTime: '12:00', endTime: '12:30' },
      { startTime: '15:00', endTime: '15:30' },
      { startTime: '15:30', endTime: '16:00' },
      { startTime: '16:00', endTime: '16:30' },
      { startTime: '16:30', endTime: '17:00' },
      { startTime: '17:00', endTime: '17:30' },
    ];

    res.json({
      bookable: true,
      date: dateParam,
      slots: windows.map((w) => ({ ...w, available: !taken.has(w.startTime) })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/testimonials', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT r.id, r.rating, r.review, r.created_at,
              SPLIT_PART(pu.full_name, ' ', 1) AS patient_first_name,
              p.city AS patient_city,
              du.full_name AS doctor_name,
              s.name AS specialization_name
       FROM doctor_reviews r
       JOIN patients p ON p.id = r.patient_id
       JOIN users pu ON pu.id = p.user_id
       JOIN doctors d ON d.id = r.doctor_id
       JOIN users du ON du.id = d.user_id
       JOIN specializations s ON s.id = d.specialization_id
       WHERE r.moderation_status = 'approved'
       ORDER BY r.created_at DESC
       LIMIT 6`
    );
    res.json({ testimonials: result.rows });
  } catch (err) {
    next(err);
  }
});

router.get('/config-status', (_req, res) => {
  res.json({
    demoAccountsEnabled: process.env.ALLOW_DEMO_SEED === 'true',
    integrations: {
      googlePlacesConfigured: env.isGooglePlacesConfigured,
      razorpayConfigured: env.isRazorpayConfigured,
      razorpayMode: env.isRazorpayConfigured ? 'live_or_test_keys' : 'sandbox_simulator',
      smtpConfigured: env.isSmtpConfigured,
      smsConfigured: Boolean(env.smsProvider && env.smsApiKey),
      webrtcTurnConfigured: env.isTurnConfigured,
      externalPostgresConfigured: env.isExternalPostgres,
    },
  });
});

export default router;
