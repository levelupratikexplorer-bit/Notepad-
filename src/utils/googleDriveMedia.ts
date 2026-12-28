import { clearDriveAccessToken, getDriveAccessToken } from '../lib/firebase';
import type { AttachmentMimeType } from '../types/vault';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const APP_MEDIA_FOLDER_NAME = "PRATIK'S PEN Media";
const MULTIPART_THRESHOLD_BYTES = 5 * 1024 * 1024; // 5 MB
const RESUMABLE_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB (multiple of 256 KiB required by Drive API)

export interface DriveQuotaInfo {
  usageBytes: number;
  limitBytes: number; // 0 when unlimited / Workspace
  usageInDriveBytes: number;
  usageInTrashBytes: number;
  percentUsed: number;
  isFull: boolean;
}

export interface DriveUploadResult {
  driveFileId: string;
  driveFolderId: string;
  driveSizeBytes: number;
  driveUploadedAt: string;
}

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Tap Reconnect Drive to continue.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export class DriveQuotaExceededError extends Error {
  constructor(
    message = 'Your Google Drive storage is full. This recording is saved safely on this device only.'
  ) {
    super(message);
    this.name = 'DriveQuotaExceededError';
  }
}

export class DriveNotFoundError extends Error {
  constructor(message = 'This recording was not found in your Google Drive.') {
    super(message);
    this.name = 'DriveNotFoundError';
  }
}

export class DriveNetworkError extends Error {
  constructor(message = 'Unable to reach Google Drive. Check your internet connection.') {
    super(message);
    this.name = 'DriveNetworkError';
  }
}

let cachedFolderId: string | null = null;
let cachedFolderToken: string | null = null;

function requireToken(explicitToken?: string | null): string {
  const token = explicitToken ?? getDriveAccessToken();
  if (!token) {
    throw new DriveAuthError();
  }
  return token;
}

async function parseDriveError(res: Response, fallback: string): Promise<Error> {
  if (res.status === 401) {
    clearDriveAccessToken();
    return new DriveAuthError();
  }
  let reason = '';
  let message = '';
  try {
    const body = (await res.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string; message?: string }> };
    };
    message = body?.error?.message || '';
    reason = body?.error?.errors?.[0]?.reason || '';
  } catch {
    try {
      message = await res.text();
    } catch {
      message = '';
    }
  }

  const combined = `${reason} ${message}`.toLowerCase();
  if (
    res.status === 507 ||
    combined.includes('storagequotaexceeded') ||
    combined.includes('storage quota') ||
    combined.includes('quota exceeded')
  ) {
    return new DriveQuotaExceededError();
  }
  if (res.status === 404 || reason === 'notFound') {
    return new DriveNotFoundError();
  }
  if (res.status === 403 && (reason === 'insufficientPermissions' || reason === 'accessNotConfigured')) {
    clearDriveAccessToken();
    return new DriveAuthError(
      'Google Drive permission is missing. Tap Reconnect Drive and allow file access.'
    );
  }
  return new Error(message || fallback);
}

function safeDriveFilename(rawName: string, mimeType: AttachmentMimeType): string {
  const extMap: Record<AttachmentMimeType, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'audio/webm': 'webm',
    'audio/mp4': 'm4a',
    'audio/mpeg': 'mp3',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'video/webm': 'webm',
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
  };
  const ext = extMap[mimeType] || 'bin';
  const cleaned = String(rawName || 'recording')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .trim()
    .slice(0, 140);
  if (!cleaned) return `recording.${ext}`;
  if (cleaned.toLowerCase().endsWith(`.${ext}`)) return cleaned;
  return `${cleaned}.${ext}`;
}

