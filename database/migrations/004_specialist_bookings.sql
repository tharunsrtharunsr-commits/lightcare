-- Additive public specialist symptom keywords and in-app specialist bookings

CREATE TABLE IF NOT EXISTS public_specialist_keywords (
  directory_key TEXT PRIMARY KEY,
  keywords TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS specialist_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_reference TEXT UNIQUE NOT NULL,
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  specialist_id UUID NOT NULL REFERENCES public_specialists(id) ON DELETE CASCADE,
  hospital_name TEXT NOT NULL,
  specialist_name TEXT NOT NULL,
  department_name TEXT NOT NULL,
  appointment_date TEXT NOT NULL,
  preferred_time TEXT NOT NULL,
  consultation_mode TEXT NOT NULL CHECK (consultation_mode IN ('audio', 'video', 'text', 'in_person')),
  chief_complaint TEXT,
  booking_status TEXT NOT NULL DEFAULT 'requested' CHECK (booking_status IN ('requested', 'confirmed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_specialist_bookings_patient ON specialist_bookings(patient_id, booking_status, appointment_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_specialist_active_slot
  ON specialist_bookings(specialist_id, appointment_date, preferred_time)
  WHERE booking_status <> 'cancelled';
