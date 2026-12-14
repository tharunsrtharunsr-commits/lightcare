-- LightCare Core Relational Schema (19 Primary Tables)
-- Compatible with PostgreSQL 14+, Supabase, and local PGlite

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  phone VARCHAR(24) UNIQUE NOT NULL,
  password_hash TEXT,
  external_auth_id TEXT UNIQUE,
  role VARCHAR(32) NOT NULL CHECK (role IN ('patient', 'doctor', 'admin', 'hospital_admin')),
  account_status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'pending', 'deactivated')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  failed_login_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  date_of_birth DATE,
  gender VARCHAR(32),
  blood_group VARCHAR(10),
  address TEXT,
  city VARCHAR(100) NOT NULL DEFAULT 'Mangaluru',
  state VARCHAR(100) NOT NULL DEFAULT 'Karnataka',
  pincode VARCHAR(12),
  existing_conditions TEXT,
  allergies TEXT,
  medical_history TEXT,
  emergency_contact_name VARCHAR(160),
  emergency_contact_phone VARCHAR(24),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS specializations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) UNIQUE NOT NULL,
  slug VARCHAR(120) UNIQUE NOT NULL,
  description TEXT NOT NULL,
  icon VARCHAR(64) NOT NULL DEFAULT 'Stethoscope',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hospitals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(200) NOT NULL,
  google_place_id VARCHAR(255) UNIQUE,
  address TEXT,
  city VARCHAR(100) NOT NULL DEFAULT 'Mangaluru',
  state VARCHAR(100) NOT NULL DEFAULT 'Karnataka',
  pincode VARCHAR(12),
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  phone VARCHAR(40),
  website TEXT,
  rating NUMERIC(2,1),
  review_count INT NOT NULL DEFAULT 0,
  hospital_type VARCHAR(64) NOT NULL DEFAULT 'multi_specialty',
  emergency_verified BOOLEAN NOT NULL DEFAULT FALSE,
  photo_reference TEXT,
  verification_status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'under_review', 'approved', 'rejected')),
  last_synced_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  medical_registration_number VARCHAR(100) UNIQUE NOT NULL,
  qualifications VARCHAR(255) NOT NULL,
  specialization_id UUID NOT NULL REFERENCES specializations(id),
  experience_years INT NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
  consultation_fee NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (consultation_fee >= 0),
  languages TEXT[] NOT NULL DEFAULT ARRAY['English', 'Kannada'],
  bio TEXT,
  profile_image TEXT,
  verification_status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'under_review', 'approved', 'rejected')),
  hospital_id UUID REFERENCES hospitals(id) ON DELETE SET NULL,
  is_online_available BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS doctor_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  document_type VARCHAR(80) NOT NULL,
  secure_storage_path TEXT NOT NULL,
  original_filename VARCHAR(255),
  mime_type VARCHAR(120),
  file_size BIGINT,
  verification_status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  slot_duration INT NOT NULL DEFAULT 15 CHECK (slot_duration BETWEEN 5 AND 120),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  consultation_type VARCHAR(16) NOT NULL CHECK (consultation_type IN ('audio', 'video', 'text')),
  appointment_status VARCHAR(24) NOT NULL DEFAULT 'reserved' CHECK (appointment_status IN ('reserved', 'pending_payment', 'confirmed', 'in_progress', 'completed', 'cancelled', 'expired')),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')),
  consultation_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  payment_id UUID,
  booking_reference VARCHAR(40) UNIQUE NOT NULL,
  idempotency_key VARCHAR(120) UNIQUE,
  chief_complaint TEXT,
  reserved_until TIMESTAMPTZ,
  cancellation_reason TEXT,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hard database guard against double-booking the same doctor date & time slot
CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_active_slot
  ON appointments (doctor_id, appointment_date, start_time)
  WHERE appointment_status NOT IN ('cancelled', 'expired') AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  gateway_name VARCHAR(40) NOT NULL DEFAULT 'razorpay',
  gateway_order_id VARCHAR(120) UNIQUE NOT NULL,
  gateway_payment_id VARCHAR(120) UNIQUE,
  idempotency_key VARCHAR(120) UNIQUE,
  amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  currency VARCHAR(10) NOT NULL DEFAULT 'INR',
  payment_method VARCHAR(40),
  payment_status VARCHAR(24) NOT NULL DEFAULT 'created' CHECK (payment_status IN ('created', 'authorized', 'captured', 'failed', 'refunded')),
  refund_status VARCHAR(24) NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'pending', 'processed', 'failed')),
  refund_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  receipt_number VARCHAR(64) UNIQUE NOT NULL,
  failure_reason TEXT,
  gateway_signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_appointments_payment_id'
  ) THEN
    ALTER TABLE appointments
      ADD CONSTRAINT fk_appointments_payment_id
      FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS payment_webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway_event_id VARCHAR(120) UNIQUE NOT NULL,
  event_type VARCHAR(80) NOT NULL,
  payload_reference TEXT NOT NULL,
  processing_status VARCHAR(24) NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processed', 'ignored', 'failed')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS consultations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  consultation_type VARCHAR(16) NOT NULL CHECK (consultation_type IN ('audio', 'video', 'text')),
  consultation_status VARCHAR(24) NOT NULL DEFAULT 'waiting' CHECK (consultation_status IN ('waiting', 'active', 'ended')),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  consultation_notes TEXT,
  follow_up_date DATE,
  recording_consent_patient BOOLEAN NOT NULL DEFAULT FALSE,
  recording_consent_doctor BOOLEAN NOT NULL DEFAULT FALSE,
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  diagnosis TEXT NOT NULL,
  medication_details JSONB NOT NULL,
  instructions TEXT,
  follow_up_date DATE,
  prescription_pdf_path TEXT,
  doctor_digital_signature VARCHAR(255) NOT NULL,
  version INT NOT NULL DEFAULT 1,
  parent_prescription_id UUID REFERENCES prescriptions(id) ON DELETE SET NULL,
  is_latest BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS medical_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  record_type VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  secure_file_path TEXT NOT NULL,
  file_type VARCHAR(100) NOT NULL,
  file_size BIGINT NOT NULL CHECK (file_size > 0),
  deleted_at TIMESTAMPTZ,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  notification_type VARCHAR(64) NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  delivery_status VARCHAR(32) NOT NULL DEFAULT 'delivered',
  channel VARCHAR(24) NOT NULL DEFAULT 'in_app',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(120) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id VARCHAR(120),
  ip_address VARCHAR(64),
  user_agent TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hospital_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id UUID NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  department_name VARCHAR(160) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hospital_doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id UUID NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  department_id UUID REFERENCES hospital_departments(id) ON DELETE SET NULL,
  affiliation_status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (affiliation_status IN ('pending', 'active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (hospital_id, doctor_id)
);

CREATE TABLE IF NOT EXISTS doctor_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review TEXT,
  moderation_status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for high-traffic queries and low-latency pagination
CREATE INDEX IF NOT EXISTS idx_users_role_status ON users (role, account_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_doctors_spec_status ON doctors (specialization_id, verification_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_doctors_hospital ON doctors (hospital_id) WHERE hospital_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_availability_doctor_day ON availability (doctor_id, day_of_week) WHERE is_available = TRUE;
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

-- Automatic updated_at trigger
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'patients', 'hospitals', 'doctors', 'availability',
    'appointments', 'payments', 'consultations', 'prescriptions'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;