export async function ensureMediaFolder(explicitToken?: string | null): Promise<string> {
  const token = requireToken(explicitToken);
  if (cachedFolderId && cachedFolderToken === token) {
    return cachedFolderId;
  }

  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='pratiksPenFolder' and value='1' }`
  );
  let searchRes: Response;
  try {
    searchRes = await fetch(
      `${DRIVE_API_BASE}/files?q=${q}&fields=files(id,name)&pageSize=5&spaces=drive`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
  } catch {
    throw new DriveNetworkError();
  }

  if (!searchRes.ok) {
    throw await parseDriveError(searchRes, 'Unable to access your Google Drive folder.');
  }

  const searchJson = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchJson.files && searchJson.files.length > 0 && searchJson.files[0].id) {
    cachedFolderId = searchJson.files[0].id;
    cachedFolderToken = token;
    return cachedFolderId;
  }

  let createRes: Response;
  try {
    createRes = await fetch(`${DRIVE_API_BASE}/files?fields=id`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: APP_MEDIA_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: {
          pratiksPenFolder: '1',
        },
      }),
    });
  } catch {
    throw new DriveNetworkError();
  }

  if (!createRes.ok) {
    throw await parseDriveError(createRes, 'Unable to create PRATIK\'S PEN folder in Google Drive.');
  }
  const created = (await createRes.json()) as { id?: string };
  if (!created.id) {
    throw new Error('Google Drive did not return a folder ID.');
  }
  cachedFolderId = created.id;
  cachedFolderToken = token;
  return created.id;
}

export async function getDriveStorageQuota(
  explicitToken?: string | null
): Promise<DriveQuotaInfo> {
  const token = requireToken(explicitToken);
  let res: Response;
  try {
    res = await fetch(`${DRIVE_API_BASE}/about?fields=storageQuota`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new DriveNetworkError();
  }
  if (!res.ok) {
    throw await parseDriveError(res, 'Unable to read Google Drive storage quota.');
  }
  const json = (await res.json()) as {
    storageQuota?: {
      limit?: string;
      usage?: string;
      usageInDrive?: string;
      usageInDriveTrash?: string;
    };
  };
  const q = json.storageQuota || {};
  const usageBytes = Math.max(0, Number(q.usage) || 0);
  const limitBytes = Math.max(0, Number(q.limit) || 0);
  const usageInDriveBytes = Math.max(0, Number(q.usageInDrive) || 0);
  const usageInTrashBytes = Math.max(0, Number(q.usageInDriveTrash) || 0);
  const percentUsed = limitBytes > 0 ? Math.min(100, Math.round((usageBytes / limitBytes) * 100)) : 0;
  const isFull = limitBytes > 0 && usageBytes >= limitBytes;
  return {
    usageBytes,
    limitBytes,
    usageInDriveBytes,
    usageInTrashBytes,
    percentUsed,
    isFull,
  };
}

export async function uploadMediaToDrive(
  blob: Blob,
  meta: {
    attId: string;
    name: string;
    mimeType: AttachmentMimeType;
  },
  options?: {
    token?: string | null;
    onProgress?: (pct: number) => void;
  }
): Promise<DriveUploadResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new DriveNetworkError('You are offline. Recording is saved safely on this device.');
  }

  const token = requireToken(options?.token);
  const folderId = await ensureMediaFolder(token);
  const fileName = safeDriveFilename(meta.name, meta.mimeType);
  const metadata = {
    name: fileName,
    mimeType: meta.mimeType,
    parents: [folderId],
    appProperties: {
      pratiksPenApp: '1',
      pratiksPenAttId: meta.attId,
    },
  };

  options?.onProgress?.(5);

  if (blob.size <= MULTIPART_THRESHOLD_BYTES) {
    const boundary = `pratiks_pen_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const bodyParts: BlobPart[] = [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
        metadata
      )}\r\n`,
      `--${boundary}\r\nContent-Type: ${meta.mimeType}\r\n\r\n`,
      blob,
      `\r\n--${boundary}--`,
    ];
    const multipartBody = new Blob(bodyParts, { type: `multipart/related; boundary=${boundary}` });

    let res: Response;
    try {
      res = await fetch(
        `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,size,parents`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': `multipart/related; boundary=${boundary}`,
          },
          body: multipartBody,
        }
      );
    } catch {
      throw new DriveNetworkError();
    }

    if (!res.ok) {
      throw await parseDriveError(res, 'Failed to upload recording to Google Drive.');
    }
    const json = (await res.json()) as { id?: string; size?: string };
    if (!json.id) {
      throw new Error('Google Drive upload completed without returning a file ID.');
    }
    options?.onProgress?.(100);
    return {
      driveFileId: json.id,
      driveFolderId: folderId,
      driveSizeBytes: Math.max(1, Number(json.size) || blob.size),
      driveUploadedAt: new Date().toISOString(),
    };
  }

  // Resumable chunked upload for large (> 5 MB) audio/video recordings
  let initRes: Response;
  try {
    initRes = await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,size,parents`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': meta.mimeType,
          'X-Upload-Content-Length': String(blob.size),
        },
        body: JSON.stringify(metadata),
      }
    );
  } catch {
    throw new DriveNetworkError();
  }

  if (!initRes.ok) {
    throw await parseDriveError(initRes, 'Failed to start Google Drive upload.');
  }

  const sessionUrl = initRes.headers.get('Location');
  if (!sessionUrl) {
    throw new Error('Google Drive did not return a resumable upload URL.');
  }

  const total = blob.size;
  let offset = 0;
  while (offset < total) {
    const end = Math.min(total, offset + RESUMABLE_CHUNK_BYTES);
    const chunk = blob.slice(offset, end, meta.mimeType);

    let chunkRes: Response;
    try {
      chunkRes = await fetch(sessionUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': meta.mimeType,
          'Content-Range': `bytes ${offset}-${end - 1}/${total}`,
        },
        body: chunk,
      });
    } catch {
      throw new DriveNetworkError();
    }

    if (chunkRes.status === 308) {
      const rangeHeader = chunkRes.headers.get('Range');
      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=0-(\d+)/);
        offset = match ? Number(match[1]) + 1 : end;
      } else {
        offset = end;
      }
      options?.onProgress?.(Math.min(98, Math.round((offset / total) * 100)));
      continue;
    }

    if (!chunkRes.ok) {
      throw await parseDriveError(chunkRes, 'Failed while uploading recording chunk to Google Drive.');
    }

    const json = (await chunkRes.json()) as { id?: string; size?: string };
    if (!json.id) {
      throw new Error('Google Drive upload completed without returning a file ID.');
    }
    options?.onProgress?.(100);
    return {
      driveFileId: json.id,
      driveFolderId: folderId,
      driveSizeBytes: Math.max(1, Number(json.size) || total),
      driveUploadedAt: new Date().toISOString(),
    };
  }

  throw new Error('Google Drive upload ended unexpectedly before completing.');
}

