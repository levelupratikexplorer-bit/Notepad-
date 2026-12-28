import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Square,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import type { AttachmentMimeType, VaultAttachment } from '../types/vault';
import {
  CLOUD_SYNCABLE_MEDIA_BYTES,
  formatFileSizeShort,
  formatMediaDuration,
  processAudioVideoBlob,
} from '../utils/mediaProcessor';

interface MediaRecorderModalProps {
  isOpen: boolean;
  initialMode: 'audio' | 'video';
  noteId: string;
  isDriveConnected?: boolean;
  onClose: () => void;
  onRecorded: (attachment: VaultAttachment) => Promise<void> | void;
}

function pickSupportedRecorderMime(mode: 'audio' | 'video'): {
  recorderMime: string;
  storageMime: AttachmentMimeType;
} {
  if (typeof MediaRecorder === 'undefined') {
    return mode === 'audio'
      ? { recorderMime: '', storageMime: 'audio/webm' }
      : { recorderMime: '', storageMime: 'video/webm' };
  }

  const candidates: Array<{ recorderMime: string; storageMime: AttachmentMimeType }> =
    mode === 'audio'
      ? [
          { recorderMime: 'audio/webm;codecs=opus', storageMime: 'audio/webm' },
          { recorderMime: 'audio/webm', storageMime: 'audio/webm' },
          { recorderMime: 'audio/mp4', storageMime: 'audio/mp4' },
          { recorderMime: 'audio/ogg;codecs=opus', storageMime: 'audio/ogg' },
        ]
      : [
          { recorderMime: 'video/webm;codecs=vp9,opus', storageMime: 'video/webm' },
          { recorderMime: 'video/webm;codecs=vp8,opus', storageMime: 'video/webm' },
          { recorderMime: 'video/webm', storageMime: 'video/webm' },
          { recorderMime: 'video/mp4', storageMime: 'video/mp4' },
        ];

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.recorderMime)) {
      return c;
    }
  }
  return mode === 'audio'
    ? { recorderMime: '', storageMime: 'audio/webm' }
    : { recorderMime: '', storageMime: 'video/webm' };
}

function defaultClipTitle(mode: 'audio' | 'video'): string {
  const timeStr = new Date().toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  return mode === 'audio' ? `Voice Note · ${timeStr}` : `Video Note · ${timeStr}`;
}

