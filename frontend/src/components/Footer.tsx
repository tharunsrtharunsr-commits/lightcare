import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowUpRight, MapPin, PhoneCall, ShieldCheck } from 'lucide-react';
import { PROJECT_CREDIT, TEAM_MEMBERS } from '../lib/team';

export const Footer: React.FC = () => {
  return (
    <footer className="border-t border-slate-200 bg-[#081529] pb-20 text-slate-300 lg:pb-12">
      <div className="mx-auto max-w-7xl px-4 pt-14 pb-10 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-4">
            <div className="flex items-center gap-2.5 text-white">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F4C81] to-[#0D9488]">
                <Activity className="h-5 w-5" />
              </span>
              <div>
                <span className="text-lg font-extrabold tracking-tight">LightCare</span>
                <p className="text-[10px] font-semibold tracking-widest text-teal-300 uppercase">
                  Mangaluru • Karnataka
                </p>
              </div>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-slate-400">
              Lightweight 2G/3G telemedicine built for rural Dakshina Kannada and urban Mangaluru. Verified physicians, audio-first calls, and encrypted medical records.
            </p>
            <div className="flex items-start gap-2.5 rounded-2xl border border-red-900/60 bg-red-950/40 p-3.5 text-xs text-red-200">
              <PhoneCall className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>
                <strong className="text-white">Not an emergency service.</strong> For acute medical emergencies, dial{' '}
                <a href="tel:108" className="font-bold underline">108</a> or{' '}
                <a href="tel:112" className="font-bold underline">112</a> immediately.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4 lg:col-span-8">
            <div>
              <h3 className="mb-3.5 text-xs font-bold tracking-wider text-white uppercase">Patient Care</h3>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/doctors" className="transition hover:text-white">
                    Find Verified Doctors
                  </Link>
                </li>
                <li>
                  <Link to="/hospitals" className="inline-flex items-center gap-1 transition hover:text-white">
                    <MapPin className="h-3.5 w-3.5 text-teal-400" /> Nearby Hospitals
                  </Link>
                </li>
                <li>
                  <Link to="/records" className="transition hover:text-white">
                    Medical Vault & Labs
                  </Link>
                </li>
                <li>
                  <Link to="/prescriptions" className="transition hover:text-white">
                    Digital Prescriptions
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="mb-3.5 text-xs font-bold tracking-wider text-white uppercase">Clinical Portals</h3>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/register/doctor" className="transition hover:text-white">
                    Doctor Onboarding
                  </Link>
                </li>
                <li>
                  <Link to="/doctor/login" className="transition hover:text-white">
                    Doctor Login
                  </Link>
                </li>
                <li>
                  <Link to="/register/hospital" className="transition hover:text-white">
                    Hospital Directory
                  </Link>
                </li>
                <li>
                  <Link to="/admin/dashboard" className="transition hover:text-white">
                    Admin Governance
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="mb-3.5 text-xs font-bold tracking-wider text-white uppercase">Trust & Privacy</h3>
              <ul className="space-y-2.5 text-sm text-slate-400">
                <li>
                  <Link to="/support" className="transition hover:text-white">
                    Help & Support Tickets
                  </Link>
                </li>
                <li>
                  <a
                    href="/api/docs"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 transition hover:text-white"
                  >
                    OpenAPI Docs <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </li>
                <li className="flex items-start gap-2 pt-1 text-xs leading-relaxed text-slate-400">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
                  <span>Private medical records are encrypted and excluded from offline caches.</span>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="mb-3.5 text-xs font-bold tracking-wider text-white uppercase">Team Members</h3>
              <ul className="space-y-2 text-xs text-slate-300">
                {TEAM_MEMBERS.map((member) => (
                  <li key={member.name} className="leading-snug">
                    <span className="font-semibold text-white">{member.name}</span>
                    <span className="block text-[11px] text-teal-300/90">{member.department}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-slate-800/80 pt-6 text-xs text-slate-400 sm:flex-row">
          <p>© {new Date().getFullYear()} LightCare Digital Healthcare Platform — Mangaluru, Karnataka.</p>
          <p className="rounded-full border border-teal-800/70 bg-teal-950/50 px-3.5 py-1 font-semibold text-teal-200">
            {PROJECT_CREDIT}
          </p>
        </div>
      </div>
    </footer>
  );
};
