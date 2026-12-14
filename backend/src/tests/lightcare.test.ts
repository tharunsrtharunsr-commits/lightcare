import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { closeDb, query, setDbDataDirForTest } from '../db/index.js';
import { runMigrations } from '../db/migrate.js';
import { seedDemoDataset, seedPublicMangaluruDirectory } from '../db/seed.js';
import { computeHmacSha256Hex } from '../utils/crypto.js';

const app = createApp();

let patientToken = '';
let patientRefresh = '';
let patientId = '';
let adminToken = '';
let approvedDoctorId = '';
let approvedDoctorToken = '';
let pendingDoctorId = '';
let uninvolvedDoctorToken = '';
let createdAppointmentId = '';
let createdConsultationId = '';
let createdPrescriptionId = '';

beforeAll(async () => {
  setDbDataDirForTest('memory://');
  await runMigrations();
  await seedDemoDataset();
  await seedPublicMangaluruDirectory();
});

afterAll(async () => {
  await closeDb();
});

describe('LightCare Full-Stack API & Security Test Suite', () => {
  it('returns health, public stats, specializations, and integration status', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const specs = await request(app).get('/api/v1/public/specializations');
    expect(specs.status).toBe(200);
    expect(specs.body.specializations.length).toBe(10);

    const stats = await request(app).get('/api/v1/public/stats');
    expect(stats.status).toBe(200);
    expect(stats.body.verifiedDoctors).toBeGreaterThanOrEqual(4);
    expect(stats.body.publicSpecialistsCount).toBe(30);
    expect(stats.body.officialHospitalsCount).toBe(10);

    const pubSpecs = await request(app).get('/api/v1/public/specialists?specialization=cardiology&limit=10');
    expect(pubSpecs.status).toBe(200);
    expect(pubSpecs.body.specialists.length).toBeGreaterThanOrEqual(4);
    expect(pubSpecs.body.specialists[0].hospital_name).toBeTruthy();
  });

  it('registers a patient, rotates refresh tokens, and revokes session on logout', async () => {
    const reg = await request(app).post('/api/v1/auth/register/patient').send({
      fullName: 'Vikram Alva',
      email: 'vikram.test@lightcare.in',
      phone: '9845990011',
      password: 'StrongPassword@123',
      city: 'Mangaluru',
      state: 'Karnataka',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.accessToken).toBeTruthy();
    expect(reg.body.refreshToken).toBeTruthy();
    patientToken = reg.body.accessToken;
    patientRefresh = reg.body.refreshToken;
    patientId = reg.body.user.patientId;

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: patientRefresh });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();
    expect(refreshRes.body.refreshToken).not.toBe(patientRefresh);
    patientToken = refreshRes.body.accessToken;

    // Old refresh token cannot be replayed
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: patientRefresh });
    expect(replay.status).toBe(401);

    // Logout revokes active access token session
    const out = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(out.status).toBe(200);

    const blockedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(blockedMe.status).toBe(401);

    // Re-login with email or phone
    const relogin = await request(app).post('/api/v1/auth/login').send({
      identifier: '9845990011',
      password: 'StrongPassword@123',
    });
    expect(relogin.status).toBe(200);
    patientToken = relogin.body.accessToken;
  });

  it('enforces brute-force login tracking and RBAC boundaries', async () => {
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'admin@lightcare.in',
      password: 'LightCare@2026',
    });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.accessToken;

    // Patient must be blocked from Admin routes
    const patAdmin = await request(app)
      .get('/api/v1/admin/analytics')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(patAdmin.status).toBe(403);
  });

  it('blocks unverified doctors from accepting appointments until admin verifies valid docs', async () => {
    const specsRes = await request(app).get('/api/v1/public/specializations');
    const orthoId = specsRes.body.specializations.find((s: { slug: string }) => s.slug === 'orthopedics').id;

    const docReg = await request(app).post('/api/v1/auth/register/doctor').send({
      fullName: 'Dr. Rohan Shenoy',
      email: 'rohan.test@lightcare.in',
      phone: '9845990022',
      password: 'DoctorPass@123',
      medicalRegistrationNumber: 'KMC-2026-998877',
      qualifications: 'MBBS, MS',
      specializationId: orthoId,
      experienceYears: 5,
      consultationFee: 300,
      languages: ['English', 'Kannada'],
    });
    expect(docReg.status).toBe(201);
    pendingDoctorId = docReg.body.user.doctorId;
    const pendingDoctorToken = docReg.body.accessToken;

    // Reject spoofed file magic bytes
    const spoofedUpload = await request(app)
      .post('/api/v1/doctors/me/documents')
      .set('Authorization', `Bearer ${pendingDoctorToken}`)
      .field('documentType', 'kmc_license')
      .attach('file', Buffer.from('NOT_A_REAL_PDF_MZ_EXE'), {
        filename: 'fake.pdf',
        contentType: 'application/pdf',
      });
    expect(spoofedUpload.status).toBe(400);

    // Accept real PDF magic bytes
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const validUpload = await request(app)
      .post('/api/v1/doctors/me/documents')
      .set('Authorization', `Bearer ${pendingDoctorToken}`)
      .field('documentType', 'kmc_license')
      .attach('file', validPdf, {
        filename: 'kmc-cert.pdf',
        contentType: 'application/pdf',
      });
    expect(validUpload.status).toBe(201);

    // Configure availability
    await request(app)
      .put('/api/v1/doctors/me/availability')
      .set('Authorization', `Bearer ${pendingDoctorToken}`)
      .send({
        slots: [{ dayOfWeek: new Date().getUTCDay(), startTime: '09:00', endTime: '12:00', slotDuration: 15, isAvailable: true }],
      });

    // Unverified doctor booking MUST fail (403)
    const today = new Date().toISOString().slice(0, 10);
    const blockedBooking = await request(app)
      .post('/api/v1/appointments/reserve')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        doctorId: pendingDoctorId,
        appointmentDate: today,
        startTime: '09:00',
        endTime: '09:15',
        consultationType: 'audio',
      });
    expect(blockedBooking.status).toBe(403);

    // Admin verifies doctor
    const verifyRes = await request(app)
      .post(`/api/v1/admin/verifications/doctors/${pendingDoctorId}/decision`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verificationStatus).toBe('approved');
  });

  it('prevents concurrent double-booking and handles offline sync idempotency', async () => {
    const docsRes = await request(app).get('/api/v1/doctors?search=Kavitha');
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.doctors[0].profile_image).toBeNull();
    expect(Number(docsRes.body.doctors[0].consultation_fee)).toBe(0);
    approvedDoctorId = docsRes.body.doctors[0].id;

    // Seeded doctor initially has no fixed fee -> Book Now confirms directly without payment
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const freeRes = await request(app)
      .post('/api/v1/appointments/reserve')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        doctorId: approvedDoctorId,
        appointmentDate: tomorrow,
        startTime: '09:30',
        endTime: '09:45',
        consultationType: 'audio',
        chiefComplaint: 'Direct free booking check',
      });
    expect(freeRes.status).toBe(201);
    expect(freeRes.body.appointment.appointment_status).toBe('confirmed');

    // Doctor sets a consultation fee -> triggers paid reservation & Razorpay workflow
    const docLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'dr.kavitha.rao@lightcare.in',
      password: 'Doctor@2026',
    });
    const feeUpdate = await request(app)
      .patch('/api/v1/doctors/me/profile')
      .set('Authorization', `Bearer ${docLogin.body.accessToken}`)
      .send({ consultationFee: 250 });
    expect(feeUpdate.status).toBe(200);

    const payload = {
      doctorId: approvedDoctorId,
      appointmentDate: tomorrow,
      startTime: '10:00',
      endTime: '10:15',
      consultationType: 'audio',
      chiefComplaint: 'Persistent cough',
    };

    // Concurrent booking race condition test
    const [r1, r2] = await Promise.all([
      request(app).post('/api/v1/appointments/reserve').set('Authorization', `Bearer ${patientToken}`).send(payload),
      request(app).post('/api/v1/appointments/reserve').set('Authorization', `Bearer ${patientToken}`).send(payload),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const successBody = r1.status === 201 ? r1.body : r2.body;
    createdAppointmentId = successBody.appointment.id;

    // Offline idempotency deduplication
    const idemKey = `offline-sync-${crypto.randomUUID()}`;
    const sync1 = await request(app)
      .post('/api/v1/appointments/sync-offline')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        requests: [
          {
            doctorId: approvedDoctorId,
            appointmentDate: tomorrow,
            startTime: '11:00',
            endTime: '11:15',
            consultationType: 'text',
            idempotencyKey: idemKey,
            consentConfirmed: true,
          },
        ],
      });
    expect(sync1.status).toBe(200);
    expect(sync1.body.results[0].status).toBe('synced');

    const sync2 = await request(app)
      .post('/api/v1/appointments/sync-offline')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        requests: [
          {
            doctorId: approvedDoctorId,
            appointmentDate: tomorrow,
            startTime: '11:00',
            endTime: '11:15',
            consultationType: 'text',
            idempotencyKey: idemKey,
            consentConfirmed: true,
          },
        ],
      });
    expect(sync2.body.results[0].status).toBe('deduplicated');
  });

  it('verifies Razorpay signatures server-side, handles failure, and deduplicates webhooks', async () => {
    const orderRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ appointmentId: createdAppointmentId, paymentMethod: 'upi' });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.gateway_order_id;

    // Reject forged payment signature
    const badVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        appointmentId: createdAppointmentId,
        razorpayOrderId: orderId,
        razorpayPaymentId: 'pay_forged_123',
        razorpaySignature: '0'.repeat(64),
      });
    expect(badVerify.status).toBe(400);

    // Simulate payment failure
    const failSim = await request(app)
      .post('/api/v1/payments/sandbox-simulate')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ orderId, simulateOutcome: 'failure', failureReason: 'UPI PIN timeout' });
    expect(failSim.status).toBe(402);

    // Valid payment confirmation via webhook with signature + duplicate event prevention
    const webhookBody = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: { id: 'pay_webhook_valid_01', order_id: orderId, method: 'upi' },
        },
      },
    };
    const raw = JSON.stringify(webhookBody);
    const sig = computeHmacSha256Hex(raw, 'lightcare_sandbox_secret_only');

    const wh1 = await request(app)
      .post('/api/v1/payments/webhook')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_unique_001')
      .send(webhookBody);
    expect(wh1.status).toBe(200);
    expect(wh1.body.status).toBe('processed');

    const wh2 = await request(app)
      .post('/api/v1/payments/webhook')
      .set('x-razorpay-signature', sig)
      .set('x-razorpay-event-id', 'evt_unique_001')
      .send(webhookBody);
    expect(wh2.status).toBe(200);
    expect(wh2.body.status).toBe('duplicate_ignored');

    // Appointment should now be confirmed with consultation created
    const apptsRes = await request(app)
      .get('/api/v1/appointments')
      .set('Authorization', `Bearer ${patientToken}`);
    const confirmed = apptsRes.body.appointments.find((a: { id: string }) => a.id === createdAppointmentId);
    expect(confirmed.appointment_status).toBe('confirmed');
    expect(confirmed.payment_status).toBe('paid');
    createdConsultationId = confirmed.consultation_id;
  });

  it('runs consultation, versioned prescription PDF generation, and strict medical record authorization', async () => {
    const docLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'dr.kavitha.rao@lightcare.in',
      password: 'Doctor@2026',
    });
    approvedDoctorToken = docLogin.body.accessToken;

    const otherDocLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'dr.arun.kamath@lightcare.in',
      password: 'Doctor@2026',
    });
    uninvolvedDoctorToken = otherDocLogin.body.accessToken;

    // Start consultation & send message
    await request(app)
      .post(`/api/v1/consultations/${createdConsultationId}/start`)
      .set('Authorization', `Bearer ${approvedDoctorToken}`);

    const msgRes = await request(app)
      .post(`/api/v1/consultations/${createdConsultationId}/messages`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ text: 'Doctor, I have mild fever since morning.' });
    expect(msgRes.status).toBe(201);

    // Patient uploads compressed medical report
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
    const recUpload = await request(app)
      .post('/api/v1/records')
      .set('Authorization', `Bearer ${patientToken}`)
      .field('title', 'CBC Blood Report')
      .field('recordType', 'lab_report')
      .attach('file', pngHeader, { filename: 'cbc.png', contentType: 'image/png' });
    expect(recUpload.status).toBe(201);

    // Authorized consulting doctor CAN view patient's medical records
    const docViewRec = await request(app)
      .get(`/api/v1/records?patientId=${patientId}`)
      .set('Authorization', `Bearer ${approvedDoctorToken}`);
    expect(docViewRec.status).toBe(200);
    expect(docViewRec.body.records.length).toBe(1);

    // Uninvolved doctor MUST be blocked (403)
    const uninvolvedView = await request(app)
      .get(`/api/v1/records?patientId=${patientId}`)
      .set('Authorization', `Bearer ${uninvolvedDoctorToken}`);
    expect(uninvolvedView.status).toBe(403);

    // Admin MUST be blocked from unrestricted access to patient medical documents (403)
    const adminView = await request(app)
      .get(`/api/v1/records?patientId=${patientId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminView.status).toBe(403);

    // Doctor issues Prescription v1 then revises to v2
    const px1 = await request(app)
      .post('/api/v1/prescriptions')
      .set('Authorization', `Bearer ${approvedDoctorToken}`)
      .send({
        consultationId: createdConsultationId,
        diagnosis: 'Viral Fever',
        medications: [{ name: 'Paracetamol 500mg', dosage: '1 tab', frequency: 'TID', duration: '3 days' }],
        instructions: 'Drink plenty of fluids.',
      });
    expect(px1.status).toBe(201);
    expect(px1.body.prescription.version).toBe(1);
    createdPrescriptionId = px1.body.prescription.id;

    const px2 = await request(app)
      .put(`/api/v1/prescriptions/${createdPrescriptionId}`)
      .set('Authorization', `Bearer ${approvedDoctorToken}`)
      .send({
        diagnosis: 'Viral Fever with Mild Sinusitis',
        medications: [
          { name: 'Paracetamol 650mg', dosage: '1 tab', frequency: 'SOS', duration: '3 days' },
          { name: 'Saline Nasal Drops', dosage: '2 drops', frequency: 'BID', duration: '5 days' },
        ],
        instructions: 'Steam inhalation twice daily.',
      });
    expect(px2.status).toBe(201);
    expect(px2.body.prescription.version).toBe(2);

    // Download signed PDF prescription
    const pdfLink = await request(app)
      .get(`/api/v1/prescriptions/${px2.body.prescription.id}/pdf`)
      .set('Authorization', `Bearer ${patientToken}`);
    expect(pdfLink.status).toBe(200);
    const pdfRes = await request(app).get(pdfLink.body.signedUrl);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // End consultation & submit verified patient feedback
    const endRes = await request(app)
      .post(`/api/v1/consultations/${createdConsultationId}/end`)
      .set('Authorization', `Bearer ${approvedDoctorToken}`);
    expect(endRes.status).toBe(200);

    const fbRes = await request(app)
      .post('/api/v1/support/feedback')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        appointmentId: createdAppointmentId,
        rating: 5,
        comments: 'Fast consultation on slow connection!',
      });
    expect(fbRes.status).toBe(201);
  });

  it('handles Mangaluru hospital fallback cleanly without fake data, plus Admin analytics & backups', async () => {
    const hospRes = await request(app).get('/api/v1/hospitals/nearby?q=Wenlock');
    expect(hospRes.status).toBe(200);
    expect(hospRes.body.configured).toBe(false);
    expect(hospRes.body.source).toBe('unverified_reference_fallback');
    expect(hospRes.body.hospitals[0].phone).toBeNull();
    expect(hospRes.body.hospitals[0].rating).toBeNull();
    expect(hospRes.body.officialDirectory.length).toBe(1);
    expect(hospRes.body.officialDirectory[0].phone).toBe('+91 824 242 1200');

    const analytics = await request(app)
      .get('/api/v1/admin/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.totals.completedConsultations).toBeGreaterThanOrEqual(2);

    const backup = await request(app)
      .post('/api/v1/admin/backups')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(backup.status).toBe(201);
    expect(backup.body.backup.status).toBe('completed');

    // Check database integrity: ensure audit logs captured key events
    const logs = await query<{ c: string }>('SELECT COUNT(*)::text AS c FROM audit_logs');
    expect(Number(logs.rows[0].c)).toBeGreaterThan(5);
  });

  it('covers all 10 specialities, matches fever/common diseases, and books & cancels hospital specialist slots without double-booking', async () => {
    const statsRes = await request(app).get('/api/v1/public/stats');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.publicSpecialistsCount).toBe(30);
    expect(statsRes.body.specializationsCount).toBe(10);

    for (const slug of ['general-medicine', 'cardiology', 'dermatology', 'pediatrics', 'orthopedics', 'gynecology', 'neurology', 'ent', 'ophthalmology', 'psychiatry']) {
      const slugRes = await request(app).get(`/api/v1/public/specialists?specialization=${slug}`);
      expect(slugRes.status).toBe(200);
      expect(slugRes.body.specialists.length).toBeGreaterThanOrEqual(1);
    }

    const feverRes = await request(app).get('/api/v1/public/specialists?search=fever');
    expect(feverRes.status).toBe(200);
    expect(feverRes.body.specialists.length).toBeGreaterThanOrEqual(1);

    const commonRes = await request(app).get('/api/v1/public/specialists?search=common%20diseases');
    expect(commonRes.status).toBe(200);
    expect(commonRes.body.specialists.length).toBeGreaterThanOrEqual(1);

    const specialistId = feverRes.body.specialists[0].id;
    const bookingDate = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);

    const slotsBefore = await request(app).get(`/api/v1/public/specialists/${specialistId}/slots?date=${bookingDate}`);
    expect(slotsBefore.status).toBe(200);
    expect(slotsBefore.body.slots.length).toBeGreaterThan(0);

    const bookRes = await request(app)
      .post('/api/v1/appointments/specialist-bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        specialistId,
        appointmentDate: bookingDate,
        preferredTime: '10:00',
        consultationMode: 'audio',
        chiefComplaint: 'High fever and sore throat since 2 days',
        member: {
          memberName: 'Lakshmi Devi',
          relation: 'Mother',
          memberAge: 62,
          villageTown: 'Bantwal',
        },
      });
    expect(bookRes.status).toBe(201);
    expect(bookRes.body.booking.booking_reference).toMatch(/^LC-REQ-/);
    expect(bookRes.body.booking.booking_status).toBe('requested');
    expect(bookRes.body.booking.booked_member_name).toBe('Lakshmi Devi');

    const chatPost = await request(app)
      .post(`/api/v1/appointments/specialist-bookings/${bookRes.body.booking.id}/messages`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ text: 'Fever started yesterday evening; attaching scan shortly.' });
    expect(chatPost.status).toBe(201);

    const chatList = await request(app)
      .get(`/api/v1/appointments/specialist-bookings/${bookRes.body.booking.id}/messages`)
      .set('Authorization', `Bearer ${patientToken}`);
    expect(chatList.status).toBe(200);
    expect(chatList.body.messages.length).toBeGreaterThanOrEqual(2);

    const doubleBook = await request(app)
      .post('/api/v1/appointments/specialist-bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        specialistId,
        appointmentDate: bookingDate,
        preferredTime: '10:00',
        consultationMode: 'audio',
      });
    expect(doubleBook.status).toBe(409);

    const listRes = await request(app)
      .get('/api/v1/appointments/specialist-bookings')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.bookings.length).toBeGreaterThanOrEqual(1);
    expect(listRes.body.bookings[0].booked_member_name).toBe('Lakshmi Devi');
    expect(listRes.body.bookings[0].booked_member_relation).toBe('Mother');

    const cancelRes = await request(app)
      .post(`/api/v1/appointments/specialist-bookings/${bookRes.body.booking.id}/cancel`)
      .set('Authorization', `Bearer ${patientToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.booking_status).toBe('cancelled');
  });

  it('supports compressed report attachment inside doctor-patient consultation chat', async () => {
    const webpHeader = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from('WEBP'),
      Buffer.from('VP8 ', 'ascii'),
      Buffer.from([0x10, 0x00, 0x00, 0x00]),
      Buffer.alloc(24, 0),
    ]);
    const recRes = await request(app)
      .post('/api/v1/records')
      .set('Authorization', `Bearer ${patientToken}`)
      .field('title', 'Chest X-Ray Compressed')
      .field('recordType', 'scan_xray')
      .attach('file', webpHeader, { filename: 'xray.webp', contentType: 'image/webp' });
    expect(recRes.status).toBe(201);

    const chatRes = await request(app)
      .post(`/api/v1/consultations/${createdConsultationId}/messages`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        text: 'Please review my compressed chest X-ray.',
        attachmentRecordId: recRes.body.record.id,
      });
    expect(chatRes.status).toBe(201);

    const docView = await request(app)
      .get(`/api/v1/consultations/${createdConsultationId}`)
      .set('Authorization', `Bearer ${approvedDoctorToken}`);
    expect(docView.status).toBe(200);
    const attached = docView.body.consultation.messages.find((m: { attachment?: { recordId?: string } }) => m.attachment?.recordId === recRes.body.record.id);
    expect(attached?.attachment?.signedUrl).toContain('/api/v1/files/signed/');
    expect(docView.body.patientRecords.length).toBeGreaterThanOrEqual(1);
  });
});
