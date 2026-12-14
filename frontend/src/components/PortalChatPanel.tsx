import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileImage, Paperclip, Send } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { compressMedicalImage, formatBytes } from '../lib/imageCompressor';

export interface PortalChatAttachment {
  recordId: string;
  title: string;
  fileType: string;
  fileSize: number;
  signedUrl: string;
}

export interface PortalChatMessage {
  id: string;
  senderRole: string;
  senderName: string;
  text: string;
  sentAt: string;
  attachment?: PortalChatAttachment;
}

interface PortalChatPanelProps {
  kind: 'consultation' | 'specialist';
  targetId: string;
  patientId?: string;
  title: string;
  subtitle?: string;
  userRole: string;
  canAttach?: boolean;
}

export const PortalChatPanel: React.FC<PortalChatPanelProps> = ({
  kind,
  targetId,
  patientId,
  title,
  subtitle,
  userRole,
  canAttach = true,
}) => {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<{
    recordId: string;
    title: string;
    info: string;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const queryKey = ['portal-chat', kind, targetId];
  const { data, isLoading } = useQuery<{ messages: PortalChatMessage[] }>({
    queryKey,
    queryFn: async () => {
      if (kind === 'consultation') {
        const res = await apiFetch<{ consultation: { messages: PortalChatMessage[] } }>(
          `/consultations/${targetId}`
        );
        return { messages: res.consultation.messages || [] };
      }
      return apiFetch<{ messages: PortalChatMessage[] }>(
        `/appointments/specialist-bookings/${targetId}/messages`
      );
    },
    enabled: Boolean(targetId),
    refetchInterval: 5000,
  });

  const handleAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    setError('');
    setUploading(true);
    try {
      const res = await compressMedicalImage(raw);
      const fd = new FormData();
      fd.append('file', res.file);
      fd.append('title', raw.name.replace(/\.[^.]+$/, '') || 'Compressed Report');
      fd.append('recordType', 'scan_xray');
      if (patientId && userRole === 'doctor') {
        fd.append('patientId', patientId);
      }
      const uploaded = await apiFetch<{
        record: { id: string; title: string };
      }>('/records', { method: 'POST', body: fd });
      const info =
        res.savedPercent > 0
          ? `${formatBytes(res.originalBytes)} -> ${formatBytes(res.compressedBytes)} (${res.savedPercent}% saved)`
          : formatBytes(res.compressedBytes);
      setPendingAttachment({
        recordId: uploaded.record.id,
        title: uploaded.record.title || res.file.name,
        info,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to compress & upload file.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = text.trim() || (pendingAttachment ? `Shared compressed report: ${pendingAttachment.title}` : '');
    if (!cleanText) return;
    setError('');
    setSending(true);
    try {
      const endpoint =
        kind === 'consultation'
          ? `/consultations/${targetId}/messages`
          : `/appointments/specialist-bookings/${targetId}/messages`;
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          text: cleanText,
          ...(pendingAttachment ? { attachmentRecordId: pendingAttachment.recordId } : {}),
        }),
      });
      setText('');
      setPendingAttachment(null);
      queryClient.invalidateQueries({ queryKey });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const messages = data?.messages || [];

  return (
    <div className="flex h-[440px] flex-col rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3">
        <h3 className="text-sm font-bold text-[#0B1F3A]">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
        {isLoading ? (
          <p className="text-xs text-slate-400">Loading messages...</p>
        ) : messages.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
            No messages yet. Start chatting or attach a compressed X-ray / medical report below — works on 2G.
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.senderRole === userRole;
            const isSystem = m.senderRole === 'system';
            return (
              <div
                key={m.id}
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm ${
                  isSystem
                    ? 'mx-auto bg-teal-50 text-center text-teal-900'
                    : mine
                    ? 'ml-auto bg-[#0F4C81] text-white'
                    : 'bg-slate-100 text-[#0B1F3A]'
                }`}
              >
                <p className="text-[10px] font-bold opacity-75">{m.senderName}</p>
                <p className="mt-0.5 leading-relaxed">{m.text}</p>
                {m.attachment && (
                  <div
                    className={`mt-2 rounded-xl border p-2 text-xs ${
                      mine ? 'border-white/25 bg-white/10 text-white' : 'border-slate-200 bg-white text-[#0B1F3A]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <FileImage className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{m.attachment.title}</span>
                      </span>
                      <a
                        href={m.attachment.signedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          mine ? 'bg-white text-[#0F4C81]' : 'bg-sky-50 text-[#0F4C81]'
                        }`}
                      >
                        View <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <p className="mt-1 text-[10px] opacity-75">
                      Compressed size: {formatBytes(m.attachment.fileSize)}
                    </p>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {error && <p className="mx-4 mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">{error}</p>}

      {pendingAttachment && (
        <div className="mx-4 mb-2 flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs text-teal-900">
          <span>
            Ready to attach: <strong>{pendingAttachment.title}</strong> ({pendingAttachment.info})
          </span>
          <button
            type="button"
            onClick={() => setPendingAttachment(null)}
            className="cursor-pointer font-bold text-teal-700 hover:underline"
          >
            Remove
          </button>
        </div>
      )}

      <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-slate-100 p-3">
        {canAttach && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={handleAttachFile}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              title="Compress & attach X-Ray / medical report"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-100 disabled:opacity-50"
            >
              <Paperclip className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{uploading ? 'Compressing...' : 'X-Ray / Report'}</span>
            </button>
          </>
        )}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message doctor / patient (2G lightweight)..."
          className="flex-1 rounded-full border border-slate-300 px-3.5 py-2 text-xs sm:text-sm"
        />
        <button
          type="submit"
          disabled={sending}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5" /> Send
        </button>
      </form>
    </div>
  );
};
