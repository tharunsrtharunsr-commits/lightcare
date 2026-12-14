import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Building2, Calendar, ShieldCheck, Star } from 'lucide-react';
import { SkeletonCard } from '../components/ProtectedRoute';
import { apiFetch } from '../lib/api';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const DoctorProfilePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();

  const { data, isLoading } = useQuery<{
    doctor: {
      id: string;
      full_name: string;
      medical_registration_number: string;
      qualifications: string;
      specialization_name: string;
      experience_years: number;
      consultation_fee: string;
      languages: string[];
      bio: string | null;
      verification_status: string;
      bookable: boolean;
      hospital_name: string | null;
      hospital_address: string | null;
    };
    availability: Array<{ day_of_week: number; start_time: string; end_time: string; slot_duration: number }>;
    reviews: Array<{ id: string; rating: number; review: string; patient_first_name: string; created_at: string }>;
  }>({
    queryKey: ['doctor-detail', id],
    queryFn: () => apiFetch(`/doctors/${id}`, { skipAuth: true }),
    enabled: Boolean(id),
  });

  if (isLoading) return <div className="mx-auto max-w-4xl p-6"><SkeletonCard lines={6} /></div>;
  if (!data?.doctor) return <div className="p-10 text-center text-sm">Doctor not found.</div>;

  const d = data.doctor;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <Link to="/doctors" className="mb-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C81] hover:underline">
        <ArrowLeft className="h-4 w-4" /> Back to Doctors
      </Link>

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold text-[#0B1F3A]">{d.full_name}</h1>
              {d.bookable ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <ShieldCheck className="h-4 w-4" /> Verified Physician
                </span>
              ) : (
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                  Verification {d.verification_status}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm font-semibold text-[#0D9488]">{d.specialization_name}</p>
            <p className="mt-1 text-sm text-slate-600">{d.qualifications} • {d.experience_years} years experience</p>
            <p className="mt-1 text-xs text-slate-500">Medical Registration No: {d.medical_registration_number}</p>
          </div>
          <div className="rounded-2xl bg-slate-50 p-4 text-left sm:text-right">
            <p className="text-xs font-medium text-slate-600">Online Consultation</p>
            {d.bookable && (
              <Link
                to={`/book/${d.id}`}
                className="mt-2.5 inline-block rounded-full bg-[#0B1324] px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Book Now
              </Link>
            )}
          </div>
        </div>

        {d.hospital_name && (
          <div className="mt-5 flex items-center gap-2 rounded-xl bg-sky-50 px-4 py-3 text-xs text-[#0F4C81]">
            <Building2 className="h-4 w-4 shrink-0" />
            <span>Affiliated with <strong>{d.hospital_name}</strong> ({d.hospital_address})</span>
          </div>
        )}

        {d.bio && <p className="mt-5 text-sm leading-relaxed text-slate-700">{d.bio}</p>}

        <div className="mt-6">
          <h2 className="text-sm font-bold text-[#0B1F3A]">Languages Spoken</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {d.languages.map((l) => (
              <span key={l} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium">{l}</span>
            ))}
          </div>
        </div>

        <div className="mt-8">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
            <Calendar className="h-4 w-4 text-[#0D9488]" /> Weekly Consultation Schedule
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.availability.map((av, i) => (
              <div key={i} className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs">
                <span className="font-semibold">{DAYS[av.day_of_week]}</span>
                <span className="text-slate-600">{av.start_time.slice(0, 5)} – {av.end_time.slice(0, 5)} ({av.slot_duration}m)</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-8">
          <h2 className="mb-3 text-sm font-bold text-[#0B1F3A]">Verified Patient Reviews</h2>
          {data.reviews.length === 0 ? (
            <p className="text-xs text-slate-500">No moderated reviews yet.</p>
          ) : (
            <div className="space-y-3">
              {data.reviews.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                  <div className="flex items-center gap-1 text-amber-500">
                    {Array.from({ length: r.rating }).map((_, idx) => (
                      <Star key={idx} className="h-3.5 w-3.5 fill-amber-400" />
                    ))}
                  </div>
                  <p className="mt-2 text-sm text-slate-700">{r.review}</p>
                  <p className="mt-1 text-[11px] font-semibold text-slate-500">— {r.patient_first_name}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
