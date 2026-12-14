import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileCheck2 } from 'lucide-react';
import { SkeletonCard } from '../components/ProtectedRoute';
import { apiFetch } from '../lib/api';

interface PrescriptionRow {
  id: string;
  version: number;
  is_latest: boolean;
  diagnosis: string;
  medication_details: Array<{ name: string; dosage: string; frequency: string; duration: string }>;
  instructions: string | null;
  follow_up_date: string | null;
  doctor_name: string;
  medical_registration_number: string;
  specialization_name: string;
  doctor_digital_signature: string;
  created_at: string;
}

export const PrescriptionsPage: React.FC = () => {
  const { data, isLoading } = useQuery<{ prescriptions: PrescriptionRow[] }>({
    queryKey: ['prescriptions-all'],
    queryFn: () => apiFetch('/prescriptions?includeHistory=true'),
  });

  const openSignedPdf = async (prescriptionId: string) => {
    const res = await apiFetch<{ signedUrl: string }>(`/prescriptions/${prescriptionId}/pdf`);
    window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-bold text-[#0B1F3A]">Digital Prescriptions</h1>
      <p className="mt-1 text-sm text-slate-600">
        Verified e-prescriptions with immutable version history and signed time-limited PDF downloads.
      </p>

      <div className="mt-6 space-y-4">
        {isLoading ? (
          <SkeletonCard lines={4} />
        ) : (data?.prescriptions || []).length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            No prescriptions issued yet.
          </div>
        ) : (
          data!.prescriptions.map((px) => (
            <div key={px.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-[#0D9488]" />
                    <h2 className="font-bold text-[#0B1F3A]">{px.diagnosis}</h2>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold">
                      v{px.version} {px.is_latest ? '(Latest)' : '(Superseded)'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {px.doctor_name} • {px.specialization_name} ({px.medical_registration_number})
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Issued {new Date(px.created_at).toLocaleString('en-IN')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openSignedPdf(px.id)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" /> Download PDF
                </button>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {px.medication_details.map((m, idx) => (
                  <div key={idx} className="rounded-xl bg-slate-50 p-3 text-xs">
                    <p className="font-bold text-[#0B1F3A]">{m.name}</p>
                    <p className="text-slate-600">{m.dosage} • {m.frequency} • {m.duration}</p>
                  </div>
                ))}
              </div>

              {px.instructions && <p className="mt-3 text-xs text-slate-700">Instructions: {px.instructions}</p>}
              {px.follow_up_date && (
                <p className="mt-1 text-xs font-semibold text-[#0D9488]">
                  Follow-up: {String(px.follow_up_date).slice(0, 10)}
                </p>
              )}
              <p className="mt-3 text-[11px] text-slate-500">Digital Approval: {px.doctor_digital_signature}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