export const MediaRecorderModal: React.FC<MediaRecorderModalProps> = ({
  isOpen,
  initialMode,
  noteId,
  isDriveConnected = false,
  onClose,
  onRecorded,
}) => {
  const [mode, setMode] = useState<'audio' | 'video'>(initialMode);
  const [stage, setStage] = useState<'idle' | 'recording' | 'paused' | 'review'>('idle');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(24).fill(0.12));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedMime, setRecordedMime] = useState<AttachmentMimeType>('audio/webm');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [clipTitle, setClipTitle] = useState<string>(() => defaultClipTitle(initialMode));

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef<number>(0);
  const runStartMsRef = useRef<number>(0);
  const previewUrlRef = useRef<string | null>(null);

  const stopMeterAndTimer = useCallback(() => {
    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  const stopHardwareStream = useCallback(() => {
    stopMeterAndTimer();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  }, [stopMeterAndTimer]);

  const clearPreview = useCallback(() => {
    chunksRef.current = [];
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setRecordedBlob(null);
  }, []);

  const startAnalyser = useCallback((stream: MediaStream) => {
    try {
      if (stream.getAudioTracks().length === 0) return;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const bars: number[] = [];
        const step = Math.max(1, Math.floor(data.length / 24));
        for (let i = 0; i < 24; i++) {
          const val = data[Math.min(data.length - 1, i * step)] / 255;
          bars.push(Math.max(0.1, Math.min(1, val * 1.25)));
        }
        setLevels(bars);
        analyserRafRef.current = requestAnimationFrame(tick);
      };
      analyserRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visualizer optional
    }
  }, []);

  const initStream = useCallback(
    async (targetMode: 'audio' | 'video') => {
      stopHardwareStream();
      setErrorMsg(null);
      setIsInitializing(true);
      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.mediaDevices ||
          typeof navigator.mediaDevices.getUserMedia !== 'function'
        ) {
          throw new Error('Camera and microphone recording is not supported in this browser.');
        }
        if (typeof MediaRecorder === 'undefined') {
          throw new Error('MediaRecorder is unavailable in this browser.');
        }

        const constraints: MediaStreamConstraints =
          targetMode === 'video'
            ? {
                audio: { echoCancellation: true, noiseSuppression: true },
                video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
              }
            : {
                audio: { echoCancellation: true, noiseSuppression: true },
                video: false,
              };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        if (targetMode === 'video' && liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          await liveVideoRef.current.play().catch(() => {});
        }
        startAnalyser(stream);
      } catch (err) {
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? targetMode === 'video'
              ? 'Camera or microphone permission was denied. Please allow access in your browser address bar and try again.'
              : 'Microphone permission was denied. Please allow microphone access in your browser address bar and try again.'
            : err instanceof DOMException && err.name === 'NotFoundError'
            ? targetMode === 'video'
              ? 'No camera or microphone was detected on this device.'
              : 'No microphone was detected on this device.'
            : err instanceof Error
            ? err.message
            : 'Unable to access recording hardware.';
        setErrorMsg(msg);
      } finally {
        setIsInitializing(false);
      }
    },
    [startAnalyser, stopHardwareStream]
  );

  // Sync mode & initialize stream when modal opens
  useEffect(() => {
    if (!isOpen) {
      recorderRef.current = null;
      stopHardwareStream();
      clearPreview();
      setStage('idle');
      setElapsedSeconds(0);
      setLevels(Array(24).fill(0.12));
      setErrorMsg(null);
      return;
    }

    setMode(initialMode);
    setClipTitle(defaultClipTitle(initialMode));
    setStage('idle');
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    clearPreview();
    void initStream(initialMode);

    return () => {
      recorderRef.current = null;
      stopHardwareStream();
      clearPreview();
    };
  }, [isOpen, initialMode, initStream, stopHardwareStream, clearPreview]);

  const handleSwitchMode = (nextMode: 'audio' | 'video') => {
    if (stage === 'recording' || stage === 'paused' || nextMode === mode) return;
    setMode(nextMode);
    setClipTitle(defaultClipTitle(nextMode));
    setStage('idle');
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    clearPreview();
    void initStream(nextMode);
  };

  const startTimerTick = () => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
    }
    runStartMsRef.current = Date.now();
    timerIntervalRef.current = window.setInterval(() => {
      const totalMs = accumulatedMsRef.current + (Date.now() - runStartMsRef.current);
      setElapsedSeconds(Math.floor(totalMs / 1000));
    }, 200);
  };

  const handleStartRecording = async () => {
    setErrorMsg(null);
    if (!streamRef.current) {
      await initStream(mode);
    }
    const stream = streamRef.current;
    if (!stream) return;

    const { recorderMime, storageMime } = pickSupportedRecorderMime(mode);
    chunksRef.current = [];
    accumulatedMsRef.current = 0;
    setElapsedSeconds(0);

    try {
      const opts: MediaRecorderOptions =
        mode === 'audio'
          ? { audioBitsPerSecond: 40000 }
          : { videoBitsPerSecond: 450000, audioBitsPerSecond: 48000 };
      if (recorderMime) {
        opts.mimeType = recorderMime;
      }

      const recorder = new MediaRecorder(stream, opts);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalDuration = Math.max(
          1,
          Math.round((accumulatedMsRef.current + (runStartMsRef.current ? Date.now() - runStartMsRef.current : 0)) / 1000)
        );
        setElapsedSeconds(finalDuration);
        const blobType = recorder.mimeType || recorderMime || storageMime;
        const blob = new Blob(chunksRef.current, { type: blobType });
        stopHardwareStream();

        if (blob.size <= 0) {
          setErrorMsg('No recording data captured. Please try again.');
          setStage('idle');
          return;
        }

        const url = URL.createObjectURL(blob);
        previewUrlRef.current = url;
        setRecordedBlob(blob);
        setRecordedMime(storageMime);
        setPreviewUrl(url);
        setStage('review');
      };

      recorder.onerror = () => {
        stopHardwareStream();
        chunksRef.current = [];
        setErrorMsg('Recording stopped due to a device or encoding error. Please try again.');
        setStage('idle');
      };

      recorder.start(1000);
      setStage('recording');
      startTimerTick();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start recording.');
    }
  };

  const handlePauseResume = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (stage === 'recording' && typeof rec.pause === 'function') {
      accumulatedMsRef.current += Date.now() - runStartMsRef.current;
      runStartMsRef.current = 0;
      if (timerIntervalRef.current !== null) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      rec.pause();
      setStage('paused');
    } else if (stage === 'paused' && typeof rec.resume === 'function') {
      rec.resume();
      setStage('recording');
      startTimerTick();
    }
  };

  const handleStopRecording = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (stage === 'paused') {
      runStartMsRef.current = 0;
    }
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleRetake = () => {
    clearPreview();
    setStage('idle');
    setElapsedSeconds(0);
    accumulatedMsRef.current = 0;
    setLevels(Array(24).fill(0.12));
    void initStream(mode);
  };

  const handleSaveRecording = async () => {
    if (!recordedBlob || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const safeName = clipTitle.trim() || defaultClipTitle(mode);
      const att = await processAudioVideoBlob(recordedBlob, {
        name: safeName,
        mimeType: recordedMime,
        kind: mode,
        noteId,
        durationSeconds: elapsedSeconds,
      });
      await onRecorded(att);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save recording.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const estimatedBytes = recordedBlob?.size || 0;
  const approxFitsCloud =
    recordedBlob !== null && estimatedBytes <= CLOUD_SYNCABLE_MEDIA_BYTES;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sound and Video Recorder"
    >
      <div className="w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 bg-[var(--bg-elevated)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 bg-[var(--bg-inset)] p-1 rounded-lg border border-[var(--border-hairline)]">
            <button
              type="button"
              disabled={stage === 'recording' || stage === 'paused' || stage === 'review'}
              onClick={() => handleSwitchMode('audio')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                mode === 'audio'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50'
              } cursor-pointer disabled:cursor-default`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Sound</span>
            </button>
            <button
              type="button"
              disabled={stage === 'recording' || stage === 'paused' || stage === 'review'}
              onClick={() => handleSwitchMode('video')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                mode === 'video'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50'
              } cursor-pointer disabled:cursor-default`}
            >
              <VideoIcon className="w-3.5 h-3.5" />
              <span>Video</span>
            </button>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover-subtle)] cursor-pointer disabled:opacity-40"
            aria-label="Close recorder"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Studio Preview Area */}
        <div className="p-4 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400 space-y-2">
              <p>{errorMsg}</p>
              {stage === 'idle' && (
                <button
                  type="button"
                  onClick={() => void initStream(mode)}
                  className="px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/30 text-red-300 font-semibold cursor-pointer"
                >
                  Retry Permission
                </button>
              )}
            </div>
          )}

          {stage !== 'review' ? (
            mode === 'video' ? (
              <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#0b100e] border border-[var(--border-hairline)] flex items-center justify-center">
                <video
                  ref={liveVideoRef}
                  muted
                  playsInline
                  autoPlay
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                {isInitializing && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs text-white/80">
                    Starting camera...
                  </div>
                )}
                {(stage === 'recording' || stage === 'paused') && (
                  <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-black/75 text-white text-xs font-mono-tabular flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        stage === 'recording' ? 'bg-red-500 animate-pulse' : 'bg-amber-400'
                      }`}
                    />
                    <span>{formatMediaDuration(elapsedSeconds)}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-7 px-4 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] flex flex-col items-center gap-4">
                <div className="flex items-center gap-2 text-xs font-mono-tabular text-[var(--text-secondary)]">
                  {stage === 'recording' && (
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                  )}
                  {stage === 'paused' && <span className="w-2 h-2 rounded-full bg-amber-400" />}
                  <span className="text-xl font-semibold text-[var(--text-heading)]">
                    {formatMediaDuration(elapsedSeconds)}
                  </span>
                </div>

                {/* Live Audio Waveform */}
                <div className="h-14 w-full flex items-center justify-center gap-1 px-2">
                  {levels.map((lvl, idx) => (
                    <div
                      key={idx}
                      style={{
                        height: `${Math.round(lvl * 100)}%`,
                      }}
                      className={`w-1.5 rounded-full transition-all duration-75 ${
                        stage === 'recording'
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--text-muted)]/40'
                      }`}
                    />
                  ))}
                </div>

                <div className="text-[11px] text-[var(--text-muted)]">
                  {isInitializing
                    ? 'Connecting microphone...'
                    : stage === 'recording'
                    ? 'Recording audio...'
                    : stage === 'paused'
                    ? 'Recording paused'
                    : 'Ready to capture voice or sound'}
                </div>
              </div>
            )
          ) : (
            <div className="space-y-3">
              {mode === 'video' && previewUrl ? (
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  className="w-full aspect-video rounded-xl bg-[#0b100e] border border-[var(--border-hairline)]"
                />
              ) : previewUrl ? (
                <div className="p-3 rounded-xl bg-[var(--bg-inset)] border border-[var(--border-hairline)] space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>Recorded Sound Preview</span>
                    <span className="font-mono-tabular">
                      {formatMediaDuration(elapsedSeconds)} · {formatFileSizeShort(estimatedBytes)}
                    </span>
                  </div>
                  <audio src={previewUrl} controls className="w-full h-10" />
                </div>
              ) : null}

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Recording Title
                </label>
                <input
                  type="text"
                  value={clipTitle}
                  onChange={(e) => setClipTitle(e.target.value)}
                  maxLength={200}
                  placeholder="Name this recording..."
                  className="w-full bg-[var(--bg-inset)] border border-[var(--border-strong)] rounded-lg px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              {recordedBlob && (
                <div className="text-[11px] text-[var(--text-muted)]">
                  {formatMediaDuration(elapsedSeconds)} · {formatFileSizeShort(estimatedBytes)} ·{' '}
                  {approxFitsCloud
                    ? 'Cloud Safe (syncs across devices)'
                    : isDriveConnected
                    ? 'Uploads to your Google Drive & saved locally'
                    : 'Saved on this device — connect Google Drive to back up'}
                </div>
              )}
            </div>
          )}

          {/* Controls */}
          <div className="flex items-center justify-center gap-2.5 pt-1">
            {stage === 'idle' && (
              <button
                type="button"
                disabled={isInitializing || Boolean(errorMsg)}
                onClick={() => void handleStartRecording()}
                className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 shadow-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-white" />
                <span>Start {mode === 'audio' ? 'Sound' : 'Video'} Recording</span>
              </button>
            )}

            {(stage === 'recording' || stage === 'paused') && (
              <>
                <button
                  type="button"
                  onClick={handlePauseResume}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {stage === 'recording' ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Resume</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleStopRecording}
                  className="px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop & Preview</span>
                </button>
              </>
            )}

            {stage === 'review' && (
              <>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleRetake}
                  className="px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated-hover)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSaveRecording()}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center gap-1.5 shadow cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : 'Insert into Note'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
