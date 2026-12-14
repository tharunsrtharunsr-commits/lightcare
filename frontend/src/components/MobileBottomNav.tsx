import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Building2, CalendarCheck, FileText, Home, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();

  if (location.pathname.startsWith('/consultation/')) return null;

  const dashTo =
    user?.role === 'doctor'
      ? '/doctor/dashboard'
      : user?.role === 'admin'
      ? '/admin/dashboard'
      : user?.role === 'hospital_admin'
      ? '/hospital/portal'
      : user
      ? '/patient/dashboard'
      : '/login';

  const items = [
    { label: 'Home', to: '/', icon: Home },
    { label: 'Doctors', to: '/doctors', icon: Search },
    { label: 'Hospitals', to: '/hospitals', icon: Building2 },
    { label: 'Records', to: user ? '/records' : '/login', icon: FileText },
    { label: 'Portal', to: dashTo, icon: CalendarCheck },
  ];

  return (
    <nav
      className="fixed right-0 bottom-0 left-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden"
      aria-label="Mobile Bottom Navigation"
    >
      <div className="grid grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.label}
              to={item.to}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? 'text-[#0F4C81]' : 'text-slate-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
};
