import type { AttachmentMediaKind, AttachmentMimeType, VaultAttachment } from '../types/vault';

export const MAX_MEDIA_FILE_BYTES = 200 * 1024 * 1024; // 200 MB input limit
export const MAX_CLOUD_SYNC_DATA_URL_CHARS = 650000; // Matches Firestore 1MB document safety cap
export const CLOUD_SYNCABLE_MEDIA_BYTES = 480 * 1024; // ~640 KB Base64 ceiling

export function getAttachmentMediaKind(att: Pick<VaultAttachment, 'mimeType'>): AttachmentMediaKind {
  if (att.mimeType.startsWith('audio/')) return 'audio';
  if (att.mimeType.startsWith('video/')) return 'video';
  return 'image';
}

export function isInlineDataUrl(dataUrl?: string | null): boolean {
  return Boolean(dataUrl && dataUrl.startsWith('data:'));
}

export function isDriveBackedAttachment(
  att: Pick<VaultAttachment, 'driveFileId'>
): boolean {
  return Boolean(att.driveFileId && att.driveFileId.trim().length > 0);
}

export function isCloudSyncableAttachment(
  att: Pick<VaultAttachment, 'dataUrl' | 'thumbnailDataUrl' | 'sizeBytes'> & {
    mediaBlob?: Blob;
    hasLocalMediaChunks?: boolean;
  }
): boolean {
  return (
    !att.mediaBlob &&
    !att.hasLocalMediaChunks &&
    att.sizeBytes <= 1000000 &&
    isInlineDataUrl(att.dataUrl) &&
    att.dataUrl.length <= MAX_CLOUD_SYNC_DATA_URL_CHARS &&
    att.thumbnailDataUrl.length <= 120000
  );
}

export function isFirestorePointerSyncable(
  att: Pick<VaultAttachment, 'dataUrl' | 'thumbnailDataUrl' | 'sizeBytes' | 'driveFileId'> & {
    mediaBlob?: Blob;
    hasLocalMediaChunks?: boolean;
  }
): boolean {
  if (isDriveBackedAttachment(att)) {
    return (
      Boolean(att.thumbnailDataUrl) &&
      att.thumbnailDataUrl.length <= 120000 &&
      att.sizeBytes <= 500000000
    );
  }
  return isCloudSyncableAttachment(att);
}

