import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch, configureApiClient } from '../lib/api';
import { useNetwork } from './NetworkContext';

export type UserRole = 'patient' | 'doctor' | 'admin' | 'hospital_admin';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  role: UserRole;
  patientId?: string;
  doctorId?: string;
  hospitalId?: string;
  verificationStatus?: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  accessToken: string | null;
  loading: boolean;
  loginSuccess: (data: { user: AuthUser; accessToken: string; refreshToken: string }) => void;
  logout: (allDevices?: boolean) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const REFRESH_KEY = 'lightcare_rt';
const USER_KEY = 'lightcare_user';

function safeSessionGet(key: string): string | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string) {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage restriction
  }
}

function safeSessionRemove(key: string) {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage restriction
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { liteMode, recordBytes, isOnline, syncOfflineQueue } = useNetwork();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(() => {
    const raw = safeSessionGet(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  });
  const [loading, setLoading] = useState<boolean>(true);
  const tokenRef = useRef<string | null>(accessToken);
  tokenRef.current = accessToken;

  const refreshSession = useCallback(async (): Promise<string | null> => {
    const rt = safeSessionGet(REFRESH_KEY);
    if (!rt) return null;
    try {
      const resp = await fetch(`${import.meta.env.VITE_API_BASE_URL || '/api/v1'}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (!resp.ok) {
        safeSessionRemove(REFRESH_KEY);
        safeSessionRemove(USER_KEY);
        setAccessToken(null);
        setUser(null);
        return null;
      }
      const data = (await resp.json()) as { accessToken: string; refreshToken: string };
      safeSessionSet(REFRESH_KEY, data.refreshToken);
      setAccessToken(data.accessToken);
      tokenRef.current = data.accessToken;
      return data.accessToken;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    configureApiClient(() => ({
      accessToken: tokenRef.current,
      refreshSession,
      liteMode,
      recordBytes,
    }));
  }, [liteMode, recordBytes, refreshSession]);

  useEffect(() => {
    (async () => {
      const rt = safeSessionGet(REFRESH_KEY);
      if (rt) {
        const newTok = await refreshSession();
        if (newTok) {
          try {
            const me = await apiFetch<{ user: AuthUser }>('/auth/me');
            setUser((prev) => {
              const merged = { ...prev, ...me.user };
              safeSessionSet(USER_KEY, JSON.stringify(merged));
              return merged;
            });
          } catch {
            // Keep existing or clear if invalid
          }
        }
      }
      setLoading(false);
    })();
  }, [refreshSession]);

  // Auto-sync consent-confirmed offline appointment requests when connectivity returns
  useEffect(() => {
    if (isOnline && user?.role === 'patient' && accessToken) {
      syncOfflineQueue(true);
    }
  }, [isOnline, user?.role, accessToken, syncOfflineQueue]);

  const loginSuccess = useCallback(
    (data: { user: AuthUser; accessToken: string; refreshToken: string }) => {
      safeSessionSet(REFRESH_KEY, data.refreshToken);
      safeSessionSet(USER_KEY, JSON.stringify(data.user));
      tokenRef.current = data.accessToken;
      setAccessToken(data.accessToken);
      setUser(data.user);
    },
    []
  );

  const logout = useCallback(async (allDevices = false) => {
    try {
      if (tokenRef.current) {
        await apiFetch(allDevices ? '/auth/logout-all' : '/auth/logout', { method: 'POST' });
      }
    } catch {
      // Clear local session regardless
    } finally {
      safeSessionRemove(REFRESH_KEY);
      safeSessionRemove(USER_KEY);
      tokenRef.current = null;
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const me = await apiFetch<{ user: AuthUser }>('/auth/me');
    setUser((prev) => {
      const merged = { ...prev, ...me.user };
      safeSessionSet(USER_KEY, JSON.stringify(merged));
      return merged;
    });
  }, []);

  return (
    <AuthContext.Provider value={{ user, accessToken, loading, loginSuccess, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
