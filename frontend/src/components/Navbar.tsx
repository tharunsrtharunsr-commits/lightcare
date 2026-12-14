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
  const nowStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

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
          ? 'border-black/10 bg-[#D7D4CD]/85 text-[#141412] backdrop-blur-xl'
          : 'border-slate-200/80 bg-white/95 text-[#0A0D12] backdrop-blur-xl'
      }`}
    >
      {/* Ultra-slim Network & 2G Lite Strip */}
      <div
        className={`border-b px-4 py-1 text-[11px] ${
          isHome ? 'border-black/10 bg-black/[0.04] text-[#141412]/80' : 'border-black/5 bg-black/[0.03] text-slate-700'
        }`}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {isOnline ? (
                <>
                  <Wifi className={`h-3 w-3 ${isHome ? 'text-emerald-700' : 'text-emerald-700'}`} />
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
            <span className={`hidden sm:inline ${isHome ? 'text-[#141412]/75' : 'text-slate-600'}`}>
              Local time {nowStr} • {dateStr}
            </span>
            <button
              type="button"
              onClick={() => setLiteMode(!liteMode)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                liteMode
                  ? 'bg-[#0D9488] text-white'
                  : 'border border-black/15 bg-white/75 text-[#141412] hover:bg-white'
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
        <Link
          to="/"
          className="font-display-tight inline-flex items-center gap-2 text-lg font-semibold tracking-[-0.01em] text-[#141412]"
          aria-label="LightCare home"
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 34 34"
            fill="none"
            className="shrink-0"
            aria-hidden="true"
          >
            <circle cx="17" cy="17" r="15" stroke="#141412" strokeWidth="2" />
            <path d="M5 17c4.2-5.5 8.5-5.5 12 0s7.8 5.5 12 0" stroke="#141412" strokeWidth="2" strokeLinecap="round" />
            <circle cx="17" cy="9" r="2.8" fill="#d97736" />
          </svg>
          <span>LightCare</span>
        </Link>

        <nav
          className="hidden items-center gap-6 lg:flex"
          aria-label="Primary Navigation"
        >
          {navLinks.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => handleAnchorOrRoute(item.to)}
              className="cursor-pointer text-[13px] font-medium text-[#141412]/80 transition hover:text-[#141412]"
            >
              {item.label}
            </button>
          ))}
          <a
            href="tel:112"
            className="text-[13px] font-semibold text-red-600 transition hover:text-red-700"
          >
            Emergency
          </a>
        </nav>

        <div className="hidden items-center gap-2.5 lg:flex">
          <span className="hidden rounded-full border border-black/10 bg-white/55 px-3 py-1.5 text-[11px] font-medium text-[#141412]/80 xl:inline-block">
            {nowStr} • {dateStr}
          </span>
          {user ? (
            <>
              <Link
                to="/notifications"
                className="rounded-full p-2 text-[#141412] transition hover:bg-white/60"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
              </Link>
              <Link
                to={dashboardPath}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-[#0A0D12] shadow-2xs"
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
                className="cursor-pointer rounded-full p-2 text-slate-700 hover:bg-red-50 hover:text-red-600"
                aria-label="Logout"
                title="Logout"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="rounded-full border border-black/15 bg-white/50 px-4 py-1.5 text-[12px] font-semibold text-[#141412] transition hover:bg-white"
            >
              SIGN IN
            </Link>
          )}
          <Link
            to="/doctors"
            className="rounded-full bg-[#141412] px-5 py-2.5 text-[11px] font-bold tracking-[0.06em] text-white uppercase shadow-sm transition hover:bg-black"
          >
            BOOK APPOINTMENT
          </Link>
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-black/15 bg-white/65 text-[#141412] lg:hidden"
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
