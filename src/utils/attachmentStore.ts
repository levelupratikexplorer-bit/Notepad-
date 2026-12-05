import type {
  AttachmentMimeType,
  EncryptedBlob,
  VaultAttachment,
} from '../types/vault';
import {
  decryptBinaryWithDek,
  decryptJsonWithDek,
  encryptBinaryWithDek,
  encryptJsonWithDek,
} from './cryptoVault';

const IDB_NAME = 'pratiks_pen_attachments_v1';
const IDB_STORE = 'attachments';
const IDB_VERSION = 1;

interface StoredAttachmentRecord {
  id: string;
  encrypted: boolean;
  blob?: EncryptedBlob;
  mediaIv?: Uint8Array;
  mediaCipher?: ArrayBuffer;
  mediaMimeType?: AttachmentMimeType;
  plain?: VaultAttachment;
  updatedAt: string;
}

const memoryBlobCache = new Map<
  string,
  { fullUrl: string; thumbUrl: string; updatedAt: string }
>();

const syncedRecordMeta = new Map<string, { updatedAt: string; encrypted: boolean }>();

function openAttachmentDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('Failed to open attachment database.'));
  });
}

async function readAllRecords(): Promise<StoredAttachmentRecord[]> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      resolve((req.result as StoredAttachmentRecord[]) || []);
    };
    req.onerror = () =>
      reject(req.error || new Error('Failed to read attachments from IndexedDB.'));
    tx.oncomplete = () => db.close();
  });
}

async function readAllRecordKeys(): Promise<string[]> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.getAllKeys();
    req.onsuccess = () => {
      resolve(((req.result as IDBValidKey[]) || []).map(String));
    };
    req.onerror = () =>
      reject(req.error || new Error('Failed to list attachment keys in IndexedDB.'));
    tx.oncomplete = () => db.close();
  });
}

function mapIdbWriteError(err: DOMException | null): Error {
  if (err?.name === 'QuotaExceededError') {
    return new Error(
      'Browser storage is full. Please free up disk space or remove large unused recordings.'
    );
  }
  return err || new Error('Failed to write attachment to IndexedDB.');
}

async function putRecord(record: StoredAttachmentRecord): Promise<void> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(record);
    req.onerror = () => reject(mapIdbWriteError(req.error));
    tx.onerror = () => reject(mapIdbWriteError(tx.error));
    tx.onabort = () => reject(mapIdbWriteError(tx.error));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
  });
}

async function deleteRecordById(id: string): Promise<void> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.delete(id);
    req.onerror = () =>
      reject(req.error || new Error('Failed to delete attachment from IndexedDB.'));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
  });
}

export async function saveAttachmentToStore(
  attachment: VaultAttachment,
  dek: CryptoKey | null,
  encryptionEnabled: boolean
): Promise<void> {
  if (encryptionEnabled) {
    if (!dek) {
      throw new Error('Vault must be unlocked to store encrypted attachments.');
    }
    if (attachment.mediaBlob instanceof Blob) {
      const { mediaBlob, ...metaOnly } = attachment;
      const metaBlob = await encryptJsonWithDek(dek, { ...metaOnly, dataUrl: '' });
      const rawBuffer = await mediaBlob.arrayBuffer();
      const { iv, ciphertext } = await encryptBinaryWithDek(dek, rawBuffer);
      await putRecord({
        id: attachment.id,
        encrypted: true,
        blob: metaBlob,
        mediaIv: iv,
        mediaCipher: ciphertext,
        mediaMimeType: attachment.mimeType,
        updatedAt: attachment.updatedAt,
      });
    } else {
      const blob = await encryptJsonWithDek(dek, attachment);
      await putRecord({
        id: attachment.id,
        encrypted: true,
        blob,
        updatedAt: attachment.updatedAt,
      });
    }
  } else {
    await putRecord({
      id: attachment.id,
      encrypted: false,
      plain: attachment,
      updatedAt: attachment.updatedAt,
    });
  }

  syncedRecordMeta.set(attachment.id, {
    updatedAt: attachment.updatedAt,
    encrypted: encryptionEnabled,
  });
}

export async function saveAllAttachmentsToStore(
  attachments: VaultAttachment[],
  dek: CryptoKey | null,
  encryptionEnabled: boolean
): Promise<void> {
  if (encryptionEnabled && !dek) {
    throw new Error('Vault must be unlocked to write encrypted attachments.');
  }

  const existingKeys = await readAllRecordKeys();
  const existingKeySet = new Set(existingKeys);
  const nextIdSet = new Set(attachments.map((a) => a.id));

  for (const existingId of existingKeys) {
    if (!nextIdSet.has(existingId)) {
      await deleteRecordById(existingId);
      syncedRecordMeta.delete(existingId);
    }
  }

  for (const att of attachments) {
    const cachedMeta = syncedRecordMeta.get(att.id);
    if (
      existingKeySet.has(att.id) &&
      cachedMeta &&
      cachedMeta.updatedAt === att.updatedAt &&
      cachedMeta.encrypted === encryptionEnabled
    ) {
      continue;
    }
    await saveAttachmentToStore(att, dek, encryptionEnabled);
  }
}

