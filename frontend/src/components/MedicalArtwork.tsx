import React from 'react';
import {
  CalendarCheck,
  FileText,
  FlaskConical,
  HeartPulse,
  MapPin,
  Pill,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { useNetwork } from '../context/NetworkContext';

const FACILITY_MEDIA = [
  {
    src: '/assets/doctor-nikhil.webp',
    alt: 'Smiling senior physician offering comprehensive care',
    icon: Volume2,
  },
  {
    src: '/assets/facility-team.jpg',
    alt: 'Collaborative medical doctors reviewing patient scan together',
    icon: ShieldCheck,
  },
  {
    src: '/assets/facility-lab.jpg',
    alt: 'Diagnostic laboratory testing and rapid sample analysis',
    icon: FlaskConical,
  },
  {
    src: '/assets/hero-consult.jpg',
    alt: 'Physician reviewing digital prescription and medical chart with patient',
    icon: FileText,
  },
  {
    src: '/assets/facility-hospital.jpg',
    alt: 'Doctors and nurse consulting with a smiling hospital patient',
    icon: MapPin,
  },
  {
    src: '/assets/facility-pharmacy.jpg',
    alt: 'Pharmacy specialist verifying medicine prescription order',
    icon: Pill,
  },
  {
    src: '/assets/facility-rx.jpg',
    alt: 'Medical record clipboard and stethoscope',
    icon: HeartPulse,
  },
  {
    src: '/assets/facility-telehealth.jpg',
    alt: 'Doctor conducting scheduled online consultation on tablet',
    icon: CalendarCheck,
  },
];

export const FacilityCardMedia: React.FC<{
  variant: number;
  title: string;
  desc: string;
}> = ({ variant, title, desc }) => {
  const { liteMode } = useNetwork();
  const item = FACILITY_MEDIA[variant % FACILITY_MEDIA.length];
  const Icon = item.icon;

  if (liteMode) {
    return (
      <div className="flex h-[220px] flex-col justify-between rounded-2xl bg-[#35699E] p-5 text-white">
        <Icon className="h-6 w-6 text-white/90" />
        <div>
          <h3 className="text-base font-semibold leading-snug">{title}</h3>
          <p className="mt-1.5 text-xs leading-relaxed text-white/85">{desc}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-[360px] w-full overflow-hidden rounded-2xl bg-slate-100">
      <img
        src={item.src}
        alt={item.alt}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover object-top transition duration-500 group-hover:scale-105"
      />
      <div className="facility-blue-fade pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="absolute inset-x-0 bottom-0 p-5 text-white">
        <h3 className="text-[17px] font-semibold leading-snug tracking-tight">{title}</h3>
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-white/85">{desc}</p>
      </div>
    </div>
  );
};
