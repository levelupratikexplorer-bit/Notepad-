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
import {
  downloadMediaFromDrive,
  DriveAuthError,
  DriveNetworkError,
  DriveNotFoundError,
} from './googleDriveMedia';

const IDB_NAME = 'pratiks_pen_attachments_v1';
const IDB_STORE = 'attachments';
const IDB_CHUNKS_STORE = 'media_chunks';
const IDB_VERSION = 2;

export const LOCAL_MEDIA_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks prevent Chromium IPC & RAM crashes

export type MediaLoadStatus =
  | 'ok'
  | 'missing'
  | 'evicted'
  | 'locked'
  | 'drive_auth_needed'
  | 'decrypt_error'
  | 'storage_error';

export interface MediaResolveResult {
  url: string;
  status: MediaLoadStatus;
  message?: string;
}

export interface LocalStorageHealth {
  supported: boolean;
  persisted: boolean;
  usageBytes: number;
  quotaBytes: number;
}

interface StoredAttachmentRecord {
  id: string;
  encrypted: boolean;
  blob?: EncryptedBlob;
  mediaIv?: Uint8Array;
  mediaCipher?: ArrayBuffer;
  mediaMimeType?: AttachmentMimeType;
  chunkCount?: number;
  plain?: VaultAttachment;
  updatedAt: string;
}

interface StoredMediaChunkRecord {
  key: string; // `${attId}:${chunkIndex}`
  attId: string;
  chunkIndex: number;
  encrypted: boolean;
  iv?: Uint8Array;
  cipher?: ArrayBuffer;
  blob?: Blob;
}

interface ChunkReadResult {
  blob: Blob | null;
  status: MediaLoadStatus;
  message?: string;
}

const memoryBlobCache = new Map<
  string,
  { fullUrl: string; thumbUrl: string; updatedAt: string }
>();

const syncedRecordMeta = new Map<
  string,
  { updatedAt: string; encrypted: boolean; chunkCount?: number }
>();

const inflightMediaLoadMap = new Map<string, Promise<ChunkReadResult>>();

let activeStoreDek: CryptoKey | null = null;
let sharedDbPromise: Promise<IDBDatabase> | null = null;

export function setActiveStoreDek(dek: CryptoKey | null): void {
  activeStoreDek = dek;
}

function resetSharedDb(): void {
  sharedDbPromise = null;
}

function openAttachmentDb(): Promise<IDBDatabase> {
  if (sharedDbPromise) {
    return sharedDbPromise;
  }

  sharedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resetSharedDb();
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }

    let settled = false;
    const blockedTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resetSharedDb();
        reject(
          new Error(
            'Browser storage is busy in another tab. Close other PRATIK\'S PEN tabs and refresh.'
          )
        );
      }
    }, 8000);

    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IDB_CHUNKS_STORE)) {
        const chunkStore = db.createObjectStore(IDB_CHUNKS_STORE, { keyPath: 'key' });
        chunkStore.createIndex('byAttId', 'attId', { unique: false });
      } else {
        const tx = request.transaction;
        const chunkStore = tx?.objectStore(IDB_CHUNKS_STORE);
        if (chunkStore && !chunkStore.indexNames.contains('byAttId')) {
          chunkStore.createIndex('byAttId', 'attId', { unique: false });
        }
      }
    };
    request.onblocked = () => {
      if (!settled) {
        settled = true;
        clearTimeout(blockedTimer);
        resetSharedDb();
        reject(
          new Error(
            'Storage upgrade is blocked by another open tab. Please close other PRATIK\'S PEN tabs and reopen.'
          )
        );
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resetSharedDb();
      };
      db.onclose = () => {
        resetSharedDb();
      };
      if (!settled) {
        settled = true;
        clearTimeout(blockedTimer);
        resolve(db);
      } else {
        try {
          db.close();
        } catch {
          // ignore
        }
      }
    };
    request.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(blockedTimer);
        resetSharedDb();
        reject(request.error || new Error('Failed to open attachment database.'));
      }
    };
  });

  return sharedDbPromise;
}

function mapIdbWriteError(err: DOMException | null): Error {
  if (err?.name === 'QuotaExceededError') {
    return new Error(
      'Device browser storage is full. Free up storage space or delete unused large recordings.'
    );
  }
  return err || new Error('Failed to write attachment to browser storage.');
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openAttachmentDb();
  try {
    return await fn(db);
  } catch (err) {
    // Retry once if the browser silently closed the pooled connection (common after Android backgrounding)
    if (err instanceof DOMException && err.name === 'InvalidStateError') {
      resetSharedDb();
      const freshDb = await openAttachmentDb();
      return await fn(freshDb);
    }
    throw err;
  }
}

