import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Building2, Clock, MapPin, Phone, ShieldCheck, Star } from 'lucide-react';
import { SkeletonCard } from '../components/ProtectedRoute';
import { apiFetch } from '../lib/api';
import { COMMON_HEALTH_FILTERS } from '../lib/symptoms';

interface PublicSpecialistItem {
  id: string;
  full_name: string;
  qualifications: string;
  designation: string;
  specialization_slug: string;
  department_name: string;
  experience_summary: string | null;
  hospital_name: string;
  hospital_address: string;
  hospital_phone: string | null;
  hospital_website: string | null;
  source_name: string;
}

interface DoctorListItem {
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
  avg_rating: number;
  review_count: number;
}

export const DoctorsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [specialization, setSpecialization] = useState(searchParams.get('specialization') || '');
  const [date, setDate] = useState('');
  const [language, setLanguage] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);

  const { data: specsData } = useQuery<{ specializations: Array<{ id: string; name: string; slug: string }> }>({
    queryKey: ['public-specializations'],
    queryFn: () => apiFetch('/public/specializations', { skipAuth: true }),
  });

  const { data: publicSpecsData, isLoading: publicLoading } = useQuery<{
    specialists: PublicSpecialistItem[];
    pagination: { page: number; totalPages: number; total: number };
  }>({
    queryKey: ['public-specialists-dir', search, specialization],
    queryFn: () => {
      const qs = new URLSearchParams({ page: '1', limit: '30' });
      if (search) qs.set('search', search);
      if (specialization) qs.set('specialization', specialization);
      return apiFetch(`/public/specialists?${qs.toString()}`, { skipAuth: true });
    },
  });

  const { data, isLoading } = useQuery<{
    doctors: DoctorListItem[];
    pagination: { page: number; totalPages: number; total: number };
  }>({
    queryKey: ['doctors-directory', page, search, specialization, date, language, onlineOnly],
    queryFn: () => {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '9',
        verifiedOnly: 'true',
      });
      if (search) qs.set('search', search);
      if (specialization) qs.set('specialization', specialization);
      if (date) qs.set('date', date);
      if (language) qs.set('language', language);
      if (onlineOnly) qs.set('onlineOnly', 'true');
      return apiFetch(`/doctors?${qs.toString()}`, { skipAuth: true });
    },
  });

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-[#0B1F3A]">Find Verified Doctors</h1>
        <p className="mt-1 text-sm text-slate-600">
          Every doctor listed below is admin-verified. Filter by speciality, spoken language, availability, or date.
        </p>
      </div>

      {/* Filters */}
      <div className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Doctor, fever, common diseases, hospital..."
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        />
        <select
          value={specialization}
          onChange={(e) => {
            const v = e.target.value;
            setSpecialization(v);
            setPage(1);
            setSearchParams(v ? { specialization: v } : {});
          }}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Specialities</option>
          {(specsData?.specializations || []).map((s) => (
            <option key={s.id} value={s.slug}>{s.name}</option>
          ))}
        </select>
        <input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by available date"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        />
        <select
          value={language}
          onChange={(e) => {
            setLanguage(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">Any Language</option>
          <option value="Kannada">Kannada</option>
          <option value="Tulu">Tulu</option>
          <option value="Konkani">Konkani</option>
          <option value="English">English</option>
          <option value="Hindi">Hindi</option>
        </select>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium">
          <input
            type="checkbox"
            checked={onlineOnly}
            onChange={(e) => setOnlineOnly(e.target.checked)}
          />
          <span>Online Available</span>
        </label>
      </div>

      <div className="mb-8 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-500">Find by common issue:</span>
        {COMMON_HEALTH_FILTERS.map((chip) => {
          const active = search.trim().toLowerCase() === chip.query;
          return (
            <button
              key={chip.query}
              type="button"
              onClick={() => {
                setSearch(active ? '' : chip.query);
                setSpecialization('');
                setPage(1);
              }}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition ${
                active
                  ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                  : 'border-slate-200 bg-white text-[#0B1F3A] hover:border-[#0D9488]'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
        {(search || specialization) && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSpecialization('');
              setSearchParams({});
              setPage(1);
            }}
            className="cursor-pointer rounded-full px-3 py-1 text-xs font-semibold text-[#0F4C81] hover:underline"
          >
            Reset Filters
          </button>
        )}
      </div>

      {isLoading || publicLoading ? (
        <div className="grid gap-5 md:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} lines={4} />
          ))}
        </div>
      ) : (data?.doctors || []).length === 0 && (publicSpecsData?.specialists || []).length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
          No verified doctors or specialists matched your current filters. Try clearing one or more filters.
        </div>
      ) : (
        <>
          {(data?.doctors || []).length > 0 && (
            <div className="mb-10">
              <h2 className="mb-4 text-lg font-bold text-[#0B1F3A]">
                Verified LightCare Telehealth Doctors
              </h2>
              <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {data!.doctors.map((doc) => (
                  <div key={doc.id} className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-lg font-bold text-[#0B1F3A]">{doc.full_name}</h3>
                          <p className="text-xs font-semibold text-[#0D9488]">{doc.specialization_name}</p>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3.5 w-3.5" /> Verified
                        </span>
                      </div>

                      <p className="mt-2 text-xs text-slate-600">{doc.qualifications} • {doc.experience_years} yrs experience</p>
                      <p className="mt-1 text-[11px] text-slate-500">Reg: {doc.medical_registration_number}</p>
                      {doc.hospital_name && (
                        <p className="mt-1 text-xs font-medium text-[#0F4C81]">{doc.hospital_name}</p>
                      )}
                      {doc.bio && <p className="mt-2.5 line-clamp-2 text-xs text-slate-600">{doc.bio}</p>}

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {doc.languages.map((l) => (
                          <span key={l} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                            {l}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-5 border-t border-slate-100 pt-4">
                      <div className="mb-3 flex items-center justify-between text-xs text-slate-600">
                        {doc.review_count > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
                            <Star className="h-3.5 w-3.5 fill-amber-400" /> {doc.avg_rating} ({doc.review_count})
                          </span>
                        ) : (
                          <span>{doc.experience_years} yrs exp</span>
                        )}
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Clock className="h-3.5 w-3.5" /> Slots Open
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Link
                          to={`/doctors/${doc.id}`}
                          className="rounded-full border border-slate-300 py-2 text-center text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50"
                        >
                          View Profile
                        </Link>
                        <Link
                          to={`/book/${doc.id}`}
                          className="rounded-full bg-[#0B1324] py-2 text-center text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          Book Now
                        </Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(data?.pagination.totalPages ?? 1) > 1 && (
            <div className="mb-10 flex items-center justify-center gap-3">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="cursor-pointer rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-xs text-slate-600">
                Page {data!.pagination.page} of {data!.pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= data!.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="cursor-pointer rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}

          {(publicSpecsData?.specialists || []).length > 0 && (
            <div>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#0B1F3A]">
                    Mangaluru Hospital Specialists Directory
                  </h2>
                  <p className="text-xs text-slate-500">
                    Public specialist profiles published by official Mangaluru hospitals. Book directly via hospital desk or portal.
                  </p>
                </div>
                <Link
                  to="/register/doctor"
                  className="rounded-full border border-slate-300 px-4 py-1.5 text-xs font-semibold text-[#0F4C81] hover:bg-slate-50"
                >
                  Doctor? Offer Online Consults
                </Link>
              </div>
              <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {publicSpecsData!.specialists.map((spec) => (
                  <div key={spec.id} className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#366CA3] text-xs font-bold text-white">
                            {spec.full_name.replace(/^Dr\.\s*/i, '').slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <h3 className="text-base font-bold text-[#0B1F3A]">{spec.full_name}</h3>
                            <p className="text-xs font-semibold text-[#0D9488]">{spec.department_name}</p>
                          </div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81]">
                          <Building2 className="h-3.5 w-3.5" /> Official Listing
                        </span>
                      </div>

                      <p className="mt-2.5 text-xs font-medium text-slate-700">{spec.qualifications}</p>
                      <p className="mt-1 text-xs text-slate-500">{spec.designation}</p>
                      {spec.experience_summary && (
                        <p className="mt-1 text-xs font-semibold text-[#0B1F3A]">{spec.experience_summary}</p>
                      )}
                      <p className="mt-2 flex items-start gap-1 text-xs text-[#0F4C81]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>{spec.hospital_name}</strong> — {spec.hospital_address}
                        </span>
                      </p>
                      <p className="mt-1.5 text-[10px] text-slate-400">Source: {spec.source_name}</p>
                    </div>

                    <div className="mt-5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
                      {spec.hospital_phone ? (
                        <a
                          href={`tel:${spec.hospital_phone}`}
                          className="inline-flex items-center justify-center gap-1 rounded-full border border-slate-300 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50"
                        >
                          <Phone className="h-3 w-3" /> Call Hospital
                        </a>
                      ) : (
                        <Link
                          to="/hospitals"
                          className="rounded-full border border-slate-300 py-2 text-center text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50"
                        >
                          Hospital Info
                        </Link>
                      )}
                      <Link
                        to={`/book/specialist/${spec.id}`}
                        className="rounded-full bg-[#0B1324] py-2 text-center text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Book Now
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
