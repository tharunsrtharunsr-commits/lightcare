import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth, type UserRole } from '../context/AuthContext';

export const SkeletonCard: React.FC<{ lines?: number }> = ({ lines = 3 }) => (
  <div className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5">
    <div className="mb-3 h-5 w-2/3 rounded bg-slate-200" />
    {Array.from({ length: lines }).map((_, idx) => (
      <div key={idx} className="mb-2 h-3.5 w-full rounded bg-slate-100" />
    ))}
  </div>
);

export const ProtectedRoute: React.FC<{
  roles?: UserRole[];
  children: React.ReactNode;
}> = ({ roles, children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl p-6">
        <SkeletonCard lines={4} />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};
