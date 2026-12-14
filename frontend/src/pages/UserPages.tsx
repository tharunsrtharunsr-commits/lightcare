import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCircle2, HelpCircle, LogOut, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../lib/api';

export const NotificationsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const { data } = useQuery<{
    notifications: Array<{ id: string; title: string; message: string; notification_type: string; is_read: boolean; created_at: string }>;
  }>({
    queryKey: ['notifications'],
    queryFn: () => apiFetch('/notifications'),
  });

  const markAllRead = async () => {
    await apiFetch('/notifications/read-all', { method: 'POST' });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[#0B1F3A]">
          <Bell className="h-5 w-5 text-[#0F4C81]" /> Notifications
        </h1>
        <button
          type="button"
          onClick={markAllRead}
          className="cursor-pointer rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold"
        >
          Mark All Read
        </button>
      </div>

      <div className="space-y-3">
        {(data?.notifications || []).length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No notifications yet.
          </div>
        ) : (
          data!.notifications.map((n) => (
            <div
              key={n.id}
              onClick={async () => {
                if (!n.is_read) {
                  await apiFetch(`/notifications/${n.id}/read`, { method: 'PATCH' });
                  queryClient.invalidateQueries({ queryKey: ['notifications'] });
                }
              }}
              className={`cursor-pointer rounded-2xl border p-4 ${
                n.is_read ? 'border-slate-200 bg-white' : 'border-sky-200 bg-sky-50/70'
              }`}
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-[#0B1F3A]">{n.title}</p>
                <span className="text-[11px] text-slate-500">
                  {new Date(n.created_at).toLocaleString('en-IN')}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">{n.message}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { user, logout, refreshProfile } = useAuth();
  const [savedMsg, setSavedMsg] = useState('');
  const [form, setForm] = useState({
    fullName: '',
    city: 'Mangaluru',
    existingConditions: '',
    allergies: '',
    medicalHistory: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
  });

  const { data } = useQuery<{
    user: { fullName: string; email: string; phone: string; role: string };
    profile: Record<string, string | null> | null;
  }>({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/auth/me'),
  });

  useEffect(() => {
    if (!data) return;
    setForm({
      fullName: data.user.fullName || '',
      city: data.profile?.city || 'Mangaluru',
      existingConditions: data.profile?.existing_conditions || '',
      allergies: data.profile?.allergies || '',
      medicalHistory: data.profile?.medical_history || '',
      emergencyContactName: data.profile?.emergency_contact_name || '',
      emergencyContactPhone: data.profile?.emergency_contact_phone || '',
    });
  }, [data]);

  const savePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/patients/me', {
      method: 'PATCH',
      body: JSON.stringify(form),
    });
    await refreshProfile();
    setSavedMsg('Profile & medical history updated securely.');
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-[#0F4C81]">
              <User className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-[#0B1F3A]">{user?.fullName}</h1>
              <p className="text-xs text-slate-500">{user?.email} • Role: {user?.role}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => logout(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            <LogOut className="h-3.5 w-3.5" /> Revoke All Sessions
          </button>
        </div>

        {savedMsg && (
          <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4" /> <span>{savedMsg}</span>
          </div>
        )}

        {user?.role === 'patient' ? (
          <form onSubmit={savePatient} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold">Full Name</label>
              <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">City / Village</label>
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Existing Health Conditions</label>
              <input value={form.existingConditions} onChange={(e) => setForm({ ...form, existingConditions: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Allergies</label>
              <input value={form.allergies} onChange={(e) => setForm({ ...form, allergies: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Medical History Summary</label>
              <textarea rows={3} value={form.medicalHistory} onChange={(e) => setForm({ ...form, medicalHistory: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold">Emergency Contact Name</label>
                <input value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Emergency Contact Phone</label>
                <input value={form.emergencyContactPhone} onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <button type="submit" className="w-full cursor-pointer rounded-full bg-[#0B1324] py-3 text-sm font-semibold text-white">
              Save Medical Profile
            </button>
          </form>
        ) : (
          <p className="text-sm text-slate-600">
            Manage professional verification, schedule, or administrative actions from your dedicated role dashboard.
          </p>
        )}
      </div>
    </div>
  );
};

export const SupportPage: React.FC = () => {
  const { user } = useAuth();
  const [category, setCategory] = useState<'general' | 'technical' | 'billing' | 'complaint' | 'privacy'>('general');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [submitted, setSubmitted] = useState(false);

  const { data: configData } = useQuery<{
    integrations: {
      googlePlacesConfigured: boolean;
      razorpayConfigured: boolean;
      razorpayMode: string;
      smtpConfigured: boolean;
      webrtcTurnConfigured: boolean;
      externalPostgresConfigured: boolean;
    };
  }>({
    queryKey: ['config-status'],
    queryFn: () => apiFetch('/public/config-status', { skipAuth: true }),
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/support/tickets', {
      method: 'POST',
      skipAuth: !user,
      body: JSON.stringify({
        contactEmail: email || undefined,
        category,
        subject,
        description,
      }),
    });
    setSubmitted(true);
    setSubject('');
    setDescription('');
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="grid gap-8 md:grid-cols-12">
        <div className="md:col-span-7">
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
            <h1 className="flex items-center gap-2 text-2xl font-bold text-[#0B1F3A]">
              <HelpCircle className="h-5 w-5 text-[#0D9488]" /> Help & Patient Support
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Submit technical queries, billing questions, privacy requests, or complaints to LightCare Admins.
            </p>
            {submitted && (
              <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
                Support ticket submitted. Our team will respond via notifications/email.
              </div>
            )}
            <form onSubmit={submit} className="mt-5 space-y-4">
              {!user && (
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your email address" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              )}
              <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
                <option value="general">General Assistance</option>
                <option value="technical">2G/3G / Audio Consultation Issue</option>
                <option value="billing">Razorpay Payment / Refund</option>
                <option value="complaint">Report / Complaint</option>
                <option value="privacy">Data Privacy Request</option>
              </select>
              <input required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <textarea required rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe your question or issue..." className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              <button type="submit" className="w-full cursor-pointer rounded-full bg-[#0B1324] py-3 text-sm font-semibold text-white">
                Submit Support Ticket
              </button>
            </form>
          </div>
        </div>

        <div className="space-y-4 md:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-xs">
            <h2 className="font-bold text-[#0B1F3A]">Integration & Service Status</h2>
            <p className="mt-1 text-slate-600">Live configuration summary from `.env` (no secrets exposed):</p>
            {configData && (
              <ul className="mt-3 space-y-2">
                <li>• Google Places (New): <strong>{configData.integrations.googlePlacesConfigured ? 'Live API Key Active' : 'Unconfigured (Reference Fallback)'}</strong></li>
                <li>• Razorpay Gateway: <strong>{configData.integrations.razorpayConfigured ? 'Configured' : 'Test Sandbox Mode'}</strong></li>
                <li>• WebRTC TURN Relay: <strong>{configData.integrations.webrtcTurnConfigured ? 'Configured' : 'Public STUN Only'}</strong></li>
                <li>• SMTP Email: <strong>{configData.integrations.smtpConfigured ? 'Configured' : 'In-App Notifications Only'}</strong></li>
                <li>• Database: <strong>{configData.integrations.externalPostgresConfigured ? 'External PostgreSQL / Supabase' : 'Embedded PostgreSQL (PGlite)'}</strong></li>
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
