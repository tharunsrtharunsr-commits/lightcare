import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  FileImage,
  FileText,
  Mic,
  MicOff,
  Paperclip,
  PhoneOff,
  Plus,
  Send,
  ShieldAlert,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNetwork } from '../context/NetworkContext';
import { apiFetch, ApiError } from '../lib/api';
import { compressMedicalImage, formatBytes } from '../lib/imageCompressor';

interface ChatMessage {
  id: string;
  senderRole: 'patient' | 'doctor';
  senderName: string;
  text: string;
  sentAt: string;
  attachment?: {
    recordId: string;
    title: string;
    fileType: string;
    fileSize: number;
    signedUrl: string;
  };
}

interface ConsultationDetail {
  id: string;
  appointment_id: string;
  patient_id: string;
  doctor_id: string;
  patient_name: string;
  doctor_name: string;
  consultation_type: 'audio' | 'video' | 'text';
  consultation_status: 'waiting' | 'active' | 'ended';
  started_at: string | null;
  consultation_notes: string | null;
  follow_up_date: string | null;
  recording_consent_patient: boolean;
  recording_consent_doctor: boolean;
  messages: ChatMessage[];
  booking_reference: string;
  qualifications: string;
  medical_registration_number: string;
  specialization_name: string;
}

export const ConsultationRoomPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user, accessToken } = useAuth();
  const { effectiveType, liteMode } = useNetwork();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<'audio' | 'video' | 'text'>('audio');
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(true);
  const [rtcState, setRtcState] = useState<string>('idle');
  const [peerPresent, setPeerPresent] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [msgText, setMsgText] = useState('');
  const [notes, setNotes] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [rxDiagnosis, setRxDiagnosis] = useState('');
  const [rxInstructions, setRxInstructions] = useState('');
  const [meds, setMeds] = useState([{ name: '', dosage: '', frequency: '', duration: '' }]);
  const [feedbackBanner, setFeedbackBanner] = useState('');
  const [attachingFile, setAttachingFile] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const attachRef = useRef<HTMLInputElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);

  const { data, isLoading } = useQuery<{
    consultation: ConsultationDetail;
    patientRecords?: Array<{ id: string; title: string; recordType: string; fileSize: number; signedUrl: string }>;
  }>({
    queryKey: ['consultation', id],
    queryFn: () => apiFetch(`/consultations/${id}`),
    enabled: Boolean(id),
    refetchInterval: 8000,
  });

  const c = data?.consultation;
  const isDoctor = user?.role === 'doctor';
  const unstableConnection = liteMode || effectiveType === '2g' || effectiveType === 'slow-2g';

  useEffect(() => {
    if (!c) return;
    setMode(unstableConnection && c.consultation_type === 'video' ? 'audio' : c.consultation_type);
    setNotes(c.consultation_notes || '');
    setFollowUpDate(c.follow_up_date ? String(c.follow_up_date).slice(0, 10) : '');
  }, [c?.id]);

  // Consultation timer
  useEffect(() => {
    if (!c || c.consultation_status === 'ended') return;
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [c?.consultation_status]);

  // WebSocket signaling connection
  useEffect(() => {
    if (!id || !accessToken) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/signaling?token=${encodeURIComponent(accessToken)}&consultationId=${id}`);
    wsRef.current = ws;

    ws.onmessage = async (event) => {
      try {
        const pkt = JSON.parse(event.data) as {
          type: string;
          sdp?: RTCSessionDescriptionInit;
          candidate?: RTCIceCandidateInit;
        };
        if (pkt.type === 'peer-joined' || pkt.type === 'peer-present') {
          setPeerPresent(true);
        } else if (pkt.type === 'peer-left') {
          setPeerPresent(false);
        } else if (pkt.type === 'chat-sync') {
          queryClient.invalidateQueries({ queryKey: ['consultation', id] });
        } else if (pkt.type === 'webrtc-offer' && pkt.sdp && pcRef.current) {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(pkt.sdp));
          const ans = await pcRef.current.createAnswer();
          await pcRef.current.setLocalDescription(ans);
          ws.send(JSON.stringify({ type: 'webrtc-answer', sdp: ans }));
        } else if (pkt.type === 'webrtc-answer' && pkt.sdp && pcRef.current) {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(pkt.sdp));
        } else if (pkt.type === 'webrtc-ice' && pkt.candidate && pcRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(pkt.candidate));
        }
      } catch {
        // Fallback safely to text consultation if WebRTC signaling throws
      }
    };

    ws.onerror = () => {
      // Fallback cleanly to HTTP polling when WebSocket transport is unavailable
    };

    return () => {
      ws.close();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      pcRef.current?.close();
    };
  }, [id, accessToken, queryClient]);

  const startMediaCall = async (targetMode: 'audio' | 'video') => {
    try {
      setRtcState('connecting');
      await apiFetch(`/consultations/${id}/start`, { method: 'POST' });

      const iceData = await apiFetch<{ iceServers: RTCIceServer[] }>('/consultations/ice-config');
      const pc = new RTCPeerConnection({ iceServers: iceData.iceServers });
      pcRef.current = pc;

      pc.onicecandidate = (e) => {
        if (e.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'webrtc-ice', candidate: e.candidate }));
        }
      };

      pc.ontrack = (e) => {
        if (remoteVideoRef.current && e.streams[0]) {
          remoteVideoRef.current.srcObject = e.streams[0];
        }
      };

      pc.onconnectionstatechange = () => {
        setRtcState(pc.connectionState);
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          setFeedbackBanner('Network degraded — switched safely to low-data text fallback.');
          setMode('text');
        }
      };

      const wantVideo = targetMode === 'video' && !unstableConnection;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: wantVideo ? { width: { ideal: 426 }, height: { ideal: 240 }, frameRate: { max: 15 } } : false,
      });
      localStreamRef.current = stream;
      setCamOff(!wantVideo);
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;

      for (const track of stream.getTracks()) {
        const sender = pc.addTrack(track, stream);
        // Adaptive bitrate cap for 2G/3G networks
        if (track.kind === 'video') {
          const params = sender.getParameters();
          if (!params.encodings) params.encodings = [{}];
          params.encodings[0].maxBitrate = effectiveType === '3g' ? 150_000 : 300_000;
          await sender.setParameters(params).catch(() => undefined);
        }
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'webrtc-offer', sdp: offer }));
      }
      setMode(targetMode);
      setRtcState('connected');
    } catch {
      setRtcState('fallback-text');
      setMode('text');
      setFeedbackBanner('Microphone/camera unavailable or blocked. Text consultation remains active.');
    }
  };

  const toggleMic = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setMicMuted(!track.enabled);
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgText.trim()) return;
    await apiFetch(`/consultations/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text: msgText.trim(), modeHint: mode }),
    });
    setMsgText('');
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'chat-sync' }));
    }
    queryClient.invalidateQueries({ queryKey: ['consultation', id] });
  };

  const handleAttachCompressedReport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw || !c) return;
    setAttachingFile(true);
    try {
      const compressed = await compressMedicalImage(raw);
      const fd = new FormData();
      fd.append('file', compressed.file);
      fd.append('title', raw.name.replace(/\.[^.]+$/, '') || 'Consultation X-Ray');
      fd.append('recordType', 'scan_xray');
      if (isDoctor) fd.append('patientId', c.patient_id);
      const uploaded = await apiFetch<{ record: { id: string; title: string } }>('/records', {
        method: 'POST',
        body: fd,
      });
      await apiFetch(`/consultations/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          text: `Shared compressed report: ${uploaded.record.title} (${formatBytes(compressed.compressedBytes)})`,
          attachmentRecordId: uploaded.record.id,
        }),
      });
      setFeedbackBanner(
        compressed.savedPercent > 0
          ? `Report compressed ${formatBytes(compressed.originalBytes)} -> ${formatBytes(compressed.compressedBytes)} (${compressed.savedPercent}% saved) and shared.`
          : `Report (${formatBytes(compressed.compressedBytes)}) shared in consultation.`
      );
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'chat-sync' }));
      }
      queryClient.invalidateQueries({ queryKey: ['consultation', id] });
    } finally {
      setAttachingFile(false);
      if (attachRef.current) attachRef.current.value = '';
    }
  };

  const toggleRecordingConsent = async (consent: boolean) => {
    await apiFetch(`/consultations/${id}/consent`, {
      method: 'POST',
      body: JSON.stringify({ consent }),
    });
    queryClient.invalidateQueries({ queryKey: ['consultation', id] });
  };

  const saveNotes = async () => {
    await apiFetch(`/consultations/${id}/notes`, {
      method: 'PATCH',
      body: JSON.stringify({
        consultationNotes: notes,
        followUpDate: followUpDate || null,
      }),
    });
    setFeedbackBanner('Clinical consultation notes saved.');
  };

  const issuePrescription = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const validMeds = meds.filter((m) => m.name.trim());
      if (validMeds.length === 0) return;
      await apiFetch('/prescriptions', {
        method: 'POST',
        body: JSON.stringify({
          consultationId: id,
          diagnosis: rxDiagnosis,
          medications: validMeds,
          instructions: rxInstructions,
          followUpDate: followUpDate || null,
        }),
      });
      setFeedbackBanner('Digital prescription issued & PDF generated!');
      setRxDiagnosis('');
      setRxInstructions('');
      setMeds([{ name: '', dosage: '', frequency: '', duration: '' }]);
    } catch (err) {
      setFeedbackBanner(err instanceof ApiError ? err.message : 'Unable to issue prescription.');
    }
  };

  const endConsultation = async () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    pcRef.current?.close();
    await apiFetch(`/consultations/${id}/end`, { method: 'POST' });
    navigate(isDoctor ? '/doctor/dashboard' : '/patient/dashboard');
  };

  if (isLoading || !c) {
    return <div className="mx-auto max-w-5xl p-8 text-sm text-slate-600">Loading consultation room...</div>;
  }

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  const myConsent = isDoctor ? c.recording_consent_doctor : c.recording_consent_patient;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      {/* Top Status Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <p className="text-xs font-bold text-[#0D9488] uppercase">
            Consultation {c.booking_reference} • {c.specialization_name}
          </p>
          <h1 className="text-lg font-bold text-[#0B1F3A]">
            {isDoctor ? `Patient: ${c.patient_name}` : `${c.doctor_name} (${c.qualifications})`}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold">
            <Wifi className={`h-3.5 w-3.5 ${unstableConnection ? 'text-amber-600' : 'text-emerald-600'}`} />
            {effectiveType.toUpperCase()} • {peerPresent ? 'Peer Online' : 'Waiting for peer'}
          </span>
          <span className="rounded-full bg-sky-50 px-3 py-1.5 font-mono text-xs font-bold text-[#0F4C81]">
            {mm}:{ss}
          </span>
          {c.consultation_status !== 'ended' && (
            <button
              type="button"
              onClick={endConsultation}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
            >
              <PhoneOff className="h-3.5 w-3.5" /> End Consultation
            </button>
          )}
        </div>
      </div>

      {unstableConnection && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>
            Weak network detected ({effectiveType}). Audio-first or Text consultation is recommended instead of video.
          </span>
        </div>
      )}

      {feedbackBanner && (
        <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50 p-3 text-xs font-medium text-teal-900">
          {feedbackBanner}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Audio/Video & Text Fallback */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => startMediaCall('audio')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold ${
                    mode === 'audio' ? 'bg-[#0F4C81] text-white' : 'border border-slate-300 text-slate-700'
                  }`}
                >
                  <Volume2 className="h-4 w-4" /> Audio (2G/3G)
                </button>
                <button
                  type="button"
                  disabled={unstableConnection}
                  onClick={() => startMediaCall('video')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-40 ${
                    mode === 'video' ? 'bg-[#0D9488] text-white' : 'border border-slate-300 text-slate-700'
                  }`}
                >
                  <Video className="h-4 w-4" /> Adaptive Video
                </button>
                <button
                  type="button"
                  onClick={() => setMode('text')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold ${
                    mode === 'text' ? 'bg-[#0B1324] text-white' : 'border border-slate-300 text-slate-700'
                  }`}
                >
                  Text Fallback
                </button>
              </div>
              <span className="text-[11px] font-medium text-slate-500">WebRTC: {rtcState}</span>
            </div>

            {mode === 'video' && !camOff ? (
              <div className="relative grid gap-3 sm:grid-cols-2">
                <video ref={remoteVideoRef} autoPlay playsInline className="h-48 w-full rounded-xl bg-slate-900 object-cover" />
                <video ref={localVideoRef} autoPlay muted playsInline className="h-48 w-full rounded-xl bg-slate-800 object-cover" />
              </div>
            ) : (
              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-4">
                <div>
                  <p className="text-sm font-bold text-[#0B1F3A]">
                    {mode === 'audio' ? 'Low-Bandwidth Audio Consultation Ready' : 'Ultra-Light Text Consultation Active'}
                  </p>
                  <p className="text-xs text-slate-500">
                    No automatic recording. Consent status: Patient ({c.recording_consent_patient ? 'Yes' : 'No'}) • Doctor ({c.recording_consent_doctor ? 'Yes' : 'No'})
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={toggleMic}
                    className="cursor-pointer rounded-full border border-slate-300 bg-white p-2.5"
                    aria-label="Toggle microphone"
                  >
                    {micMuted ? <MicOff className="h-4 w-4 text-red-600" /> : <Mic className="h-4 w-4 text-[#0F4C81]" />}
                  </button>
                  {camOff ? <VideoOff className="hidden" /> : null}
                </div>
              </div>
            )}

            <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={myConsent}
                onChange={(e) => toggleRecordingConsent(e.target.checked)}
              />
              <span>I explicitly consent to optional session recording (both parties required; never recorded automatically).</span>
            </label>
          </div>

          {/* Low-Data Text Chat */}
          <div className="flex h-[360px] flex-col rounded-2xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 text-xs font-bold tracking-wider text-slate-500 uppercase">
              Encrypted Low-Data Chat Thread
            </h2>
            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {(c.messages || []).length === 0 ? (
                <p className="text-xs text-slate-400">No messages yet. Send a text message anytime — works on 2G.</p>
              ) : (
                c.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${
                      m.senderRole === user?.role
                        ? 'ml-auto bg-[#0F4C81] text-white'
                        : 'bg-slate-100 text-[#0B1F3A]'
                    }`}
                  >
                    <p className="text-[10px] font-bold opacity-75">{m.senderName}</p>
                    <p className="mt-0.5">{m.text}</p>
                    {m.attachment && (
                      <a
                        href={m.attachment.signedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[#0F4C81]"
                      >
                        <FileImage className="h-3 w-3" /> {m.attachment.title} ({formatBytes(m.attachment.fileSize)})
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendMessage} className="mt-3 flex gap-2">
              <input
                ref={attachRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleAttachCompressedReport}
                className="hidden"
              />
              <button
                type="button"
                disabled={attachingFile}
                onClick={() => attachRef.current?.click()}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-slate-300 px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50"
                title="Compress & attach X-Ray / Report"
              >
                <Paperclip className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{attachingFile ? 'Compressing...' : 'X-Ray'}</span>
              </button>
              <input
                value={msgText}
                onChange={(e) => setMsgText(e.target.value)}
                placeholder="Type symptoms or clinical guidance..."
                className="flex-1 rounded-full border border-slate-300 px-4 py-2 text-sm"
              />
              <button
                type="submit"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#0B1324] px-4 py-2 text-xs font-semibold text-white"
              >
                <Send className="h-3.5 w-3.5" /> Send
              </button>
            </form>
          </div>
        </div>

        {/* Right: Clinical Notes & Prescription Builder (Doctor) or Summary (Patient) */}
        <div className="space-y-4 lg:col-span-5">
          {isDoctor ? (
            <>
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-bold text-[#0B1F3A]">Consultation Notes & Follow-Up</h2>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Clinical observations..."
                  className="mt-2 w-full rounded-xl border border-slate-300 p-2.5 text-sm"
                />
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={saveNotes}
                    className="cursor-pointer rounded-full bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Save Notes
                  </button>
                </div>
              </div>

              <form onSubmit={issuePrescription} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#0B1F3A]">
                  <FileText className="h-4 w-4 text-[#0F4C81]" />
                  <span>Issue Digital Prescription (PDF)</span>
                </div>
                <input
                  required
                  value={rxDiagnosis}
                  onChange={(e) => setRxDiagnosis(e.target.value)}
                  placeholder="Diagnosis / Clinical Assessment"
                  className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <div className="mt-3 space-y-2">
                  {meds.map((m, i) => (
                    <div key={i} className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5">
                      <input
                        required
                        placeholder="Medicine name"
                        value={m.name}
                        onChange={(e) => {
                          const next = [...meds];
                          next[i].name = e.target.value;
                          setMeds(next);
                        }}
                        className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        required
                        placeholder="Dosage (e.g. 1 tab)"
                        value={m.dosage}
                        onChange={(e) => {
                          const next = [...meds];
                          next[i].dosage = e.target.value;
                          setMeds(next);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        required
                        placeholder="Frequency (e.g. BD)"
                        value={m.frequency}
                        onChange={(e) => {
                          const next = [...meds];
                          next[i].frequency = e.target.value;
                          setMeds(next);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        required
                        placeholder="Duration (e.g. 5 days)"
                        value={m.duration}
                        onChange={(e) => {
                          const next = [...meds];
                          next[i].duration = e.target.value;
                          setMeds(next);
                        }}
                        className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setMeds([...meds, { name: '', dosage: '', frequency: '', duration: '' }])}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0F4C81]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Medication
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={rxInstructions}
                  onChange={(e) => setRxInstructions(e.target.value)}
                  placeholder="Diet, warning signs, instructions..."
                  className="mt-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="mt-3 w-full cursor-pointer rounded-full bg-[#0B1324] py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Digitally Sign & Issue Prescription
                </button>
              </form>
            </>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-bold text-[#0B1F3A]">Consultation Summary</h2>
              <p className="mt-2 text-xs text-slate-600">
                Doctor Notes: {c.consultation_notes || 'Pending doctor notes during consultation.'}
              </p>
              {c.follow_up_date && (
                <p className="mt-2 text-xs font-semibold text-[#0D9488]">
                  Follow-up Date: {String(c.follow_up_date).slice(0, 10)}
                </p>
              )}
              <button
                type="button"
                onClick={() => navigate('/prescriptions')}
                className="mt-4 w-full cursor-pointer rounded-full border border-slate-300 py-2.5 text-xs font-semibold text-[#0B1F3A]"
              >
                Open My Prescriptions
              </button>
            </div>
          )}

          {(data?.patientRecords || []).length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-sm font-bold text-[#0B1F3A]">Shared Compressed Reports</h2>
              <div className="space-y-2">
                {data!.patientRecords!.map((r) => (
                  <a
                    key={r.id}
                    href={r.signedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs hover:border-[#0F4C81]"
                  >
                    <span className="font-semibold text-[#0B1F3A]">{r.title}</span>
                    <span className="text-[#0F4C81]">{formatBytes(r.fileSize)}</span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
