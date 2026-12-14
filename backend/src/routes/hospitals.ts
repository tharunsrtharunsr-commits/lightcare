import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { AppError, validateBody } from '../middleware/validate.js';
import { logAudit } from '../utils/audit.js';
import { MAX_MEDICAL_FILE_BYTES, savePrivateFile, validateMedicalUpload } from '../utils/storage.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MEDICAL_FILE_BYTES } });

const MANGALURU_DEFAULT_LAT = 12.9141;
const MANGALURU_DEFAULT_LNG = 74.856;

// Unverified reference names ONLY (zero fabricated phone numbers, ratings, or emergency claims)
const MANGALURU_REFERENCE_DIRECTORY = [
  { name: 'KMC Hospital, Hampankatta', area: 'Hampankatta, Mangaluru', approxLat: 12.8698, approxLng: 74.843 },
  { name: 'A.J. Hospital & Research Centre', area: 'Kuntikana, Mangaluru', approxLat: 12.9041, approxLng: 74.8495 },
  { name: 'Father Muller Medical College Hospital', area: 'Kankanady, Mangaluru', approxLat: 12.8654, approxLng: 74.8588 },
  { name: 'Indiana Hospital & Heart Institute', area: 'Pumpwell, Mangaluru', approxLat: 12.8635, approxLng: 74.8686 },
  { name: 'Government Wenlock District Hospital', area: 'Hampankatta, Mangaluru', approxLat: 12.8674, approxLng: 74.8423 },
  { name: 'S.C.S. Hospital', area: 'Balmatta, Mangaluru', approxLat: 12.8742, approxLng: 74.8508 },
  { name: 'Unity Hospital', area: 'Kankanady, Mangaluru', approxLat: 12.8691, approxLng: 74.857 },
  { name: 'Justice K.S. Hegde Charitable Hospital', area: 'Deralakatte, Mangaluru', approxLat: 12.8117, approxLng: 74.8834 },
  { name: 'Yenepoya Medical College Hospital', area: 'Deralakatte, Mangaluru', approxLat: 12.8112, approxLng: 74.8886 },
  { name: 'Srinivas Institute of Medical Sciences & Hospital', area: 'Mukka, Mangaluru', approxLat: 13.0252, approxLng: 74.7924 },
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

interface GooglePlaceItem {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  photos?: Array<{ name?: string }>;
}

router.get('/nearby', async (req, res, next) => {
  try {
    const lat = req.query.lat ? Number(req.query.lat) : MANGALURU_DEFAULT_LAT;
    const lng = req.query.lng ? Number(req.query.lng) : MANGALURU_DEFAULT_LNG;
    const searchQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      throw new AppError(400, 'Invalid coordinates.');
    }

    // Verified portal hospitals registered on LightCare
    const portalHospitals = await query<{
      id: string;
      name: string;
      address: string | null;
      city: string;
      state: string;
      phone: string | null;
      website: string | null;
      latitude: number | null;
      longitude: number | null;
      hospital_type: string;
      emergency_verified: boolean;
      verification_status: string;
    }>(
      `SELECT id, name, address, city, state, phone, website, latitude, longitude, hospital_type, emergency_verified, verification_status
       FROM hospitals
       WHERE verification_status = 'approved' AND google_place_id IS NULL AND deleted_at IS NULL`
    );

    // Load official public Mangaluru hospital directory profiles from database
    const officialWhere = searchQuery
      ? 'WHERE is_active = TRUE AND (name ILIKE $1 OR address ILIKE $1)'
      : 'WHERE is_active = TRUE';
    const officialParams = searchQuery ? [`%${searchQuery}%`] : [];
    const officialRes = await query<{
      id: string;
      slug: string;
      name: string;
      address: string;
      latitude: number;
      longitude: number;
      phone: string | null;
      website: string | null;
      departments: string[];
      hospital_type: string;
      source_name: string;
      source_url: string;
    }>(
      `SELECT id, slug, name, address, latitude, longitude, phone, website, departments, hospital_type, source_name, source_url
       FROM official_hospital_directory
       ${officialWhere}`,
      officialParams
    );

    const officialDirectory = officialRes.rows
      .map((h) => ({
        id: h.id,
        slug: h.slug,
        googlePlaceId: null,
        name: h.name,
        address: h.address,
        latitude: h.latitude,
        longitude: h.longitude,
        distanceKm: haversineKm(lat, lng, h.latitude, h.longitude),
        phone: h.phone,
        website: h.website,
        departments: Array.isArray(h.departments) ? h.departments : [],
        hospitalType: h.hospital_type,
        rating: null,
        reviewCount: null,
        photoUrl: null,
        directionsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.name} ${h.address}`)}`,
        source: 'official_hospital_directory',
        sourceName: h.source_name,
        sourceUrl: h.source_url,
        emergencyVerified: false,
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm);

    if (env.isGooglePlacesConfigured) {
      try {
        const endpoint = searchQuery
          ? 'https://places.googleapis.com/v1/places:searchText'
          : 'https://places.googleapis.com/v1/places:searchNearby';

        const payload = searchQuery
          ? {
              textQuery: `${searchQuery} hospital Mangaluru`,
              locationBias: {
                circle: { center: { latitude: lat, longitude: lng }, radius: 25000.0 },
              },
              maxResultCount: 15,
            }
          : {
              includedTypes: ['hospital'],
              maxResultCount: 15,
              locationRestriction: {
                circle: { center: { latitude: lat, longitude: lng }, radius: 20000.0 },
              },
            };

        const gpRes = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': env.googleMapsApiKey,
            'X-Goog-FieldMask':
              'places.id,places.displayName,places.formattedAddress,places.location,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.photos',
          },
          body: JSON.stringify(payload),
        });

        if (!gpRes.ok) {
          throw new Error(`Google Places HTTP ${gpRes.status}`);
        }
        const gpData = (await gpRes.json()) as { places?: GooglePlaceItem[] };
        const places = gpData.places || [];

        const liveResults = [];
        for (const p of places) {
          const pLat = p.location?.latitude ?? null;
          const pLng = p.location?.longitude ?? null;
          const name = p.displayName?.text || 'Hospital';
          const photoName = p.photos?.[0]?.name || null;

          // Store Google Place ID & permitted metadata in DB
          await query(
            `INSERT INTO hospitals (name, google_place_id, address, city, state, latitude, longitude, phone, website, rating, review_count, photo_reference, verification_status, last_synced_at)
             VALUES ($1, $2, $3, 'Mangaluru', 'Karnataka', $4, $5, $6, $7, $8, $9, $10, 'approved', NOW())
             ON CONFLICT (google_place_id) DO UPDATE SET
               name = EXCLUDED.name,
               address = EXCLUDED.address,
               latitude = EXCLUDED.latitude,
               longitude = EXCLUDED.longitude,
               phone = EXCLUDED.phone,
               website = EXCLUDED.website,
               rating = EXCLUDED.rating,
               review_count = EXCLUDED.review_count,
               photo_reference = EXCLUDED.photo_reference,
               last_synced_at = NOW()`,
            [
              name,
              p.id,
              p.formattedAddress || null,
              pLat,
              pLng,
              p.nationalPhoneNumber || p.internationalPhoneNumber || null,
              p.websiteUri || null,
              p.rating ?? null,
              p.userRatingCount ?? 0,
              photoName,
            ]
          );

          liveResults.push({
            googlePlaceId: p.id,
            name,
            address: p.formattedAddress || 'Mangaluru, Karnataka',
            latitude: pLat,
            longitude: pLng,
            distanceKm: pLat && pLng ? haversineKm(lat, lng, pLat, pLng) : null,
            phone: p.nationalPhoneNumber || p.internationalPhoneNumber || null,
            website: p.websiteUri || null,
            rating: p.rating ?? null,
            reviewCount: p.userRatingCount ?? null,
            photoUrl: photoName ? `/api/v1/hospitals/photo?name=${encodeURIComponent(photoName)}` : null,
            directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(name)}&destination_place_id=${encodeURIComponent(p.id)}`,
            source: 'google_places_live',
            emergencyVerified: false,
          });
        }

        res.json({
          configured: true,
          source: 'google_places_live',
          attribution: 'Hospital location data powered by Google Maps Platform (Places API New).',
          center: { lat, lng },
          hospitals: liveResults.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999)),
          officialDirectory,
          verifiedPlatformHubs: portalHospitals.rows,
          emergencyDisclaimer: 'LightCare is not an emergency medical service. In emergencies dial 108 / 112 immediately.',
        });
        return;
      } catch (err) {
        console.warn('[GooglePlaces] Falling back due to API error:', (err as Error).message);
      }
    }

    // Clearly labeled unverified Google Places fallback (ZERO fabricated Google ratings/live status)
    const filteredRef = searchQuery
      ? MANGALURU_REFERENCE_DIRECTORY.filter(
          (h) =>
            h.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            h.area.toLowerCase().includes(searchQuery.toLowerCase())
        )
      : MANGALURU_REFERENCE_DIRECTORY;

    const fallbackHospitals = filteredRef
      .map((h) => ({
        googlePlaceId: null,
        name: h.name,
        address: h.area,
        latitude: h.approxLat,
        longitude: h.approxLng,
        distanceKm: haversineKm(lat, lng, h.approxLat, h.approxLng),
        phone: null,
        website: null,
        rating: null,
        reviewCount: null,
        photoUrl: null,
        directionsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.name} ${h.area}`)}`,
        source: 'unverified_reference_fallback',
        emergencyVerified: false,
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm);

    res.json({
      configured: false,
      source: 'unverified_reference_fallback',
      fallbackNotice:
        'Google Places API (New) key (GOOGLE_MAPS_API_KEY) is not configured for live ratings/photos. Showing official public Mangaluru hospital directory details below.',
      center: { lat, lng },
      hospitals: fallbackHospitals,
      officialDirectory,
      verifiedPlatformHubs: portalHospitals.rows,
      emergencyDisclaimer: 'LightCare is not an emergency medical service. In emergencies dial 108 / 112 immediately.',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/photo', async (req, res, next) => {
  try {
    if (!env.isGooglePlacesConfigured) {
      throw new AppError(503, 'Google Maps API key not configured.');
    }
    const name = typeof req.query.name === 'string' ? req.query.name : '';
    if (!name.startsWith('places/')) {
      throw new AppError(400, 'Invalid Google Place photo reference.');
    }
    const mediaUrl = `https://places.googleapis.com/v1/${name}/media?maxWidthPx=640&key=${encodeURIComponent(env.googleMapsApiKey)}`;
    const upstream = await fetch(mediaUrl);
    if (!upstream.ok) {
      throw new AppError(502, 'Unable to load place photo.');
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

// Hospital Portal Routes (hospital_admin)
const updateHospitalSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  address: z.string().trim().min(4).max(400).optional(),
  phone: z.string().max(40).optional(),
  website: z.string().url().optional().or(z.literal('')),
  hospitalType: z.string().max(64).optional(),
});

const departmentSchema = z.object({
  departmentName: z.string().trim().min(2).max(160),
  description: z.string().max(500).optional(),
});

const affiliateDoctorSchema = z.object({
  doctorId: z.string().uuid(),
  departmentId: z.string().uuid().nullable().optional(),
});

router.get('/me/portal', authenticate, requireRole('hospital_admin'), async (req, res, next) => {
  try {
    const hRes = await query('SELECT * FROM hospitals WHERE admin_user_id = $1 AND deleted_at IS NULL', [
      req.user!.sub,
    ]);
    if (hRes.rowCount === 0) throw new AppError(404, 'Hospital profile not found.');
    const hospital = hRes.rows[0] as { id: string };

    const [depts, doctors, docs] = await Promise.all([
      query('SELECT * FROM hospital_departments WHERE hospital_id = $1 ORDER BY department_name', [hospital.id]),
      query(
        `SELECT hd.*, du.full_name AS doctor_name, d.qualifications, d.verification_status, s.name AS specialization_name
         FROM hospital_doctors hd
         JOIN doctors d ON d.id = hd.doctor_id
         JOIN users du ON du.id = d.user_id
         JOIN specializations s ON s.id = d.specialization_id
         WHERE hd.hospital_id = $1`,
        [hospital.id]
      ),
      query('SELECT id, document_type, original_filename, verification_status, rejection_reason, uploaded_at FROM hospital_documents WHERE hospital_id = $1 ORDER BY uploaded_at DESC', [
        hospital.id,
      ]),
    ]);

    res.json({
      hospital,
      departments: depts.rows,
      affiliatedDoctors: doctors.rows,
      documents: docs.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.patch(
  '/me/portal',
  authenticate,
  requireRole('hospital_admin'),
  validateBody(updateHospitalSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof updateHospitalSchema>;
      const updated = await query(
        `UPDATE hospitals
         SET name = COALESCE($1, name),
             address = COALESCE($2, address),
             phone = COALESCE($3, phone),
             website = COALESCE($4, website),
             hospital_type = COALESCE($5, hospital_type)
         WHERE admin_user_id = $6 AND deleted_at IS NULL
         RETURNING *`,
        [b.name ?? null, b.address ?? null, b.phone ?? null, b.website ?? null, b.hospitalType ?? null, req.user!.sub]
      );
      if (updated.rowCount === 0) throw new AppError(404, 'Hospital profile not found.');
      res.json({ hospital: updated.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/me/documents',
  authenticate,
  requireRole('hospital_admin'),
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'Verification document is required.');
      const validation = validateMedicalUpload(req.file.buffer, req.file.mimetype);
      if (!validation.valid) throw new AppError(400, validation.error || 'Invalid file.');

      const hRes = await query<{ id: string }>('SELECT id FROM hospitals WHERE admin_user_id = $1', [req.user!.sub]);
      if (hRes.rowCount === 0) throw new AppError(404, 'Hospital not found.');

      const relPath = savePrivateFile('hospital_docs', req.file.buffer, validation.detectedMime!);
      const ins = await query(
        `INSERT INTO hospital_documents (hospital_id, document_type, secure_storage_path, original_filename, verification_status)
         VALUES ($1, $2, $3, $4, 'pending') RETURNING *`,
        [hRes.rows[0].id, String(req.body.documentType || 'clinical_establishment_license'), relPath, req.file.originalname]
      );
      await query("UPDATE hospitals SET verification_status = 'under_review' WHERE id = $1 AND verification_status = 'pending'", [
        hRes.rows[0].id,
      ]);
      await logAudit({
        actorUserId: req.user!.sub,
        action: 'HOSPITAL_DOCUMENT_UPLOADED',
        entityType: 'hospital',
        entityId: hRes.rows[0].id,
        ipAddress: req.ip,
      });
      res.status(201).json({ document: ins.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/me/departments',
  authenticate,
  requireRole('hospital_admin'),
  validateBody(departmentSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof departmentSchema>;
      const hRes = await query<{ id: string }>('SELECT id FROM hospitals WHERE admin_user_id = $1', [req.user!.sub]);
      if (hRes.rowCount === 0) throw new AppError(404, 'Hospital not found.');
      const ins = await query(
        `INSERT INTO hospital_departments (hospital_id, department_name, description) VALUES ($1, $2, $3) RETURNING *`,
        [hRes.rows[0].id, b.departmentName, b.description || null]
      );
      res.status(201).json({ department: ins.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/me/doctors',
  authenticate,
  requireRole('hospital_admin'),
  validateBody(affiliateDoctorSchema),
  async (req, res, next) => {
    try {
      const b = req.body as z.infer<typeof affiliateDoctorSchema>;
      const hRes = await query<{ id: string }>('SELECT id FROM hospitals WHERE admin_user_id = $1', [req.user!.sub]);
      if (hRes.rowCount === 0) throw new AppError(404, 'Hospital not found.');

      const ins = await query(
        `INSERT INTO hospital_doctors (hospital_id, doctor_id, department_id, affiliation_status)
         VALUES ($1, $2, $3, 'active')
         ON CONFLICT (hospital_id, doctor_id) DO UPDATE SET department_id = EXCLUDED.department_id, affiliation_status = 'active'
         RETURNING *`,
        [hRes.rows[0].id, b.doctorId, b.departmentId || null]
      );
      await query('UPDATE doctors SET hospital_id = $1 WHERE id = $2', [hRes.rows[0].id, b.doctorId]);
      res.status(201).json({ affiliation: ins.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