async function readAllRecords(): Promise<StoredAttachmentRecord[]> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const records: StoredAttachmentRecord[] = [];
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        // Use cursor instead of getAll() so multi-record vaults never exceed Chromium's single-IPC limit
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            records.push(cursor.value as StoredAttachmentRecord);
            cursor.continue();
          }
        };
        req.onerror = () =>
          reject(req.error || new Error('Failed to read attachments from IndexedDB.'));
        tx.onerror = () =>
          reject(tx.error || new Error('Failed to read attachments transaction from IndexedDB.'));
        tx.oncomplete = () => resolve(records);
      })
  );
}

async function readAllRecordKeys(): Promise<string[]> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.getAllKeys();
        req.onsuccess = () => {
          resolve(((req.result as IDBValidKey[]) || []).map(String));
        };
        req.onerror = () =>
          reject(req.error || new Error('Failed to list attachment keys in IndexedDB.'));
      })
  );
}

async function getRecordById(id: string): Promise<StoredAttachmentRecord | null> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(id);
        req.onsuccess = () => resolve((req.result as StoredAttachmentRecord) || null);
        req.onerror = () =>
          reject(req.error || new Error('Failed to read attachment record from IndexedDB.'));
      })
  );
}

async function putRecord(record: StoredAttachmentRecord): Promise<void> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        const req = store.put(record);
        req.onerror = () => reject(mapIdbWriteError(req.error));
        tx.onerror = () => reject(mapIdbWriteError(tx.error));
        tx.onabort = () => reject(mapIdbWriteError(tx.error));
        tx.oncomplete = () => resolve();
      })
  );
}

async function putChunkRecord(chunk: StoredMediaChunkRecord): Promise<void> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_CHUNKS_STORE, 'readwrite');
        const store = tx.objectStore(IDB_CHUNKS_STORE);
        const req = store.put(chunk);
        req.onerror = () => reject(mapIdbWriteError(req.error));
        tx.onerror = () => reject(mapIdbWriteError(tx.error));
        tx.onabort = () => reject(mapIdbWriteError(tx.error));
        tx.oncomplete = () => resolve();
      })
  );
}

async function readChunkRecord(key: string): Promise<StoredMediaChunkRecord | null> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_CHUNKS_STORE, 'readonly');
        const store = tx.objectStore(IDB_CHUNKS_STORE);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as StoredMediaChunkRecord) || null);
        req.onerror = () =>
          reject(req.error || new Error('Failed to read media chunk from IndexedDB.'));
      })
  );
}

async function readAllChunkKeysForAttachment(attId: string): Promise<string[]> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const keys: { chunkIndex: number; key: string }[] = [];
        const tx = db.transaction(IDB_CHUNKS_STORE, 'readonly');
        const store = tx.objectStore(IDB_CHUNKS_STORE);
        if (store.indexNames.contains('byAttId')) {
          const index = store.index('byAttId');
          const req = index.openCursor(IDBKeyRange.only(attId));
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              const val = cursor.value as StoredMediaChunkRecord;
              keys.push({ chunkIndex: val.chunkIndex, key: val.key });
              cursor.continue();
            }
          };
          req.onerror = () =>
            reject(req.error || new Error('Failed to index media chunks in IndexedDB.'));
        } else {
          const req = store.openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              const val = cursor.value as StoredMediaChunkRecord;
              if (val.attId === attId) {
                keys.push({ chunkIndex: val.chunkIndex, key: val.key });
              }
              cursor.continue();
            }
          };
          req.onerror = () =>
            reject(req.error || new Error('Failed to scan media chunks in IndexedDB.'));
        }
        tx.oncomplete = () => {
          keys.sort((a, b) => a.chunkIndex - b.chunkIndex);
          resolve(keys.map((k) => k.key));
        };
      })
  );
}

async function deleteChunksForAttachment(
  attId: string,
  onlyIndexAtOrAbove?: number
): Promise<void> {
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_CHUNKS_STORE, 'readwrite');
        const store = tx.objectStore(IDB_CHUNKS_STORE);
        const handleCursor = (req: IDBRequest<IDBCursorWithValue | null>) => {
          req.onsuccess = () => {
            const cursor = req.result;
            if (cursor) {
              const val = cursor.value as StoredMediaChunkRecord;
              const matchAtt = val.attId === attId;
              const matchIndex =
                onlyIndexAtOrAbove === undefined || val.chunkIndex >= onlyIndexAtOrAbove;
              if (matchAtt && matchIndex) {
                cursor.delete();
              }
              cursor.continue();
            }
          };
          req.onerror = () =>
            reject(req.error || new Error('Failed to delete media chunks from IndexedDB.'));
        };

        if (store.indexNames.contains('byAttId')) {
          handleCursor(store.index('byAttId').openCursor(IDBKeyRange.only(attId)));
        } else {
          handleCursor(store.openCursor());
        }
        tx.onerror = () =>
          reject(tx.error || new Error('Failed to delete media chunks transaction.'));
        tx.oncomplete = () => resolve();
      })
  );
}

