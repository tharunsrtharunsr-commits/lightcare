// Consent-based IndexedDB Offline Appointment Queue (NO sensitive medical data or tokens stored!)

export interface OfflineAppointmentRequest {
  idempotencyKey: string;
  doctorId: string;
  doctorName: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  consultationType: 'audio' | 'video' | 'text';
  chiefComplaint?: string;
  consentConfirmed: true;
  status: 'pending' | 'synced' | 'failed';
  error?: string;
  createdAt: string;
}

const DB_NAME = 'lightcare_offline_queue';
const STORE_NAME = 'appointment_requests';

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'idempotencyKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineAppointment(item: OfflineAppointmentRequest): Promise<void> {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOfflineAppointments(): Promise<OfflineAppointmentRequest[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as OfflineAppointmentRequest[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function updateOfflineAppointmentStatus(
  key: string,
  status: 'pending' | 'synced' | 'failed',
  error?: string
): Promise<void> {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(key);
    getReq.onsuccess = () => {
      const existing = getReq.result as OfflineAppointmentRequest | undefined;
      if (existing) {
        store.put({ ...existing, status, error });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearSyncedOfflineAppointments(): Promise<void> {
  const items = await getOfflineAppointments();
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of items) {
      if (item.status === 'synced') {
        store.delete(item.idempotencyKey);
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
