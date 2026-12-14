import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  LogOut,
  Menu,
  Shield,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNetwork } from '../context/NetworkContext';

export const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const { isOnline, liteMode, setLiteMode, offlineRequests } = useNetwork();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const pendingCount = offlineRequests.filter((r) => r.status === 'pending').length;
  const isHome = location.pathname === '/';

  const dashboardPath =
    user?.role === 'doctor'
      ? '/doctor/dashboard'
      : user?.role === 'admin'
      ? '/admin/dashboard'
      : user?.role === 'hospital_admin'
      ? '/hospital/portal'
      : '/patient/dashboard';

  const navLinks = [
    { label: 'Home', to: '/' },
    { label: 'Specialities', to: '/#specialities' },
    { label: 'Doctors', to: '/doctors' },
    { label: 'Hospitals', to: '/hospitals' },
    { label: 'Facilities', to: '/#facilities' },
    { label: 'About', to: '/#how-it-works' },
    { label: 'Team', to: '/#team' },
    { label: 'Contact', to: '/support' },
  ];

  const handleAnchorOrRoute = (to: string) => {
    setMobileOpen(false);
    if (to.startsWith('/#')) {
      const id = to.slice(2);
      if (location.pathname !== '/') {
        navigate('/');
        setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 150);
      } else {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      }
    } else {
      navigate(to);
    }
  };

  return (
    <header
      className={`sticky top-0 z-40 border-b transition ${
        isHome
          ? 'border-white/30 bg-[#CED5D9]/75 backdrop-blur-xl'
          : 'border-slate-200/80 bg-white/95 backdrop-blur-xl'
      }`}
    >
      {/* Ultra-slim Network & 2G Lite Strip */}
      <div className="border-b border-black/5 bg-black/[0.03] px-4 py-1 text-[11px] text-slate-700">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {isOnline ? (
                <>
                  <Wifi className="h-3 w-3 text-emerald-700" />
                  <span>Connected</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3 w-3 text-amber-700" />
                  <span className="text-amber-800">Offline PWA Mode</span>
                </>
              )}
            </span>
            {pendingCount > 0 && (
              <Link to="/patient/dashboard" className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                {pendingCount} pending offline booking{pendingCount > 1 ? 's' : ''}
              </Link>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-slate-600 sm:inline">Mangaluru & Rural Dakshina Kannada</span>
            <button
              type="button"
              onClick={() => setLiteMode(!liteMode)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                liteMode
                  ? 'bg-[#0D9488] text-white'
                  : 'border border-slate-300/80 bg-white/80 text-slate-700 hover:bg-white'
              }`}
              aria-pressed={liteMode}
              title="Toggle 2G/3G Low-Data Lite Mode"
            >
              <Zap className="h-3 w-3" />
              <span>{liteMode ? '2G/3G Lite: ON' : '2G Lite Mode'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Clean Editorial Navigation */}
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link to="/" className="text-base font-extrabold tracking-[0.14em] text-[#0A0D12] uppercase">
          LIGHTCARE
        </Link>

        <nav className="hidden items-center gap-6 lg:flex" aria-label="Primary Navigation">
          {navLinks.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => handleAnchorOrRoute(item.to)}
              className="cursor-pointer text-[13px] font-medium text-[#1F2937] transition hover:text-[#0A0D12]"
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          {user ? (
            <>
              <Link
                to="/notifications"
                className="rounded-full p-2 text-slate-700 transition hover:bg-white/60"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
              </Link>
              <Link
                to={dashboardPath}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-[#0A0D12] shadow-2xs"
              >
                <Shield className="h-3.5 w-3.5 text-[#0D9488]" />
                <span>{user.fullName.split(' ')[0]}</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/');
                }}
                className="cursor-pointer rounded-full p-2 text-slate-600 hover:bg-red-50 hover:text-red-600"
                aria-label="Logout"
                title="Logout"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="px-2 py-1.5 text-[13px] font-medium text-[#1F2937] transition hover:text-[#0A0D12]"
            >
              Login
            </Link>
          )}
          <Link
            to="/doctors"
            className="rounded-full bg-[#0A0D12] px-5 py-2.5 text-[11px] font-bold tracking-[0.06em] text-white uppercase shadow-sm transition hover:bg-slate-800"
          >
            BOOK APPOINTMENT
          </Link>
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-slate-300/60 bg-white/80 text-[#0A0D12] lg:hidden"
          aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-4 shadow-lg lg:hidden">
          <div className="flex flex-col gap-1.5">
            {navLinks.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => handleAnchorOrRoute(item.to)}
                className="w-full cursor-pointer rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                {item.label}
              </button>
            ))}
            <hr className="my-2 border-slate-100" />
            {user ? (
              <>
                <Link
                  to={dashboardPath}
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-[#0A0D12]"
                >
                  Open Dashboard ({user.fullName})
                </Link>
                <Link
                  to="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  My Profile
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setMobileOpen(false);
                    navigate('/');
                  }}
                  className="cursor-pointer rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-red-600 hover:bg-red-50"
                >
                  Logout
                </button>
              </>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl border border-slate-300 px-3 py-2.5 text-center text-sm font-semibold text-[#0A0D12]"
                >
                  Login
                </Link>
                <Link
                  to="/register/patient"
                  onClick={() => setMobileOpen(false)}
                  className="rounded-xl bg-[#366CA3] px-3 py-2.5 text-center text-sm font-semibold text-white"
                >
                  Register
                </Link>
              </div>
            )}
            <Link
              to="/doctors"
              onClick={() => setMobileOpen(false)}
              className="mt-1 rounded-full bg-[#0A0D12] px-4 py-3 text-center text-xs font-bold tracking-wider text-white uppercase"
            >
              BOOK APPOINTMENT
            </Link>
          </div>
        </div>
      )}
    </header>
  );
};
