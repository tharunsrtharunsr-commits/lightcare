import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  FileUp,
  HeartPulse,
  MessageSquare,
  Phone,
  RefreshCw,
  Star,
  Trash2,
  Users,
  Video,
  XCircle,
} from 'lucide-react';
import { PortalChatPanel } from '../components/PortalChatPanel';
import { useAuth } from '../context/AuthContext';
import { useNetwork } from '../context/NetworkContext';
import { apiFetch, ApiError } from '../lib/api';
import { compressMedicalImage, formatBytes } from '../lib/imageCompressor';

interface AppointmentRow {
  id: string;
  doctor_id: string;
  booking_reference: string;
  appointment_date: string;
  start_time: string;
  end_time: string;
  consultation_type: 'audio' | 'video' | 'text';
  appointment_status: string;
  payment_status: string;
  consultation_fee: string;
  doctor_name: string;
  specialization_name: string;
  consultation_id: string | null;
  chief_complaint?: string | null;
  booked_member_name?: string | null;
  booked_member_relation?: string | null;
  booked_member_age?: number | null;
  booked_member_village?: string | null;
}

interface SpecialistBookingRow {
  id: string;
  booking_reference: string;
  hospital_name: string;
  specialist_name: string;
  department_name: string;
  qualifications: string | null;
  appointment_date: string;
  preferred_time: string;
  consultation_mode: string;
  chief_complaint: string | null;
  booking_status: string;
  hospital_phone: string | null;
  booked_member_name?: string | null;
  booked_member_relation?: string | null;
  booked_member_age?: number | null;
  booked_member_village?: string | null;
}

interface PatientProfileData {
  patient: {
    id: string;
    full_name: string;
    phone: string;
    blood_group: string | null;
    gender: string | null;
    city: string | null;
    allergies: string | null;
    existing_conditions: string | null;
    medical_history: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
  };
}

interface MedicalRecordRow {
  id: string;
  recordType: string;
  title: string;
  fileType: string;
  fileSize: number;
  uploadedAt: string;
  signedUrl: string;
}

interface PaymentRow {
  id: string;
  gateway_order_id: string;
  amount: string;
  payment_method: string;
  payment_status: string;
  refund_status: string;
  receipt_number: string;
  booking_reference: string;
  doctor_name: string;
  created_at: string;
}

