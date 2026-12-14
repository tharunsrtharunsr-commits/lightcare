import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  CheckCircle2,
  Database,
  ShieldAlert,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

export const AdminDashboard: React.FC = () => {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'analytics' | 'verifications' | 'users' | 'payments' | 'security' | 'tickets'>('analytics');
  const [rejectReason, setRejectReason] = useState('');
  const [notice, setNotice] = useState('');

  const { data: analytics } = useQuery<{
    totals: {
      registeredPatients: number;
      registeredDoctors: number;
      verifiedDoctors: number;
      pendingDoctorVerifications: number;
      rejectedDoctors: number;
      totalAppointments: number;
      completedConsultations: number;
      cancelledAppointments: number;
      totalPayments: number;
      totalRevenueInr: number;
      paymentSuccessRate: number;
    };
    popularSpecializations: Array<{ name: string; appointment_count: number }>;
    recentActivity: Array<{ id: string; action: string; entity_type: string; actor_name: string | null; created_at: string }>;
  }>({
    queryKey: ['admin-analytics'],
    queryFn: () => apiFetch('/admin/analytics'),
  });

  const { data: docVerifs } = useQuery<{
    doctors: Array<{
      id: string;
      full_name: string;
      medical_registration_number: string;
      qualifications: string;
      specialization_name: string;
      verification_status: string;
      documents: Array<{ id: string; document_type: string; signedUrl: string | null }>;
    }>;
  }>({
    queryKey: ['admin-doc-verifs'],
    queryFn: () => apiFetch('/admin/verifications/doctors'),
  });

  const { data: hospVerifs } = useQuery<{
    hospitals: Array<{ id: string; name: string; address: string; verification_status: string }>;
  }>({
    queryKey: ['admin-hosp-verifs'],
    queryFn: () => apiFetch('/admin/verifications/hospitals'),
  });

  const { data: usersData } = useQuery<{
    users: Array<{ id: string; full_name: string; email: string; role: string; account_status: string }>;
  }>({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch('/admin/users'),
    enabled: tab === 'users',
  });

  const { data: paymentsData } = useQuery<{
    payments: Array<{ id: string; receipt_number: string; amount: string; payment_status: string; patient_name: string; doctor_name: string; gateway_order_id: string }>;
  }>({
    queryKey: ['admin-payments'],
    queryFn: () => apiFetch('/admin/payments'),
    enabled: tab === 'payments',
  });

  const { data: auditData } = useQuery<{
    auditLogs: Array<{ id: string; action: string; entity_type: string; ip_address: string | null; actor_email: string | null; created_at: string }>;
  }>({
    queryKey: ['admin-audit-logs'],
    queryFn: () => apiFetch('/admin/audit-logs'),
    enabled: tab === 'security',
  });

  const { data: opsData } = useQuery<{
    dbEngine: string;
    uptimeSeconds: number;
    memoryMb: number;
    suspiciousEvents24h: number;
    backups: Array<{ id: string; file_path: string; created_at: string }>;
  }>({
    queryKey: ['admin-ops'],
    queryFn: () => apiFetch('/admin/operations'),
  });

  const { data: ticketsData } = useQuery<{
    tickets: Array<{ id: string; subject: string; category: string; status: string; description: string }>;
  }>({
    queryKey: ['admin-tickets'],
    queryFn: () => apiFetch('/admin/tickets'),
    enabled: tab === 'tickets',
  });

  const decideDoctor = async (doctorId: string, decision: 'approved' | 'rejected') => {
    await apiFetch(`/admin/verifications/doctors/${doctorId}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        rejectionReason: decision === 'rejected' ? rejectReason || 'Incomplete registration document' : undefined,
      }),
    });
    setNotice(`Doctor verification marked as ${decision}.`);
    queryClient.invalidateQueries({ queryKey: ['admin-doc-verifs'] });
    queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
  };

  const triggerBackup = async () => {
    await apiFetch('/admin/backups', { method: 'POST' });
    setNotice('Database logical snapshot backup completed.');
    queryClient.invalidateQueries({ queryKey: ['admin-ops'] });
  };

  const t = analytics?.totals;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-[#0F4C81] uppercase">Administration & Governance</p>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">LightCare Admin Dashboard</h1>
          <p className="text-xs text-slate-500">
            Engine: {opsData?.dbEngine || 'PostgreSQL'} • Memory: {opsData?.memoryMb || 0} MB • Suspicious Events (24h): {opsData?.suspiciousEvents24h || 0}
          </p>
        </div>
        <button
          type="button"
          onClick={triggerBackup}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white"
        >
          <Database className="h-3.5 w-3.5" /> Run DB Backup Snapshot
        </button>
      </div>

      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4" /> <span>{notice}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ['analytics', 'Analytics'],
            ['verifications', 'Doctor & Hospital Verifications'],
            ['users', 'Users'],
            ['payments', 'Payments'],
            ['security', 'Security & Audit Logs'],
            ['tickets', 'Reports & Support'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold ${
              tab === id ? 'bg-[#0F4C81] text-white' : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'analytics' && t && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Registered Patients', val: t.registeredPatients },
              { label: 'Verified Doctors', val: `${t.verifiedDoctors} / ${t.registeredDoctors}` },
              { label: 'Pending Verifications', val: t.pendingDoctorVerifications },
              { label: 'Completed Consultations', val: `${t.completedConsultations} / ${t.totalAppointments}` },
              { label: 'Cancelled Appointments', val: t.cancelledAppointments },
              { label: 'Total Revenue (INR)', val: `₹${t.totalRevenueInr}` },
              { label: 'Payment Success Rate', val: `${t.paymentSuccessRate}%` },
              { label: 'Rejected Doctors', val: t.rejectedDoctors },
            ].map((card) => (
              <div key={card.label} className="rounded-2xl border border-slate-200 bg-white p-5">
                <p className="text-xs text-slate-500">{card.label}</p>
                <p className="mt-1 text-2xl font-extrabold text-[#0B1F3A]">{card.val}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
                <Activity className="h-4 w-4 text-[#0D9488]" /> Popular Specializations
              </h2>
              <div className="space-y-3">
                {analytics!.popularSpecializations.map((s) => (
                  <div key={s.name}>
                    <div className="mb-1 flex justify-between text-xs font-medium">
                      <span>{s.name}</span>
                      <span>{s.appointment_count} bookings</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100">
                      <div
                        className="h-2 rounded-full bg-[#0D9488]"
                        style={{ width: `${Math.min(100, Math.max(8, s.appointment_count * 20))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-4 text-sm font-bold text-[#0B1F3A]">Recent Platform Activity</h2>
              <div className="space-y-2.5">
                {analytics!.recentActivity.map((act) => (
                  <div key={act.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                    <span className="font-semibold text-[#0B1F3A]">{act.action}</span>
                    <span className="text-slate-500">{act.actor_name || act.entity_type}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'verifications' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-4 flex items-center gap-2 font-bold text-[#0B1F3A]">
              <ShieldCheck className="h-4 w-4 text-[#0D9488]" /> Doctor Verification Queue
            </h2>
            <input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Optional rejection reason if rejecting..."
              className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="space-y-3">
              {(docVerifs?.doctors || []).map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
                  <div>
                    <p className="font-bold text-[#0B1F3A]">{d.full_name} ({d.medical_registration_number})</p>
                    <p className="text-xs text-slate-600">{d.specialization_name} • {d.qualifications}</p>
                    <div className="mt-1.5 flex gap-2">
                      {d.documents.map((doc) =>
                        doc.signedUrl ? (
                          <a key={doc.id} href={doc.signedUrl} target="_blank" rel="noreferrer" className="text-xs font-semibold text-[#0F4C81] underline">
                            View {doc.document_type}
                          </a>
                        ) : (
                          <span key={doc.id} className="text-xs text-slate-500">{doc.document_type}</span>
                        )
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold capitalize">{d.verification_status}</span>
                    <button
                      type="button"
                      onClick={() => decideDoctor(d.id, 'approved')}
                      className="cursor-pointer rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => decideDoctor(d.id, 'rejected')}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-bold text-[#0B1F3A]">Hospital Directory Verifications</h2>
            {(hospVerifs?.hospitals || []).map((h) => (
              <div key={h.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-bold">{h.name}</p>
                  <p className="text-slate-500">{h.address}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/admin/verifications/hospitals/${h.id}/decision`, {
                      method: 'POST',
                      body: JSON.stringify({ decision: 'approved', emergencyVerified: true }),
                    });
                    queryClient.invalidateQueries({ queryKey: ['admin-hosp-verifs'] });
                  }}
                  className="cursor-pointer rounded-full bg-[#0F4C81] px-3 py-1.5 font-semibold text-white"
                >
                  Approve ({h.verification_status})
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 flex items-center gap-2 font-bold text-[#0B1F3A]">
            <Users className="h-4 w-4 text-[#0F4C81]" /> Registered Accounts
          </h2>
          <div className="space-y-2">
            {(usersData?.users || []).map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-2.5 text-xs">
                <div>
                  <span className="font-bold text-[#0B1F3A]">{u.full_name}</span> • {u.email} ({u.role})
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const next = u.account_status === 'active' ? 'suspended' : 'active';
                    await apiFetch(`/admin/users/${u.id}/status`, {
                      method: 'PATCH',
                      body: JSON.stringify({ accountStatus: next }),
                    });
                    queryClient.invalidateQueries({ queryKey: ['admin-users'] });
                  }}
                  className="cursor-pointer rounded-full border border-slate-300 bg-white px-3 py-1 font-semibold"
                >
                  {u.account_status} (toggle)
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 font-bold text-[#0B1F3A]">Payment Transactions</h2>
          <div className="space-y-2">
            {(paymentsData?.payments || []).map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-xs">
                <div>
                  <p className="font-bold">{p.receipt_number} ({p.gateway_order_id})</p>
                  <p className="text-slate-600">{p.patient_name} → {p.doctor_name}</p>
                </div>
                <div className="text-right">
                  <p className="font-bold">₹{p.amount}</p>
                  <span className="uppercase text-[#0D9488]">{p.payment_status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 flex items-center gap-2 font-bold text-[#0B1F3A]">
            <ShieldAlert className="h-4 w-4 text-red-600" /> Security & Activity Audit Trail
          </h2>
          <div className="space-y-2">
            {(auditData?.auditLogs || []).map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2 text-xs">
                <span className="font-bold">{l.action}</span>
                <span className="text-slate-500">
                  {l.actor_email || 'anonymous'} • {l.ip_address || 'local'} • {new Date(l.created_at).toLocaleString('en-IN')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'tickets' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 font-bold text-[#0B1F3A]">Support Tickets & Complaints</h2>
          <div className="space-y-3">
            {(ticketsData?.tickets || []).map((tk) => (
              <div key={tk.id} className="rounded-xl border border-slate-200 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#0B1F3A]">{tk.subject} ({tk.category})</p>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch(`/admin/tickets/${tk.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: 'resolved' }),
                      });
                      queryClient.invalidateQueries({ queryKey: ['admin-tickets'] });
                    }}
                    className="cursor-pointer rounded-full bg-[#0D9488] px-3 py-1 font-semibold text-white"
                  >
                    {tk.status} (Resolve)
                  </button>
                </div>
                <p className="mt-1.5 text-slate-600">{tk.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
