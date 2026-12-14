import bcrypt from 'bcryptjs';
import { pathToFileURL } from 'node:url';
import { initDb, query, withTransaction } from './index.js';
import { runMigrations } from './migrate.js';
import { env } from '../config/env.js';

export const SPECIALIZATIONS_SEED = [
  {
    name: 'General Medicine',
    slug: 'general-medicine',
    description: 'Primary care, fever, cold, cough, viral flu, common diseases, infections, blood pressure, diabetes, and family health.',
    icon: 'Stethoscope',
  },
  {
    name: 'Cardiology',
    slug: 'cardiology',
    description: 'Heart health, hypertension, chest discomfort evaluation, ECG review, and cardiac follow-ups.',
    icon: 'HeartPulse',
  },
  {
    name: 'Dermatology',
    slug: 'dermatology',
    description: 'Skin rashes, fungal infections, eczema, hair and allergy care using compressed photo review.',
    icon: 'Sparkles',
  },
  {
    name: 'Pediatrics',
    slug: 'pediatrics',
    description: 'Infant & child growth, vaccination advice, childhood fever, nutrition, and pediatric guidance.',
    icon: 'Baby',
  },
  {
    name: 'Orthopedics',
    slug: 'orthopedics',
    description: 'Joint pain, backache, fracture follow-up, arthritis care, and mobility rehabilitation.',
    icon: 'Bone',
  },
  {
    name: 'Gynecology',
    slug: 'gynecology',
    description: 'Maternal wellness, antenatal consultations, menstrual health, and women primary care.',
    icon: 'HeartHandshake',
  },
  {
    name: 'Neurology',
    slug: 'neurology',
    description: 'Migraine, dizziness, neuropathy, epilepsy follow-up, and stroke rehabilitation guidance.',
    icon: 'Brain',
  },
  {
    name: 'ENT',
    slug: 'ent',
    description: 'Ear infections, sinusitis, throat pain, vertigo, and hearing guidance.',
    icon: 'Ear',
  },
  {
    name: 'Ophthalmology',
    slug: 'ophthalmology',
    description: 'Eye redness, vision screening, cataract referral guidance, and diabetic eye check advice.',
    icon: 'Eye',
  },
  {
    name: 'Psychiatry',
    slug: 'psychiatry',
    description: 'Stress, anxiety, sleep disorders, confidential counseling, and mental wellness support.',
    icon: 'Smile',
  },
];

export async function seedSpecializations(): Promise<void> {
  await initDb();
  for (const spec of SPECIALIZATIONS_SEED) {
    await query(
      `INSERT INTO specializations (name, slug, description, icon, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         icon = EXCLUDED.icon`,
      [spec.name, spec.slug, spec.description, spec.icon]
    );
  }
}

