import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileUp,
  HeartPulse,
  MessageSquare,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react';
import { PortalChatPanel } from '../components/PortalChatPanel';
import { apiFetch, ApiError } from '../lib/api';
import { formatBytes } from '../lib/imageCompressor';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const DoctorDashboard: React.FC<{ focusVerification?: boolean }> = ({ focusVerification }) => {
  const queryClient = useQueryClient();
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docType, setDocType] = useState('medical_registration_certificate');
  const [feeInput, setFeeInput] = useState('');
  const [slotDay, setSlotDay] = useState(1);
  const [slotStart, setSlotStart] = useState('09:00');
  const [slotEnd, setSlotEnd] = useState('13:00');
  const [statusMsg, setStatusMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [activeTab, setActiveTab] = useState<'queue' | 'setup'>(focusVerification ? 'setup' : 'queue');
  const [selectedApptId, setSelectedApptId] = useState<string | null>(null);
  const [patientSubTab, setPatientSubTab] = useState<'chat' | 'records'>('chat');

  const { data: profileData } = useQuery<{
    doctor: {
      id: string;
      full_name: string;
      medical_registration_number: string;
      qualifications: string;
      specialization_name: string;
      consultation_fee: string;
      verification_status: string;
      is_online_available: boolean;
    };
  }>({
    queryKey: ['doctor-me-profile'],
    queryFn: () => apiFetch('/doctors/me/profile'),
  });

  const { data: docsData } = useQuery<{
    documents: Array<{ id: string; documentType: string; originalFilename: string; verificationStatus: string; rejectionReason: string | null; signedUrl: string | null }>;
  }>({
    queryKey: ['doctor-me-docs'],
    queryFn: () => apiFetch('/doctors/me/documents'),
  });

  const { data: availData } = useQuery<{
    availability: Array<{ id: string; day_of_week: number; start_time: string; end_time: string; slot_duration: number }>;
  }>({
    queryKey: ['doctor-me-avail'],
    queryFn: () => apiFetch('/doctors/me/availability'),
  });

  const { data: apptsData } = useQuery<{
    appointments: Array<{
      id: string;
      booking_reference: string;
      appointment_date: string;
      start_time: string;
      consultation_type: string;
      appointment_status: string;
      patient_name: string;
      patient_phone: string;
      patient_id: string;
      consultation_id: string | null;
      chief_complaint?: string | null;
      booked_member_name?: string | null;
      booked_member_relation?: string | null;
      booked_member_age?: number | null;
      booked_member_village?: string | null;
    }>;
  }>({
    queryKey: ['doctor-appointments'],
    queryFn: () => apiFetch('/appointments'),
  });

  const selectedAppt =
    (apptsData?.appointments || []).find((a) => a.id === selectedApptId) || apptsData?.appointments[0] || null;

  const { data: patientSummaryData } = useQuery<{
    summary: {
      full_name: string;
      blood_group: string | null;
      gender: string | null;
      city: string | null;
      allergies: string | null;
      existing_conditions: string | null;
      medical_history: string | null;
    };
  }>({
    queryKey: ['doctor-patient-summary', selectedAppt?.patient_id],
    queryFn: () => apiFetch(`/patients/${selectedAppt!.patient_id}/medical-summary`),
    enabled: Boolean(selectedAppt?.patient_id && activeTab === 'queue'),
  });

  const { data: patientRecordsData } = useQuery<{
    records: Array<{ id: string; title: string; recordType: string; fileSize: number; uploadedAt: string; signedUrl: string }>;
  }>({
    queryKey: ['doctor-patient-records', selectedAppt?.patient_id],
    queryFn: () => apiFetch(`/records?patientId=${selectedAppt!.patient_id}`),
    enabled: Boolean(selectedAppt?.patient_id && activeTab === 'queue'),
  });

  const toggleOnlineStatus = async () => {
    if (!doc) return;
    await apiFetch('/doctors/me/profile', {
      method: 'PATCH',
      body: JSON.stringify({ isOnlineAvailable: !doc.is_online_available }),
    });
    setStatusMsg(!doc.is_online_available ? 'You are now Online for Patient Portal Chat.' : 'Status set to Busy / Offline.');
    queryClient.invalidateQueries({ queryKey: ['doctor-me-profile'] });
  };

  const { data: earnData } = useQuery<{
    summary: { total_earned: string; paid_consultations: number; total_refunded: string };
  }>({
    queryKey: ['doctor-earnings'],
    queryFn: () => apiFetch('/doctors/me/earnings'),
  });

  const doc = profileData?.doctor;
  const isVerified = doc?.verification_status === 'approved';

  const uploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    setErrMsg('');
    try {
      const fd = new FormData();
      fd.append('file', docFile);
      fd.append('documentType', docType);
      await apiFetch('/doctors/me/documents', { method: 'POST', body: fd });
      setStatusMsg('Verification document uploaded securely and queued for Admin approval.');
      setDocFile(null);
      queryClient.invalidateQueries({ queryKey: ['doctor-me-docs'] });
      queryClient.invalidateQueries({ queryKey: ['doctor-me-profile'] });
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Upload failed.');
    }
  };

  const updateFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feeInput) return;
    await apiFetch('/doctors/me/profile', {
      method: 'PATCH',
      body: JSON.stringify({ consultationFee: Number(feeInput) }),
    });
    setStatusMsg('Consultation fee updated.');
    queryClient.invalidateQueries({ queryKey: ['doctor-me-profile'] });
  };

  const addScheduleBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    const current = (availData?.availability || []).map((a) => ({
      dayOfWeek: a.day_of_week,
      startTime: a.start_time.slice(0, 5),
      endTime: a.end_time.slice(0, 5),
      slotDuration: a.slot_duration,
      isAvailable: true,
    }));
    current.push({
      dayOfWeek: slotDay,
      startTime: slotStart,
      endTime: slotEnd,
      slotDuration: 15,
      isAvailable: true,
    });
    await apiFetch('/doctors/me/availability', {
      method: 'PUT',
      body: JSON.stringify({ slots: current }),
    });
    setStatusMsg('Availability schedule updated.');
    queryClient.invalidateQueries({ queryKey: ['doctor-me-avail'] });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold text-[#0D9488] uppercase">Doctor Portal</p>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">{doc?.full_name || 'Doctor Dashboard'}</h1>
          {doc && (
            <p className="text-xs text-slate-600">
              {doc.specialization_name} • {doc.qualifications} • Reg: {doc.medical_registration_number}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {doc && (
            <button
              type="button"
              onClick={toggleOnlineStatus}
              className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                doc.is_online_available
                  ? 'bg-teal-600 text-white hover:bg-teal-700'
                  : 'border border-slate-300 bg-white text-slate-600'
              }`}
            >
              {doc.is_online_available ? '● Online for Chat' : '○ Set Available'}
            </button>
          )}
          {isVerified ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3.5 py-1.5 text-xs font-bold text-emerald-800">
              <ShieldCheck className="h-4 w-4" /> Admin Verified
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3.5 py-1.5 text-xs font-bold text-amber-800">
              <AlertTriangle className="h-4 w-4" /> Status: {doc?.verification_status || 'pending'}
            </span>
          )}
        </div>
      </div>

      {!isVerified && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Appointments Locked Until Admin Verification:</strong> Upload your valid Karnataka Medical Council certificate or MBBS/MD registration below. Unverified doctors cannot accept real patient appointments.
        </div>
      )}

      {statusMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4" /> <span>{statusMsg}</span>
        </div>
      )}
      {errMsg && <div className="mb-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{errMsg}</div>}

      {/* Earnings & Queue Overview */}
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Booked Members</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0B1F3A]">{(apptsData?.appointments || []).length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Completed / Paid</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0F4C81]">{earnData?.summary.paid_consultations || 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Verified Earnings</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0D9488]">₹{earnData?.summary.total_earned || '0.00'}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Current Fee</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0B1F3A]">₹{doc?.consultation_fee || '0'}</p>
        </div>
      </div>

      {!focusVerification && (
        <div className="mb-6 flex gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('queue')}
            className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold ${
              activeTab === 'queue' ? 'bg-[#0B1324] text-white' : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            Booked Patients, Chat & Health Records
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('setup')}
            className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold ${
              activeTab === 'setup' ? 'bg-[#0B1324] text-white' : 'border border-slate-200 bg-white text-slate-700'
            }`}
          >
            Verification, Fee & Schedule
          </button>
        </div>
      )}

      {activeTab === 'queue' && !focusVerification && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A]">
              <Users className="h-4 w-4 text-[#0D9488]" /> Booked Members Queue
            </h2>
            {(apptsData?.appointments || []).length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No patients booked yet.
              </div>
            ) : (
              apptsData!.appointments.map((a) => {
                const isSelected = selectedAppt?.id === a.id;
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setSelectedApptId(a.id)}
                    className={`w-full cursor-pointer rounded-2xl border p-4 text-left transition ${
                      isSelected ? 'border-[#0F4C81] bg-sky-50/70' : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] font-bold text-slate-500">{a.booking_reference}</span>
                        <h3 className="text-sm font-bold text-[#0B1F3A]">
                          {a.booked_member_name || a.patient_name}{' '}
                          <span className="text-xs font-normal text-slate-600">
                            ({a.booked_member_relation || 'Self'}
                            {a.booked_member_age ? `, ${a.booked_member_age} yrs` : ''})
                          </span>
                        </h3>
                        <p className="text-xs text-slate-600">
                          {String(a.appointment_date).slice(0, 10)} • {a.start_time.slice(0, 5)} • {a.consultation_type.toUpperCase()}
                        </p>
                        {a.chief_complaint && (
                          <p className="mt-1 truncate text-xs text-slate-500">Symptoms: {a.chief_complaint}</p>
                        )}
                      </div>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#0F4C81] capitalize">
                        {a.appointment_status}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-7">
            {selectedAppt ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                  <div>
                    <p className="text-xs font-bold text-[#0D9488] uppercase">Selected Booked Member</p>
                    <h3 className="text-lg font-bold text-[#0B1F3A]">
                      {selectedAppt.booked_member_name || selectedAppt.patient_name}{' '}
                      <span className="text-xs font-medium text-slate-500">
                        ({selectedAppt.booked_member_relation || 'Self'}
                        {selectedAppt.booked_member_village ? ` • ${selectedAppt.booked_member_village}` : ''})
                      </span>
                    </h3>
                    {selectedAppt.patient_phone && (
                      <p className="text-xs text-slate-500">Account Holder: {selectedAppt.patient_name} ({selectedAppt.patient_phone})</p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPatientSubTab('chat')}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                        patientSubTab === 'chat' ? 'bg-[#0F4C81] text-white' : 'border border-slate-200 text-slate-700'
                      }`}
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> Portal Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => setPatientSubTab('records')}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                        patientSubTab === 'records' ? 'bg-[#0F4C81] text-white' : 'border border-slate-200 text-slate-700'
                      }`}
                    >
                      <HeartPulse className="h-3.5 w-3.5" /> Health Record
                    </button>
                    {selectedAppt.consultation_id && ['confirmed', 'in_progress'].includes(selectedAppt.appointment_status) && (
                      <Link
                        to={`/consultation/${selectedAppt.consultation_id}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[#0D9488] px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        <Video className="h-3.5 w-3.5" /> Full Room
                      </Link>
                    )}
                  </div>
                </div>

                {patientSubTab === 'chat' ? (
                  selectedAppt.consultation_id ? (
                    <PortalChatPanel
                      kind="consultation"
                      targetId={selectedAppt.consultation_id}
                      patientId={selectedAppt.patient_id}
                      title={`Chat with ${selectedAppt.booked_member_name || selectedAppt.patient_name}`}
                      subtitle={`Booking ${selectedAppt.booking_reference} • Attach compressed reports anytime`}
                      userRole="doctor"
                    />
                  ) : (
                    <div className="rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-500">
                      Portal chat opens once payment/confirmation is complete for this appointment.
                    </div>
                  )
                ) : (
                  <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
                    <h4 className="text-sm font-bold text-[#0B1F3A]">Authorized Patient Health Record</h4>
                    {patientSummaryData?.summary ? (
                      <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-2">
                        <p><strong>Blood Group:</strong> {patientSummaryData.summary.blood_group || 'Not specified'}</p>
                        <p><strong>Village / City:</strong> {patientSummaryData.summary.city || 'Not specified'}</p>
                        <p className="sm:col-span-2"><strong>Allergies:</strong> {patientSummaryData.summary.allergies || 'None reported'}</p>
                        <p className="sm:col-span-2"><strong>Conditions:</strong> {patientSummaryData.summary.existing_conditions || 'None reported'}</p>
                        <p className="sm:col-span-2"><strong>History:</strong> {patientSummaryData.summary.medical_history || 'No history logged'}</p>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">Health summary becomes visible once appointment is confirmed.</p>
                    )}

                    <div>
                      <h5 className="mb-2 text-xs font-bold text-slate-600 uppercase">Compressed Reports & X-Rays</h5>
                      {(patientRecordsData?.records || []).length === 0 ? (
                        <p className="text-xs text-slate-500">No medical reports uploaded by this patient yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {patientRecordsData!.records.map((rec) => (
                            <div key={rec.id} className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs">
                              <div>
                                <p className="font-bold text-[#0B1F3A]">{rec.title}</p>
                                <p className="text-slate-500">{rec.recordType} • {formatBytes(rec.fileSize)}</p>
                              </div>
                              <a
                                href={rec.signedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-3 py-1 font-semibold text-[#0F4C81]"
                              >
                                View <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Select a booked patient on the left to chat or review their health record & compressed reports.
              </div>
            )}
          </div>
        </div>
      )}

      {(activeTab === 'setup' || focusVerification) && (
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Verification Docs + Fee + Availability */}
        <div className="space-y-5 lg:col-span-12">
          <form onSubmit={uploadDoc} className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 font-bold text-[#0B1F3A]">
              <FileUp className="h-4 w-4 text-[#0F4C81]" /> Verification Documents
            </h2>
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
              <option value="medical_registration_certificate">Medical Registration Certificate (KMC/NMC)</option>
              <option value="degree_certificate">MBBS / MD / MS Degree Certificate</option>
              <option value="government_id">Government Photo ID</option>
            </select>
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="mt-3 w-full text-xs" />
            <button type="submit" disabled={!docFile} className="mt-3 w-full cursor-pointer rounded-full bg-[#0B1324] py-2.5 text-xs font-semibold text-white disabled:opacity-50">
              Upload Verification Document
            </button>

            <div className="mt-4 space-y-2">
              {(docsData?.documents || []).map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span>{d.originalFilename || d.documentType}</span>
                  <span className="font-semibold capitalize text-[#0F4C81]">{d.verificationStatus}</span>
                </div>
              ))}
            </div>
          </form>

          <form onSubmit={updateFee} className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-[#0B1F3A]">Manage Consultation Fee</h2>
            <div className="mt-3 flex gap-2">
              <input
                type="number"
                min={0}
                value={feeInput}
                onChange={(e) => setFeeInput(e.target.value)}
                placeholder={`Current: ₹${doc?.consultation_fee || 0}`}
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <button type="submit" className="cursor-pointer rounded-full bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white">
                Save Fee
              </button>
            </div>
          </form>

          <form onSubmit={addScheduleBlock} className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 font-bold text-[#0B1F3A]">
              <Clock className="h-4 w-4 text-[#0D9488]" /> Add Availability Block
            </h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <select value={slotDay} onChange={(e) => setSlotDay(Number(e.target.value))} className="rounded-xl border border-slate-300 px-2 py-2 text-xs">
                {DAYS.map((d, i) => (
                  <option key={d} value={i}>{d}</option>
                ))}
              </select>
              <input type="time" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="rounded-xl border border-slate-300 px-2 py-2 text-xs" />
              <input type="time" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} className="rounded-xl border border-slate-300 px-2 py-2 text-xs" />
            </div>
            <button type="submit" className="mt-3 w-full cursor-pointer rounded-full border border-slate-300 py-2 text-xs font-semibold hover:bg-slate-50">
              Add Weekly Slot Block
            </button>
          </form>
        </div>
      </div>
      )}
    </div>
  );
};
