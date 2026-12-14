-- LightCare Row-Level Security (RLS) Policies for PostgreSQL & Supabase
-- Enforces strict tenant/role isolation when app.current_user_id and app.current_user_role are set per transaction.

CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS UUID AS $$
BEGIN
  RETURN NULLIF(current_setting('app.current_user_id', TRUE), '')::UUID;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_current_user_role() RETURNS TEXT AS $$
BEGIN
  RETURN NULLIF(current_setting('app.current_user_role', TRUE), '');
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_is_service_bypass() RETURNS BOOLEAN AS $$
BEGIN
  RETURN current_setting('app.bypass_rls', TRUE) = 'true';
END;
$$ LANGUAGE plpgsql STABLE;

-- Enable RLS on sensitive tables
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE consultations ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE medical_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE doctor_documents ENABLE ROW LEVEL SECURITY;

-- Patients: own profile, authorized treating doctors, or service bypass
DROP POLICY IF EXISTS patients_select_policy ON patients;
CREATE POLICY patients_select_policy ON patients FOR SELECT USING (
  app_is_service_bypass()
  OR user_id = app_current_user_id()
  OR (
    app_current_user_role() = 'doctor' AND EXISTS (
      SELECT 1 FROM appointments a
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.patient_id = patients.id
        AND d.user_id = app_current_user_id()
        AND a.appointment_status IN ('confirmed', 'in_progress', 'completed')
    )
  )
);

DROP POLICY IF EXISTS patients_update_policy ON patients;
CREATE POLICY patients_update_policy ON patients FOR UPDATE USING (
  app_is_service_bypass() OR user_id = app_current_user_id()
);

-- Appointments: patient owns, doctor owns, or admin/service bypass
DROP POLICY IF EXISTS appointments_access_policy ON appointments;
CREATE POLICY appointments_access_policy ON appointments FOR ALL USING (
  app_is_service_bypass()
  OR app_current_user_role() = 'admin'
  OR EXISTS (SELECT 1 FROM patients p WHERE p.id = appointments.patient_id AND p.user_id = app_current_user_id())
  OR EXISTS (SELECT 1 FROM doctors d WHERE d.id = appointments.doctor_id AND d.user_id = app_current_user_id())
);

-- Consultations: only participating patient or doctor (NOT unrestricted admin access to clinical notes!)
DROP POLICY IF EXISTS consultations_access_policy ON consultations;
CREATE POLICY consultations_access_policy ON consultations FOR ALL USING (
  app_is_service_bypass()
  OR EXISTS (SELECT 1 FROM patients p WHERE p.id = consultations.patient_id AND p.user_id = app_current_user_id())
  OR EXISTS (SELECT 1 FROM doctors d WHERE d.id = consultations.doctor_id AND d.user_id = app_current_user_id())
);

-- Prescriptions: patient or issuing/care-relationship doctor (admin does NOT get unrestricted clinical read)
DROP POLICY IF EXISTS prescriptions_access_policy ON prescriptions;
CREATE POLICY prescriptions_access_policy ON prescriptions FOR SELECT USING (
  app_is_service_bypass()
  OR EXISTS (SELECT 1 FROM patients p WHERE p.id = prescriptions.patient_id AND p.user_id = app_current_user_id())
  OR EXISTS (SELECT 1 FROM doctors d WHERE d.id = prescriptions.doctor_id AND d.user_id = app_current_user_id())
);

-- Medical records: strict patient ownership + authorized care-relationship doctor ONLY (admin explicitly excluded!)
DROP POLICY IF EXISTS medical_records_select_policy ON medical_records;
CREATE POLICY medical_records_select_policy ON medical_records FOR SELECT USING (
  app_is_service_bypass()
  OR EXISTS (SELECT 1 FROM patients p WHERE p.id = medical_records.patient_id AND p.user_id = app_current_user_id())
  OR (
    app_current_user_role() = 'doctor' AND EXISTS (
      SELECT 1 FROM appointments a
      JOIN doctors d ON d.id = a.doctor_id
      WHERE a.patient_id = medical_records.patient_id
        AND d.user_id = app_current_user_id()
        AND a.appointment_status IN ('confirmed', 'in_progress', 'completed')
    )
  )
);

-- Notifications: strictly owner
DROP POLICY IF EXISTS notifications_owner_policy ON notifications;
CREATE POLICY notifications_owner_policy ON notifications FOR ALL USING (
  app_is_service_bypass() OR user_id = app_current_user_id()
);

-- Payments: patient, admin, or service bypass
DROP POLICY IF EXISTS payments_access_policy ON payments;
CREATE POLICY payments_access_policy ON payments FOR SELECT USING (
  app_is_service_bypass()
  OR app_current_user_role() = 'admin'
  OR EXISTS (SELECT 1 FROM patients p WHERE p.id = payments.patient_id AND p.user_id = app_current_user_id())
);

-- Doctor verification documents: owning doctor or admin
DROP POLICY IF EXISTS doctor_docs_access_policy ON doctor_documents;
CREATE POLICY doctor_docs_access_policy ON doctor_documents FOR ALL USING (
  app_is_service_bypass()
  OR app_current_user_role() = 'admin'
  OR EXISTS (SELECT 1 FROM doctors d WHERE d.id = doctor_documents.doctor_id AND d.user_id = app_current_user_id())
);
