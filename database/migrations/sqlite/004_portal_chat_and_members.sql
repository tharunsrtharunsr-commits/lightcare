-- Additive booked member details and in-portal specialist booking chat (SQLite)

CREATE TABLE IF NOT EXISTS booking_members (
  id TEXT PRIMARY KEY,
  appointment_id TEXT UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  specialist_booking_id TEXT UNIQUE REFERENCES specialist_bookings(id) ON DELETE CASCADE,
  member_name TEXT NOT NULL,
  relation TEXT NOT NULL DEFAULT 'Self',
  member_age INTEGER,
  member_gender TEXT,
  member_phone TEXT,
  village_town TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS specialist_booking_messages (
  id TEXT PRIMARY KEY,
  specialist_booking_id TEXT NOT NULL REFERENCES specialist_bookings(id) ON DELETE CASCADE,
  sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  text TEXT NOT NULL,
  attachment_record_id TEXT REFERENCES medical_records(id) ON DELETE SET NULL,
  attachment_meta TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_spec_booking_msgs_booking
  ON specialist_booking_messages(specialist_booking_id, created_at);
