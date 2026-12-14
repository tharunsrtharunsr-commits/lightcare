import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Building2, Lock, ShieldCheck, Stethoscope, User } from 'lucide-react';
import { useAuth, type AuthUser } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';

interface LoginResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

export const LoginPage: React.FC<{ defaultRoleLabel?: string }> = ({ defaultRoleLabel }) => {
  const { loginSuccess } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { data: configStatus } = useQuery<{ demoAccountsEnabled?: boolean }>({
    queryKey: ['public-config-status'],
    queryFn: () => apiFetch('/public/config-status', { skipAuth: true }),
  });

  const redirectForRole = (role: AuthUser['role']) => {
    if (role === 'doctor') navigate('/doctor/dashboard');
    else if (role === 'admin') navigate('/admin/dashboard');
    else if (role === 'hospital_admin') navigate('/hospital/portal');
    else navigate('/patient/dashboard');
  };

  const handleLogin = async (id: string, pw: string) => {
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<LoginResponse>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier: id, password: pw }),
      });
      loginSuccess(res);
      redirectForRole(res.user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-[#0F4C81]">
            <Lock className="h-3.5 w-3.5" /> Secure Sign In
          </span>
          <h1 className="mt-3 text-2xl font-bold text-[#0B1F3A]">
            {defaultRoleLabel ? `${defaultRoleLabel} Login` : 'Sign in to LightCare'}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Access consultations, prescriptions, and medical portals with your email or mobile number.
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleLogin(identifier, password);
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email or Mobile Number</label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g. asha.shetty@lightcare.in or 9845112201"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F4C81] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#0F4C81] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full cursor-pointer rounded-full bg-[#0B1324] py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        {/* Seeded Sandbox Quick Access ONLY when demo seeding is explicitly enabled */}
        {configStatus?.demoAccountsEnabled && (
          <div className="mt-6 border-t border-slate-100 pt-5">
            <p className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
              Quick Demo Accounts (Dev/Evaluation)
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Patient (Asha)', id: 'asha.shetty@lightcare.in', pw: 'Patient@2026' },
                { label: 'Verified Doctor', id: 'dr.kavitha.rao@lightcare.in', pw: 'Doctor@2026' },
                { label: 'Pending Doctor', id: 'dr.suresh.bhat@lightcare.in', pw: 'Doctor@2026' },
                { label: 'Admin Portal', id: 'admin@lightcare.in', pw: 'LightCare@2026' },
                { label: 'Hospital Portal', id: 'hospital.admin@lightcare.in', pw: 'Hospital@2026' },
              ].map((demo) => (
                <button
                  key={demo.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleLogin(demo.id, demo.pw)}
                  className="cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-[#0B1F3A] hover:border-[#0D9488] hover:bg-teal-50"
                >
                  {demo.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-6 space-y-2 border-t border-slate-100 pt-4 text-center text-xs text-slate-600">
          <p>
            New patient?{' '}
            <Link to="/register/patient" className="font-semibold text-[#0F4C81] hover:underline">
              Create Patient Account
            </Link>
          </p>
          <p>
            Doctor or Hospital?{' '}
            <Link to="/register/doctor" className="font-semibold text-[#0D9488] hover:underline">
              Register as Doctor
            </Link>{' '}
            •{' '}
            <Link to="/register/hospital" className="font-semibold text-[#0F4C81] hover:underline">
              Register Hospital
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export const PatientRegisterPage: React.FC = () => {
  const { loginSuccess } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    dateOfBirth: '',
    gender: 'Female',
    bloodGroup: 'O+',
    city: 'Mangaluru',
    state: 'Karnataka',
    pincode: '',
    existingConditions: '',
    allergies: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<LoginResponse>('/auth/register/patient', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          ...form,
          dateOfBirth: form.dateOfBirth || undefined,
        }),
      });
      loginSuccess(res);
      navigate('/patient/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-[#0F4C81]">
            <User className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-[#0B1F3A]">Patient Registration</h1>
            <p className="text-sm text-slate-600">Create your LightCare profile to book verified doctors and store records.</p>
          </div>
        </div>

        {error && <div className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</div>}

        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Full Name *</label>
            <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Email *</label>
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Mobile Number *</label>
            <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="9845XXXXXX" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Password (min 8 chars) *</label>
            <input type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Date of Birth</label>
            <input type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Gender</label>
            <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm">
              <option>Female</option>
              <option>Male</option>
              <option>Other</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Blood Group</label>
            <select value={form.bloodGroup} onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm">
              {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">City / Village</label>
            <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Pincode</label>
            <input value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} placeholder="575001" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Existing Conditions / Allergies</label>
            <input value={form.existingConditions} onChange={(e) => setForm({ ...form, existingConditions: e.target.value })} placeholder="e.g. Diabetes, Penicillin allergy" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Emergency Contact Name</label>
            <input value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Emergency Contact Phone</label>
            <input value={form.emergencyContactPhone} onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div className="sm:col-span-2 pt-2">
            <button type="submit" disabled={submitting} className="w-full cursor-pointer rounded-full bg-[#0B1324] py-3 text-sm font-semibold text-white hover:bg-slate-800">
              {submitting ? 'Creating Account...' : 'Register Patient Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const DoctorRegisterPage: React.FC = () => {
  const { loginSuccess } = useAuth();
  const navigate = useNavigate();
  const { data: specsData } = useQuery<{ specializations: Array<{ id: string; name: string }> }>({
    queryKey: ['public-specializations'],
    queryFn: () => apiFetch('/public/specializations', { skipAuth: true }),
  });

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    medicalRegistrationNumber: '',
    qualifications: 'MBBS, MD',
    specializationId: '',
    experienceYears: 3,
    consultationFee: 250,
    languages: 'English, Kannada, Tulu',
    bio: '',
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const specId = form.specializationId || specsData?.specializations[0]?.id;
      const res = await apiFetch<LoginResponse>('/auth/register/doctor', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          ...form,
          specializationId: specId,
          languages: form.languages.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      loginSuccess(res);
      navigate('/doctor/verification');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Doctor registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-50 text-[#0D9488]">
            <Stethoscope className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-[#0B1F3A]">Doctor Registration</h1>
            <p className="text-sm text-slate-600">Appointments are enabled only after LightCare Admin verifies your medical registration.</p>
          </div>
        </div>

        {error && <div className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</div>}

        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Full Name (with Dr.) *</label>
            <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="Dr. Anand Hegde" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Email *</label>
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Mobile *</label>
            <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Password (min 8 chars) *</label>
            <input type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Medical Council Reg. No. *</label>
            <input required value={form.medicalRegistrationNumber} onChange={(e) => setForm({ ...form, medicalRegistrationNumber: e.target.value })} placeholder="KMC-2021-12345" className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Specialization *</label>
            <select
              value={form.specializationId || specsData?.specializations[0]?.id || ''}
              onChange={(e) => setForm({ ...form, specializationId: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            >
              {(specsData?.specializations || []).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Qualifications *</label>
            <input required value={form.qualifications} onChange={(e) => setForm({ ...form, qualifications: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Experience (Years)</label>
            <input type="number" min={0} value={form.experienceYears} onChange={(e) => setForm({ ...form, experienceYears: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Consultation Fee (INR ₹)</label>
            <input type="number" min={0} value={form.consultationFee} onChange={(e) => setForm({ ...form, consultationFee: Number(e.target.value) })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Languages (comma separated)</label>
            <input value={form.languages} onChange={(e) => setForm({ ...form, languages: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Clinical Bio</label>
            <textarea rows={2} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" disabled={submitting} className="w-full cursor-pointer rounded-full bg-[#0B1324] py-3 text-sm font-semibold text-white hover:bg-slate-800">
              {submitting ? 'Submitting...' : 'Register Doctor & Continue to Verification'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const HospitalRegisterPage: React.FC = () => {
  const { loginSuccess } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    hospitalName: '',
    address: '',
    city: 'Mangaluru',
    state: 'Karnataka',
    pincode: '575001',
    hospitalPhone: '',
    website: '',
  });
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiFetch<LoginResponse>('/auth/register/hospital', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(form),
      });
      loginSuccess(res);
      navigate('/hospital/portal');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Hospital registration failed.');
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-[#0F4C81]">
            <Building2 className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-[#0B1F3A]">Hospital Portal Registration</h1>
            <p className="text-sm text-slate-600">Create a verified hospital profile, add departments, and affiliate doctors.</p>
          </div>
        </div>
        {error && <div className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</div>}
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Hospital / Clinic Name *</label>
            <input required value={form.hospitalName} onChange={(e) => setForm({ ...form, hospitalName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Coordinator Name *</label>
            <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Admin Email *</label>
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Phone *</label>
            <input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">Password *</label>
            <input type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold">Full Address *</label>
            <input required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0B1324] py-3 text-sm font-semibold text-white hover:bg-slate-800">
              <ShieldCheck className="h-4 w-4" /> Register Hospital Portal
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
