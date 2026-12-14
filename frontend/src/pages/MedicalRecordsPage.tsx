import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileUp, FlaskConical, Pill, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';
import { compressMedicalImage, formatBytes } from '../lib/imageCompressor';

interface MedicalRecordItem {
  id: string;
  recordType: string;
  title: string;
  description: string | null;
  fileType: string;
  fileSize: number;
  uploadedAt: string;
  signedUrl: string;
}

export const MedicalRecordsPage: React.FC = () => {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const activeTab = (params.get('tab') || 'records') as 'records' | 'labs' | 'pharmacy';
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [recordType, setRecordType] = useState('lab_report');
  const [file, setFile] = useState<File | null>(null);
  const [compressInfo, setCompressInfo] = useState('');
  const [error, setError] = useState('');

  // Lab test form
  const [labName, setLabName] = useState('Complete Blood Count (CBC)');
  const [labDate, setLabDate] = useState(new Date(Date.now() + 86400_000).toISOString().slice(0, 10));
  const [labMode, setLabMode] = useState<'clinic_visit' | 'home_sample'>('clinic_visit');

  // Pharmacy form
  const [pharmacyName, setPharmacyName] = useState('Jan Aushadhi Kendra — Hampankatta, Mangaluru');
  const [medName, setMedName] = useState('');
  const [medQty, setMedQty] = useState('1 strip');

  const isPatient = user?.role === 'patient';

  const { data: recData } = useQuery<{ records: MedicalRecordItem[] }>({
    queryKey: ['medical-records'],
    queryFn: () => apiFetch('/records'),
    enabled: isPatient,
  });

  const { data: labData } = useQuery<{ labTests: Array<{ id: string; test_name: string; preferred_date: string; collection_mode: string; status: string; estimated_fee: string }> }>({
    queryKey: ['lab-tests'],
    queryFn: () => apiFetch('/patients/me/lab-tests'),
    enabled: isPatient,
  });

  const { data: pharmData } = useQuery<{ pharmacyRequests: Array<{ id: string; pharmacy_name: string; status: string; fulfillment_mode: string; items: Array<{ name: string; quantity: string }> }> }>({
    queryKey: ['pharmacy-requests'],
    queryFn: () => apiFetch('/patients/me/pharmacy-requests'),
    enabled: isPatient,
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    const res = await compressMedicalImage(raw);
    setFile(res.file);
    if (res.savedPercent > 0) {
      setCompressInfo(
        `Compressed ${formatBytes(res.originalBytes)} -> ${formatBytes(res.compressedBytes)} (${res.savedPercent}% data saved)`
      );
    } else {
      setCompressInfo(`Ready: ${formatBytes(res.compressedBytes)}`);
    }
  };

  const uploadRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', title || file.name);
      fd.append('recordType', recordType);
      await apiFetch('/records', { method: 'POST', body: fd });
      setTitle('');
      setFile(null);
      setCompressInfo('');
      queryClient.invalidateQueries({ queryKey: ['medical-records'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    }
  };

  const bookLabTest = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/patients/me/lab-tests', {
      method: 'POST',
      body: JSON.stringify({ testName: labName, preferredDate: labDate, collectionMode: labMode }),
    });
    queryClient.invalidateQueries({ queryKey: ['lab-tests'] });
  };

  const submitPharmacy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!medName.trim()) return;
    await apiFetch('/patients/me/pharmacy-requests', {
      method: 'POST',
      body: JSON.stringify({
        pharmacyName,
        items: [{ name: medName.trim(), quantity: medQty }],
        fulfillmentMode: 'pickup',
      }),
    });
    setMedName('');
    queryClient.invalidateQueries({ queryKey: ['pharmacy-requests'] });
  };

  if (!isPatient) {
    return (
      <div className="mx-auto max-w-3xl p-8 text-center text-sm text-slate-600">
        Sign in with a patient account to manage your private medical records, lab bookings, and pharmacy requests. Doctors access authorized patient records inside the Consultation Room.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">Health Vault, Labs & Pharmacy</h1>
          <p className="text-sm text-slate-600">Private encrypted files with 2G/3G client-side compression — never cached offline.</p>
        </div>
        <div className="flex gap-2">
          {[
            { id: 'records', label: 'Medical Records', icon: ShieldCheck },
            { id: 'labs', label: 'Lab Diagnostics', icon: FlaskConical },
            { id: 'pharmacy', label: 'Pharmacy Support', icon: Pill },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setParams({ tab: t.id })}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold ${
                  activeTab === t.id ? 'bg-[#0B1324] text-white' : 'border border-slate-300 bg-white text-slate-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'records' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={uploadRecord} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
            <h2 className="flex items-center gap-2 font-bold text-[#0B1F3A]">
              <FileUp className="h-4 w-4 text-[#0F4C81]" /> Upload Report / Prior Rx
            </h2>
            {error && <p className="rounded-xl bg-red-50 p-2.5 text-xs text-red-700">{error}</p>}
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Report title (e.g. CBC Blood Test)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={recordType}
              onChange={(e) => setRecordType(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="lab_report">Lab Report</option>
              <option value="previous_prescription">Previous Prescription</option>
              <option value="scan_xray">Scan / X-Ray</option>
              <option value="discharge_summary">Discharge Summary</option>
            </select>
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={handleFileChange} className="w-full text-xs" />
            {compressInfo && <p className="rounded-lg bg-teal-50 px-3 py-2 text-xs font-medium text-teal-800">{compressInfo}</p>}
            <button type="submit" disabled={!file} className="w-full cursor-pointer rounded-full bg-[#0B1324] py-2.5 text-xs font-semibold text-white disabled:opacity-50">
              Encrypt & Upload to Private Vault
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {(recData?.records || []).length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No medical documents uploaded yet.
              </div>
            ) : (
              recData!.records.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
                  <div>
                    <p className="font-bold text-[#0B1F3A]">{r.title}</p>
                    <p className="text-xs text-slate-500">
                      {r.recordType.replace('_', ' ')} • {formatBytes(r.fileSize)} • {new Date(r.uploadedAt).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={r.signedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#0F4C81]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Open
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/records/${r.id}`, { method: 'DELETE' });
                        queryClient.invalidateQueries({ queryKey: ['medical-records'] });
                      }}
                      className="cursor-pointer rounded-full p-1.5 text-slate-400 hover:text-red-600"
                      aria-label="Delete record"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'labs' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={bookLabTest} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
            <h2 className="font-bold text-[#0B1F3A]">Request Diagnostic Lab Test</h2>
            <select value={labName} onChange={(e) => setLabName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
              <option>Complete Blood Count (CBC)</option>
              <option>Fasting Blood Sugar & HbA1c</option>
              <option>Lipid Profile</option>
              <option>Thyroid Profile (T3, T4, TSH)</option>
              <option>Dengue & Malaria Screening</option>
            </select>
            <input type="date" value={labDate} onChange={(e) => setLabDate(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <select value={labMode} onChange={(e) => setLabMode(e.target.value as 'clinic_visit' | 'home_sample')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
              <option value="clinic_visit">Clinic / Lab Visit</option>
              <option value="home_sample">Home Sample Collection</option>
            </select>
            <button type="submit" className="w-full cursor-pointer rounded-full bg-[#0B1324] py-2.5 text-xs font-semibold text-white">
              Submit Lab Test Request
            </button>
          </form>
          <div className="space-y-3 lg:col-span-7">
            {(labData?.labTests || []).map((lt) => (
              <div key={lt.id} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4">
                <div>
                  <p className="font-bold text-[#0B1F3A]">{lt.test_name}</p>
                  <p className="text-xs text-slate-500">
                    Preferred: {String(lt.preferred_date).slice(0, 10)} • {lt.collection_mode} • Est. ₹{lt.estimated_fee}
                  </p>
                </div>
                <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-semibold text-[#0F4C81] capitalize">
                  {lt.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'pharmacy' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form onSubmit={submitPharmacy} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
            <h2 className="font-bold text-[#0B1F3A]">Pharmacy Fulfillment Support</h2>
            <select value={pharmacyName} onChange={(e) => setPharmacyName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
              <option>Jan Aushadhi Kendra — Hampankatta, Mangaluru</option>
              <option>Mangaluru Community Tele-Health Pharmacy</option>
              <option>Kankanady Medicals & Dispensary</option>
            </select>
            <input required value={medName} onChange={(e) => setMedName(e.target.value)} placeholder="Medicine name" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input value={medQty} onChange={(e) => setMedQty(e.target.value)} placeholder="Quantity" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <button type="submit" className="w-full cursor-pointer rounded-full bg-[#0B1324] py-2.5 text-xs font-semibold text-white">
              Request Pharmacy Check
            </button>
          </form>
          <div className="space-y-3 lg:col-span-7">
            {(pharmData?.pharmacyRequests || []).map((pr) => (
              <div key={pr.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-[#0B1F3A]">{pr.pharmacy_name}</p>
                  <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-[#0D9488] capitalize">{pr.status}</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Items: {pr.items.map((i) => `${i.name} (${i.quantity})`).join(', ')}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