async function deleteRecordById(id: string): Promise<void> {
  await deleteChunksForAttachment(id).catch(() => {});
  return withDb(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        const req = store.delete(id);
        req.onerror = () =>
          reject(req.error || new Error('Failed to delete attachment from IndexedDB.'));
        tx.oncomplete = () => resolve();
      })
  );
}

export async function requestPersistentLocalStorage(): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persisted === 'function' &&
      typeof navigator.storage.persist === 'function'
    ) {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore storage persistence errors on unsupported browsers
  }
  return false;
}

export async function getLocalMediaStorageHealth(): Promise<LocalStorageHealth> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 };
    }
    const persisted =
      typeof navigator.storage.persisted === 'function'
        ? await navigator.storage.persisted()
        : false;
    const estimate =
      typeof navigator.storage.estimate === 'function'
        ? await navigator.storage.estimate()
        : { usage: 0, quota: 0 };
    return {
      supported: true,
      persisted,
      usageBytes: Number(estimate.usage) || 0,
      quotaBytes: Number(estimate.quota) || 0,
    };
  } catch {
    return { supported: false, persisted: false, usageBytes: 0, quotaBytes: 0 };
  }
}

async function writeMediaChunksFromBlob(
  attId: string,
  mediaBlob: Blob,
  mimeType: AttachmentMimeType,
  dek: CryptoKey | null,
  encryptionEnabled: boolean
): Promise<number> {
  if (encryptionEnabled && !dek) {
    throw new Error('Vault must be unlocked to encrypt media chunks.');
  }

  const totalBytes = mediaBlob.size;
  const chunkCount = Math.max(1, Math.ceil(totalBytes / LOCAL_MEDIA_CHUNK_BYTES));

  // Write/overwrite new chunks first so an aborted write or quota error never wipes previously working audio
  for (let idx = 0; idx < chunkCount; idx++) {
    const start = idx * LOCAL_MEDIA_CHUNK_BYTES;
    const end = Math.min(totalBytes, start + LOCAL_MEDIA_CHUNK_BYTES);
    const sliceBlob = mediaBlob.slice(start, end, mimeType);

    if (encryptionEnabled && dek) {
      const rawBuffer = await sliceBlob.arrayBuffer();
      const { iv, ciphertext } = await encryptBinaryWithDek(dek, rawBuffer);
      await putChunkRecord({
        key: `${attId}:${idx}`,
        attId,
        chunkIndex: idx,
        encrypted: true,
        iv,
        cipher: ciphertext,
      });
    } else {
      await putChunkRecord({
        key: `${attId}:${idx}`,
        attId,
        chunkIndex: idx,
        encrypted: false,
        blob: sliceBlob,
      });
    }
  }

  // Verify final chunk landed cleanly before committing metadata
  const lastChunk = await readChunkRecord(`${attId}:${chunkCount - 1}`);
  if (!lastChunk) {
    throw new Error('Browser storage did not finish saving this recording. Please try again.');
  }

  // Clean up only extra trailing chunks if the replacement file is shorter than the previous one
  await deleteChunksForAttachment(attId, chunkCount).catch(() => {});

  return chunkCount;
}