export const PatientDashboard: React.FC = () => {
  const { user } = useAuth();
  const { offlineRequests, isOnline, syncOfflineQueue, clearSynced } = useNetwork();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = (searchParams.get('tab') || 'appointments') as 'appointments' | 'chat' | 'health' | 'reports';
  const bookedRefBanner = searchParams.get('bookedRef');
  const bookedMemberBanner = searchParams.get('bookedMember');
  const [selectedChat, setSelectedChat] = useState<{
    kind: 'consultation' | 'specialist';
    id: string;
    title: string;
    subtitle: string;
  } | null>(null);

  const [feedbackTarget, setFeedbackTarget] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<AppointmentRow | null>(null);
  const [reschedDate, setReschedDate] = useState(new Date(Date.now() + 86400_000).toISOString().slice(0, 10));
  const [reschedSlot, setReschedSlot] = useState<{ startTime: string; endTime: string } | null>(null);
  const [rating, setRating] = useState(5);
  const [comments, setComments] = useState('');
  const [msg, setMsg] = useState('');

  const [healthForm, setHealthForm] = useState({
    city: 'Mangaluru',
    bloodGroup: '',
    gender: '',
    allergies: '',
    existingConditions: '',
    medicalHistory: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
  });
  const [reportTitle, setReportTitle] = useState('');
  const [reportType, setReportType] = useState('scan_xray');
  const [reportFile, setReportFile] = useState<File | null>(null);
  const [compressSummary, setCompressSummary] = useState('');
  const [uploadErr, setUploadErr] = useState('');

  const { data: apptData } = useQuery<{ appointments: AppointmentRow[] }>({
    queryKey: ['patient-appointments'],
    queryFn: () => apiFetch('/appointments'),
  });

  const { data: reschedSlots } = useQuery<{ slots: Array<{ startTime: string; endTime: string; available: boolean }> }>({
    queryKey: ['resched-slots', rescheduleTarget?.doctor_id, reschedDate],
    queryFn: () => apiFetch(`/doctors/${rescheduleTarget!.doctor_id}/slots?date=${reschedDate}`, { skipAuth: true }),
    enabled: Boolean(rescheduleTarget),
  });

  const { data: specBookingData } = useQuery<{ bookings: SpecialistBookingRow[] }>({
    queryKey: ['patient-specialist-bookings'],
    queryFn: () => apiFetch('/appointments/specialist-bookings'),
  });

  const { data: healthData } = useQuery<PatientProfileData>({
    queryKey: ['patient-me-health'],
    queryFn: () => apiFetch('/patients/me'),
  });

  const { data: recordsData } = useQuery<{ records: MedicalRecordRow[] }>({
    queryKey: ['medical-records'],
    queryFn: () => apiFetch('/records'),
  });

  useEffect(() => {
    if (!healthData?.patient) return;
    const p = healthData.patient;
    setHealthForm({
      city: p.city || 'Mangaluru',
      bloodGroup: p.blood_group || '',
      gender: p.gender || '',
      allergies: p.allergies || '',
      existingConditions: p.existing_conditions || '',
      medicalHistory: p.medical_history || '',
      emergencyContactName: p.emergency_contact_name || '',
      emergencyContactPhone: p.emergency_contact_phone || '',
    });
  }, [healthData?.patient?.id]);

  const setTab = (tab: 'appointments' | 'chat' | 'health' | 'reports') => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next);
  };

  const openChatFor = (chat: { kind: 'consultation' | 'specialist'; id: string; title: string; subtitle: string }) => {
    setSelectedChat(chat);
    setTab('chat');
  };

  const { data: payData } = useQuery<{ payments: PaymentRow[] }>({
    queryKey: ['patient-payments'],
    queryFn: () => apiFetch('/payments/history'),
  });

  const cancelSpecialistBooking = async (id: string) => {
    await apiFetch(`/appointments/specialist-bookings/${id}/cancel`, { method: 'POST' });
    setMsg('Specialist appointment request cancelled.');
    queryClient.invalidateQueries({ queryKey: ['patient-specialist-bookings'] });
  };

  const cancelAppointment = async (id: string) => {
    await apiFetch(`/appointments/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Cancelled by patient from dashboard' }),
    });
    setMsg('Appointment cancelled.');
    queryClient.invalidateQueries({ queryKey: ['patient-appointments'] });
    queryClient.invalidateQueries({ queryKey: ['patient-payments'] });
  };

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackTarget) return;
    await apiFetch('/support/feedback', {
      method: 'POST',
      body: JSON.stringify({ appointmentId: feedbackTarget, rating, comments }),
    });
    setFeedbackTarget(null);
    setComments('');
    setMsg('Thank you! Your verified review has been recorded.');
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-[#0D9488] uppercase">Patient Portal</p>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">Welcome, {user?.fullName}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/doctors" className="rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white">
            Book New Appointment
          </Link>
          <Link to="/records" className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold">
            Records & Labs
          </Link>
          <Link to="/prescriptions" className="rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold">
            Prescriptions
          </Link>
        </div>
      </div>

      {msg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {bookedRefBanner && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50 p-4">
          <div className="flex items-start gap-2.5">
            <Users className="mt-0.5 h-5 w-5 shrink-0 text-[#0D9488]" />
            <div>
              <p className="text-sm font-bold text-[#0B1F3A]">
                Appointment Booked • Ref {bookedRefBanner}
              </p>
              <p className="text-xs text-teal-900">
                Booked Member: <strong>{bookedMemberBanner || user?.fullName}</strong>. You can chat with the doctor/care desk or share compressed X-rays anytime.
              </p>
            </div>
          </div>
          {searchParams.get('chatKind') === 'specialist' && searchParams.get('chatId') && (
            <button
              type="button"
              onClick={() =>
                openChatFor({
                  kind: 'specialist',
                  id: searchParams.get('chatId')!,
                  title: `Portal Chat • ${bookedRefBanner}`,
                  subtitle: `Booked Member: ${bookedMemberBanner || user?.fullName}`,
                })
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white"
            >
              <MessageSquare className="h-3.5 w-3.5" /> Chat in Portal
            </button>
          )}
        </div>
      )}

      {/* 4-Tab Patient Portal Navigation */}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'appointments', label: 'Booked Members & Appointments', icon: Calendar },
          { id: 'chat', label: 'Portal Chat', icon: MessageSquare },
          { id: 'health', label: 'Health Record', icon: HeartPulse },
          { id: 'reports', label: 'Compressed Reports', icon: FileUp },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'appointments' | 'chat' | 'health' | 'reports')}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
                active ? 'bg-[#0B1324] text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {/* Offline PWA Queue Banner */}
      {offlineRequests.length > 0 && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-amber-900">Offline Appointment Queue (PWA)</h2>
              <p className="text-xs text-amber-800">Non-sensitive booking intents queued locally when offline.</p>
            </div>
            <div className="flex gap-2">
              {isOnline && (
                <button
                  type="button"
                  onClick={() => syncOfflineQueue(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Sync Now
                </button>
              )}
              <button
                type="button"
                onClick={clearSynced}
                className="cursor-pointer rounded-full border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900"
              >
                Clear Synced
              </button>
            </div>
          </div>
          <div className="mt-3 space-y-2">
            {offlineRequests.map((item) => (
              <div key={item.idempotencyKey} className="flex items-center justify-between rounded-xl bg-white px-3.5 py-2 text-xs">
                <span>
                  {item.doctorName} — {item.appointmentDate} at {item.startTime} ({item.consultationType})
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-bold uppercase">{item.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'appointments' && (
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Appointments List */}
        <div className="space-y-4 lg:col-span-7">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#0B1F3A]">
            <Calendar className="h-5 w-5 text-[#0F4C81]" /> Your Appointments
          </h2>

          {(apptData?.appointments || []).length === 0 && (specBookingData?.bookings || []).length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No appointments booked yet.
            </div>
          ) : (
            <>
              {(specBookingData?.bookings || []).map((sb) => (
                <div key={sb.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-slate-500">{sb.booking_reference}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold text-[#0D9488]">
                          <Building2 className="h-3 w-3" /> {sb.hospital_name}
                        </span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-[#0B1F3A]">{sb.specialist_name}</h3>
                      <p className="text-xs text-[#0D9488]">{sb.department_name}</p>
                      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#0B1F3A]">
                        <Users className="h-3.5 w-3.5 text-[#0F4C81]" />
                        Booked Member: {sb.booked_member_name || user?.fullName} ({sb.booked_member_relation || 'Self'}
                        {sb.booked_member_age ? `, ${sb.booked_member_age} yrs` : ''}
                        {sb.booked_member_village ? ` • ${sb.booked_member_village}` : ''})
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        {String(sb.appointment_date).slice(0, 10)} • {sb.preferred_time.slice(0, 5)} • Mode:{' '}
                        <strong className="uppercase">{sb.consultation_mode.replace('_', ' ')}</strong>
                      </p>
                      {sb.chief_complaint && (
                        <p className="mt-1 text-xs text-slate-500">Reason: {sb.chief_complaint}</p>
                      )}
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-block rounded-full px-3 py-1 text-xs font-bold capitalize ${
                          sb.booking_status === 'cancelled'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-sky-50 text-[#0F4C81]'
                        }`}
                      >
                        {sb.booking_status}
                      </span>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openChatFor({
                          kind: 'specialist',
                          id: sb.id,
                          title: `${sb.specialist_name} (${sb.hospital_name})`,
                          subtitle: `Booked Member: ${sb.booked_member_name || user?.fullName} • Ref ${sb.booking_reference}`,
                        })
                      }
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white"
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> Chat in Portal
                    </button>
                    {sb.hospital_phone && (
                      <a
                        href={`tel:${sb.hospital_phone}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50"
                      >
                        <Phone className="h-3.5 w-3.5" /> Call Hospital
                      </a>
                    )}
                    {sb.booking_status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => cancelSpecialistBooking(sb.id)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {(apptData?.appointments || []).map((a) => (
              <div key={a.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-slate-500">{a.booking_reference}</span>
                    <h3 className="text-base font-bold text-[#0B1F3A]">{a.doctor_name}</h3>
                    <p className="text-xs text-[#0D9488]">{a.specialization_name}</p>
                    <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-[#0B1F3A]">
                      <Users className="h-3.5 w-3.5 text-[#0F4C81]" />
                      Booked Member: {a.booked_member_name || user?.fullName} ({a.booked_member_relation || 'Self'}
                      {a.booked_member_age ? `, ${a.booked_member_age} yrs` : ''}
                      {a.booked_member_village ? ` • ${a.booked_member_village}` : ''})
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {String(a.appointment_date).slice(0, 10)} • {a.start_time.slice(0, 5)} • Mode:{' '}
                      <strong className="uppercase">{a.consultation_type}</strong>
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-[#0F4C81] capitalize">
                      {a.appointment_status.replace('_', ' ')}
                    </span>
                    {Number(a.consultation_fee) > 0 && (
                      <p className="mt-1 text-xs font-semibold text-slate-600">
                        ₹{a.consultation_fee} ({a.payment_status})
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {a.consultation_id && ['confirmed', 'in_progress'].includes(a.appointment_status) && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          openChatFor({
                            kind: 'consultation',
                            id: a.consultation_id!,
                            title: a.doctor_name,
                            subtitle: `Booked Member: ${a.booked_member_name || user?.fullName} • ${a.booking_reference}`,
                          })
                        }
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> Chat in Portal
                      </button>
                      <Link
                        to={`/consultation/${a.consultation_id}`}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white"
                      >
                        <Video className="h-3.5 w-3.5" /> Join Room
                      </Link>
                    </>
                  )}
                  {['reserved', 'pending_payment'].includes(a.appointment_status) && a.payment_status !== 'paid' && (
                    <Link
                      to={`/checkout/${a.id}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white"
                    >
                      <CreditCard className="h-3.5 w-3.5" /> Pay Now
                    </Link>
                  )}
                  {a.appointment_status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => setFeedbackTarget(a.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-300 px-3.5 py-2 text-xs font-semibold"
                    >
                      <Star className="h-3.5 w-3.5 text-amber-500" /> Leave Feedback
                    </button>
                  )}
                  {['reserved', 'pending_payment', 'confirmed'].includes(a.appointment_status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRescheduleTarget(a);
                          setReschedSlot(null);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-slate-300 px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50"
                      >
                        <Calendar className="h-3.5 w-3.5" /> Reschedule
                      </button>
                      <button
                        type="button"
                        onClick={() => cancelAppointment(a.id)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-red-200 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
              ))}
            </>
          )}
        </div>

        {/* Payment History, Reschedule & Feedback Form */}
        <div className="space-y-6 lg:col-span-5">
          {rescheduleTarget && (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-5">
              <h3 className="font-bold text-[#0B1F3A]">
                Reschedule {rescheduleTarget.booking_reference} ({rescheduleTarget.doctor_name})
              </h3>
              <input
                type="date"
                min={new Date().toISOString().slice(0, 10)}
                value={reschedDate}
                onChange={(e) => {
                  setReschedDate(e.target.value);
                  setReschedSlot(null);
                }}
                className="mt-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <div className="mt-3 grid grid-cols-3 gap-1.5">
                {(reschedSlots?.slots || [])
                  .filter((s) => s.available)
                  .slice(0, 9)
                  .map((s) => (
                    <button
                      key={s.startTime}
                      type="button"
                      onClick={() => setReschedSlot(s)}
                      className={`cursor-pointer rounded-lg border py-1.5 text-xs font-semibold ${
                        reschedSlot?.startTime === s.startTime
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {s.startTime}
                    </button>
                  ))}
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={!reschedSlot}
                  onClick={async () => {
                    if (!reschedSlot) return;
                    await apiFetch(`/appointments/${rescheduleTarget.id}/reschedule`, {
                      method: 'PATCH',
                      body: JSON.stringify({
                        appointmentDate: reschedDate,
                        startTime: reschedSlot.startTime,
                        endTime: reschedSlot.endTime,
                      }),
                    });
                    setRescheduleTarget(null);
                    setMsg('Appointment rescheduled successfully.');
                    queryClient.invalidateQueries({ queryKey: ['patient-appointments'] });
                  }}
                  className="cursor-pointer rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  Confirm New Slot
                </button>
                <button
                  type="button"
                  onClick={() => setRescheduleTarget(null)}
                  className="cursor-pointer text-xs text-slate-600"
                >
                  Close
                </button>
              </div>
            </div>
          )}
          {feedbackTarget && (
            <form onSubmit={submitFeedback} className="rounded-2xl border border-teal-200 bg-teal-50/60 p-5">
              <h3 className="font-bold text-[#0B1F3A]">Submit Verified Doctor Rating</h3>
              <div className="mt-3 flex gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold ${
                      rating >= n ? 'bg-amber-400 text-white' : 'bg-white text-slate-500'
                    }`}
                  >
                    {n} ★
                  </button>
                ))}
              </div>
              <textarea
                required
                rows={3}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="How was your audio/video/text consultation experience?"
                className="mt-3 w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm"
              />
              <div className="mt-3 flex gap-2">
                <button type="submit" className="cursor-pointer rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white">
                  Submit Review
                </button>
                <button type="button" onClick={() => setFeedbackTarget(null)} className="cursor-pointer text-xs text-slate-600">
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-[#0B1F3A]">
              <FileText className="h-4 w-4 text-[#0F4C81]" /> Payment History & Receipts
            </h2>
            <div className="space-y-3">
              {(payData?.payments || []).length === 0 ? (
                <p className="text-xs text-slate-500">No payments recorded yet.</p>
              ) : (
                payData!.payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-3 text-xs">
                    <div>
                      <p className="font-bold text-[#0B1F3A]">{p.receipt_number}</p>
                      <p className="text-slate-600">{p.doctor_name} • {p.booking_reference}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold">₹{p.amount}</p>
                      <span className="text-[11px] font-semibold uppercase text-[#0D9488]">{p.payment_status}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
      )}

      {activeTab === 'chat' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-2.5 lg:col-span-4">
            <h2 className="text-sm font-bold text-[#0B1F3A] uppercase">Active Consultations</h2>
            {(apptData?.appointments || [])
              .filter((a) => a.consultation_id && a.appointment_status !== 'cancelled')
              .map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() =>
                    setSelectedChat({
                      kind: 'consultation',
                      id: a.consultation_id!,
                      title: a.doctor_name,
                      subtitle: `Booked Member: ${a.booked_member_name || user?.fullName} • ${a.booking_reference}`,
                    })
                  }
                  className={`w-full cursor-pointer rounded-2xl border p-3.5 text-left transition ${
                    selectedChat?.id === a.consultation_id ? 'border-[#0F4C81] bg-sky-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <p className="text-sm font-bold text-[#0B1F3A]">{a.doctor_name}</p>
                  <p className="text-xs text-[#0D9488]">
                    Member: {a.booked_member_name || user?.fullName} ({a.booked_member_relation || 'Self'})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {String(a.appointment_date).slice(0, 10)} • {a.start_time.slice(0, 5)}
                  </p>
                </button>
              ))}
            {(specBookingData?.bookings || [])
              .filter((sb) => sb.booking_status !== 'cancelled')
              .map((sb) => (
                <button
                  key={sb.id}
                  type="button"
                  onClick={() =>
                    setSelectedChat({
                      kind: 'specialist',
                      id: sb.id,
                      title: `${sb.specialist_name} (${sb.hospital_name})`,
                      subtitle: `Booked Member: ${sb.booked_member_name || user?.fullName} • ${sb.booking_reference}`,
                    })
                  }
                  className={`w-full cursor-pointer rounded-2xl border p-3.5 text-left transition ${
                    selectedChat?.id === sb.id ? 'border-[#0F4C81] bg-sky-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <p className="text-sm font-bold text-[#0B1F3A]">{sb.specialist_name}</p>
                  <p className="text-xs text-[#0D9488]">
                    Member: {sb.booked_member_name || user?.fullName} ({sb.booked_member_relation || 'Self'})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {sb.hospital_name} • {String(sb.appointment_date).slice(0, 10)}
                  </p>
                </button>
              ))}
            {(apptData?.appointments || []).filter((a) => a.consultation_id).length === 0 &&
              (specBookingData?.bookings || []).filter((s) => s.booking_status !== 'cancelled').length === 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-500">
                  Book an appointment first to chat directly with your doctor or care desk.
                </div>
              )}
          </div>
          <div className="lg:col-span-8">
            {selectedChat ? (
              <PortalChatPanel
                kind={selectedChat.kind}
                targetId={selectedChat.id}
                title={selectedChat.title}
                subtitle={selectedChat.subtitle}
                userRole="patient"
              />
            ) : (
              <div className="flex h-[300px] items-center justify-center rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Select a booked doctor on the left to start chatting or send compressed X-rays/reports.
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'health' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiFetch('/patients/me', {
              method: 'PATCH',
              body: JSON.stringify(healthForm),
            });
            setMsg('Personal Health Record updated cleanly.');
            queryClient.invalidateQueries({ queryKey: ['patient-me-health'] });
          }}
          className="rounded-2xl border border-slate-200 bg-white p-6"
        >
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-[#0B1F3A]">
            <HeartPulse className="h-5 w-5 text-[#0D9488]" /> Personal Health Record
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Village / Town</label>
              <input
                value={healthForm.city}
                onChange={(e) => setHealthForm({ ...healthForm, city: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Blood Group</label>
              <input
                value={healthForm.bloodGroup}
                onChange={(e) => setHealthForm({ ...healthForm, bloodGroup: e.target.value })}
                placeholder="e.g. O+"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Gender</label>
              <select
                value={healthForm.gender}
                onChange={(e) => setHealthForm({ ...healthForm, gender: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Allergies</label>
              <input
                value={healthForm.allergies}
                onChange={(e) => setHealthForm({ ...healthForm, allergies: e.target.value })}
                placeholder="e.g. Penicillin, Dust, Peanuts"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Existing Chronic Conditions</label>
              <input
                value={healthForm.existingConditions}
                onChange={(e) => setHealthForm({ ...healthForm, existingConditions: e.target.value })}
                placeholder="e.g. Diabetes, Hypertension, Asthma"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Medical History & Past Diagnoses</label>
              <textarea
                rows={3}
                value={healthForm.medicalHistory}
                onChange={(e) => setHealthForm({ ...healthForm, medicalHistory: e.target.value })}
                placeholder="e.g. Diagnosed with typhoid in 2024, cataract surgery..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Emergency Contact Name</label>
              <input
                value={healthForm.emergencyContactName}
                onChange={(e) => setHealthForm({ ...healthForm, emergencyContactName: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Emergency Contact Phone</label>
              <input
                value={healthForm.emergencyContactPhone}
                onChange={(e) => setHealthForm({ ...healthForm, emergencyContactPhone: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            className="mt-5 cursor-pointer rounded-full bg-[#0B1324] px-6 py-2.5 text-xs font-semibold text-white"
          >
            Save Health Record
          </button>
        </form>
      )}

      {activeTab === 'reports' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!reportFile) return;
              setUploadErr('');
              try {
                const fd = new FormData();
                fd.append('file', reportFile);
                fd.append('title', reportTitle || reportFile.name);
                fd.append('recordType', reportType);
                await apiFetch('/records', { method: 'POST', body: fd });
                setReportTitle('');
                setReportFile(null);
                setCompressSummary('');
                setMsg('Compressed report encrypted and uploaded to your vault.');
                queryClient.invalidateQueries({ queryKey: ['medical-records'] });
              } catch (err) {
                setUploadErr(err instanceof ApiError ? err.message : 'Upload failed.');
              }
            }}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5"
          >
            <h2 className="flex items-center gap-2 font-bold text-[#0B1F3A]">
              <FileUp className="h-4 w-4 text-[#0F4C81]" /> Compress & Upload X-Ray / Report
            </h2>
            <p className="text-xs text-slate-500">
              Images and X-rays are resized & converted to WebP (&lt; 150 KB) inside your browser before upload to work smoothly on 2G/3G.
            </p>
            {uploadErr && <p className="rounded-xl bg-red-50 p-2.5 text-xs text-red-700">{uploadErr}</p>}
            <input
              required
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              placeholder="Report title (e.g. Chest X-Ray)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="scan_xray">X-Ray / Scan</option>
              <option value="lab_report">Lab Report</option>
              <option value="previous_prescription">Previous Prescription</option>
              <option value="discharge_summary">Discharge Summary</option>
            </select>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={async (e) => {
                const raw = e.target.files?.[0];
                if (!raw) return;
                const res = await compressMedicalImage(raw);
                setReportFile(res.file);
                setCompressSummary(
                  res.savedPercent > 0
                    ? `Compressed ${formatBytes(res.originalBytes)} -> ${formatBytes(res.compressedBytes)} (${res.savedPercent}% saved)`
                    : `Ready: ${formatBytes(res.compressedBytes)}`
                );
              }}
              className="w-full text-xs"
            />
            {compressSummary && (
              <p className="rounded-xl bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800">{compressSummary}</p>
            )}
            <button
              type="submit"
              disabled={!reportFile}
              className="w-full cursor-pointer rounded-full bg-[#0B1324] py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              Compress & Upload Report
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {(recordsData?.records || []).length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No compressed reports uploaded yet.
              </div>
            ) : (
              recordsData!.records.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
                  <div>
                    <p className="font-bold text-[#0B1F3A]">{r.title}</p>
                    <p className="text-xs text-slate-500">
                      {r.recordType.replace('_', ' ')} • {formatBytes(r.fileSize)} •{' '}
                      {new Date(r.uploadedAt).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={r.signedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#0F4C81]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/records/${r.id}`, { method: 'DELETE' });
                        queryClient.invalidateQueries({ queryKey: ['medical-records'] });
                      }}
                      className="cursor-pointer rounded-full p-1.5 text-slate-400 hover:text-red-600"
                      aria-label="Delete report"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