export function dataUrlToBlobSync(dataUrl: string): Blob | null {
  try {
    const comma = dataUrl.indexOf(',');
    if (comma === -1) return null;
    const header = dataUrl.slice(0, comma);
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const b64 = dataUrl.slice(comma + 1).replace(/\s+/g, '');
    const chunkChars = 65536; // Must be a multiple of 4
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (let offset = 0; offset < b64.length; offset += chunkChars) {
      const bin = atob(b64.slice(offset, offset + chunkChars));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      parts.push(bytes);
    }
    return new Blob(parts, { type: mime });
  } catch {
    return null;
  }
}

function normalizeLoadedAttachment(att: VaultAttachment): VaultAttachment {
  if (!att.mediaBlob && att.dataUrl && att.dataUrl.length > 700000) {
    const converted = dataUrlToBlobSync(att.dataUrl);
    if (converted) {
      return {
        ...att,
        dataUrl: '',
        mediaBlob: converted,
      };
    }
  }
  return att;
}

export async function loadAttachmentsFromStore(
  dek: CryptoKey | null,
  encryptionEnabled: boolean
): Promise<VaultAttachment[]> {
  try {
    const records = await readAllRecords();
    const results: VaultAttachment[] = [];

    for (const rec of records) {
      if (rec.encrypted && rec.blob) {
        if (!dek) continue;
        try {
          const decrypted = await decryptJsonWithDek<VaultAttachment>(dek, rec.blob);
          if (rec.mediaIv && rec.mediaCipher) {
            const plainBuffer = await decryptBinaryWithDek(
              dek,
              rec.mediaIv instanceof Uint8Array
                ? rec.mediaIv
                : new Uint8Array(rec.mediaIv),
              rec.mediaCipher
            );
            decrypted.mediaBlob = new Blob([plainBuffer], {
              type: rec.mediaMimeType || decrypted.mimeType,
            });
          }
          const normalized = normalizeLoadedAttachment(decrypted);
          syncedRecordMeta.set(normalized.id, {
            updatedAt: normalized.updatedAt,
            encrypted: true,
          });
          results.push(normalized);
        } catch {
          // Skip attachments that fail integrity verification
        }
      } else if (!rec.encrypted && rec.plain) {
        const normalized = normalizeLoadedAttachment(rec.plain);
        if (encryptionEnabled && dek) {
          // Auto-upgrade plaintext record into encrypted storage
          await saveAttachmentToStore(normalized, dek, true);
        } else {
          syncedRecordMeta.set(normalized.id, {
            updatedAt: normalized.updatedAt,
            encrypted: false,
          });
        }
        results.push(normalized);
      }
    }

    return results.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch (err) {
    console.warn('Unable to load IndexedDB attachments:', err);
    return [];
  }
}

export async function deleteAttachmentFromStore(id: string): Promise<void> {
  const cached = memoryBlobCache.get(id);
  if (cached) {
    if (cached.fullUrl.startsWith('blob:')) URL.revokeObjectURL(cached.fullUrl);
    if (cached.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(cached.thumbUrl);
    memoryBlobCache.delete(id);
  }
  syncedRecordMeta.delete(id);
  try {
    await deleteRecordById(id);
  } catch (err) {
    console.warn('Failed to remove attachment from IndexedDB:', err);
  }
}

function dataUrlToObjectUrl(dataUrl: string): string {
  if (!dataUrl) return '';
  const blob = dataUrlToBlobSync(dataUrl);
  return blob ? URL.createObjectURL(blob) : dataUrl;
}

export function getCachedAttachmentUrls(attachment: VaultAttachment): {
  fullUrl: string;
  thumbUrl: string;
} {
  const existing = memoryBlobCache.get(attachment.id);
  if (existing && existing.updatedAt === attachment.updatedAt) {
    return existing;
  }
  if (existing) {
    if (existing.fullUrl.startsWith('blob:')) URL.revokeObjectURL(existing.fullUrl);
    if (existing.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(existing.thumbUrl);
  }
  const fullUrl =
    attachment.mediaBlob instanceof Blob
      ? URL.createObjectURL(attachment.mediaBlob)
      : dataUrlToObjectUrl(attachment.dataUrl);
  const thumbUrl = attachment.thumbnailDataUrl
    ? dataUrlToObjectUrl(attachment.thumbnailDataUrl)
    : fullUrl;
  const entry = { fullUrl, thumbUrl, updatedAt: attachment.updatedAt };
  memoryBlobCache.set(attachment.id, entry);
  return entry;
}

export async function getAttachmentDataUrlAsync(
  attachment: VaultAttachment
): Promise<string> {
  if (attachment.dataUrl) return attachment.dataUrl;
  if (!(attachment.mediaBlob instanceof Blob)) return '';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(`Unable to read "${attachment.name}" for export.`));
      }
    };
    reader.onerror = () =>
      reject(new Error(`Failed to read "${attachment.name}" for export.`));
    reader.readAsDataURL(attachment.mediaBlob!);
  });
}

export function revokeAllCachedAttachmentUrls(): void {
  for (const entry of memoryBlobCache.values()) {
    if (entry.fullUrl.startsWith('blob:')) URL.revokeObjectURL(entry.fullUrl);
    if (entry.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(entry.thumbUrl);
  }
  memoryBlobCache.clear();
  syncedRecordMeta.clear();
}

export function extractAttachmentIdsFromHtml(html: string): string[] {
  if (!html) return [];
  const ids = new Set<string>();
  const attrRegex = /data-att-id=["']([a-zA-Z0-9_-]+)["']/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(html)) !== null) {
    if (match[1]) ids.add(match[1]);
  }
  return Array.from(ids);
}
