import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  MessageSquare,
  Phone,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Users,
  Video,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { useAuth, type AuthUser } from '../context/AuthContext';
import { useNetwork } from '../context/NetworkContext';
import { apiFetch, ApiError } from '../lib/api';

interface SlotItem {
  startTime: string;
  endTime: string;
  available: boolean;
}

interface SpecialistDetail {
  id: string;
  directory_key: string;
  full_name: string;
  qualifications: string;
  designation: string | null;
  specialization_slug: string;
  specialization_name: string;
  department_name: string;
  hospital_name: string;
  hospital_address: string | null;
  hospital_phone: string | null;
  hospital_website: string | null;
}

export const BookingPage: React.FC = () => {
  const { doctorId, specialistId } = useParams<{ doctorId?: string; specialistId?: string }>();
  const isSpecialistMode = Boolean(specialistId);
  const { user, loginSuccess } = useAuth();
  const { isOnline, liteMode, effectiveType, queueBookingOffline } = useNetwork();
  const navigate = useNavigate();

  const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
  const [date, setDate] = useState(tomorrow);
  const [consultationType, setConsultationType] = useState<'audio' | 'video' | 'text' | 'in_person'>(
    liteMode || effectiveType === '2g' || effectiveType === 'slow-2g' ? 'audio' : 'audio'
  );
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [relation, setRelation] = useState('Self');
  const [memberName, setMemberName] = useState('');
  const [memberAge, setMemberAge] = useState('');
  const [memberGender, setMemberGender] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [villageTown, setVillageTown] = useState('');
  const [offlineConsent, setOfflineConsent] = useState(false);
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [queuedMsg, setQueuedMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { data: docData } = useQuery<{
    doctor: { id: string; full_name: string; specialization_name: string; consultation_fee: string; verification_status: string };
  }>({
    queryKey: ['doctor-detail', doctorId],
    queryFn: () => apiFetch(`/doctors/${doctorId}`, { skipAuth: true }),
    enabled: Boolean(doctorId && !isSpecialistMode),
  });

  const { data: specData } = useQuery<{ specialist: SpecialistDetail }>({
    queryKey: ['public-specialist-detail', specialistId],
    queryFn: () => apiFetch(`/public/specialists/${specialistId}`, { skipAuth: true }),
    enabled: Boolean(specialistId),
  });

  const { data: slotsData, isLoading: slotsLoading } = useQuery<{
    bookable: boolean;
    reason?: string;
    slots: SlotItem[];
  }>({
    queryKey: [isSpecialistMode ? 'specialist-slots' : 'doctor-slots', specialistId || doctorId, date],
    queryFn: () =>
      isSpecialistMode
        ? apiFetch(`/public/specialists/${specialistId}/slots?date=${date}`, { skipAuth: true })
        : apiFetch(`/doctors/${doctorId}/slots?date=${date}`, { skipAuth: true }),
    enabled: Boolean((specialistId || doctorId) && isOnline),
  });

  const ensurePatientSession = async (): Promise<{ user: AuthUser; token?: string }> => {
    if (user) {
      if (user.role !== 'patient') {
        throw new Error('Please sign in with a patient account to book an appointment.');
      }
      return { user };
    }

    if (authTab === 'login') {
      const authRes = await apiFetch<{ user: AuthUser; accessToken: string; refreshToken: string }>('/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier: loginIdentifier.trim(), password }),
      });
      if (authRes.user.role !== 'patient') {
        throw new Error('This account is not a patient account. Please use or register a patient account.');
      }
      loginSuccess(authRes);
      return { user: authRes.user, token: authRes.accessToken };
    }

    const regRes = await apiFetch<{ user: AuthUser; accessToken: string; refreshToken: string }>('/auth/register/patient', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        city: 'Mangaluru',
        state: 'Karnataka',
      }),
    });
    loginSuccess(regRes);
    return { user: regRes.user, token: regRes.accessToken };
  };

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setQueuedMsg('');
    if (!selectedSlot && isOnline) {
      setError('Please select an available time slot.');
      return;
    }

    if (!isOnline && doctorId) {
      if (!user || user.role !== 'patient') {
        setError('Please sign in first when queuing offline appointments.');
        return;
      }
      if (!offlineConsent) {
        setError('Please confirm consent to queue your booking request offline.');
        return;
      }
      const start = selectedSlot?.startTime || '10:00';
      const end = selectedSlot?.endTime || '10:15';
      await queueBookingOffline({
        idempotencyKey: `offline-${crypto.randomUUID()}`,
        doctorId,
        doctorName: docData?.doctor.full_name || 'LightCare Doctor',
        appointmentDate: date,
        startTime: start,
        endTime: end,
        consultationType: consultationType === 'in_person' ? 'audio' : consultationType,
        chiefComplaint,
        consentConfirmed: true,
      });
      setQueuedMsg('Saved to offline queue. It will automatically synchronize once your connection returns.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await ensurePatientSession();
      const authHeaders = session.token ? { Authorization: `Bearer ${session.token}` } : undefined;
      const resolvedMemberName =
        relation === 'Self'
          ? memberName.trim() || session.user.fullName
          : memberName.trim() || `${session.user.fullName} (${relation})`;
      const memberPayload = {
        memberName: resolvedMemberName,
        relation,
        memberAge: memberAge ? Number(memberAge) : null,
        memberGender: memberGender || null,
        memberPhone: memberPhone.trim() || null,
        villageTown: villageTown.trim() || null,
      };

      if (isSpecialistMode && specialistId) {
        const res = await apiFetch<{
          booking: { id: string; booking_reference: string };
        }>('/appointments/specialist-bookings', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            specialistId,
            appointmentDate: date,
            preferredTime: selectedSlot!.startTime,
            consultationMode: consultationType,
            chiefComplaint,
            member: memberPayload,
          }),
        });
        navigate(
          `/patient/dashboard?tab=appointments&bookedRef=${encodeURIComponent(
            res.booking.booking_reference
          )}&bookedMember=${encodeURIComponent(resolvedMemberName)}&chatKind=specialist&chatId=${res.booking.id}`
        );
        return;
      }

      const res = await apiFetch<{
        appointment: {
          id: string;
          booking_reference?: string;
          appointment_status: string;
          consultation_fee: string;
        };
      }>('/appointments/reserve', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          doctorId,
          appointmentDate: date,
          startTime: selectedSlot!.startTime,
          endTime: selectedSlot!.endTime,
          consultationType: consultationType === 'in_person' ? 'audio' : consultationType,
          chiefComplaint,
          idempotencyKey: `web-${crypto.randomUUID()}`,
          member: memberPayload,
        }),
      });
      if (res.appointment.appointment_status === 'confirmed' || Number(res.appointment.consultation_fee) === 0) {
        navigate(
          `/patient/dashboard?tab=appointments&bookedRef=${encodeURIComponent(
            res.appointment.booking_reference || 'Confirmed'
          )}&bookedMember=${encodeURIComponent(resolvedMemberName)}`
        );
      } else {
        navigate(`/checkout/${res.appointment.id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Unable to book slot.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <h1 className="text-2xl font-bold text-[#0B1F3A]">Book Consultation Slot</h1>
        {!isSpecialistMode && docData?.doctor && (
          <p className="mt-1 text-sm text-slate-600">
            {docData.doctor.full_name} • {docData.doctor.specialization_name}
          </p>
        )}
        {isSpecialistMode && specData?.specialist && (
          <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
            <p className="font-bold text-[#0B1F3A]">{specData.specialist.full_name}</p>
            <p className="text-xs font-medium text-[#0F4C81]">
              {specData.specialist.qualifications} • {specData.specialist.department_name}
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-slate-500" />
                {specData.specialist.hospital_name}
              </span>
              {specData.specialist.hospital_phone && (
                <a
                  href={`tel:${specData.specialist.hospital_phone}`}
                  className="inline-flex items-center gap-1 font-semibold text-[#0D9488] hover:underline"
                >
                  <Phone className="h-3.5 w-3.5" /> {specData.specialist.hospital_phone}
                </a>
              )}
            </div>
          </div>
        )}

        {!isOnline && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <WifiOff className="h-4 w-4 shrink-0" />
            <div>
              <strong>You are currently offline.</strong> You can save your booking request locally with consent and LightCare will sync automatically when network returns.
            </div>
          </div>
        )}

        {error && <div className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">{error}</div>}
        {queuedMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{queuedMsg}</span>
          </div>
        )}

        <form onSubmit={handleBook} className="mt-6 space-y-6">
          {/* Consultation Mode */}
          <div>
            <label className="mb-2 block text-xs font-bold text-slate-700 uppercase">
              1. Consultation Mode (Optimized for Rural Bandwidth)
            </label>
            <div className={`grid gap-3 ${isSpecialistMode ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
              {[
                { id: 'audio', title: 'Audio Call', sub: 'Preferred for 2G/3G', icon: Volume2 },
                { id: 'video', title: 'Adaptive Video', sub: 'Auto-scales bitrate', icon: Video },
                { id: 'text', title: 'Text Consult', sub: 'Lowest data (~150B)', icon: MessageSquare },
                ...(isSpecialistMode ? [{ id: 'in_person', title: 'Hospital OPD', sub: 'In-person visit', icon: Building2 }] : []),
              ].map((m) => {
                const Icon = m.icon;
                const active = consultationType === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setConsultationType(m.id as 'audio' | 'video' | 'text' | 'in_person')}
                    className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                      active ? 'border-[#0F4C81] bg-sky-50' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className={`h-5 w-5 ${active ? 'text-[#0F4C81]' : 'text-slate-500'}`} />
                    <div>
                      <p className="text-sm font-bold">{m.title}</p>
                      <p className="text-[11px] text-slate-500">{m.sub}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date & Slot (Smart Booking) */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 uppercase">2. Smart Slot Selection</label>
              {(slotsData?.slots || []).some((s) => s.available) && (
                <button
                  type="button"
                  onClick={() => {
                    const first = (slotsData?.slots || []).find((s) => s.available);
                    if (first) setSelectedSlot(first);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-[#0D9488] hover:bg-teal-100"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Auto-Pick Next Slot
                </button>
              )}
            </div>
            <input
              type="date"
              min={new Date().toISOString().slice(0, 10)}
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setSelectedSlot(null);
              }}
              className="mb-4 rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />

            {slotsLoading ? (
              <p className="text-xs text-slate-500">Loading real-time slots...</p>
            ) : slotsData && !slotsData.bookable ? (
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{slotsData.reason}</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {(slotsData?.slots || []).map((s) => (
                  <button
                    key={s.startTime}
                    type="button"
                    disabled={!s.available}
                    onClick={() => setSelectedSlot(s)}
                    className={`rounded-xl border px-2 py-2 text-xs font-semibold transition ${
                      !s.available
                        ? 'cursor-not-allowed border-slate-100 bg-slate-100 text-slate-400 line-through'
                        : selectedSlot?.startTime === s.startTime
                        ? 'cursor-pointer border-[#0F4C81] bg-[#0F4C81] text-white'
                        : 'cursor-pointer border-slate-300 bg-white text-[#0B1F3A] hover:border-[#0D9488]'
                    }`}
                  >
                    {s.startTime}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">3. Symptoms & Reason for Visit</label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {['Fever & Chills', 'Cold & Cough', 'Body Ache', 'Headache', 'Skin Rash', 'Follow-up Check'].map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() =>
                    setChiefComplaint((prev) =>
                      prev.toLowerCase().includes(sym.toLowerCase()) ? prev : prev ? `${prev}, ${sym}` : sym
                    )
                  }
                  className="cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#0D9488] hover:bg-teal-50"
                >
                  + {sym}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={chiefComplaint}
              onChange={(e) => setChiefComplaint(e.target.value)}
              placeholder="Briefly describe symptoms, duration, or reports you want reviewed..."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            />
          </div>

          {/* Booked Member Details */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
            <div className="mb-2.5 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#0D9488]" />
              <span className="text-xs font-bold text-[#0B1F3A] uppercase">
                4. Booked Member (Who is consulting?)
              </span>
            </div>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {['Self', 'Mother', 'Father', 'Child', 'Spouse', 'Other'].map((rel) => (
                <button
                  key={rel}
                  type="button"
                  onClick={() => setRelation(rel)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition ${
                    relation === rel ? 'bg-[#0B1324] text-white' : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {rel}
                </button>
              ))}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder={relation === 'Self' ? 'Patient Full Name (optional if Self)' : `${relation}'s Full Name`}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={memberAge}
                  onChange={(e) => setMemberAge(e.target.value)}
                  placeholder="Age"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                />
                <select
                  value={memberGender}
                  onChange={(e) => setMemberGender(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-sm"
                >
                  <option value="">Gender</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <input
                type="tel"
                value={memberPhone}
                onChange={(e) => setMemberPhone(e.target.value)}
                placeholder="Member Mobile (optional)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                type="text"
                value={villageTown}
                onChange={(e) => setVillageTown(e.target.value)}
                placeholder="Village / Town (e.g. Bantwal, Puttur)"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          {!user && isOnline && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-[#0F4C81]" />
                  <span className="text-xs font-bold text-[#0B1F3A] uppercase">
                    4. Patient Details to Confirm Booking
                  </span>
                </div>
                <div className="flex gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setAuthTab('register')}
                    className={`cursor-pointer rounded-full px-3 py-1 font-semibold ${
                      authTab === 'register' ? 'bg-[#0F4C81] text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    New Patient
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab('login')}
                    className={`cursor-pointer rounded-full px-3 py-1 font-semibold ${
                      authTab === 'login' ? 'bg-[#0F4C81] text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    Sign In
                  </button>
                </div>
              </div>

              {authTab === 'register' ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Patient Full Name"
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Mobile Number (e.g. 9845001122)"
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email Address"
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create Password (8+ chars)"
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder="Email or Mobile Number"
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
              )}
            </div>
          )}

          {!isOnline && (
            <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={offlineConsent}
                onChange={(e) => setOfflineConsent(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I consent to queue this booking request locally and submit it automatically when internet connectivity returns.
              </span>
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full cursor-pointer rounded-full bg-[#0B1324] py-3.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting
              ? 'Booking Appointment...'
              : !isOnline
              ? 'Queue Offline Appointment Request'
              : 'Book Now'}
          </button>
        </form>
      </div>
    </div>
  );
};

export const PaymentCheckoutPage: React.FC = () => {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const [method, setMethod] = useState<'upi' | 'card' | 'netbanking' | 'wallet'>('upi');
  const [orderInfo, setOrderInfo] = useState<{
    order: { id: string; gateway_order_id: string; amount: string; receipt_number: string };
    mode: string;
    keyId: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const createOrder = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        order: { id: string; gateway_order_id: string; amount: string; receipt_number: string };
        mode: string;
        keyId: string;
      }>('/payments/create-order', {
        method: 'POST',
        body: JSON.stringify({
          appointmentId,
          paymentMethod: method,
          idempotencyKey: `pay-${appointmentId}-${method}`,
        }),
      });
      setOrderInfo(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create Razorpay order.');
    } finally {
      setLoading(false);
    }
  };

  const simulateSandbox = async (outcome: 'success' | 'failure') => {
    if (!orderInfo) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ verified: boolean; razorpayPaymentId?: string }>('/payments/sandbox-simulate', {
        method: 'POST',
        body: JSON.stringify({
          orderId: orderInfo.order.gateway_order_id,
          paymentMethod: method,
          simulateOutcome: outcome,
        }),
      });
      if (res.verified) {
        setStatusMsg(`Payment verified on server (${res.razorpayPaymentId}). Redirecting to dashboard...`);
        setTimeout(() => navigate('/patient/dashboard'), 1400);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Payment failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex items-center gap-2 text-xs font-bold text-[#0D9488] uppercase">
          <CreditCard className="h-4 w-4" /> Razorpay Secure Checkout
        </div>
        <h1 className="mt-2 text-2xl font-bold text-[#0B1F3A]">Complete Consultation Payment</h1>
        <p className="mt-1 text-xs text-slate-600">
          LightCare never stores card numbers, CVV, or UPI PINs. All confirmations require server-side cryptographic signature verification.
        </p>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {statusMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        <div className="mt-6 space-y-3">
          <label className="block text-xs font-bold text-slate-700 uppercase">Payment Method</label>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {(['upi', 'card', 'netbanking', 'wallet'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`cursor-pointer rounded-xl border py-2.5 text-xs font-bold uppercase ${
                  method === m ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]' : 'border-slate-200 text-slate-700'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {!orderInfo ? (
          <button
            type="button"
            disabled={loading}
            onClick={createOrder}
            className="mt-6 w-full cursor-pointer rounded-full bg-[#0B1324] py-3.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            {loading ? 'Creating Order...' : 'Initialize Razorpay Order'}
          </button>
        ) : (
          <div className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Order ID</span>
              <span className="font-mono text-xs font-bold">{orderInfo.order.gateway_order_id}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Amount</span>
              <span className="text-lg font-extrabold text-[#0B1F3A]">₹{orderInfo.order.amount}</span>
            </div>
            <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
              Mode: <strong>{orderInfo.mode === 'sandbox' ? 'Razorpay Test Sandbox (Server HMAC Verified)' : 'Razorpay Live/Test API'}</strong>.
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => simulateSandbox('success')}
                className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-emerald-600 py-3 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <ShieldCheck className="h-4 w-4" /> Complete & Verify Payment
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => simulateSandbox('failure')}
                className="cursor-pointer rounded-full border border-red-300 bg-white py-3 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                Simulate Payment Failure
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 text-center">
          <Link to="/patient/dashboard" className="text-xs font-semibold text-slate-500 hover:underline">
            Return to Patient Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
};