async function readMediaBlobFromChunksWithStatus(
  attId: string,
  mimeType: AttachmentMimeType,
  chunkCountHint?: number,
  dekOverride?: CryptoKey | null
): Promise<ChunkReadResult> {
  const dek = dekOverride !== undefined ? dekOverride : activeStoreDek;
  let keys: string[];
  try {
    if (chunkCountHint && chunkCountHint > 0) {
      keys = Array.from({ length: chunkCountHint }, (_, idx) => `${attId}:${idx}`);
    } else {
      keys = await readAllChunkKeysForAttachment(attId);
    }
  } catch (err) {
    return {
      blob: null,
      status: 'storage_error',
      message: err instanceof Error ? err.message : 'Unable to read local browser storage.',
    };
  }

  if (keys.length === 0) {
    return {
      blob: null,
      status: 'evicted',
      message: 'Local recording data was cleared on this device. Restore .zip backup or tap Re-upload.',
    };
  }

  const parts: BlobPart[] = [];
  for (const key of keys) {
    let chunk: StoredMediaChunkRecord | null;
    try {
      chunk = await readChunkRecord(key);
    } catch (err) {
      return {
        blob: null,
        status: 'storage_error',
        message: err instanceof Error ? err.message : 'Error reading recording chunk from storage.',
      };
    }
    if (!chunk) {
      return {
        blob: null,
        status: 'evicted',
        message: 'Part of this recording is missing on this device. Restore .zip backup or tap Re-upload.',
      };
    }
    if (chunk.encrypted) {
      if (!dek) {
        return {
          blob: null,
          status: 'locked',
          message: 'Vault key unavailable. Lock & unlock your vault to play this recording.',
        };
      }
      if (!chunk.iv || !chunk.cipher) {
        return {
          blob: null,
          status: 'decrypt_error',
          message: 'Encrypted recording data is incomplete. Restore .zip backup or tap Re-upload.',
        };
      }
      try {
        const ivBytes =
          chunk.iv instanceof Uint8Array ? chunk.iv : new Uint8Array(chunk.iv);
        const plainBuf = await decryptBinaryWithDek(dek, ivBytes, chunk.cipher);
        parts.push(new Blob([plainBuf]));
      } catch {
        return {
          blob: null,
          status: 'decrypt_error',
          message: 'Could not decrypt this recording on this device. Restore .zip backup or tap Re-upload.',
        };
      }
    } else if (chunk.blob instanceof Blob) {
      parts.push(chunk.blob);
    } else if (chunk.cipher) {
      parts.push(new Blob([chunk.cipher]));
    } else {
      return {
        blob: null,
        status: 'evicted',
        message: 'Recording bytes are unavailable locally. Restore .zip backup or tap Re-upload.',
      };
    }
  }

  return {
    blob: new Blob(parts, { type: mimeType }),
    status: 'ok',
  };
}

function stripTransientBlobFields(att: VaultAttachment): VaultAttachment {
  const { mediaBlob: _blob, ...rest } = att;
  return rest;
}

