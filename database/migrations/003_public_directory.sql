-- Verified Public Hospital & Specialist Directory (Mangaluru Official Sources)
-- Separate from LightCare authenticated doctor accounts (doctors table) so un-onboarded
-- hospital faculty are never conflated with Admin-verified LightCare tele-consultants.

CREATE TABLE IF NOT EXISTS official_hospital_directory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(140) UNIQUE NOT NULL,
  name VARCHAR(220) NOT NULL,
  address TEXT NOT NULL,
  city VARCHAR(100) NOT NULL DEFAULT 'Mangaluru',
  state VARCHAR(100) NOT NULL DEFAULT 'Karnataka',
  pincode VARCHAR(16),
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  phone VARCHAR(64),
  website TEXT,
  departments JSONB NOT NULL DEFAULT '[]'::jsonb,
  hospital_type VARCHAR(64) NOT NULL DEFAULT 'multi_specialty',
  source_name VARCHAR(160) NOT NULL,
  source_url TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_official_hospitals_city ON official_hospital_directory (city, is_active);

CREATE TABLE IF NOT EXISTS public_specialists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  directory_key VARCHAR(180) UNIQUE NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  qualifications VARCHAR(255) NOT NULL,
  designation VARCHAR(200) NOT NULL,
  specialization_slug VARCHAR(120) NOT NULL,
  department_name VARCHAR(160) NOT NULL,
  experience_summary VARCHAR(160),
  hospital_slug VARCHAR(140) NOT NULL REFERENCES official_hospital_directory(slug) ON DELETE CASCADE,
  hospital_name VARCHAR(220) NOT NULL,
  hospital_address TEXT NOT NULL,
  hospital_phone VARCHAR(64),
  hospital_website TEXT,
  source_name VARCHAR(160) NOT NULL,
  source_url TEXT NOT NULL,
  city VARCHAR(100) NOT NULL DEFAULT 'Mangaluru',
  state VARCHAR(100) NOT NULL DEFAULT 'Karnataka',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_public_specialists_spec ON public_specialists (specialization_slug, is_active);
CREATE INDEX IF NOT EXISTS idx_public_specialists_hosp ON public_specialists (hospital_slug, is_active);
