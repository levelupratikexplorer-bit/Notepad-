import type { VaultAttachment } from '../types/vault';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_INPUT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB input limit before client optimization
const MAX_DIMENSION = 1600;
const THUMB_MAX_DIMENSION = 420;
const TARGET_DATA_URL_MAX_CHARS = 520000; // Fits safely inside IndexedDB & Firestore 1MB doc limit
const TARGET_THUMB_MAX_CHARS = 95000;

export interface ProcessedImageResult {
  attachment: VaultAttachment;
}

function normalizeMimeType(
  raw: string,
  fileName: string
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const lower = (raw || '').toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';

  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return null;
}

export function isSupportedImageFile(file: File): boolean {
  if (ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) return true;
  return normalizeMimeType(file.type, file.name) !== null;
}

function readFileAsDataUrl(
  file: File,
  onProgress?: (pct: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(45, Math.round((ev.loaded / ev.total) * 45)));
      }
    };
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onProgress?.(50);
        resolve(reader.result);
      } else {
        reject(new Error(`Unable to read "${file.name}".`));
      }
    };
    reader.onerror = () => {
      reject(new Error(`Failed to read image file "${file.name}".`));
    };
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image file appears corrupted or unsupported.'));
    img.src = src;
  });
}

function canvasHasAlpha(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const sampleW = Math.min(width, 200);
    const sampleH = Math.min(height, 200);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    for (let i = 3; i < data.length; i += 16) {
      if (data[i] < 252) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function renderScaledCanvas(
  img: HTMLImageElement,
  maxDim: number
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return { canvas, width, height };
}

function encodeCanvasWithinLimit(
  img: HTMLImageElement,
  preferredMime: 'image/jpeg' | 'image/png' | 'image/webp',
  maxDim: number,
  maxChars: number
): {
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
} {
  let dim = maxDim;
  for (let pass = 0; pass < 4; pass++) {
    const { canvas, width, height } = renderScaledCanvas(img, dim);
    const ctx = canvas.getContext('2d');
    const hasAlpha =
      preferredMime === 'image/png' && ctx ? canvasHasAlpha(ctx, width, height) : false;

    const candidates: Array<'image/webp' | 'image/jpeg' | 'image/png'> = hasAlpha
      ? ['image/webp', 'image/png']
      : preferredMime === 'image/png'
      ? ['image/webp', 'image/jpeg']
      : [preferredMime, 'image/webp', 'image/jpeg'];

    for (const mime of candidates) {
      if (mime === 'image/png') {
        const out = canvas.toDataURL('image/png');
        if (out.length <= maxChars) {
          return { dataUrl: out, mimeType: 'image/png', width, height };
        }
        continue;
      }

      for (const q of [0.86, 0.78, 0.68, 0.56]) {
        const out = canvas.toDataURL(mime, q);
        if (out.startsWith(`data:${mime}`) && out.length <= maxChars) {
          return { dataUrl: out, mimeType: mime, width, height };
        }
      }
    }

    dim = Math.round(dim * 0.75);
  }

  let fallbackDim = Math.min(maxDim, 960);
  for (let attempt = 0; attempt < 3; attempt++) {
    const fallback = renderScaledCanvas(img, fallbackDim);
    for (const q of [0.55, 0.42, 0.3]) {
      const finalUrl = fallback.canvas.toDataURL('image/jpeg', q);
      if (finalUrl.length <= maxChars || (attempt === 2 && q === 0.3)) {
        return {
          dataUrl: finalUrl,
          mimeType: 'image/jpeg',
          width: fallback.width,
          height: fallback.height,
        };
      }
    }
    fallbackDim = Math.max(120, Math.round(fallbackDim * 0.65));
  }

  const finalCanvas = renderScaledCanvas(img, Math.min(maxDim, 320));
  return {
    dataUrl: finalCanvas.canvas.toDataURL('image/jpeg', 0.45),
    mimeType: 'image/jpeg',
    width: finalCanvas.width,
    height: finalCanvas.height,
  };
}

function estimateBytesFromDataUrl(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return dataUrl.length;
  const b64 = dataUrl.slice(comma + 1);
  return Math.max(1, Math.round((b64.length * 3) / 4));
}

export async function processImageFile(
  file: File,
  noteId: string,
  onProgress?: (pct: number) => void
): Promise<VaultAttachment> {
  const normalizedMime = normalizeMimeType(file.type, file.name);
  if (!normalizedMime) {
    throw new Error(
      `"${file.name}" is not a supported image format. Use JPG, JPEG, PNG, or WEBP.`
    );
  }
  if (file.size <= 0) {
    throw new Error(`"${file.name}" is empty.`);
  }
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error(`"${file.name}" exceeds the 25 MB input size limit.`);
  }

  onProgress?.(5);
  const rawDataUrl = await readFileAsDataUrl(file, onProgress);
  onProgress?.(60);

  const img = await loadImageElement(rawDataUrl);
  onProgress?.(75);

  const mainEncoded = encodeCanvasWithinLimit(
    img,
    normalizedMime,
    MAX_DIMENSION,
    TARGET_DATA_URL_MAX_CHARS
  );
  onProgress?.(88);

  const thumbEncoded = encodeCanvasWithinLimit(
    img,
    mainEncoded.mimeType,
    THUMB_MAX_DIMENSION,
    TARGET_THUMB_MAX_CHARS
  );
  onProgress?.(96);

  const nowIso = new Date().toISOString();
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const cleanName = (file.name || `reference-${Date.now()}.png`).trim().slice(0, 240);

  const attachment: VaultAttachment = {
    id,
    name: cleanName || `image-${Date.now()}`,
    mimeType: mainEncoded.mimeType,
    width: mainEncoded.width,
    height: mainEncoded.height,
    sizeBytes: estimateBytesFromDataUrl(mainEncoded.dataUrl),
    dataUrl: mainEncoded.dataUrl,
    thumbnailDataUrl: thumbEncoded.dataUrl,
    noteIds: noteId ? [noteId] : [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  onProgress?.(100);
  return attachment;
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function copyAttachmentImageToClipboard(
  attachment: VaultAttachment
): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new Error('Image clipboard copy is not supported in this browser.');
  }

  const img = await loadImageElement(attachment.dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || attachment.width || 1;
  canvas.height = img.naturalHeight || attachment.height || 1;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable for clipboard export.');
  ctx.drawImage(img, 0, 0);

  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to prepare PNG image for clipboard.'));
    }, 'image/png');
  });

  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}
