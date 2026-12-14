-- Verified Public Hospital & Specialist Directory (SQLite migration)

CREATE TABLE IF NOT EXISTS official_hospital_directory (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Mangaluru',
  state TEXT NOT NULL DEFAULT 'Karnataka',
  pincode TEXT,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  phone TEXT,
  website TEXT,
  departments TEXT NOT NULL DEFAULT '[]',
  hospital_type TEXT NOT NULL DEFAULT 'multi_specialty',
  source_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS public_specialists (
  id TEXT PRIMARY KEY DEFAULT (gen_random_uuid()),
  directory_key TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  qualifications TEXT NOT NULL,
  designation TEXT NOT NULL,
  specialization_slug TEXT NOT NULL,
  department_name TEXT NOT NULL,
  experience_summary TEXT,
  hospital_slug TEXT NOT NULL REFERENCES official_hospital_directory(slug) ON DELETE CASCADE,
  hospital_name TEXT NOT NULL,
  hospital_address TEXT NOT NULL,
  hospital_phone TEXT,
  hospital_website TEXT,
  source_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Mangaluru',
  state TEXT NOT NULL DEFAULT 'Karnataka',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_official_hospitals_city ON official_hospital_directory (city, is_active);
CREATE INDEX IF NOT EXISTS idx_public_specialists_spec ON public_specialists (specialization_slug, is_active);
CREATE INDEX IF NOT EXISTS idx_public_specialists_hosp ON public_specialists (hospital_slug, is_active);
