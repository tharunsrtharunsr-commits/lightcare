import http from 'node:http';
import request from 'supertest';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { closeDb, setDbDataDirForTest } from '../db/index.js';
import { runMigrations } from '../db/migrate.js';
import { seedDemoDataset } from '../db/seed.js';
import { computeHmacSha256Hex } from '../utils/crypto.js';
import { attachSignalingServer } from '../ws/signaling.js';

let server: http.Server;
let baseUrl = '';
let wsUrl = '';

beforeAll(async () => {
  setDbDataDirForTest('memory://');
  await runMigrations();
  await seedDemoDataset();

  const app = createApp();
  server = http.createServer(app);
  attachSignalingServer(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
  wsUrl = `ws://127.0.0.1:${addr.port}/ws/signaling`;
});

afterAll(async () => {
  if (server?.listening) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await closeDb();
});

describe('LightCare End-to-End Patient Booking, WebRTC Signaling, Refund & Hospital Portal Journey', () => {
  it('completes the full patient journey including real WebSocket SDP signaling and cancellation refund', async () => {
    // 1. Register Patient
    const regPat = await request(baseUrl).post('/api/v1/auth/register/patient').send({
      fullName: 'Deepa Karkera',
      email: 'deepa.e2e@lightcare.in',
      phone: '9845887701',
      password: 'PatientE2E@2026',
      city: 'Mangaluru',
      existingConditions: 'Mild Asthma',
      allergies: 'Dust',
    });
    expect(regPat.status).toBe(201);
    const patToken = regPat.body.accessToken;
    const patId = regPat.body.user.patientId;

    // 2. Discover Verified Doctor without stock portrait or fixed price
    const docs = await request(baseUrl).get('/api/v1/doctors?specialization=general-medicine');
    expect(docs.status).toBe(200);
    expect(docs.body.doctors.length).toBeGreaterThanOrEqual(1);
    expect(docs.body.doctors[0].profile_image).toBeNull();
    expect(Number(docs.body.doctors[0].consultation_fee)).toBe(0);
    const doctorId = docs.body.doctors[0].id;

    // 3. Check available slots for tomorrow
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const slotsRes = await request(baseUrl).get(`/api/v1/doctors/${doctorId}/slots?date=${tomorrow}`);
    expect(slotsRes.status).toBe(200);
    const openSlots = slotsRes.body.slots.filter((s: { available: boolean }) => s.available);
    expect(openSlots.length).toBeGreaterThanOrEqual(3);

    // 3b. Verify Book Now confirms directly without fixed price on seeded free doctor
    const freeBooking = await request(baseUrl)
      .post('/api/v1/appointments/reserve')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        doctorId,
        appointmentDate: tomorrow,
        startTime: openSlots[2].startTime,
        endTime: openSlots[2].endTime,
        consultationType: 'audio',
        chiefComplaint: 'Direct no-fee booking verification',
      });
    expect(freeBooking.status).toBe(201);
    expect(freeBooking.body.appointment.appointment_status).toBe('confirmed');

    // Doctor sets a consultation fee explicitly -> enables paid reservation & Razorpay workflow
    const docLogin = await request(baseUrl).post('/api/v1/auth/login').send({
      identifier: 'dr.kavitha.rao@lightcare.in',
      password: 'Doctor@2026',
    });
    const docToken = docLogin.body.accessToken;
    await request(baseUrl)
      .patch('/api/v1/doctors/me/profile')
      .set('Authorization', `Bearer ${docToken}`)
      .send({ consultationFee: 250 });

    // 4. Reserve Slot #1 -> Create Razorpay Order -> Verify Signature -> Join WebRTC Signaling
    const res1 = await request(baseUrl)
      .post('/api/v1/appointments/reserve')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        doctorId,
        appointmentDate: tomorrow,
        startTime: openSlots[0].startTime,
        endTime: openSlots[0].endTime,
        consultationType: 'audio',
        chiefComplaint: 'Wheezing during monsoon',
      });
    expect(res1.status).toBe(201);
    const appt1Id = res1.body.appointment.id;

    const order1 = await request(baseUrl)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${patToken}`)
      .send({ appointmentId: appt1Id, paymentMethod: 'upi' });
    expect(order1.status).toBe(201);
    const gwOrderId = order1.body.order.gateway_order_id;
    const payId = 'pay_e2e_valid_991';
    const sig = computeHmacSha256Hex(`${gwOrderId}|${payId}`, 'lightcare_sandbox_secret_only');

    const verified = await request(baseUrl)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        appointmentId: appt1Id,
        razorpayOrderId: gwOrderId,
        razorpayPaymentId: payId,
        razorpaySignature: sig,
        paymentMethod: 'upi',
      });
    expect(verified.status).toBe(200);
    expect(verified.body.verified).toBe(true);

    const appts = await request(baseUrl)
      .get('/api/v1/appointments')
      .set('Authorization', `Bearer ${patToken}`);
    const consultationId = appts.body.appointments.find((a: { id: string; consultation_id?: string }) => a.id === appt1Id)?.consultation_id;
    expect(consultationId).toBeTruthy();

    // 5. Doctor Inspects Authorized Patient Medical Summary + Real WebSocket SDP Relay

    const summaryRes = await request(baseUrl)
      .get(`/api/v1/patients/${patId}/medical-summary`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.summary.existing_conditions).toBe('Mild Asthma');

    const wsPat = new WebSocket(`${wsUrl}?token=${encodeURIComponent(patToken)}&consultationId=${consultationId}`);
    const wsDoc = new WebSocket(`${wsUrl}?token=${encodeURIComponent(docToken)}&consultationId=${consultationId}`);

    const relayedOffer = await new Promise<{ type: string; sdp?: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WebSocket signaling timeout')), 8000);
      let readyCount = 0;
      const trySend = () => {
        readyCount++;
        if (readyCount === 2) {
          wsPat.send(JSON.stringify({ type: 'webrtc-offer', sdp: 'v=0-mock-sdp' }));
        }
      };
      wsPat.on('open', trySend);
      wsDoc.on('open', trySend);
      wsDoc.on('message', (data) => {
        const parsed = JSON.parse(data.toString()) as { type: string; sdp?: string };
        if (parsed.type === 'webrtc-offer') {
          clearTimeout(timer);
          resolve(parsed);
        }
      });
    });
    expect(relayedOffer.sdp).toBe('v=0-mock-sdp');
    wsPat.close();
    wsDoc.close();

    // 6. Book Slot #2 -> Pay via Sandbox Simulator -> Cancel -> Verify Automatic Refund
    const res2 = await request(baseUrl)
      .post('/api/v1/appointments/reserve')
      .set('Authorization', `Bearer ${patToken}`)
      .send({
        doctorId,
        appointmentDate: tomorrow,
        startTime: openSlots[1].startTime,
        endTime: openSlots[1].endTime,
        consultationType: 'text',
      });
    expect(res2.status).toBe(201);
    const appt2Id = res2.body.appointment.id;

    const order2 = await request(baseUrl)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${patToken}`)
      .send({ appointmentId: appt2Id, paymentMethod: 'card' });
    const simPay = await request(baseUrl)
      .post('/api/v1/payments/sandbox-simulate')
      .set('Authorization', `Bearer ${patToken}`)
      .send({ orderId: order2.body.order.gateway_order_id, paymentMethod: 'card', simulateOutcome: 'success' });
    expect(simPay.status).toBe(200);

    const cancelRes = await request(baseUrl)
      .post(`/api/v1/appointments/${appt2Id}/cancel`)
      .set('Authorization', `Bearer ${patToken}`)
      .send({ reason: 'Schedule conflict' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.appointment.appointment_status).toBe('cancelled');
    expect(cancelRes.body.appointment.payment_status).toBe('refunded');

    // 7. Hospital Portal Workflow
    const hospReg = await request(baseUrl).post('/api/v1/auth/register/hospital').send({
      fullName: 'Coastal Care Coordinator',
      email: 'coastal.hosp@lightcare.in',
      phone: '9845887799',
      password: 'Hospital@2026',
      hospitalName: 'Coastal Rural Clinic Surathkal',
      address: 'NH-66 Surathkal, Mangaluru',
    });
    expect(hospReg.status).toBe(201);
    const hospToken = hospReg.body.accessToken;
    const hospId = hospReg.body.user.hospitalId;

    const deptRes = await request(baseUrl)
      .post('/api/v1/hospitals/me/departments')
      .set('Authorization', `Bearer ${hospToken}`)
      .send({ departmentName: 'Community Pediatrics', description: 'Child wellness' });
    expect(deptRes.status).toBe(201);

    const adminLogin = await request(baseUrl).post('/api/v1/auth/login').send({
      identifier: 'admin@lightcare.in',
      password: 'LightCare@2026',
    });
    const hospApprove = await request(baseUrl)
      .post(`/api/v1/admin/verifications/hospitals/${hospId}/decision`)
      .set('Authorization', `Bearer ${adminLogin.body.accessToken}`)
      .send({ decision: 'approved', emergencyVerified: true });
    expect(hospApprove.status).toBe(200);
  });
});