export async function saveAttachmentToStore(
  attachment: VaultAttachment,
  dek: CryptoKey | null,
  encryptionEnabled: boolean,
  options?: { previousDek?: CryptoKey | null }
): Promise<void> {
  void requestPersistentLocalStorage();
  if (encryptionEnabled && !dek) {
    throw new Error('Vault must be unlocked to store encrypted attachments.');
  }
  if (dek) {
    activeStoreDek = dek;
  }

  // Case 1: Caller supplied a fresh mediaBlob (upload/record/legacy migration) -> store in 2 MB chunks
  if (attachment.mediaBlob instanceof Blob) {
    const chunkCount = await writeMediaChunksFromBlob(
      attachment.id,
      attachment.mediaBlob,
      attachment.mimeType,
      dek,
      encryptionEnabled
    );
    const metaOnly: VaultAttachment = {
      ...stripTransientBlobFields(attachment),
      dataUrl: '',
      hasLocalMediaChunks: true,
      mediaChunkCount: chunkCount,
    };
    if (encryptionEnabled && dek) {
      const metaBlob = await encryptJsonWithDek(dek, metaOnly);
      await putRecord({
        id: attachment.id,
        encrypted: true,
        blob: metaBlob,
        chunkCount,
        mediaMimeType: attachment.mimeType,
        updatedAt: attachment.updatedAt,
      });
    } else {
      await putRecord({
        id: attachment.id,
        encrypted: false,
        plain: metaOnly,
        chunkCount,
        mediaMimeType: attachment.mimeType,
        updatedAt: attachment.updatedAt,
      });
    }

    // Cache ObjectURL immediately if not already cached for this updatedAt
    const cached = memoryBlobCache.get(attachment.id);
    if (!cached || cached.updatedAt !== attachment.updatedAt || !cached.fullUrl) {
      if (cached) {
        if (cached.fullUrl.startsWith('blob:')) URL.revokeObjectURL(cached.fullUrl);
        if (cached.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(cached.thumbUrl);
      }
      const fullUrl = URL.createObjectURL(attachment.mediaBlob);
      const thumbUrl = attachment.thumbnailDataUrl
        ? dataUrlToObjectUrl(attachment.thumbnailDataUrl)
        : fullUrl;
      memoryBlobCache.set(attachment.id, {
        fullUrl,
        thumbUrl,
        updatedAt: attachment.updatedAt,
      });
    }

    syncedRecordMeta.set(attachment.id, {
      updatedAt: attachment.updatedAt,
      encrypted: encryptionEnabled,
      chunkCount,
    });
    return;
  }

  // Case 2: Large attachment lives lazily in media_chunks (e.g., rename or encryption toggle)
  if (attachment.hasLocalMediaChunks) {
    const existingRec = await getRecordById(attachment.id).catch(() => null);
    let chunkCount =
      existingRec?.chunkCount || attachment.mediaChunkCount || 0;

    if (
      existingRec &&
      chunkCount > 0 &&
      existingRec.encrypted !== encryptionEnabled
    ) {
      const readDek = existingRec.encrypted
        ? options?.previousDek ?? activeStoreDek ?? dek
        : null;
      const assembled = await readMediaBlobFromChunksWithStatus(
        attachment.id,
        attachment.mimeType,
        chunkCount,
        readDek
      );
      if (assembled.blob) {
        chunkCount = await writeMediaChunksFromBlob(
          attachment.id,
          assembled.blob,
          attachment.mimeType,
          dek,
          encryptionEnabled
        );
      } else {
        throw new Error(
          assembled.message ||
            `Could not re-key local recording "${attachment.name}" because its chunks are unavailable on this device.`
        );
      }
    }

    const metaOnly: VaultAttachment = {
      ...stripTransientBlobFields(attachment),
      dataUrl: '',
      hasLocalMediaChunks: true,
      ...(chunkCount > 0 ? { mediaChunkCount: chunkCount } : {}),
    };

    if (encryptionEnabled && dek) {
      const metaBlob = await encryptJsonWithDek(dek, metaOnly);
      await putRecord({
        id: attachment.id,
        encrypted: true,
        blob: metaBlob,
        ...(chunkCount > 0 ? { chunkCount } : {}),
        mediaMimeType: attachment.mimeType,
        updatedAt: attachment.updatedAt,
      });
    } else {
      await putRecord({
        id: attachment.id,
        encrypted: false,
        plain: metaOnly,
        ...(chunkCount > 0 ? { chunkCount } : {}),
        mediaMimeType: attachment.mimeType,
        updatedAt: attachment.updatedAt,
      });
    }

    syncedRecordMeta.set(attachment.id, {
      updatedAt: attachment.updatedAt,
      encrypted: encryptionEnabled,
      ...(chunkCount > 0 ? { chunkCount } : {}),
    });
    return;
  }

  // Case 3: Inline / Cloud-syncable attachment (images, < 480 KB recordings)
  const cleanAtt = stripTransientBlobFields(attachment);
  if (encryptionEnabled && dek) {
    const blob = await encryptJsonWithDek(dek, cleanAtt);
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
      plain: cleanAtt,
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
  encryptionEnabled: boolean,
  options?: { pruneRemoved?: boolean; previousDek?: CryptoKey | null }
): Promise<void> {
  if (encryptionEnabled && !dek) {
    throw new Error('Vault must be unlocked to write encrypted attachments.');
  }

  const existingKeys = await readAllRecordKeys();
  const existingKeySet = new Set(existingKeys);

  if (options?.pruneRemoved) {
    const nextIdSet = new Set(attachments.map((a) => a.id));
    for (const existingId of existingKeys) {
      if (!nextIdSet.has(existingId)) {
        await deleteRecordById(existingId);
        syncedRecordMeta.delete(existingId);
      }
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
    try {
      await saveAttachmentToStore(att, dek, encryptionEnabled, {
        previousDek: options?.previousDek,
      });
    } catch (err) {
      // Never abort migrating/saving all other attachments if one missing local recording fails re-key
      console.warn(`Skipped saving attachment "${att.id}":`, err);
    }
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
  if (
    !att.mediaBlob &&
    !att.hasLocalMediaChunks &&
    att.dataUrl &&
    att.dataUrl.startsWith('data:') &&
    att.dataUrl.length > 700000
  ) {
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
  if (dek) {
    activeStoreDek = dek;
  }
  try {
    const records = await readAllRecords();
    const results: VaultAttachment[] = [];

    for (const rec of records) {
      if (rec.encrypted && rec.blob) {
        if (!dek) continue;
        try {
          const decrypted = await decryptJsonWithDek<VaultAttachment>(dek, rec.blob);

          // v2 chunked binary record: return tiny metadata immediately (audio/video chunks load on demand!)
          if (rec.chunkCount && rec.chunkCount > 0) {
            const metaAtt: VaultAttachment = {
              ...stripTransientBlobFields(decrypted),
              dataUrl: '',
              hasLocalMediaChunks: true,
              mediaChunkCount: rec.chunkCount,
            };
            syncedRecordMeta.set(metaAtt.id, {
              updatedAt: metaAtt.updatedAt,
              encrypted: true,
              chunkCount: rec.chunkCount,
            });
            results.push(metaAtt);
            continue;
          }

          // Legacy v1 monolithic binary cipher: decrypt one at a time via cursor and auto-migrate to 2 MB chunks!
          if (rec.mediaIv && rec.mediaCipher) {
            const plainBuffer = await decryptBinaryWithDek(
              dek,
              rec.mediaIv instanceof Uint8Array
                ? rec.mediaIv
                : new Uint8Array(rec.mediaIv),
              rec.mediaCipher
            );
            const legacyBlob = new Blob([plainBuffer], {
              type: rec.mediaMimeType || decrypted.mimeType,
            });
            try {
              const withBlob: VaultAttachment = {
                ...decrypted,
                dataUrl: '',
                mediaBlob: legacyBlob,
              };
              await saveAttachmentToStore(withBlob, dek, true);
              const migratedCount = syncedRecordMeta.get(decrypted.id)?.chunkCount;
              results.push({
                ...stripTransientBlobFields(decrypted),
                dataUrl: '',
                hasLocalMediaChunks: true,
                ...(migratedCount ? { mediaChunkCount: migratedCount } : {}),
              });
            } catch (migrateErr) {
              console.warn(`Chunk migration fallback for "${rec.id}":`, migrateErr);
              results.push({
                ...decrypted,
                dataUrl: '',
                mediaBlob: legacyBlob,
              });
            }
            continue;
          }

          const normalized = normalizeLoadedAttachment(decrypted);
          if (normalized.mediaBlob instanceof Blob) {
            try {
              await saveAttachmentToStore(normalized, dek, true);
              const migratedCount = syncedRecordMeta.get(normalized.id)?.chunkCount;
              results.push({
                ...stripTransientBlobFields(normalized),
                dataUrl: '',
                hasLocalMediaChunks: true,
                ...(migratedCount ? { mediaChunkCount: migratedCount } : {}),
              });
              continue;
            } catch {
              // Keep in-memory blob fallback
            }
          }

          syncedRecordMeta.set(normalized.id, {
            updatedAt: normalized.updatedAt,
            encrypted: true,
          });
          results.push(normalized);
        } catch (err) {
          console.warn(`Failed to decrypt attachment record "${rec.id}":`, err);
        }
      } else if (!rec.encrypted && rec.plain) {
        try {
          if (rec.chunkCount && rec.chunkCount > 0) {
            const metaAtt: VaultAttachment = {
              ...stripTransientBlobFields(rec.plain),
              dataUrl: '',
              hasLocalMediaChunks: true,
              mediaChunkCount: rec.chunkCount,
            };
            if (encryptionEnabled && dek) {
              try {
                await saveAttachmentToStore(metaAtt, dek, true, { previousDek: null });
              } catch (upgradeErr) {
                console.warn(`Unable to re-encrypt chunked attachment "${metaAtt.id}":`, upgradeErr);
              }
            } else {
              syncedRecordMeta.set(metaAtt.id, {
                updatedAt: metaAtt.updatedAt,
                encrypted: false,
                chunkCount: rec.chunkCount,
              });
            }
            results.push(metaAtt);
            continue;
          }

          const normalized = normalizeLoadedAttachment(rec.plain);
          if (normalized.mediaBlob instanceof Blob) {
            try {
              await saveAttachmentToStore(normalized, dek, encryptionEnabled);
              const migratedCount = syncedRecordMeta.get(normalized.id)?.chunkCount;
              results.push({
                ...stripTransientBlobFields(normalized),
                dataUrl: '',
                hasLocalMediaChunks: true,
                ...(migratedCount ? { mediaChunkCount: migratedCount } : {}),
              });
              continue;
            } catch (migrateErr) {
              console.warn(`Unable to chunk plaintext attachment "${normalized.id}":`, migrateErr);
            }
          }

          if (encryptionEnabled && dek) {
            try {
              // Auto-upgrade plaintext record into encrypted storage
              await saveAttachmentToStore(normalized, dek, true);
            } catch (upgradeErr) {
              console.warn(`Unable to re-encrypt attachment "${normalized.id}":`, upgradeErr);
            }
          } else {
            syncedRecordMeta.set(normalized.id, {
              updatedAt: normalized.updatedAt,
              encrypted: false,
            });
          }
          results.push(normalized);
        } catch (err) {
          console.warn(`Failed to load attachment record "${rec.id}":`, err);
        }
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
  for (const key of inflightMediaLoadMap.keys()) {
    if (key.startsWith(`${id}:`)) {
      inflightMediaLoadMap.delete(key);
    }
  }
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
      : attachment.dataUrl && attachment.dataUrl.startsWith('data:')
        ? dataUrlToObjectUrl(attachment.dataUrl)
        : '';
  const thumbUrl = attachment.thumbnailDataUrl
    ? dataUrlToObjectUrl(attachment.thumbnailDataUrl)
    : fullUrl;
  const entry = { fullUrl, thumbUrl, updatedAt: attachment.updatedAt };
  memoryBlobCache.set(attachment.id, entry);
  return entry;
}

async function getAttachmentBlobWithStatusAsync(
  attachment: VaultAttachment,
  dekOverride?: CryptoKey | null
): Promise<ChunkReadResult> {
  if (attachment.mediaBlob instanceof Blob) {
    return { blob: attachment.mediaBlob, status: 'ok' };
  }
  if (attachment.dataUrl && attachment.dataUrl.startsWith('data:')) {
    const decoded = dataUrlToBlobSync(attachment.dataUrl);
    return decoded
      ? { blob: decoded, status: 'ok' }
      : {
          blob: null,
          status: 'storage_error',
          message: 'Saved recording data appears corrupted. Tap Re-upload to replace it.',
        };
  }

  const inflightKey = `${attachment.id}:${attachment.updatedAt}:${attachment.driveFileId || ''}`;
  const existingInflight = inflightMediaLoadMap.get(inflightKey);
  if (existingInflight) {
    return existingInflight;
  }

  const tryFetchFromDriveAndCache = async (
    driveFileId: string,
    mime: AttachmentMimeType,
    encryptionEnabledForCache: boolean,
    dekForCache: CryptoKey | null
  ): Promise<ChunkReadResult> => {
    try {
      const downloadedBlob = await downloadMediaFromDrive(driveFileId, mime);
      // Cache locally in IndexedDB chunks so subsequent plays work instantaneously offline
      if (!encryptionEnabledForCache || dekForCache) {
        try {
          const chunkCount = await writeMediaChunksFromBlob(
            attachment.id,
            downloadedBlob,
            mime,
            dekForCache,
            encryptionEnabledForCache
          );
          const metaOnly: VaultAttachment = {
            ...stripTransientBlobFields(attachment),
            dataUrl: '',
            hasLocalMediaChunks: true,
            mediaChunkCount: chunkCount,
            driveStatus: 'synced',
          };
          if (encryptionEnabledForCache && dekForCache) {
            const metaBlob = await encryptJsonWithDek(dekForCache, metaOnly);
            await putRecord({
              id: attachment.id,
              encrypted: true,
              blob: metaBlob,
              chunkCount,
              mediaMimeType: mime,
              updatedAt: attachment.updatedAt,
            });
          } else {
            await putRecord({
              id: attachment.id,
              encrypted: false,
              plain: metaOnly,
              chunkCount,
              mediaMimeType: mime,
              updatedAt: attachment.updatedAt,
            });
          }
          syncedRecordMeta.set(attachment.id, {
            updatedAt: attachment.updatedAt,
            encrypted: encryptionEnabledForCache,
            chunkCount,
          });
        } catch (cacheErr) {
          console.warn('Could not cache downloaded Drive media locally:', cacheErr);
        }
      }
      return { blob: downloadedBlob, status: 'ok' };
    } catch (err) {
      if (err instanceof DriveAuthError) {
        return {
          blob: null,
          status: 'drive_auth_needed',
          message: 'Saved safely in Google Drive. Tap Reconnect Drive to play on this device.',
        };
      }
      if (err instanceof DriveNotFoundError) {
        return {
          blob: null,
          status: 'missing',
          message: 'This recording was removed from Google Drive. Tap Re-upload to restore it.',
        };
      }
      if (err instanceof DriveNetworkError) {
        return {
          blob: null,
          status: 'drive_auth_needed',
          message: err.message,
        };
      }
      return {
        blob: null,
        status: 'storage_error',
        message: err instanceof Error ? err.message : 'Unable to download recording from Google Drive.',
      };
    }
  };

  const loadPromise = (async (): Promise<ChunkReadResult> => {
    try {
      const rec = await getRecordById(attachment.id).catch(() => null);
      const countHint = attachment.mediaChunkCount || rec?.chunkCount;
      const mime = rec?.mediaMimeType || attachment.mimeType;
      const effectiveDek =
        rec && !rec.encrypted
          ? null
          : dekOverride !== undefined
            ? dekOverride
            : activeStoreDek;
      const encFlag = rec ? rec.encrypted : Boolean(effectiveDek);

      if (attachment.hasLocalMediaChunks || (countHint && countHint > 0)) {
        const localRes = await readMediaBlobFromChunksWithStatus(
          attachment.id,
          mime,
          countHint,
          effectiveDek
        );
        if (localRes.blob) {
          return localRes;
        }
        // If local chunks were cleared/evicted on this device, automatically recover from Google Drive!
        if (attachment.driveFileId) {
          return await tryFetchFromDriveAndCache(
            attachment.driveFileId,
            mime,
            Boolean(activeStoreDek),
            activeStoreDek
          );
        }
        return localRes;
      }

      // Edge-case fallback if legacy v1 record somehow exists directly
      if (rec?.encrypted && rec.mediaIv && rec.mediaCipher) {
        if (!effectiveDek) {
          return {
            blob: null,
            status: 'locked',
            message: 'Vault key unavailable. Lock & unlock your vault to play this recording.',
          };
        }
        const plainBuffer = await decryptBinaryWithDek(
          effectiveDek,
          rec.mediaIv instanceof Uint8Array
            ? rec.mediaIv
            : new Uint8Array(rec.mediaIv),
          rec.mediaCipher
        );
        return {
          blob: new Blob([plainBuffer], { type: mime }),
          status: 'ok',
        };
      }

      // Drive-backed recording on a new device / cleared browser -> fetch directly from Google Drive!
      if (attachment.driveFileId) {
        return await tryFetchFromDriveAndCache(
          attachment.driveFileId,
          mime,
          encFlag,
          effectiveDek
        );
      }

      return {
        blob: null,
        status: 'missing',
        message: 'Local-only recording not found on this device. Restore .zip backup or tap Re-upload.',
      };
    } catch (err) {
      console.warn(`Failed to assemble media chunks for "${attachment.id}":`, err);
      return {
        blob: null,
        status: 'storage_error',
        message: err instanceof Error ? err.message : 'Unable to load recording from browser storage.',
      };
    } finally {
      inflightMediaLoadMap.delete(inflightKey);
    }
  })();

  inflightMediaLoadMap.set(inflightKey, loadPromise);
  return loadPromise;
}

export async function getAttachmentBlobAsync(
  attachment: VaultAttachment,
  dekOverride?: CryptoKey | null
): Promise<Blob | null> {
  const res = await getAttachmentBlobWithStatusAsync(attachment, dekOverride);
  return res.blob;
}

export async function resolveAttachmentMediaResultAsync(
  attachment: VaultAttachment,
  dekOverride?: CryptoKey | null
): Promise<MediaResolveResult> {
  const cached = getCachedAttachmentUrls(attachment);
  if (cached.fullUrl) {
    return { url: cached.fullUrl, status: 'ok' };
  }

  const res = await getAttachmentBlobWithStatusAsync(attachment, dekOverride);
  if (!res.blob) {
    return {
      url: '',
      status: res.status,
      message: res.message,
    };
  }

  const latestCached = memoryBlobCache.get(attachment.id);
  if (latestCached && latestCached.updatedAt === attachment.updatedAt && latestCached.fullUrl) {
    return { url: latestCached.fullUrl, status: 'ok' };
  }
  const fullUrl = URL.createObjectURL(res.blob);
  const thumbUrl =
    latestCached?.thumbUrl ||
    (attachment.thumbnailDataUrl ? dataUrlToObjectUrl(attachment.thumbnailDataUrl) : fullUrl);
  memoryBlobCache.set(attachment.id, {
    fullUrl,
    thumbUrl,
    updatedAt: attachment.updatedAt,
  });
  return { url: fullUrl, status: 'ok' };
}

export async function resolveAttachmentMediaUrlAsync(
  attachment: VaultAttachment,
  dekOverride?: CryptoKey | null
): Promise<string> {
  const result = await resolveAttachmentMediaResultAsync(attachment, dekOverride);
  return result.url;
}

export async function getAttachmentDataUrlAsync(
  attachment: VaultAttachment
): Promise<string> {
  if (attachment.dataUrl && attachment.dataUrl.startsWith('data:')) return attachment.dataUrl;
  const blob = await getAttachmentBlobAsync(attachment);
  if (!(blob instanceof Blob)) return '';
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
    reader.readAsDataURL(blob);
  });
}

export function revokeAllCachedAttachmentUrls(): void {
  for (const entry of memoryBlobCache.values()) {
    if (entry.fullUrl.startsWith('blob:')) URL.revokeObjectURL(entry.fullUrl);
    if (entry.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(entry.thumbUrl);
  }
  memoryBlobCache.clear();
  syncedRecordMeta.clear();
  inflightMediaLoadMap.clear();
  activeStoreDek = null;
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