export async function seedDemoDataset(): Promise<{ seeded: boolean }> {
  await runMigrations();
  await seedSpecializations();

  const existingUsers = await query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
  if (Number(existingUsers.rows[0]?.count || 0) > 0) {
    return { seeded: false };
  }

  const adminHash = await bcrypt.hash('LightCare@2026', 10);
  const patientHash = await bcrypt.hash('Patient@2026', 10);
  const doctorHash = await bcrypt.hash('Doctor@2026', 10);
  const hospitalHash = await bcrypt.hash('Hospital@2026', 10);

  await withTransaction(async (tx) => {
    const specsRes = await tx.query<{ id: string; slug: string }>('SELECT id, slug FROM specializations');
    const specMap = new Map(specsRes.rows.map((r) => [r.slug, r.id]));

    // 1. Admin user
    const adminRes = await tx.query<{ id: string }>(
      `INSERT INTO users (full_name, email, phone, password_hash, role, email_verified, phone_verified)
       VALUES ($1, $2, $3, $4, 'admin', TRUE, TRUE) RETURNING id`,
      ['Dr. Praveen Alva (Admin)', 'admin@lightcare.in', '9845000001', adminHash]
    );
    const adminUserId = adminRes.rows[0].id;

    // 2. Hospital Admin + Affiliated Tele-Health Hub
    const hospAdminRes = await tx.query<{ id: string }>(
      `INSERT INTO users (full_name, email, phone, password_hash, role, email_verified, phone_verified)
       VALUES ($1, $2, $3, $4, 'hospital_admin', TRUE, TRUE) RETURNING id`,
      ['Mangaluru Tele-Health Coordinator', 'hospital.admin@lightcare.in', '9845334401', hospitalHash]
    );
    const hospAdminId = hospAdminRes.rows[0].id;

    const hospRes = await tx.query<{ id: string }>(
      `INSERT INTO hospitals (admin_user_id, name, address, city, state, pincode, latitude, longitude, hospital_type, emergency_verified, verification_status)
       VALUES ($1, $2, $3, 'Mangaluru', 'Karnataka', '575001', 12.8705, 74.8426, 'teleclinic_hub', FALSE, 'approved')
       RETURNING id`,
      [hospAdminId, 'Mangaluru Community Tele-Health Hub', 'Hampankatta Circle, Mangaluru']
    );
    const hubHospitalId = hospRes.rows[0].id;

    const deptGm = await tx.query<{ id: string }>(
      `INSERT INTO hospital_departments (hospital_id, department_name, description)
       VALUES ($1, 'Primary Rural Telemedicine', '2G/3G accessible outpatient tele-consultations') RETURNING id`,
      [hubHospitalId]
    );

    // 3. Patients (Mangaluru & rural Dakshina Kannada)
    const pat1User = await tx.query<{ id: string }>(
      `INSERT INTO users (full_name, email, phone, password_hash, role, email_verified, phone_verified)
       VALUES ($1, $2, $3, $4, 'patient', TRUE, TRUE) RETURNING id`,
      ['Asha Shetty', 'asha.shetty@lightcare.in', '9845112201', patientHash]
    );
    const pat1Res = await tx.query<{ id: string }>(
      `INSERT INTO patients (user_id, date_of_birth, gender, blood_group, address, city, state, pincode, existing_conditions, allergies, medical_history, emergency_contact_name, emergency_contact_phone)
       VALUES ($1, '1988-05-14', 'Female', 'O+', 'Bejai Main Road', 'Mangaluru', 'Karnataka', '575004', 'Mild Hypertension', 'Penicillin', 'Managed on low-salt diet since 2023', 'Raghavendra Shetty', '9845112299')
       RETURNING id`,
      [pat1User.rows[0].id]
    );
    const patient1Id = pat1Res.rows[0].id;

    const pat2User = await tx.query<{ id: string }>(
      `INSERT INTO users (full_name, email, phone, password_hash, role, email_verified, phone_verified)
       VALUES ($1, $2, $3, $4, 'patient', TRUE, TRUE) RETURNING id`,
      ['Ramesh Poojary', 'ramesh.poojary@lightcare.in', '9845112202', patientHash]
    );
    await tx.query(
      `INSERT INTO patients (user_id, date_of_birth, gender, blood_group, address, city, state, pincode, existing_conditions, allergies, medical_history, emergency_contact_name, emergency_contact_phone)
       VALUES ($1, '1976-11-02', 'Male', 'B+', 'Belvai Village Post, Moodbidri', 'Mangaluru', 'Karnataka', '574213', 'Type 2 Diabetes', 'None reported', 'Annual HbA1c monitoring', 'Lakshmi Poojary', '9845112288')`,
      [pat2User.rows[0].id]
    );

    // 4. Doctors (4 approved + 1 pending verification)
    const doctorsInput = [
      {
        fullName: 'Dr. Kavitha Rao',
        email: 'dr.kavitha.rao@lightcare.in',
        phone: '9845223301',
        regNo: 'KMC-2016-041892',
        qualifications: 'MBBS, MD (General Medicine)',
        specSlug: 'general-medicine',
        exp: 10,
        fee: 0,
        languages: ['English', 'Kannada', 'Tulu', 'Hindi'],
        bio: 'Senior primary care physician serving urban Mangaluru and rural Dakshina Kannada villages with low-bandwidth audio & text consultations.',
        status: 'approved',
        image: null,
        hospitalId: hubHospitalId,
      },
      {
        fullName: 'Dr. Arun Kamath',
        email: 'dr.arun.kamath@lightcare.in',
        phone: '9845223302',
        regNo: 'KMC-2012-028411',
        qualifications: 'MBBS, MD, DM (Cardiology)',
        specSlug: 'cardiology',
        exp: 14,
        fee: 0,
        languages: ['English', 'Kannada', 'Konkani', 'Tulu'],
        bio: 'Preventive cardiologist specializing in hypertension management, ECG interpretation, and post-discharge cardiac counseling.',
        status: 'approved',
        image: null,
        hospitalId: hubHospitalId,
      },
      {
        fullName: "Dr. Meera D'Souza",
        email: 'dr.meera.dsouza@lightcare.in',
        phone: '9845223303',
        regNo: 'KMC-2018-053109',
        qualifications: 'MBBS, MD (Pediatrics)',
        specSlug: 'pediatrics',
        exp: 8,
        fee: 0,
        languages: ['English', 'Konkani', 'Kannada', 'Tulu'],
        bio: 'Child health specialist supporting parents in coastal Karnataka with immunization guidance, fever triage, and pediatric nutrition.',
        status: 'approved',
        image: null,
        hospitalId: null,
      },
      {
        fullName: 'Dr. Nikhil Pai',
        email: 'dr.nikhil.pai@lightcare.in',
        phone: '9845223304',
        regNo: 'KMC-2019-061742',
        qualifications: 'MBBS, DDVL (Dermatology)',
        specSlug: 'dermatology',
        exp: 7,
        fee: 0,
        languages: ['English', 'Kannada', 'Tulu'],
        bio: 'Dermatologist focused on coastal humidity skin conditions, fungal care, and low-data photo triage.',
        status: 'approved',
        image: null,
        hospitalId: null,
      },
      {
        fullName: 'Dr. Suresh Bhat',
        email: 'dr.suresh.bhat@lightcare.in',
        phone: '9845223305',
        regNo: 'KMC-2023-091234',
        qualifications: 'MBBS, MS (Orthopedics)',
        specSlug: 'orthopedics',
        exp: 4,
        fee: 0,
        languages: ['English', 'Kannada'],
        bio: 'Orthopedic consultant awaiting Karnataka Medical Council document review before opening patient slots.',
        status: 'pending',
        image: null,
        hospitalId: null,
      },
    ];

    let kavithaDoctorId = '';

    for (const d of doctorsInput) {
      const uRes = await tx.query<{ id: string }>(
        `INSERT INTO users (full_name, email, phone, password_hash, role, email_verified, phone_verified)
         VALUES ($1, $2, $3, $4, 'doctor', TRUE, TRUE) RETURNING id`,
        [d.fullName, d.email, d.phone, doctorHash]
      );
      const specId = specMap.get(d.specSlug)!;
      const docRes = await tx.query<{ id: string }>(
        `INSERT INTO doctors (user_id, medical_registration_number, qualifications, specialization_id, experience_years, consultation_fee, languages, bio, profile_image, verification_status, hospital_id, is_online_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE) RETURNING id`,
        [
          uRes.rows[0].id,
          d.regNo,
          d.qualifications,
          specId,
          d.exp,
          d.fee,
          d.languages,
          d.bio,
          d.image,
          d.status,
          d.hospitalId,
        ]
      );
      const doctorId = docRes.rows[0].id;
      if (d.email === 'dr.kavitha.rao@lightcare.in') {
        kavithaDoctorId = doctorId;
      }

      if (d.hospitalId) {
        await tx.query(
          `INSERT INTO hospital_doctors (hospital_id, doctor_id, department_id, affiliation_status)
           VALUES ($1, $2, $3, 'active')`,
          [d.hospitalId, doctorId, deptGm.rows[0].id]
        );
      }

      await tx.query(
        `INSERT INTO doctor_documents (doctor_id, document_type, secure_storage_path, original_filename, mime_type, file_size, verification_status, reviewed_by, reviewed_at)
         VALUES ($1, 'medical_registration_certificate', $2, $3, 'application/pdf', 1024, $4, $5, $6)`,
        [
          doctorId,
          `seed-doc-${d.regNo}.pdf`,
          `${d.regNo}-certificate.pdf`,
          d.status === 'approved' ? 'approved' : 'pending',
          d.status === 'approved' ? adminUserId : null,
          d.status === 'approved' ? new Date().toISOString() : null,
        ]
      );

      if (d.status === 'approved') {
        for (let day = 0; day <= 6; day++) {
          await tx.query(
            `INSERT INTO availability (doctor_id, day_of_week, start_time, end_time, slot_duration, is_available)
             VALUES ($1, $2, '09:00', '13:00', 15, TRUE), ($1, $2, '16:00', '20:00', 15, TRUE)`,
            [doctorId, day]
          );
        }
      }
    }

    // 5. Historical completed appointment + verified review + prescription
    const pastDate = new Date(Date.now() - 3 * 86400_000).toISOString().slice(0, 10);
    const apptRes = await tx.query<{ id: string }>(
      `INSERT INTO appointments (patient_id, doctor_id, appointment_date, start_time, end_time, consultation_type, appointment_status, payment_status, consultation_fee, booking_reference, chief_complaint)
       VALUES ($1, $2, $3, '10:00', '10:15', 'audio', 'completed', 'paid', 250.00, 'LC-SEED-1001', 'Seasonal viral fever and mild cough')
       RETURNING id`,
      [patient1Id, kavithaDoctorId, pastDate]
    );
    const apptId = apptRes.rows[0].id;

    const payRes = await tx.query<{ id: string }>(
      `INSERT INTO payments (patient_id, appointment_id, gateway_name, gateway_order_id, gateway_payment_id, amount, currency, payment_method, payment_status, receipt_number, gateway_signature_verified)
       VALUES ($1, $2, 'razorpay', 'order_seed_1001', 'pay_seed_1001', 250.00, 'INR', 'upi', 'captured', 'RCP-LC-1001', TRUE)
       RETURNING id`,
      [patient1Id, apptId]
    );
    await tx.query('UPDATE appointments SET payment_id = $1 WHERE id = $2', [payRes.rows[0].id, apptId]);

    const consultRes = await tx.query<{ id: string }>(
      `INSERT INTO consultations (appointment_id, patient_id, doctor_id, consultation_type, consultation_status, started_at, ended_at, consultation_notes, follow_up_date, messages)
       VALUES ($1, $2, $3, 'audio', 'ended', NOW() - INTERVAL '3 days', NOW() - INTERVAL '3 days' + INTERVAL '14 minutes', 'Upper respiratory viral syndrome. Hydrate well, monitor temperature.', CURRENT_DATE + INTERVAL '5 days', $4::jsonb)
       RETURNING id`,
      [
        apptId,
        patient1Id,
        kavithaDoctorId,
        JSON.stringify([
          {
            id: 'msg-1',
            senderRole: 'patient',
            senderName: 'Asha Shetty',
            text: 'Namaskara Doctor, I have had mild fever since yesterday evening.',
            sentAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
          },
          {
            id: 'msg-2',
            senderRole: 'doctor',
            senderName: 'Dr. Kavitha Rao',
            text: 'Namaskara Asha. Audio clarity is good. Take warm fluids and follow the prescription sent.',
            sentAt: new Date(Date.now() - 3 * 86400_000 + 60000).toISOString(),
          },
        ]),
      ]
    );

    await tx.query(
      `INSERT INTO prescriptions (consultation_id, patient_id, doctor_id, diagnosis, medication_details, instructions, follow_up_date, doctor_digital_signature, version, is_latest)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, CURRENT_DATE + INTERVAL '5 days', $7, 1, TRUE)`,
      [
        consultRes.rows[0].id,
        patient1Id,
        kavithaDoctorId,
        'Acute Viral Upper Respiratory Infection',
        JSON.stringify([
          { name: 'Paracetamol 650mg', dosage: '1 tablet', frequency: 'SOS (Max 3 times/day if fever > 100 F)', duration: '3 days' },
          { name: 'Cetirizine 10mg', dosage: '1 tablet', frequency: 'Once daily at bedtime', duration: '5 days' },
        ]),
        'Warm saline gargles twice daily. Seek in-person care if breathlessness or high persistent fever develops.',
        'Dr. Kavitha Rao (KMC-2016-041892)',
      ]
    );

    await tx.query(
      `INSERT INTO feedback (patient_id, doctor_id, appointment_id, rating, comments)
       VALUES ($1, $2, $3, 5, 'Audio call connected smoothly even on weak 3G near Bejai. Clear advice in Kannada.')`,
      [patient1Id, kavithaDoctorId, apptId]
    );
    await tx.query(
      `INSERT INTO doctor_reviews (patient_id, doctor_id, appointment_id, rating, review, moderation_status)
       VALUES ($1, $2, $3, 5, 'Audio call connected smoothly even on weak 3G near Bejai. Clear advice in Kannada.', 'approved')`,
      [patient1Id, kavithaDoctorId, apptId]
    );

    await tx.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
       VALUES ($1, 'SEED_INITIALIZED', 'system', 'lightcare', $2::jsonb)`,
      [adminUserId, JSON.stringify({ environment: env.nodeEnv })]
    );
  });

  return { seeded: true };
}

export const OFFICIAL_MANGALURU_HOSPITALS = [
  {
    slug: 'kmc-hospital-mangaluru',
    name: 'KMC Hospital, Dr. B.R. Ambedkar Circle',
    address: 'Dr. B.R. Ambedkar Circle, Mangalore - 575001, Karnataka',
    pincode: '575001',
    latitude: 12.8698,
    longitude: 74.843,
    phone: '0824 286 5000',
    website: 'https://www.manipalhospitals.com/mangalore/',
    departments: ['Cardiology & CTVS', 'Neurology', 'Paediatrics', 'Orthopaedics', 'Internal Medicine', 'Gastroenterology'],
    hospitalType: 'multi_specialty',
    sourceName: 'Manipal Hospitals Mangalore Official Portal',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/',
  },
  {
    slug: 'aj-hospital-kuntikana',
    name: 'A.J. Hospital & Research Centre',
    address: 'NH - 66, Kuntikana, Mangaluru, Karnataka - 575004',
    pincode: '575004',
    latitude: 12.9041,
    longitude: 74.8495,
    phone: '+91 824 222 5533',
    website: 'https://www.ajhospital.in',
    departments: ['Cardiology', 'General Medicine', 'Orthopaedics', 'Neurology', 'Dermatology', 'Nephrology'],
    hospitalType: 'multi_specialty',
    sourceName: 'A.J. Hospital Official Website',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    slug: 'father-muller-kankanady',
    name: 'Father Muller Medical College Hospital',
    address: "Father Muller's Road, Kankanady, Mangaluru, Karnataka - 575002",
    pincode: '575002',
    latitude: 12.8654,
    longitude: 74.8588,
    phone: '+91 824 223 8000',
    website: 'https://fathermuller.edu.in',
    departments: ['General Medicine', 'Cardiology', 'Dermatology', 'Paediatrics', 'Orthopaedics', 'Neurology', 'ENT'],
    hospitalType: 'medical_college_hospital',
    sourceName: 'Father Muller Official Portal',
    sourceUrl: 'https://fathermuller.edu.in',
  },
  {
    slug: 'indiana-hospital-pumpwell',
    name: 'Indiana Hospital & Heart Institute',
    address: 'Pumpwell, Kankanady Post, Mangaluru, Karnataka - 575002',
    pincode: '575002',
    latitude: 12.8635,
    longitude: 74.8686,
    phone: '0824 288 0880',
    website: 'https://indianahospital.in',
    departments: ['Interventional Cardiology', 'Cardiothoracic Surgery', 'General Medicine', 'Paediatrics', 'Neurology'],
    hospitalType: 'specialty_cardiac',
    sourceName: 'Indiana Hospital Official Website',
    sourceUrl: 'https://indianahospital.in',
  },
  {
    slug: 'wenlock-district-hospital',
    name: 'Government Wenlock District Hospital',
    address: 'Wenlock Road, Hampankatta, Mangaluru, Karnataka - 575001',
    pincode: '575001',
    latitude: 12.8674,
    longitude: 74.8423,
    phone: '+91 824 242 1200',
    website: null,
    departments: ['General Medicine', 'General Surgery', 'Trauma & Emergency', 'District Public Health'],
    hospitalType: 'government_district',
    sourceName: 'District Public Hospital Directory',
    sourceUrl: 'https://dkhfw.in',
  },
  {
    slug: 'scs-hospital-balmatta',
    name: 'S.C.S. Hospital',
    address: 'Balmatta, Bendoorwell Main Road, Mangaluru, Karnataka - 575002',
    pincode: '575002',
    latitude: 12.8742,
    longitude: 74.8508,
    phone: null,
    website: null,
    departments: ['General Surgery', 'Gastroenterology', 'Paediatrics', 'Neurosurgery'],
    hospitalType: 'multi_specialty',
    sourceName: 'Public Healthcare Reference',
    sourceUrl: 'https://www.google.com/maps/search/?api=1&query=SCS+Hospital+Balmatta+Mangaluru',
  },
  {
    slug: 'unity-hospital-kankanady',
    name: 'Unity Hospital',
    address: 'Highlands, Kankanady, Mangaluru, Karnataka - 575002',
    pincode: '575002',
    latitude: 12.8691,
    longitude: 74.857,
    phone: '+91 824 424 5555',
    website: 'https://www.unityhospital.in',
    departments: ['General Medicine', 'Paediatrics & Neonatology', 'Cardiothoracic Surgery', 'Gynaecology', 'Surgical Oncology'],
    hospitalType: 'multi_specialty',
    sourceName: 'Unity Hospital Official Website',
    sourceUrl: 'https://www.unityhospital.in',
  },
  {
    slug: 'ks-hegde-deralakatte',
    name: 'Justice K.S. Hegde Charitable Hospital',
    address: 'University Road, Medical Science Complex, Deralakatte, Mangaluru - 575018, Karnataka',
    pincode: '575018',
    latitude: 12.8117,
    longitude: 74.8834,
    phone: '+91 824 220 4471',
    website: 'https://kshegdehospital.in',
    departments: ['General Medicine', 'Medical Gastroenterology', 'Cardiology', 'Orthopaedics', 'Neurology', 'Dermatology'],
    hospitalType: 'charitable_teaching',
    sourceName: 'K.S. Hegde Hospital / Nitte Official Portal',
    sourceUrl: 'https://kshegdehospital.in',
  },
  {
    slug: 'yenepoya-deralakatte',
    name: 'Yenepoya Medical College Hospital',
    address: 'University Road, Deralakatte, Mangaluru - 575018, Karnataka',
    pincode: '575018',
    latitude: 12.8112,
    longitude: 74.8886,
    phone: '0824 350 6000',
    website: 'https://www.hospital.yenepoya.edu.in',
    departments: ['Interventional Cardiology', 'General Medicine', 'Dermatology', 'Paediatrics', 'Ophthalmology', 'ENT'],
    hospitalType: 'medical_college_hospital',
    sourceName: 'Yenepoya Medical College Hospital Portal',
    sourceUrl: 'https://www.hospital.yenepoya.edu.in',
  },
  {
    slug: 'srinivas-hospital-mukka',
    name: 'Srinivas Hospital',
    address: 'Srinivas Integrated Campus, Srinivas Nagar, Mukka, Surathkal, Mangaluru - 574146, Karnataka',
    pincode: '574146',
    latitude: 13.0252,
    longitude: 74.7924,
    phone: '0824 247 8586',
    website: 'https://srinivashospital.org',
    departments: ['General Medicine', 'General Surgery', 'Paediatrics', 'Orthopaedics', 'Obstetrics & Gynaecology'],
    hospitalType: 'medical_college_hospital',
    sourceName: 'Srinivas Hospital Official Website',
    sourceUrl: 'https://srinivashospital.org',
  },
];

export const PUBLIC_SPECIALISTS_SEED = [
  {
    key: 'kmc-dr-arun-s',
    fullName: 'Dr. Arun S.',
    qualifications: 'MBBS, MD (Internal Medicine), FAIMER Fellow',
    designation: 'Consultant, Internal Medicine',
    specializationSlug: 'general-medicine',
    departmentName: 'Internal Medicine',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Directory',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'kmc-dr-rohit-pai',
    fullName: 'Dr. Rohit Pai',
    qualifications: 'MBBS, MD (Medicine), DM (Neurology)',
    designation: 'Consultant, Neurology',
    specializationSlug: 'neurology',
    departmentName: 'Neurology',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Directory',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'kmc-dr-shivananda-pai',
    fullName: 'Dr. Shivananda Pai',
    qualifications: 'MD, DM (Neurology)',
    designation: 'Consultant, Neurology',
    specializationSlug: 'neurology',
    departmentName: 'Neurology',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Directory',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'kmc-dr-nutan-kamath',
    fullName: 'Dr. Nutan Kamath',
    qualifications: 'Professor, Department of Pediatrics',
    designation: 'Professor & Specialist, Pediatrics',
    specializationSlug: 'pediatrics',
    departmentName: 'Pediatrics & Child Care',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Directory',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/',
  },
  {
    key: 'kmc-dr-anurag-shetty',
    fullName: 'Dr. Anurag Shetty',
    qualifications: 'MD (Medicine), DM (Gastroenterology)',
    designation: 'Consultant, Medical Gastroenterology',
    specializationSlug: 'general-medicine',
    departmentName: 'Medical Gastroenterology',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Directory',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'aj-dr-manjunath-bv',
    fullName: 'Dr. Manjunath B.V.',
    qualifications: 'MBBS, MD (General Medicine), DM',
    designation: 'Senior Consultant, Cardiology & General Medicine',
    specializationSlug: 'cardiology',
    departmentName: 'Cardiology & General Medicine',
    experienceSummary: '38+ years experience',
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital & Research Centre Public Profile',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    key: 'aj-dr-suresh-v',
    fullName: 'Dr. Suresh V.',
    qualifications: 'MBBS, DM (Neurology), DNB (Neurology)',
    designation: 'Senior Consultant, Neurology',
    specializationSlug: 'neurology',
    departmentName: 'Neurology',
    experienceSummary: '26+ years experience',
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital & Research Centre Public Profile',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    key: 'aj-dr-dheeraj',
    fullName: 'Dr. Dheeraj',
    qualifications: 'MBBS, MS (Orthopaedics), PDF in Spinal Disorders',
    designation: 'Consultant, Orthopaedics & Spine Surgery',
    specializationSlug: 'orthopedics',
    departmentName: 'Orthopaedics & Spine',
    experienceSummary: '21+ years experience',
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital & Research Centre Public Profile',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    key: 'aj-dr-prashanth-kamath',
    fullName: 'Dr. Prashanth Kamath',
    qualifications: 'MBBS, MD (Dermatology)',
    designation: 'Consultant, Dermatology',
    specializationSlug: 'dermatology',
    departmentName: 'Dermatology',
    experienceSummary: '14+ years experience',
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital & Research Centre Public Profile',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    key: 'aj-dr-jayashankar-marla',
    fullName: 'Dr. Jayashankar Marla',
    qualifications: 'MBBS, DNB (General Surgery), DNB (Cardio-thoracic Surgery)',
    designation: 'Consultant, Cardiothoracic & General Surgery',
    specializationSlug: 'cardiology',
    departmentName: 'Cardiothoracic Surgery',
    experienceSummary: null,
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital Official Directory',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    key: 'indiana-dr-yusuf-kumble',
    fullName: 'Dr. Yusuf A. Kumble',
    qualifications: 'MBBS, MD, DM (AIIMS), FSCAI, FACC',
    designation: 'Chief Interventional Cardiologist',
    specializationSlug: 'cardiology',
    departmentName: 'Interventional Cardiology',
    experienceSummary: null,
    hospitalSlug: 'indiana-hospital-pumpwell',
    sourceName: 'Indiana Hospital Official Directory',
    sourceUrl: 'https://indianahospital.in',
  },
  {
    key: 'indiana-dr-akash-nair',
    fullName: 'Dr. Akash G. Nair',
    qualifications: 'MBBS, MD (General Medicine), DM (Cardiology)',
    designation: 'Consultant Interventional Cardiologist',
    specializationSlug: 'cardiology',
    departmentName: 'Interventional Cardiology',
    experienceSummary: null,
    hospitalSlug: 'indiana-hospital-pumpwell',
    sourceName: 'Indiana Hospital Official Directory',
    sourceUrl: 'https://indianahospital.in',
  },
  {
    key: 'fmmc-dr-pawan-raj',
    fullName: 'Dr. Pawan Raj',
    qualifications: 'MBBS, DM (Neurology), DNB (Neurology)',
    designation: 'Consultant Neurologist',
    specializationSlug: 'neurology',
    departmentName: 'Neurology',
    experienceSummary: null,
    hospitalSlug: 'father-muller-kankanady',
    sourceName: 'Father Muller Hospital Public Faculty Profile',
    sourceUrl: 'https://fathermuller.edu.in',
  },
  {
    key: 'unity-dr-muneer-ahmed',
    fullName: 'Dr. Muneer Ahmed',
    qualifications: 'MD (General Medicine)',
    designation: 'Consultant Physician',
    specializationSlug: 'general-medicine',
    departmentName: 'General Medicine',
    experienceSummary: null,
    hospitalSlug: 'unity-hospital-kankanady',
    sourceName: 'Unity Hospital Official Directory',
    sourceUrl: 'https://www.unityhospital.in',
  },
  {
    key: 'unity-dr-chaitra-bhat',
    fullName: 'Dr. Chaitra Krishna Bhat',
    qualifications: 'MBBS, DNB, MCh',
    designation: 'Consultant, Cardiothoracic & Thoracic Surgery',
    specializationSlug: 'cardiology',
    departmentName: 'Cardiothoracic Surgery',
    experienceSummary: null,
    hospitalSlug: 'unity-hospital-kankanady',
    sourceName: 'Unity Hospital Official Directory',
    sourceUrl: 'https://www.unityhospital.in',
  },
  {
    key: 'kshegde-dr-suresh-g',
    fullName: 'Dr. Suresh G.',
    qualifications: 'MBBS, MD (General Medicine)',
    designation: 'Professor & HOD, General Medicine',
    specializationSlug: 'general-medicine',
    departmentName: 'General Medicine',
    experienceSummary: null,
    hospitalSlug: 'ks-hegde-deralakatte',
    sourceName: 'K.S. Hegde Medical Academy / Nitte Directory',
    sourceUrl: 'https://kshegdehospital.in',
  },
  {
    key: 'kshegde-dr-chandrashekar-sorake',
    fullName: 'Dr. Chandrashekar Sorake',
    qualifications: 'MBBS, MD, DM (Gastroenterology)',
    designation: 'HOD & Senior Consultant, Medical Gastroenterology',
    specializationSlug: 'general-medicine',
    departmentName: 'Medical Gastroenterology',
    experienceSummary: null,
    hospitalSlug: 'ks-hegde-deralakatte',
    sourceName: 'K.S. Hegde Charitable Hospital Directory',
    sourceUrl: 'https://kshegdehospital.in',
  },
  {
    key: 'yenepoya-dr-prashanth-rm',
    fullName: 'Dr. Prashanth R. M.',
    qualifications: 'MD, DM (Cardiology)',
    designation: 'Professor & HOD, Interventional Cardiology',
    specializationSlug: 'cardiology',
    departmentName: 'Interventional Cardiology',
    experienceSummary: null,
    hospitalSlug: 'yenepoya-deralakatte',
    sourceName: 'Yenepoya Medical College Hospital Portal',
    sourceUrl: 'https://www.hospital.yenepoya.edu.in',
  },
  {
    key: 'yenepoya-dr-malcolm-pinto',
    fullName: 'Dr. Malcolm Pinto',
    qualifications: 'MBBS, MD (Dermatology)',
    designation: 'Visiting Consultant Dermatologist',
    specializationSlug: 'dermatology',
    departmentName: 'Dermatology, Venereology & Leprosy',
    experienceSummary: null,
    hospitalSlug: 'yenepoya-deralakatte',
    sourceName: 'Yenepoya Medical College Hospital Portal',
    sourceUrl: 'https://www.hospital.yenepoya.edu.in',
  },
  {
    key: 'srinivas-dr-udayakumar-rao',
    fullName: 'Dr. Udayakumar Rao',
    qualifications: 'MBBS',
    designation: 'General Physician',
    specializationSlug: 'general-medicine',
    departmentName: 'General Medicine',
    experienceSummary: null,
    hospitalSlug: 'srinivas-hospital-mukka',
    sourceName: 'Srinivas Hospital Public Directory',
    sourceUrl: 'https://srinivashospital.org',
  },
  {
    key: 'kmc-dr-deviprasad-d',
    fullName: 'Dr. Deviprasad D.',
    qualifications: 'MBBS, MS, DNB-ENT, MRCS-ENT (Edin)',
    designation: 'Consultant - Ear Surgery / ENT Specialist',
    specializationSlug: 'ent',
    departmentName: 'Otorhinolaryngology (ENT)',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Portal',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'aj-dr-deepalakshmi-ks',
    fullName: 'Dr. Deepalakshmi K.S.',
    qualifications: 'MBBS, DLO, DNB (Otorhinolaryngology)',
    designation: 'ENT Specialist',
    specializationSlug: 'ent',
    departmentName: 'Otorhinolaryngology (ENT)',
    experienceSummary: null,
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital Official Directory',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    key: 'kmc-dr-vrinda-shetty',
    fullName: 'Dr. Vrinda Shetty',
    qualifications: 'MBBS, MD (Obstetrics & Gynaecology), DGO, DNB',
    designation: 'Consultant - Obstetrics & Gynaecology',
    specializationSlug: 'gynecology',
    departmentName: 'Obstetrics & Gynaecology',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Portal',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'kmc-dr-nina-ajit-mahale',
    fullName: 'Dr. Nina Ajit Mahale',
    qualifications: 'MBBS, MD (Obs & Gyn), Fellowship in Laparoscopy',
    designation: 'Consultant - Obstetrics & Gynaecology',
    specializationSlug: 'gynecology',
    departmentName: 'Obstetrics & Gynaecology',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Portal',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'kmc-dr-siri-ganesh',
    fullName: 'Dr. Siri Ganesh',
    qualifications: 'MBBS, DGO, MS (Obstetrics & Gynaecology)',
    designation: 'Consultant - Obstetrics & Gynaecology',
    specializationSlug: 'gynecology',
    departmentName: 'Obstetrics & Gynaecology',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Portal',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'aj-dr-samskruthi-shetty',
    fullName: 'Dr. Samskruthi H S Shetty',
    qualifications: 'MBBS, MS (Obstetrics & Gynaecology)',
    designation: 'Consultant - Obstetrics & Gynaecology',
    specializationSlug: 'gynecology',
    departmentName: 'Obstetrics & Gynaecology',
    experienceSummary: null,
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital Official Directory',
    sourceUrl: 'https://www.ajhospital.in',
  },
  {
    key: 'kmc-dr-gladys-rodrigues',
    fullName: 'Dr. Gladys R Rodrigues',
    qualifications: 'MBBS, DO, DNB, FVR (Vitreo-Retina)',
    designation: 'Consultant - Ophthalmology',
    specializationSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Portal',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'fm-dr-sripathi-kamath-b',
    fullName: 'Dr. Sripathi Kamath B',
    qualifications: 'MBBS, MS, DNB',
    designation: 'Consultant - Ophthalmology',
    specializationSlug: 'ophthalmology',
    departmentName: 'Ophthalmology',
    experienceSummary: null,
    hospitalSlug: 'father-muller-kankanady',
    sourceName: 'Father Muller Medical College Hospital Directory',
    sourceUrl: 'https://fathermuller.edu.in',
  },
  {
    key: 'kmc-dr-keshav-pai',
    fullName: 'Dr. Keshav Pai',
    qualifications: 'MBBS, MD (Psychiatry), FAGE',
    designation: 'Consultant - Psychiatry',
    specializationSlug: 'psychiatry',
    departmentName: 'Psychiatry & Behavioral Health',
    experienceSummary: null,
    hospitalSlug: 'kmc-hospital-mangaluru',
    sourceName: 'Manipal Hospitals Mangalore Official Portal',
    sourceUrl: 'https://www.manipalhospitals.com/mangalore/doctors',
  },
  {
    key: 'aj-dr-kiran-kumar-pk',
    fullName: 'Dr. Kiran Kumar P K',
    qualifications: 'MBBS, MD (Psychiatry)',
    designation: 'Consultant - Psychiatry',
    specializationSlug: 'psychiatry',
    departmentName: 'Psychiatry & Behavioral Health',
    experienceSummary: null,
    hospitalSlug: 'aj-hospital-kuntikana',
    sourceName: 'A.J. Hospital Official Directory',
    sourceUrl: 'https://www.ajhospital.in',
  },
];

export const SPECIALIST_SYMPTOM_KEYWORDS: Record<string, string> = {
  'general-medicine': 'fever viral fever cold cough flu sore throat body ache headache acidity stomach pain vomiting loose motion weakness typhoid dengue malaria diabetes bp blood pressure hypertension common diseases primary care infection',
  pediatrics: 'child fever cough cold flu baby health vaccination pediatric care newborn infant vomiting diarrhea rash child care growth',
  dermatology: 'skin rash allergy itching fungal infection ringworm eczema acne hives dandruff hair fall psoriasis skin care',
  cardiology: 'chest pain chest discomfort heart bp blood pressure hypertension palpitations cholesterol shortness of breath ecg cardiac',
  orthopedics: 'joint pain knee pain backache back pain neck pain fracture arthritis sprain shoulder pain muscle strain spine bone',
  gynecology: 'pregnancy antenatal prenatal maternity periods menstrual pcos women care white discharge pelvic pain gynecology',
  neurology: 'migraine severe headache dizziness vertigo numbness tingling seizure epilepsy stroke nerve pain memory',
  ent: 'ear pain ear infection sinusitis throat pain tonsils cold allergy blocked nose ringing ear vertigo hearing ent',
  ophthalmology: 'eye redness eye pain blurred vision cataract watering eyes itching eyes conjunctivitis glasses check vision',
  psychiatry: 'stress anxiety sleep insomnia depression panic counseling sadness mood behavioral mental wellness',
};

export async function seedPublicMangaluruDirectory(): Promise<void> {
  await initDb();
  const hospMap = new Map(OFFICIAL_MANGALURU_HOSPITALS.map((h) => [h.slug, h]));

  for (const h of OFFICIAL_MANGALURU_HOSPITALS) {
    await query(
      `INSERT INTO official_hospital_directory (
         slug, name, address, city, state, pincode, latitude, longitude, phone, website, departments, hospital_type, source_name, source_url, is_active
       )
       VALUES ($1, $2, $3, 'Mangaluru', 'Karnataka', $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, TRUE)
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name,
         address = EXCLUDED.address,
         pincode = EXCLUDED.pincode,
         latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude,
         phone = EXCLUDED.phone,
         website = EXCLUDED.website,
         departments = EXCLUDED.departments,
         hospital_type = EXCLUDED.hospital_type,
         source_name = EXCLUDED.source_name,
         source_url = EXCLUDED.source_url,
         is_active = TRUE`,
      [
        h.slug,
        h.name,
        h.address,
        h.pincode,
        h.latitude,
        h.longitude,
        h.phone,
        h.website,
        JSON.stringify(h.departments),
        h.hospitalType,
        h.sourceName,
        h.sourceUrl,
      ]
    );
  }

  for (const doc of PUBLIC_SPECIALISTS_SEED) {
    const h = hospMap.get(doc.hospitalSlug);
    if (!h) continue;
    await query(
      `INSERT INTO public_specialists (
         directory_key, full_name, qualifications, designation, specialization_slug, department_name,
         experience_summary, hospital_slug, hospital_name, hospital_address, hospital_phone, hospital_website,
         source_name, source_url, is_active
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, TRUE)
       ON CONFLICT (directory_key) DO UPDATE SET
         full_name = EXCLUDED.full_name,
         qualifications = EXCLUDED.qualifications,
         designation = EXCLUDED.designation,
         specialization_slug = EXCLUDED.specialization_slug,
         department_name = EXCLUDED.department_name,
         experience_summary = EXCLUDED.experience_summary,
         hospital_name = EXCLUDED.hospital_name,
         hospital_address = EXCLUDED.hospital_address,
         hospital_phone = EXCLUDED.hospital_phone,
         hospital_website = EXCLUDED.hospital_website,
         source_name = EXCLUDED.source_name,
         source_url = EXCLUDED.source_url,
         is_active = TRUE`,
      [
        doc.key,
        doc.fullName,
        doc.qualifications,
        doc.designation,
        doc.specializationSlug,
        doc.departmentName,
        doc.experienceSummary,
        h.slug,
        h.name,
        h.address,
        h.phone,
        h.website,
        doc.sourceName,
        doc.sourceUrl,
      ]
    );

    const kw = SPECIALIST_SYMPTOM_KEYWORDS[doc.specializationSlug];
    if (kw) {
      await query(
        `INSERT INTO public_specialist_keywords (directory_key, keywords)
         VALUES ($1, $2)
         ON CONFLICT (directory_key) DO UPDATE SET
           keywords = EXCLUDED.keywords`,
        [doc.key, kw]
      );
    }
  }
}

export async function cleanupLegacySampleAccounts(): Promise<void> {
  await initDb();
  const sampleEmails = [
    'asha.shetty@lightcare.in',
    'ramesh.poojary@lightcare.in',
    'dr.kavitha.rao@lightcare.in',
    'dr.arun.kamath@lightcare.in',
    'dr.meera.dsouza@lightcare.in',
    'dr.nikhil.pai@lightcare.in',
    'dr.suresh.bhat@lightcare.in',
    'hospital.admin@lightcare.in',
  ];
  await query(
    `DELETE FROM users WHERE email IN ($1, $2, $3, $4, $5, $6, $7, $8)`,
    sampleEmails
  );
  await query(`DELETE FROM hospitals WHERE name = 'Mangaluru Community Tele-Health Hub'`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigrations()
    .then(async () => {
      await seedSpecializations();
      await seedPublicMangaluruDirectory();
      console.log('[LightCare Seed] Official Mangaluru hospitals and specialists seeded cleanly.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[LightCare Seed] Failed:', err);
      process.exit(1);
    });
}
