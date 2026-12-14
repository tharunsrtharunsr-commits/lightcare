import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Baby,
  Bone,
  Brain,
  Building2,
  Calendar,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  Ear,
  Eye,
  FileText,
  FlaskConical,
  HeartHandshake,
  HeartPulse,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  ExternalLink,
  Pill,
  Plus,
  Search,
  ShieldCheck,
  Smile,
  Sparkles,
  Star,
  Stethoscope,
  Video,
  Volume2,
  Zap,
} from 'lucide-react';
import { FacilityCardMedia } from '../components/MedicalArtwork';
import { SkeletonCard } from '../components/ProtectedRoute';
import { useNetwork } from '../context/NetworkContext';
import { apiFetch } from '../lib/api';
import { COMMON_HEALTH_FILTERS } from '../lib/symptoms';
import { PROJECT_CREDIT, TEAM_MEMBERS } from '../lib/team';

interface PublicStats {
  verifiedDoctors: number;
  publicSpecialistsCount?: number;
  completedConsultations: number;
  specializationsCount: number;
  verifiedHospitals: number;
  officialHospitalsCount?: number;
  averageRating: number | null;
}

interface SpecializationItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  verified_doctor_count: number;
  directory_specialist_count?: number;
}

interface DoctorCardItem {
  id: string;
  full_name: string;
  qualifications: string;
  specialization_name: string;
  specialization_slug: string;
  experience_years: number;
  consultation_fee: string;
  languages: string[];
  profile_image?: string | null;
  verification_status: string;
  is_online_available: boolean;
  hospital_name: string | null;
  avg_rating: number;
  review_count: number;
}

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
  source_url: string;
}

interface HospitalNearbyItem {
  googlePlaceId: string | null;
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  distanceKm: number | null;
  phone: string | null;
  website?: string | null;
  departments?: string[];
  rating: number | null;
  directionsUrl: string;
  source: string;
}

interface TestimonialItem {
  id: string;
  rating: number;
  review: string;
  patient_first_name: string;
  patient_city: string;
  doctor_name: string;
  specialization_name: string;
}

const SPEC_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Stethoscope,
  HeartPulse,
  Sparkles,
  Baby,
  Bone,
  HeartHandshake,
  Brain,
  Ear,
  Eye,
  Smile,
};

const FACILITIES = [
  {
    title: 'Online Doctor Consultation',
    desc: 'From preventive checkups to low-bandwidth audio, adaptive video, and text consultations.',
    to: '/doctors',
    icon: Volume2,
  },
  {
    title: 'Verified Medical Specialists',
    desc: 'Admin-verified KMC specialists collaborate across departments to build safe care plans.',
    to: '/doctors?verifiedOnly=true',
    icon: ShieldCheck,
  },
  {
    title: 'Lab Tests and Diagnostics',
    desc: 'Fast diagnostic test requests with clinic visit or home collection and quick reporting.',
    to: '/records?tab=labs',
    icon: FlaskConical,
  },
  {
    title: 'Digital Prescriptions',
    desc: 'Signed, versioned digital prescriptions ready to download securely from anywhere.',
    to: '/prescriptions',
    icon: FileText,
  },
  {
    title: 'Nearby Hospitals',
    desc: 'Discover verified Mangaluru hospitals with distance, directions, and Google Places data.',
    to: '/hospitals',
    icon: Building2,
  },
  {
    title: 'Pharmacy Support',
    desc: 'Forward e-prescriptions for convenient local pharmacy pickup across Dakshina Kannada.',
    to: '/records?tab=pharmacy',
    icon: Pill,
  },
  {
    title: 'Personal Medical Records',
    desc: 'Encrypted health vault with client-side report compression saving up to 90% data.',
    to: '/records',
    icon: HeartPulse,
  },
  {
    title: 'Easy Appointment Scheduling',
    desc: 'Book online, choose your physician, and queue bookings offline even on weak networks.',
    to: '/doctors',
    icon: CalendarCheck,
  },
];