export function formatMediaDuration(secondsRaw?: number): string {
  const total = Math.max(0, Math.round(Number(secondsRaw) || 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatFileSizeShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function normalizeAudioVideoMime(
  rawType: string,
  fileName: string
): { mimeType: AttachmentMimeType; kind: 'audio' | 'video' } | null {
  const base = (rawType || '').split(';')[0].trim().toLowerCase();

  if (base === 'audio/webm') return { mimeType: 'audio/webm', kind: 'audio' };
  if (base === 'audio/mp4' || base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/aac') {
    return { mimeType: 'audio/mp4', kind: 'audio' };
  }
  if (base === 'audio/mpeg' || base === 'audio/mp3') return { mimeType: 'audio/mpeg', kind: 'audio' };
  if (base === 'audio/ogg' || base === 'audio/opus') return { mimeType: 'audio/ogg', kind: 'audio' };
  if (base === 'audio/wav' || base === 'audio/wave' || base === 'audio/x-wav') {
    return { mimeType: 'audio/wav', kind: 'audio' };
  }

  if (base === 'video/webm') return { mimeType: 'video/webm', kind: 'video' };
  if (base === 'video/mp4') return { mimeType: 'video/mp4', kind: 'video' };
  if (base === 'video/quicktime') return { mimeType: 'video/quicktime', kind: 'video' };

  const ext = (fileName || '').toLowerCase().split('.').pop() || '';
  if (ext === 'mp3') return { mimeType: 'audio/mpeg', kind: 'audio' };
  if (ext === 'm4a' || ext === 'aac') return { mimeType: 'audio/mp4', kind: 'audio' };
  if (ext === 'ogg' || ext === 'oga' || ext === 'opus') return { mimeType: 'audio/ogg', kind: 'audio' };
  if (ext === 'wav') return { mimeType: 'audio/wav', kind: 'audio' };
  if (ext === 'weba') return { mimeType: 'audio/webm', kind: 'audio' };

  if (ext === 'mp4' || ext === 'm4v') return { mimeType: 'video/mp4', kind: 'video' };
  if (ext === 'mov') return { mimeType: 'video/quicktime', kind: 'video' };
  if (ext === 'webm') {
    return base.startsWith('audio/')
      ? { mimeType: 'audio/webm', kind: 'audio' }
      : { mimeType: 'video/webm', kind: 'video' };
  }

  return null;
}

export function isSupportedAudioVideoFile(file: File): boolean {
  return normalizeAudioVideoMime(file.type, file.name) !== null;
}

function readBlobAsDataUrl(
  blob: Blob,
  label: string,
  onProgress?: (pct: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(70, Math.round((ev.loaded / ev.total) * 70)));
      }
    };
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onProgress?.(75);
        resolve(reader.result);
      } else {
        reject(new Error(`Unable to read "${label}".`));
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read media "${label}".`));
    reader.readAsDataURL(blob);
  });
}

function createAudioBadgeDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1C2521';
    ctx.fillRect(0, 0, 96, 96);
    ctx.fillStyle = '#5FB388';
    const bars = [20, 38, 56, 44, 62, 34, 24];
    bars.forEach((h, i) => {
      const x = 16 + i * 10;
      const y = (96 - h) / 2;
      ctx.fillRect(x, y, 6, h);
    });
    return canvas.toDataURL('image/png');
  }
  return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
}

function createVideoFallbackThumbDataUrl(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#151C19';
    ctx.fillRect(0, 0, 160, 90);
    ctx.fillStyle = '#5FB388';
    ctx.beginPath();
    ctx.moveTo(68, 28);
    ctx.lineTo(104, 45);
    ctx.lineTo(68, 62);
    ctx.closePath();
    ctx.fill();
    return canvas.toDataURL('image/png');
  }
  return createAudioBadgeDataUrl();
}

async function probeMediaMetadata(
  blob: Blob,
  kind: 'audio' | 'video',
  fallbackDurationSeconds?: number
): Promise<{
  durationSeconds: number;
  width: number;
  height: number;
  thumbnailDataUrl: string;
}> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    if (kind === 'audio') {
      const durationSeconds = await new Promise<number>((resolve) => {
        const audio = document.createElement('audio');
        audio.preload = 'metadata';
        const releaseAudio = () => {
          try {
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
          } catch {
            // ignore
          }
        };
        const timer = window.setTimeout(() => {
          releaseAudio();
          resolve(fallbackDurationSeconds || 0);
        }, 2500);
        audio.onloadedmetadata = () => {
          window.clearTimeout(timer);
          const d = Number.isFinite(audio.duration) ? audio.duration : fallbackDurationSeconds || 0;
          releaseAudio();
          resolve(Math.max(0, Math.round(d)));
        };
        audio.onerror = () => {
          window.clearTimeout(timer);
          releaseAudio();
          resolve(fallbackDurationSeconds || 0);
        };
        audio.src = objectUrl;
      });
      return {
        durationSeconds,
        width: 1,
        height: 1,
        thumbnailDataUrl: createAudioBadgeDataUrl(),
      };
    }

    return await new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'auto';
      video.muted = true;
      video.playsInline = true;

      let settled = false;
      const finish = (
        durationSeconds: number,
        width: number,
        height: number,
        thumbnailDataUrl: string
      ) => {
        if (settled) return;
        settled = true;
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignore
        }
        resolve({
          durationSeconds: Math.max(0, Math.round(durationSeconds || fallbackDurationSeconds || 0)),
          width: Math.max(1, width || 640),
          height: Math.max(1, height || 360),
          thumbnailDataUrl: thumbnailDataUrl || createVideoFallbackThumbDataUrl(),
        });
      };

      const timeout = window.setTimeout(() => {
        finish(
          Number.isFinite(video.duration) ? video.duration : fallbackDurationSeconds || 0,
          video.videoWidth || 640,
          video.videoHeight || 360,
          createVideoFallbackThumbDataUrl()
        );
      }, 3000);

      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration)
          ? video.duration
          : fallbackDurationSeconds || 0;
        if (video.readyState >= 2) {
          // Wait briefly for seek or draw directly
          try {
            video.currentTime = Math.min(0.15, Math.max(0, dur * 0.1));
          } catch {
            // ignore seek errors on live webm
          }
        }
      };

      const captureFrame = () => {
        window.clearTimeout(timeout);
        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 360;
        const dur = Number.isFinite(video.duration)
          ? video.duration
          : fallbackDurationSeconds || 0;
        try {
          const maxW = 320;
          const scale = Math.min(1, maxW / Math.max(vw, vh));
          const cw = Math.max(1, Math.round(vw * scale));
          const ch = Math.max(1, Math.round(vh * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch);
            const thumb = canvas.toDataURL('image/jpeg', 0.72);
            if (thumb && thumb.length > 80) {
              finish(dur, vw, vh, thumb);
              return;
            }
          }
        } catch {
          // fallback
        }
        finish(dur, vw, vh, createVideoFallbackThumbDataUrl());
      };

      video.onloadeddata = captureFrame;
      video.onseeked = captureFrame;
      video.onerror = () => {
        window.clearTimeout(timeout);
        finish(fallbackDurationSeconds || 0, 640, 360, createVideoFallbackThumbDataUrl());
      };

      video.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processAudioVideoBlob(
  blobOrFile: Blob | File,
  options: {
    name: string;
    mimeType: AttachmentMimeType;
    kind: 'audio' | 'video';
    noteId: string;
    durationSeconds?: number;
    onProgress?: (pct: number) => void;
  }
): Promise<VaultAttachment> {
  if (blobOrFile.size <= 0) {
    throw new Error(`"${options.name}" is empty.`);
  }
  if (blobOrFile.size > MAX_MEDIA_FILE_BYTES) {
    throw new Error(`"${options.name}" exceeds the 200 MB size limit.`);
  }

  options.onProgress?.(15);
  let cleanDataUrl = '';
  let mediaBlob: Blob | undefined;

  if (blobOrFile.size <= CLOUD_SYNCABLE_MEDIA_BYTES) {
    const rawDataUrl = await readBlobAsDataUrl(blobOrFile, options.name, options.onProgress);
    // Normalize dataUrl header to the clean mimeType without ;codecs=... so <audio>/<video> and MIME checks stay consistent
    const commaIdx = rawDataUrl.indexOf(',');
    const b64Part = commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : '';
    cleanDataUrl = b64Part ? `data:${options.mimeType};base64,${b64Part}` : rawDataUrl;
  } else {
    // Store large media (up to 200 MB) as native Blob to avoid multi-hundred-MB Base64 memory spikes
    mediaBlob =
      blobOrFile.type === options.mimeType
        ? blobOrFile
        : blobOrFile.slice(0, blobOrFile.size, options.mimeType);
    options.onProgress?.(65);
  }

  options.onProgress?.(85);
  const meta = await probeMediaMetadata(blobOrFile, options.kind, options.durationSeconds);
  options.onProgress?.(98);

  const nowIso = new Date().toISOString();
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const attachment: VaultAttachment = {
    id,
    name: options.name.trim().slice(0, 240) || `${options.kind}-${Date.now()}`,
    mimeType: options.mimeType,
    width: meta.width,
    height: meta.height,
    sizeBytes: Math.max(1, blobOrFile.size),
    durationSeconds: meta.durationSeconds,
    dataUrl: cleanDataUrl,
    ...(mediaBlob ? { mediaBlob } : {}),
    thumbnailDataUrl: meta.thumbnailDataUrl,
    noteIds: options.noteId ? [options.noteId] : [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  options.onProgress?.(100);
  return attachment;
}

export async function processAudioVideoFile(
  file: File,
  noteId: string,
  onProgress?: (pct: number) => void
): Promise<VaultAttachment> {
  const normalized = normalizeAudioVideoMime(file.type, file.name);
  if (!normalized) {
    throw new Error(
      `"${file.name}" is not a supported audio or video format. Use MP3, WAV, M4A, OGG, WebM, MP4, or MOV.`
    );
  }
  return processAudioVideoBlob(file, {
    name: file.name || `${normalized.kind}-${Date.now()}`,
    mimeType: normalized.mimeType,
    kind: normalized.kind,
    noteId,
    onProgress,
  });
}
