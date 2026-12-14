import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  clearSyncedOfflineAppointments,
  enqueueOfflineAppointment,
  getOfflineAppointments,
  updateOfflineAppointmentStatus,
  type OfflineAppointmentRequest,
} from '../lib/offlineQueue';
import { apiFetch } from '../lib/api';

interface NetworkInfo {
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g';
  saveData?: boolean;
  downlink?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

interface NetworkContextValue {
  isOnline: boolean;
  effectiveType: string;
  liteMode: boolean;
  setLiteMode: (v: boolean) => void;
  lastPayloadBytes: number;
  recordBytes: (bytes: number) => void;
  offlineRequests: OfflineAppointmentRequest[];
  queueBookingOffline: (item: Omit<OfflineAppointmentRequest, 'status' | 'createdAt'>) => Promise<void>;
  syncOfflineQueue: (isAuthenticatedPatient: boolean) => Promise<void>;
  clearSynced: () => Promise<void>;
}

const NetworkContext = createContext<NetworkContextValue | null>(null);

export const NetworkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const getNet = () => (navigator as unknown as { connection?: NetworkInfo }).connection;

  const detectSlow = () => {
    const conn = getNet();
    if (!conn) return false;
    return conn.saveData === true || conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g';
  };

  const safeGet = (key: string): string | null => {
    try {
      return typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  };
  const safeSet = (key: string, val: string) => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem(key, val);
    } catch {
      // Ignore storage restrictions
    }
  };

  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [effectiveType, setEffectiveType] = useState<string>(() => getNet()?.effectiveType || '4g');
  const [liteMode, setLiteModeState] = useState<boolean>(() => {
    const stored = safeGet('lightcare_lite_mode');
    if (stored !== null) return stored === '1';
    return detectSlow();
  });
  const [lastPayloadBytes, setLastPayloadBytes] = useState<number>(0);
  const [offlineRequests, setOfflineRequests] = useState<OfflineAppointmentRequest[]>([]);

  const refreshQueue = useCallback(async () => {
    const items = await getOfflineAppointments().catch(() => []);
    setOfflineRequests(items);
  }, []);

  useEffect(() => {
    refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    if (liteMode) {
      document.documentElement.classList.add('lite-mode');
    } else {
      document.documentElement.classList.remove('lite-mode');
      if (typeof document !== 'undefined' && !document.getElementById('lc-editorial-fonts')) {
        const link = document.createElement('link');
        link.id = 'lc-editorial-fonts';
        link.rel = 'stylesheet';
        link.href =
          'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
        document.head.appendChild(link);
      }
    }
  }, [liteMode]);

  const setLiteMode = useCallback((v: boolean) => {
    safeSet('lightcare_lite_mode', v ? '1' : '0');
    setLiteModeState(v);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const conn = getNet();
    const onConnChange = () => {
      setEffectiveType(conn?.effectiveType || '4g');
      if (safeGet('lightcare_lite_mode') === null && detectSlow()) {
        setLiteModeState(true);
      }
    };
    conn?.addEventListener?.('change', onConnChange);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      conn?.removeEventListener?.('change', onConnChange);
    };
  }, []);

  const queueBookingOffline = useCallback(
    async (item: Omit<OfflineAppointmentRequest, 'status' | 'createdAt'>) => {
      await enqueueOfflineAppointment({
        ...item,
        status: 'pending',
        createdAt: new Date().toISOString(),
      });
      await refreshQueue();
    },
    [refreshQueue]
  );

  const syncOfflineQueue = useCallback(
    async (isAuthenticatedPatient: boolean) => {
      if (!navigator.onLine || !isAuthenticatedPatient) return;
      const items = await getOfflineAppointments();
      const pending = items.filter((i) => i.status === 'pending' || i.status === 'failed');
      if (pending.length === 0) return;

      try {
        const res = await apiFetch<{
          results: Array<{ idempotencyKey: string; status: 'synced' | 'deduplicated' | 'failed'; error?: string }>;
        }>('/appointments/sync-offline', {
          method: 'POST',
          body: JSON.stringify({
            requests: pending.map((p) => ({
              doctorId: p.doctorId,
              appointmentDate: p.appointmentDate,
              startTime: p.startTime,
              endTime: p.endTime,
              consultationType: p.consultationType,
              chiefComplaint: p.chiefComplaint,
              idempotencyKey: p.idempotencyKey,
              consentConfirmed: true,
            })),
          }),
        });

        for (const r of res.results) {
          await updateOfflineAppointmentStatus(
            r.idempotencyKey,
            r.status === 'failed' ? 'failed' : 'synced',
            r.error
          );
        }
        await refreshQueue();
      } catch {
        // Keep pending until connectivity stabilizes
      }
    },
    [refreshQueue]
  );

  const clearSynced = useCallback(async () => {
    await clearSyncedOfflineAppointments();
    await refreshQueue();
  }, [refreshQueue]);

  return (
    <NetworkContext.Provider
      value={{
        isOnline,
        effectiveType,
        liteMode,
        setLiteMode,
        lastPayloadBytes,
        recordBytes: setLastPayloadBytes,
        offlineRequests,
        queueBookingOffline,
        syncOfflineQueue,
        clearSynced,
      }}
    >
      {children}
    </NetworkContext.Provider>
  );
};

export function useNetwork() {
  const ctx = useContext(NetworkContext);
  if (!ctx) throw new Error('useNetwork must be used within NetworkProvider');
  return ctx;
}
