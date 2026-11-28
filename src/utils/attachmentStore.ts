import type { EncryptedBlob, VaultAttachment } from '../types/vault';
import { decryptJsonWithDek, encryptJsonWithDek } from './cryptoVault';

const IDB_NAME = 'pratiks_pen_attachments_v1';
const IDB_STORE = 'attachments';
const IDB_VERSION = 1;

interface StoredAttachmentRecord {
  id: string;
  encrypted: boolean;
  blob?: EncryptedBlob;
  plain?: VaultAttachment;
  updatedAt: string;
}

const memoryBlobCache = new Map<
  string,
  { fullUrl: string; thumbUrl: string; updatedAt: string }
>();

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

async function putRecord(record: StoredAttachmentRecord): Promise<void> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.put(record);
    req.onerror = () =>
      reject(req.error || new Error('Failed to write attachment to IndexedDB.'));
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

async function clearAllRecords(): Promise<void> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const req = store.clear();
    req.onerror = () =>
      reject(req.error || new Error('Failed to clear attachment database.'));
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
      throw new Error('Vault must be unlocked to store encrypted image attachments.');
    }
    const blob = await encryptJsonWithDek(dek, attachment);
    await putRecord({
      id: attachment.id,
      encrypted: true,
      blob,
      updatedAt: attachment.updatedAt,
    });
  } else {
    await putRecord({
      id: attachment.id,
      encrypted: false,
      plain: attachment,
      updatedAt: attachment.updatedAt,
    });
  }
}

export async function saveAllAttachmentsToStore(
  attachments: VaultAttachment[],
  dek: CryptoKey | null,
  encryptionEnabled: boolean
): Promise<void> {
  if (encryptionEnabled && !dek) {
    throw new Error('Vault must be unlocked to write encrypted attachments.');
  }
  await clearAllRecords();
  for (const att of attachments) {
    await saveAttachmentToStore(att, dek, encryptionEnabled);
  }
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
          results.push(decrypted);
        } catch {
          // Skip attachments that fail integrity verification
        }
      } else if (!rec.encrypted && rec.plain) {
        if (encryptionEnabled && dek) {
          // Auto-upgrade plaintext record into encrypted storage
          await saveAttachmentToStore(rec.plain, dek, true);
        }
        results.push(rec.plain);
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
  try {
    await deleteRecordById(id);
  } catch (err) {
    console.warn('Failed to remove attachment from IndexedDB:', err);
  }
}

function dataUrlToObjectUrl(dataUrl: string): string {
  try {
    const comma = dataUrl.indexOf(',');
    if (comma === -1) return dataUrl;
    const header = dataUrl.slice(0, comma);
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const b64 = dataUrl.slice(comma + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    return URL.createObjectURL(blob);
  } catch {
    return dataUrl;
  }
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
  const fullUrl = dataUrlToObjectUrl(attachment.dataUrl);
  const thumbUrl = dataUrlToObjectUrl(
    attachment.thumbnailDataUrl || attachment.dataUrl
  );
  const entry = { fullUrl, thumbUrl, updatedAt: attachment.updatedAt };
  memoryBlobCache.set(attachment.id, entry);
  return entry;
}

export function revokeAllCachedAttachmentUrls(): void {
  for (const entry of memoryBlobCache.values()) {
    if (entry.fullUrl.startsWith('blob:')) URL.revokeObjectURL(entry.fullUrl);
    if (entry.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(entry.thumbUrl);
  }
  memoryBlobCache.clear();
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