export async function downloadMediaFromDrive(
  driveFileId: string,
  mimeType: AttachmentMimeType,
  explicitToken?: string | null
): Promise<Blob> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new DriveNetworkError('Offline — connect to the internet to load this Drive recording.');
  }
  const token = requireToken(explicitToken);

  let res: Response;
  try {
    res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(driveFileId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
  } catch {
    throw new DriveNetworkError();
  }

  if (!res.ok) {
    throw await parseDriveError(res, 'Unable to download recording from Google Drive.');
  }

  const rawBlob = await res.blob();
  if (rawBlob.size <= 0) {
    throw new Error('Downloaded recording from Google Drive is empty.');
  }
  return rawBlob.type === mimeType ? rawBlob : rawBlob.slice(0, rawBlob.size, mimeType);
}

/**
 * Deletes a file from Google Drive. Callers MUST obtain explicit user confirmation
 * via a confirmation modal before calling this function.
 */
export async function deleteMediaFromDrive(
  driveFileId: string,
  explicitToken?: string | null
): Promise<void> {
  const token = requireToken(explicitToken);
  let res: Response;
  try {
    res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(driveFileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new DriveNetworkError();
  }
  if (res.status === 404) {
    // Already removed from Drive
    return;
  }
  if (!res.ok) {
    throw await parseDriveError(res, 'Unable to delete file from Google Drive.');
  }
}

export function formatDriveStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