const FAQS = [
  {
    q: 'Does LightCare work on weak 2G or 3G rural mobile connections?',
    a: 'Yes. Toggle 2G/3G Lite Mode (or let LightCare auto-detect slow connections) to prioritize audio-first or text consultations, strip heavy fonts/images, compress medical uploads, and queue appointment requests offline.',
  },
  {
    q: 'How do I know a doctor on LightCare is qualified?',
    a: 'Every doctor must submit their medical registration number and verification documents. Administrators review credentials before approving them—unverified doctors cannot accept patient bookings.',
  },
  {
    q: 'Are my medical records and prescriptions safe offline?',
    a: 'Sensitive medical reports, prescriptions, and auth tokens are never cached in insecure browser storage. Only non-sensitive app shell assets and your explicit offline booking request queue are saved locally.',
  },
  {
    q: 'Can LightCare be used during a medical emergency?',
    a: 'No. LightCare is not an emergency medical service. In case of chest pain, severe trauma, or acute emergency, call 108 or 112 immediately or visit the nearest hospital listed in our Mangaluru directory.',
  },
];

export const LandingPage: React.FC = () => {
  const { liteMode, setLiteMode, lastPayloadBytes } = useNetwork();
  const facilitiesTrackRef = useRef<HTMLDivElement | null>(null);

  const [doctorSearch, setDoctorSearch] = useState('');
  const [bandwidthSim, setBandwidthSim] = useState<'standard' | 'audio' | 'text'>('audio');
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<string>('');

  const { data: stats, isLoading: statsLoading } = useQuery<PublicStats>({
    queryKey: ['public-stats'],
    queryFn: () => apiFetch('/public/stats', { skipAuth: true }),
  });

  const { data: specsData, isLoading: specsLoading } = useQuery<{ specializations: SpecializationItem[] }>({
    queryKey: ['public-specializations'],
    queryFn: () => apiFetch('/public/specializations', { skipAuth: true }),
  });

  const { data: docsData, isLoading: docsLoading } = useQuery<{ doctors: DoctorCardItem[] }>({
    queryKey: ['landing-doctors', doctorSearch],
    queryFn: () =>
      apiFetch(`/doctors?limit=4&verifiedOnly=true&search=${encodeURIComponent(doctorSearch)}`, {
        skipAuth: true,
      }),
  });

  const { data: publicSpecsData, isLoading: publicSpecsLoading } = useQuery<{
    specialists: PublicSpecialistItem[];
  }>({
    queryKey: ['landing-public-specialists', doctorSearch],
    queryFn: () =>
      apiFetch(`/public/specialists?limit=12&search=${encodeURIComponent(doctorSearch)}`, {
        skipAuth: true,
      }),
  });

  const { data: hospitalsData, isLoading: hospLoading } = useQuery<{
    configured: boolean;
    fallbackNotice?: string;
    hospitals: HospitalNearbyItem[];
    officialDirectory?: HospitalNearbyItem[];
  }>({
    queryKey: ['landing-hospitals', userCoords?.lat, userCoords?.lng],
    queryFn: () => {
      const qs = userCoords ? `?lat=${userCoords.lat}&lng=${userCoords.lng}` : '';
      return apiFetch(`/hospitals/nearby${qs}`, { skipAuth: true });
    },
  });

  const { data: testimonialsData } = useQuery<{ testimonials: TestimonialItem[] }>({
    queryKey: ['public-testimonials'],
    queryFn: () => apiFetch('/public/testimonials', { skipAuth: true }),
  });

  const requestGeoLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus('Geolocation is not supported by your browser. Showing Mangaluru center.');
      return;
    }
    setGeoStatus('Requesting location permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeoStatus('Using your current location to sort nearby hospitals.');
      },
      () => {
        setGeoStatus('Location permission declined. Showing Mangaluru center.');
      },
      { timeout: 6000 }
    );
  };

  const scrollFacilities = (dir: -1 | 1) => {
    facilitiesTrackRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  return (
    <div className="bg-white text-[#111827]">
      {/* 1. SYNORA-INSPIRED SEAMLESS HERO CANVAS */}
      <section className="synora-hero-canvas relative overflow-hidden">
        {/* Blended Right-Side Physician Photography */}
        {!liteMode && (
          <div
            className="pointer-events-none absolute inset-y-0 right-0 hidden w-[62%] md:block lg:w-[58%]"
            aria-hidden="true"
          >
            <img
              src="/assets/doctor-kavitha.webp"
              alt="LightCare verified physician"
              className="hero-portrait-fade h-full w-full object-cover object-top"
            />
          </div>
        )}

        {/* Left subtle wash for high-contrast white headline legibility */}
        <div
          className="pointer-events-none absolute inset-y-0 left-0 w-full bg-gradient-to-r from-[#6C888F]/55 via-[#8CA4AC]/20 to-transparent md:w-2/3"
          aria-hidden="true"
        />

        <div className="relative mx-auto flex min-h-[540px] max-w-7xl flex-col justify-between px-4 pt-12 pb-10 sm:px-6 md:min-h-[600px] lg:px-8 lg:pt-16 lg:pb-12">
          {/* Top / Center Grid: Left Headline+CTAs | Right Minimalist Stats */}
          <div className="grid items-start gap-10 md:grid-cols-12">
            <div className="space-y-5 md:col-span-7 lg:col-span-6">
              <p className="text-[11px] font-semibold tracking-[0.14em] text-white/90 uppercase">
                DIGITAL HEALTHCARE PLATFORM
              </p>

              <h1 className="text-4xl font-semibold tracking-tight text-white drop-shadow-xs sm:text-5xl lg:text-[3.4rem] lg:leading-[1.04]">
                QUALITY HEALTHCARE,
                <span className="mt-1 flex flex-wrap items-center gap-3">
                  {!liteMode && (
                    <img
                      src="/assets/facility-hospital.jpg"
                      alt="Patient care"
                      className="inline-block h-10 w-16 rounded-lg border border-white/50 object-cover shadow-sm sm:h-12 sm:w-20"
                    />
                  )}
                  <span>CLOSER TO YOU.</span>
                </span>
              </h1>

              {/* Primary Black Pill + Secondary White Pill */}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  to="/doctors"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#0A0D12] px-6 py-3 text-[11px] font-bold tracking-[0.06em] text-white uppercase shadow-md transition hover:bg-slate-800"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>BOOK AN APPOINTMENT</span>
                </Link>
                <Link
                  to="/doctors"
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-white px-6 py-3 text-[11px] font-bold tracking-[0.06em] text-[#0A0D12] uppercase shadow-sm transition hover:bg-slate-100"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>FIND A DOCTOR</span>
                </Link>
              </div>
            </div>

            {/* Right Edge: Clean Borderless Real Stats Stack */}
            <div className="flex flex-row flex-wrap justify-between gap-6 md:col-span-5 md:flex-col md:items-end md:gap-5 md:text-right lg:col-span-6">
              {!statsLoading && stats && (
                <>
                  <div>
                    <p className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                      {stats.verifiedDoctors + (stats.publicSpecialistsCount ?? 0)}+
                    </p>
                    <p className="text-[11px] font-medium text-white/85">Mangaluru Specialists</p>
                  </div>
                  <div>
                    <p className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                      {stats.specializationsCount}
                    </p>
                    <p className="text-[11px] font-medium text-white/85">Medical Specialities</p>
                  </div>
                  <div>
                    <p className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                      {(stats.officialHospitalsCount ?? 0) + stats.verifiedHospitals}
                    </p>
                    <p className="text-[11px] font-medium text-white/85">Mangaluru Hospitals</p>
                  </div>
                  <div>
                    <p className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                      {stats.averageRating ? `${stats.averageRating}/5` : '2G/3G'}
                    </p>
                    <p className="text-[11px] font-medium text-white/85">
                      {stats.averageRating ? 'Verified Patient Rating' : 'Low-Bandwidth Ready'}
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Mobile Doctor Portrait preview */}
          {!liteMode && (
            <div className="my-6 overflow-hidden rounded-2xl border border-white/40 bg-white/30 md:hidden">
              <img
                src="/assets/doctor-kavitha.webp"
                alt="Verified LightCare physician"
                className="h-64 w-full object-cover object-top"
              />
            </div>
          )}

          {/* Hero Bottom Row: Supporting Copy Left + Scroll Pill Right */}
          <div className="mt-10 flex flex-wrap items-end justify-between gap-4 pt-4">
            <p className="max-w-md text-xs leading-relaxed text-white/90 sm:text-[13px]">
              Connect with verified doctors, access medical services and receive healthcare support from wherever you are — engineered for Mangaluru and rural 2G/3G networks.
            </p>

            <div className="flex items-center gap-3">
              <Link
                to="/hospitals"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/60 bg-white/20 px-4 py-2 text-[11px] font-semibold text-white backdrop-blur-sm transition hover:bg-white/30"
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>Nearby Hospitals</span>
              </Link>
              <button
                type="button"
                onClick={() => document.getElementById('facilities')?.scrollIntoView({ behavior: 'smooth' })}
                aria-label="Scroll to facilities"
                className="inline-flex h-9 w-16 cursor-pointer items-center justify-center rounded-full border border-white/60 bg-white/15 text-white backdrop-blur-sm transition hover:bg-white/25"
              >
                <ChevronsDown className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. HEALTHCARE FACILITIES (Synora Tall Cards with Misty Blue Bottom Gradient) */}
      <section id="facilities" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="mb-10 flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <h2 className="text-3xl font-semibold tracking-tight text-[#111827] sm:text-4xl sm:leading-[1.12]">
              Everything you need for better healthcare – in one place.
            </h2>
            <p className="mt-3 text-xs leading-relaxed text-slate-500 sm:text-sm">
              Healthcare shouldn&apos;t require visiting multiple clinics or waiting weeks for answers. LightCare connects verified specialists, diagnostics, digital prescriptions, and nearby Mangaluru hospitals in one place.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-end">
            <button
              type="button"
              onClick={() => scrollFacilities(-1)}
              className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border border-slate-200 bg-white text-[#111827] transition hover:border-slate-400"
              aria-label="Scroll facilities left"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollFacilities(1)}
              className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-2xl border border-slate-200 bg-white text-[#111827] transition hover:border-slate-400"
              aria-label="Scroll facilities right"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div ref={facilitiesTrackRef} className="no-scrollbar flex snap-x gap-5 overflow-x-auto pb-2">
          {FACILITIES.map((item, idx) => (
            <Link
              key={item.title}
              to={item.to}
              className="group min-w-[265px] max-w-[280px] shrink-0 snap-start transition hover:-translate-y-1"
            >
              <FacilityCardMedia variant={idx} title={item.title} desc={item.desc} />
            </Link>
          ))}
        </div>
      </section>

      {/* 3. SPECIALITIES SECTION (Synora Header + Horizontal Icon Tiles) */}
      <section id="specialities" className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8">
        <div className="mb-9 flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-lg">
            <h2 className="text-3xl font-semibold tracking-tight text-[#111827] sm:text-4xl sm:leading-[1.12]">
              Expert care across every major speciality.
            </h2>
            <p className="mt-3 text-xs leading-relaxed text-slate-500 sm:text-sm">
              Access verified physicians across 10 disciplines without the hassle of coordinating between multiple clinics.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/doctors"
              className="inline-flex items-center gap-2 rounded-full bg-[#0A0D12] px-5 py-3 text-[11px] font-bold tracking-[0.06em] text-white uppercase transition hover:bg-slate-800"
            >
              <Calendar className="h-3.5 w-3.5" />
              <span>BOOK AN APPOINTMENT</span>
            </Link>
            <Link
              to="/doctors"
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-5 py-3 text-[11px] font-bold tracking-[0.06em] text-[#0A0D12] uppercase transition hover:bg-slate-50"
            >
              <Search className="h-3.5 w-3.5" />
              <span>FIND A DOCTOR</span>
            </Link>
          </div>
        </div>

        {specsLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonCard key={i} lines={1} />
            ))}
          </div>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            {(specsData?.specializations || []).map((spec) => {
              const Icon = SPEC_ICON_MAP[spec.icon] || Stethoscope;
              return (
                <Link
                  key={spec.id}
                  to={`/doctors?specialization=${spec.slug}`}
                  className="group flex items-center gap-3.5 rounded-2xl border border-slate-100 bg-[#F8FAFC] p-3.5 transition hover:border-slate-300 hover:bg-white hover:shadow-sm"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-[#366CA3] shadow-2xs transition group-hover:bg-[#0A0D12] group-hover:text-white">
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold text-[#111827]">{spec.name}</h3>
                    <p className="text-[11px] text-slate-500">
                      {spec.verified_doctor_count + (spec.directory_specialist_count ?? 0)} specialist
                      {spec.verified_doctor_count + (spec.directory_specialist_count ?? 0) === 1 ? '' : 's'}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. VERIFIED DOCTOR DISCOVERY */}
      <section id="doctors" className="border-t border-slate-100 bg-[#F8FAFC]/80 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p className="text-xs font-bold tracking-[0.12em] text-[#366CA3] uppercase">Verified Physicians</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#111827] sm:text-3xl">
                Consult verified doctors online.
              </h2>
            </div>
            <div className="flex w-full gap-2 md:w-auto">
              <input
                type="search"
                value={doctorSearch}
                onChange={(e) => setDoctorSearch(e.target.value)}
                placeholder="Search doctor, fever, cold, hospital..."
                aria-label="Search doctors or health issues"
                className="w-full rounded-full border border-slate-300 bg-white px-4 py-2.5 text-sm focus:border-[#366CA3] focus:outline-none md:w-72"
              />
              <Link
                to="/doctors"
                className="shrink-0 rounded-full bg-[#0A0D12] px-5 py-2.5 text-xs font-bold tracking-wider text-white uppercase hover:bg-slate-800"
              >
                All Filters
              </Link>
            </div>
          </div>

          <div className="mb-6 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Quick issue filter:</span>
            {COMMON_HEALTH_FILTERS.slice(0, 8).map((chip) => {
              const active = doctorSearch.trim().toLowerCase() === chip.query;
              return (
                <button
                  key={chip.query}
                  type="button"
                  onClick={() => setDoctorSearch(active ? '' : chip.query)}
                  className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'border-[#0A0D12] bg-[#0A0D12] text-white'
                      : 'border-slate-200 bg-white text-[#111827] hover:border-[#366CA3]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
            {doctorSearch && (
              <button
                type="button"
                onClick={() => setDoctorSearch('')}
                className="cursor-pointer rounded-full px-3 py-1 text-xs font-semibold text-[#366CA3] hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          {docsLoading || publicSpecsLoading ? (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonCard key={i} lines={4} />
              ))}
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
              {(docsData?.doctors || []).map((doc) => (
                <div
                  key={doc.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs transition hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 px-5 pt-5">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#366CA3] text-base font-bold text-white">
                        {doc.full_name.replace('Dr. ', '').slice(0, 2).toUpperCase()}
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Verified Telehealth
                      </span>
                    </div>

                    <div className="p-5 pb-0">
                      <h3 className="text-base font-semibold text-[#111827]">{doc.full_name}</h3>
                      <p className="text-xs font-semibold text-[#366CA3]">{doc.specialization_name}</p>
                      <p className="mt-1 text-xs text-slate-500">{doc.qualifications}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {doc.languages.slice(0, 3).map((lang) => (
                          <span key={lang} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-600">
                            {lang}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 border-t border-slate-100 p-5 pt-4">
                    <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
                      <span>{doc.experience_years} yrs exp</span>
                      <span className="font-medium text-emerald-700">Online Available</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        to={`/doctors/${doc.id}`}
                        className="rounded-full border border-slate-200 py-2 text-center text-xs font-semibold text-[#111827] hover:bg-slate-50"
                      >
                        Profile
                      </Link>
                      <Link
                        to={`/book/${doc.id}`}
                        className="rounded-full bg-[#0A0D12] py-2 text-center text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Book Now
                      </Link>
                    </div>
                  </div>
                </div>
              ))}

              {(publicSpecsData?.specialists || []).map((spec) => (
                <div
                  key={spec.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs transition hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 px-5 pt-5">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#366CA3] text-base font-bold text-white">
                        {spec.full_name.replace(/^Dr\.\s*/i, '').slice(0, 2).toUpperCase()}
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81]">
                        <Building2 className="h-3.5 w-3.5" />
                        Hospital Directory
                      </span>
                    </div>

                    <div className="p-5 pb-0">
                      <h3 className="text-base font-semibold text-[#111827]">{spec.full_name}</h3>
                      <p className="text-xs font-semibold text-[#366CA3]">{spec.department_name}</p>
                      <p className="mt-1 text-xs text-slate-600">{spec.qualifications}</p>
                      <p className="mt-1 text-[11px] text-slate-500">{spec.designation}</p>
                      <p className="mt-2.5 flex items-center gap-1 text-xs font-medium text-[#111827]">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#0D9488]" />
                        <span className="truncate">{spec.hospital_name}</span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 border-t border-slate-100 p-5 pt-4">
                    <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
                      <span>{spec.experience_summary || 'Hospital Consultant'}</span>
                      <span>Mangaluru</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {spec.hospital_phone ? (
                        <a
                          href={`tel:${spec.hospital_phone}`}
                          className="inline-flex items-center justify-center gap-1 rounded-full border border-slate-200 py-2 text-xs font-semibold text-[#111827] hover:bg-slate-50"
                        >
                          <Phone className="h-3 w-3" /> Call Hospital
                        </a>
                      ) : (
                        <Link
                          to="/hospitals"
                          className="rounded-full border border-slate-200 py-2 text-center text-xs font-semibold text-[#111827] hover:bg-slate-50"
                        >
                          Hospital Info
                        </Link>
                      )}
                      <Link
                        to={`/book/specialist/${spec.id}`}
                        className="inline-flex items-center justify-center rounded-full bg-[#0A0D12] py-2 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Book Now
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!docsLoading &&
            !publicSpecsLoading &&
            (docsData?.doctors || []).length === 0 &&
            (publicSpecsData?.specialists || []).length === 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No doctors matched "{doctorSearch}". Try "fever", "common diseases", or clear the search filter.
                </p>
                <button
                  type="button"
                  onClick={() => setDoctorSearch('')}
                  className="mt-3 cursor-pointer rounded-full bg-[#0A0D12] px-5 py-2 text-xs font-semibold text-white"
                >
                  Show All Doctors
                </button>
              </div>
            )}
        </div>
      </section>

      {/* 5. HOW IT WORKS */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-10 text-center">
          <p className="text-xs font-bold tracking-[0.12em] text-[#366CA3] uppercase">Simple 4-Step Care</p>
          <h2 className="mt-1 text-2xl font-semibold text-[#111827] sm:text-3xl">How LightCare Works</h2>
        </div>

        <div className="relative grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { step: '01', title: 'Find a verified doctor', desc: 'Filter by speciality, hospital, spoken language (Kannada, Tulu, Konkani, English), and slot.' },
            { step: '02', title: 'Select your appointment', desc: 'Choose Audio, Adaptive Video, or Text mode with double-booking prevention.' },
            { step: '03', title: 'Consult online', desc: 'Join from any Android phone. Automatically drops video bitrate on weak 2G/3G signals.' },
            { step: '04', title: 'Receive your prescription', desc: 'Download your digitally signed PDF prescription and book follow-up labs.' },
          ].map((item) => (
            <div key={item.step} className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-6">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#0A0D12] text-xs font-bold text-white">
                {item.step}
              </span>
              <h3 className="mt-4 text-base font-semibold text-[#111827]">{item.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 6. RURAL HEALTHCARE INNOVATION (2G/3G COMPARISON) */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="grid items-center gap-8 rounded-3xl border border-slate-200 bg-gradient-to-br from-[#F0F6FA] via-white to-[#F2FBF9] p-6 sm:p-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-3 py-1 text-xs font-bold text-teal-900">
              <Zap className="h-3.5 w-3.5" /> 2G & 3G Rural Innovation
            </span>
            <h2 className="text-2xl font-semibold tracking-tight text-[#111827] sm:text-3xl">
              Healthcare that works even with weak internet.
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Engineered for rural Dakshina Kannada where mobile signals fluctuate between 2G and 3G. Never get disconnected mid-consultation.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <Volume2 className="h-4 w-4 text-[#366CA3]" />
                <p className="mt-1.5 text-xs font-bold">Audio-First</p>
                <p className="text-[11px] text-slate-500">24 kbps voice</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <Video className="h-4 w-4 text-[#0D9488]" />
                <p className="mt-1.5 text-xs font-bold">Adaptive Video</p>
                <p className="text-[11px] text-slate-500">Auto bitrate cap</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <MessageSquare className="h-4 w-4 text-slate-700" />
                <p className="mt-1.5 text-xs font-bold">Text Fallback</p>
                <p className="text-[11px] text-slate-500">~150B packets</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setLiteMode(!liteMode)}
                className="cursor-pointer rounded-full bg-[#0A0D12] px-6 py-3 text-xs font-bold tracking-wider text-white uppercase hover:bg-slate-800"
              >
                {liteMode ? 'Disable 2G Lite Mode' : 'Test 2G Lite Mode Now'}
              </button>
              {lastPayloadBytes > 0 && (
                <span className="text-xs font-semibold text-slate-600">
                  Last API payload: {(lastPayloadBytes / 1024).toFixed(2)} KB
                </span>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase">Bandwidth Mode Comparison</span>
              <div className="flex rounded-full bg-slate-100 p-1 text-[11px] font-semibold">
                {(
                  [
                    ['standard', 'Standard Video'],
                    ['audio', 'LightCare Audio'],
                    ['text', 'Text Fallback'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBandwidthSim(id)}
                    className={`cursor-pointer rounded-full px-3 py-1 transition ${
                      bandwidthSim === id ? 'bg-[#0A0D12] text-white' : 'text-slate-600'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <div className="mb-1 flex justify-between text-xs font-semibold">
                  <span>Required Bandwidth</span>
                  <span className="font-mono text-[#366CA3]">
                    {bandwidthSim === 'standard'
                      ? '1,500 kbps (Drops on 2G)'
                      : bandwidthSim === 'audio'
                      ? '24 kbps (98% Saved)'
                      : '0.5 kbps (~150B JSON)'}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      bandwidthSim === 'standard' ? 'w-full bg-rose-500' : bandwidthSim === 'audio' ? 'w-[12%] bg-[#0D9488]' : 'w-[3%] bg-[#366CA3]'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#F8FAFC] p-3.5">
                  <p className="font-bold text-[#111827]">Client Compression</p>
                  <p className="mt-1 text-slate-600">Canvas shrinks 4 MB photos to ~140 KB WebP before upload.</p>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] p-3.5">
                  <p className="font-bold text-[#111827]">Offline PWA Sync</p>
                  <p className="mt-1 text-slate-600">Consent-based appointment queue syncs automatically online.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. NEARBY HOSPITALS (MANGALURU) */}
      <section id="hospitals" className="border-t border-slate-100 bg-[#F8FAFC]/80 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold tracking-[0.12em] text-[#366CA3] uppercase">Mangaluru Directory</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#111827] sm:text-3xl">
                Healthcare facilities near you.
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={requestGeoLocation}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#111827] hover:bg-slate-50"
              >
                <Navigation className="h-3.5 w-3.5 text-[#0D9488]" />
                Use My Location
              </button>
              <Link
                to="/hospitals"
                className="rounded-full bg-[#0A0D12] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Full Hospital Map
              </Link>
            </div>
          </div>

          {geoStatus && <p className="mb-4 text-xs text-slate-600">{geoStatus}</p>}

          {hospitalsData && !hospitalsData.configured && (
            <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <strong>Reference Directory Mode:</strong> {hospitalsData.fallbackNotice}
            </div>
          )}

          {hospLoading ? (
            <div className="grid gap-4 md:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <SkeletonCard key={i} lines={3} />
              ))}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {((hospitalsData?.configured ? hospitalsData.hospitals : hospitalsData?.officialDirectory || hospitalsData?.hospitals) || []).slice(0, 6).map((h) => (
                <div key={h.name} className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-semibold text-[#111827]">{h.name}</h3>
                      {h.distanceKm !== null && (
                        <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-[#366CA3]">
                          {h.distanceKm} km
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 flex items-center gap-1 text-xs text-slate-600">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" /> {h.address}
                    </p>
                    {h.departments && h.departments.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {h.departments.slice(0, 3).map((dept) => (
                          <span key={dept} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
                            {dept}
                          </span>
                        ))}
                      </div>
                    )}
                    {h.rating !== null && (
                      <p className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-600">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        {h.rating}
                      </p>
                    )}
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <a
                      href={h.directionsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-[#0A0D12] px-3.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <Navigation className="h-3 w-3" /> Directions
                    </a>
                    {h.phone && (
                      <a
                        href={`tel:${h.phone}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[#0D9488] px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        <Phone className="h-3 w-3" /> Call
                      </a>
                    )}
                    {h.website ? (
                      <a
                        href={h.website}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Website <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <Link
                        to="/hospitals"
                        className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        View Details
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 8. VERIFIED TESTIMONIALS & FAQ */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        {testimonialsData && testimonialsData.testimonials.length > 0 && (
          <div className="mb-16">
            <p className="text-xs font-bold tracking-[0.12em] text-[#366CA3] uppercase">Verified Patient Feedback</p>
            <h2 className="mt-1 text-2xl font-semibold text-[#111827] sm:text-3xl">
              Trusted by patients across coastal Karnataka
            </h2>
            <div className="mt-6 grid gap-5 md:grid-cols-3">
              {testimonialsData.testimonials.map((t) => (
                <div key={t.id} className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC] p-6">
                  <div className="flex items-center gap-1 text-amber-500">
                    {Array.from({ length: t.rating }).map((_, i) => (
                      <Star key={i} className="h-4 w-4 fill-amber-400" />
                    ))}
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-slate-700">“{t.review}”</p>
                  <div className="mt-4 border-t border-slate-200/70 pt-3">
                    <p className="text-xs font-bold text-[#111827]">
                      {t.patient_first_name} • {t.patient_city}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Consulted {t.doctor_name} ({t.specialization_name})
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="text-xs font-bold tracking-[0.12em] text-[#366CA3] uppercase">Help & Clarity</p>
            <h2 className="mt-1 text-2xl font-semibold text-[#111827] sm:text-3xl">
              Frequently Asked Questions
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
              Need assistance booking a slot, verifying documents, or partnering with LightCare in Mangaluru?
            </p>
            <Link
              to="/support"
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#0A0D12] px-6 py-3 text-xs font-bold tracking-wider text-white uppercase hover:bg-slate-800"
            >
              Contact Support <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="space-y-3 lg:col-span-7">
            {FAQS.map((f) => (
              <details key={f.q} className="group rounded-2xl border border-slate-200 bg-white px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-[#111827]">
                  <span>{f.q}</span>
                  <Plus className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-45 group-open:text-[#366CA3]" />
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 9. PROJECT TEAM & CREDITS */}
      <section id="team" className="border-t border-slate-100 bg-[#F8FAFC] py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-bold tracking-[0.12em] text-[#366CA3] uppercase">Project Contributors</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#111827] sm:text-3xl">
                Meet the LightCare Team
              </h2>
            </div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#366CA3]/25 bg-white px-4 py-2 text-xs font-bold text-[#0B1F3A] shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-[#0D9488]" />
              <span>{PROJECT_CREDIT}</span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TEAM_MEMBERS.map((member) => (
              <div
                key={member.name}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0B1F3A] text-sm font-bold text-white">
                    {member.initials}
                  </div>
                  {member.role && (
                    <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold text-[#0D9488]">
                      {member.role}
                    </span>
                  )}
                </div>
                <div className="mt-4">
                  <h3 className="text-base font-bold text-[#111827]">{member.name}</h3>
                  <p className="mt-1 text-xs font-semibold text-[#366CA3]">{member.department}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
