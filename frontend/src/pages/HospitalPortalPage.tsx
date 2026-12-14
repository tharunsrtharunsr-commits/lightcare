import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';

export const HospitalPortalPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [msg, setMsg] = useState('');

  const { data } = useQuery<{
    hospital: { id: string; name: string; address: string; phone: string | null; verification_status: string };
    departments: Array<{ id: string; department_name: string; description: string | null }>;
    affiliatedDoctors: Array<{ id: string; doctor_name: string; specialization_name: string; verification_status: string }>;
  }>({
    queryKey: ['hospital-portal'],
    queryFn: () => apiFetch('/hospitals/me/portal'),
  });

  const addDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/hospitals/me/departments', {
      method: 'POST',
      body: JSON.stringify({ departmentName: deptName, description: deptDesc }),
    });
    setDeptName('');
    setDeptDesc('');
    queryClient.invalidateQueries({ queryKey: ['hospital-portal'] });
  };

  const uploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) return;
    const fd = new FormData();
    fd.append('file', docFile);
    fd.append('documentType', 'clinical_establishment_license');
    await apiFetch('/hospitals/me/documents', { method: 'POST', body: fd });
    setDocFile(null);
    setMsg('Hospital verification document submitted for Admin review.');
    queryClient.invalidateQueries({ queryKey: ['hospital-portal'] });
  };

  const h = data?.hospital;

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold text-[#0D9488] uppercase">Hospital Management Portal</p>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">{h?.name || 'Hospital Portal'}</h1>
          <p className="text-xs text-slate-600">{h?.address}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3.5 py-1.5 text-xs font-bold text-[#0F4C81] capitalize">
          <ShieldCheck className="h-4 w-4" /> Verification: {h?.verification_status || 'pending'}
        </span>
      </div>

      {msg && <div className="mb-4 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">{msg}</div>}

      <div className="grid gap-6 md:grid-cols-2">
        <form onSubmit={addDepartment} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="flex items-center gap-2 font-bold text-[#0B1F3A]">
            <Building2 className="h-4 w-4 text-[#0F4C81]" /> Add Hospital Department
          </h2>
          <input required value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Department name (e.g. Rural Cardiology)" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={deptDesc} onChange={(e) => setDeptDesc(e.target.value)} placeholder="Brief description" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white">
            <Plus className="h-3.5 w-3.5" /> Add Department
          </button>

          <div className="mt-4 space-y-2">
            {(data?.departments || []).map((d) => (
              <div key={d.id} className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <p className="font-bold">{d.department_name}</p>
                {d.description && <p className="text-slate-500">{d.description}</p>}
              </div>
            ))}
          </div>
        </form>

        <div className="space-y-5">
          <form onSubmit={uploadDoc} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-[#0B1F3A]">Submit Hospital Verification Document</h2>
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setDocFile(e.target.files?.[0] || null)} className="w-full text-xs" />
            <button type="submit" disabled={!docFile} className="cursor-pointer rounded-full bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
              Upload License
            </button>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-bold text-[#0B1F3A]">Affiliated Doctors</h2>
            {(data?.affiliatedDoctors || []).length === 0 ? (
              <p className="text-xs text-slate-500">No doctors affiliated yet.</p>
            ) : (
              data!.affiliatedDoctors.map((doc) => (
                <div key={doc.id} className="mb-2 flex justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="font-bold">{doc.doctor_name}</span>
                  <span className="text-slate-600">{doc.specialization_name}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
