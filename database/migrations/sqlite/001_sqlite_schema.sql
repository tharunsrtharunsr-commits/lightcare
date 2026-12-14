-- LightCare Relational Schema (SQLite 3.45+ / Node built-in sqlite for low-memory environments)
-- Mirrors PostgreSQL schema (001_initial_schema.sql + 002_supporting_modules.sql)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  external_auth_id TEXT UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('patient', 'doctor', 'admin', 'hospital_admin')),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'pending', 'deactivated')),
  email_verified INTEGER NOT NULL DEFAULT 0,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login TEXT
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  date_of_birth TEXT,
  gender TEXT,
  blood_group TEXT,
  address TEXT,
  city TEXT NOT NULL DEFAULT 'Mangaluru',
  state TEXT NOT NULL DEFAULT 'Karnataka',
  pincode TEXT,
  existing_conditions TEXT,
  allergies TEXT,
  medical_history TEXT,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS specializations (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  name TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT 'Stethoscope',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS hospitals (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  admin_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  google_place_id TEXT UNIQUE,
  address TEXT,
  city TEXT NOT NULL DEFAULT 'Mangaluru',
  state TEXT NOT NULL DEFAULT 'Karnataka',
  pincode TEXT,
  latitude REAL,
  longitude REAL,
  phone TEXT,
  website TEXT,
  rating REAL,
  review_count INTEGER NOT NULL DEFAULT 0,
  hospital_type TEXT NOT NULL DEFAULT 'multi_specialty',
  emergency_verified INTEGER NOT NULL DEFAULT 0,
  photo_reference TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'under_review', 'approved', 'rejected')),
  last_synced_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS doctors (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  medical_registration_number TEXT UNIQUE NOT NULL,
  qualifications TEXT NOT NULL,
  specialization_id TEXT NOT NULL REFERENCES specializations(id),
  experience_years INTEGER NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
  consultation_fee REAL NOT NULL DEFAULT 0 CHECK (consultation_fee >= 0),
  languages TEXT NOT NULL DEFAULT '["English","Kannada"]',
  bio TEXT,
  profile_image TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'under_review', 'approved', 'rejected')),
  hospital_id TEXT REFERENCES hospitals(id) ON DELETE SET NULL,
  is_online_available INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS doctor_documents (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  secure_storage_path TEXT NOT NULL,
  original_filename TEXT,
  mime_type TEXT,
  file_size INTEGER,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  rejection_reason TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS availability (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  slot_duration INTEGER NOT NULL DEFAULT 15 CHECK (slot_duration BETWEEN 5 AND 120),
  is_available INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  consultation_type TEXT NOT NULL CHECK (consultation_type IN ('audio', 'video', 'text')),
  appointment_status TEXT NOT NULL DEFAULT 'reserved' CHECK (appointment_status IN ('reserved', 'pending_payment', 'confirmed', 'in_progress', 'completed', 'cancelled', 'expired')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')),
  consultation_fee REAL NOT NULL DEFAULT 0,
  payment_id TEXT,
  booking_reference TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  chief_complaint TEXT,
  reserved_until TEXT,
  cancellation_reason TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_active_slot
  ON appointments (doctor_id, appointment_date, start_time)
  WHERE appointment_status NOT IN ('cancelled', 'expired') AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  gateway_name TEXT NOT NULL DEFAULT 'razorpay',
  gateway_order_id TEXT UNIQUE NOT NULL,
  gateway_payment_id TEXT UNIQUE,
  idempotency_key TEXT UNIQUE,
  amount REAL NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_method TEXT,
  payment_status TEXT NOT NULL DEFAULT 'created' CHECK (payment_status IN ('created', 'authorized', 'captured', 'failed', 'refunded')),
  refund_status TEXT NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'pending', 'processed', 'failed')),
  refund_amount REAL NOT NULL DEFAULT 0,
  receipt_number TEXT UNIQUE NOT NULL,
  failure_reason TEXT,
  gateway_signature_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payment_webhooks (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  gateway_event_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  payload_reference TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  processed_at TEXT
);

CREATE TABLE IF NOT EXISTS consultations (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  appointment_id TEXT NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  consultation_type TEXT NOT NULL CHECK (consultation_type IN ('audio', 'video', 'text')),
  consultation_status TEXT NOT NULL DEFAULT 'waiting' CHECK (consultation_status IN ('waiting', 'active', 'ended')),
  started_at TEXT,
  ended_at TEXT,
  consultation_notes TEXT,
  follow_up_date TEXT,
  recording_consent_patient INTEGER NOT NULL DEFAULT 0,
  recording_consent_doctor INTEGER NOT NULL DEFAULT 0,
  messages TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  consultation_id TEXT NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  diagnosis TEXT NOT NULL,
  medication_details TEXT NOT NULL,
  instructions TEXT,
  follow_up_date TEXT,
  prescription_pdf_path TEXT,
  doctor_digital_signature TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  parent_prescription_id TEXT REFERENCES prescriptions(id) ON DELETE SET NULL,
  is_latest INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS medical_records (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  record_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  secure_file_path TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  deleted_at TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  delivery_status TEXT NOT NULL DEFAULT 'delivered',
  channel TEXT NOT NULL DEFAULT 'in_app',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_id TEXT NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  ip_address TEXT,
  user_agent TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS hospital_departments (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  department_name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS hospital_doctors (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  department_id TEXT REFERENCES hospital_departments(id) ON DELETE SET NULL,
  affiliation_status TEXT NOT NULL DEFAULT 'active' CHECK (affiliation_status IN ('pending', 'active', 'inactive')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (hospital_id, doctor_id)
);

CREATE TABLE IF NOT EXISTS doctor_reviews (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id TEXT NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_id TEXT NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review TEXT,
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT UNIQUE NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS hospital_documents (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  hospital_id TEXT NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  secure_storage_path TEXT NOT NULL,
  original_filename TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  rejection_reason TEXT,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS lab_test_requests (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id TEXT REFERENCES doctors(id) ON DELETE SET NULL,
  hospital_id TEXT REFERENCES hospitals(id) ON DELETE SET NULL,
  test_name TEXT NOT NULL,
  test_category TEXT NOT NULL,
  preferred_date TEXT NOT NULL,
  collection_mode TEXT NOT NULL DEFAULT 'clinic_visit' CHECK (collection_mode IN ('clinic_visit', 'home_sample')),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'sample_collected', 'report_ready', 'cancelled')),
  estimated_fee REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS pharmacy_requests (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  prescription_id TEXT REFERENCES prescriptions(id) ON DELETE SET NULL,
  pharmacy_name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Mangaluru',
  items TEXT NOT NULL DEFAULT '[]',
  fulfillment_mode TEXT NOT NULL DEFAULT 'pickup' CHECK (fulfillment_mode IN ('pickup', 'local_delivery')),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'ready', 'dispensed', 'cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  contact_email TEXT,
  contact_phone TEXT,
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'technical', 'billing', 'complaint', 'doctor_report', 'privacy')),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved', 'closed')),
  admin_notes TEXT,
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS system_backups (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  triggered_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  backup_type TEXT NOT NULL DEFAULT 'logical_snapshot',
  tables_count INTEGER NOT NULL,
  row_counts TEXT NOT NULL DEFAULT '{}',
  file_path TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_users_role_status ON users (role, account_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_doctors_spec_status ON doctors (specialization_id, verification_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_doctors_hospital ON doctors (hospital_id) WHERE hospital_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_availability_doctor_day ON availability (doctor_id, day_of_week) WHERE is_available = 1;
CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments (patient_id, appointment_date DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor ON appointments (doctor_id, appointment_date, start_time);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments (appointment_status, reserved_until);
CREATE INDEX IF NOT EXISTS idx_payments_patient ON payments (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_appointment ON payments (appointment_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_patient ON prescriptions (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prescriptions_consultation ON prescriptions (consultation_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_medical_records_patient ON medical_records (patient_id, uploaded_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_action ON audit_logs (actor_user_id, action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hospitals_city_status ON hospitals (city, verification_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_reviews_doctor_mod ON doctor_reviews (doctor_id, moderation_status);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, revoked_at, expires_at);
