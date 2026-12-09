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
const IDB_CHUNKS_STORE = 'media_chunks';
const IDB_VERSION = 2;

export const LOCAL_MEDIA_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks prevent Chromium IPC & RAM crashes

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

const memoryBlobCache = new Map<
  string,
  { fullUrl: string; thumbUrl: string; updatedAt: string }
>();

const syncedRecordMeta = new Map<
  string,
  { updatedAt: string; encrypted: boolean; chunkCount?: number }
>();

const inflightMediaLoadMap = new Map<string, Promise<Blob | null>>();

let activeStoreDek: CryptoKey | null = null;

export function setActiveStoreDek(dek: CryptoKey | null): void {
  activeStoreDek = dek;
}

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
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error('Failed to open attachment database.'));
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

async function readAllRecords(): Promise<StoredAttachmentRecord[]> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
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
    tx.oncomplete = () => {
      db.close();
      resolve(records);
    };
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

async function getRecordById(id: string): Promise<StoredAttachmentRecord | null> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as StoredAttachmentRecord) || null);
    req.onerror = () =>
      reject(req.error || new Error('Failed to read attachment record from IndexedDB.'));
    tx.oncomplete = () => db.close();
  });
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

async function putChunkRecord(chunk: StoredMediaChunkRecord): Promise<void> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_CHUNKS_STORE, 'readwrite');
    const store = tx.objectStore(IDB_CHUNKS_STORE);
    const req = store.put(chunk);
    req.onerror = () => reject(mapIdbWriteError(req.error));
    tx.onerror = () => reject(mapIdbWriteError(tx.error));
    tx.onabort = () => reject(mapIdbWriteError(tx.error));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
  });
}

async function readChunkRecord(key: string): Promise<StoredMediaChunkRecord | null> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_CHUNKS_STORE, 'readonly');
    const store = tx.objectStore(IDB_CHUNKS_STORE);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result as StoredMediaChunkRecord) || null);
    req.onerror = () =>
      reject(req.error || new Error('Failed to read media chunk from IndexedDB.'));
    tx.oncomplete = () => db.close();
  });
}

async function readAllChunkKeysForAttachment(attId: string): Promise<string[]> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const keys: { chunkIndex: number; key: string }[] = [];
    const tx = db.transaction(IDB_CHUNKS_STORE, 'readonly');
    const store = tx.objectStore(IDB_CHUNKS_STORE);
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
    tx.oncomplete = () => {
      db.close();
      keys.sort((a, b) => a.chunkIndex - b.chunkIndex);
      resolve(keys.map((k) => k.key));
    };
  });
}

async function deleteChunksForAttachment(attId: string): Promise<void> {
  const db = await openAttachmentDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_CHUNKS_STORE, 'readwrite');
    const store = tx.objectStore(IDB_CHUNKS_STORE);
    if (store.indexNames.contains('byAttId')) {
      const index = store.index('byAttId');
      const req = index.openCursor(IDBKeyRange.only(attId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      req.onerror = () =>
        reject(req.error || new Error('Failed to delete media chunks from IndexedDB.'));
    } else {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as StoredMediaChunkRecord;
          if (val.attId === attId) {
            cursor.delete();
          }
          cursor.continue();
        }
      };
    }
    tx.onerror = () =>
      reject(tx.error || new Error('Failed to delete media chunks transaction.'));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
  });
}

async function deleteRecordById(id: string): Promise<void> {
  await deleteChunksForAttachment(id).catch(() => {});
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

async function requestPersistentStorage(): Promise<void> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persisted === 'function' &&
      typeof navigator.storage.persist === 'function'
    ) {
      const already = await navigator.storage.persisted();
      if (!already) {
        await navigator.storage.persist();
      }
    }
  } catch {
    // Ignore storage persistence errors on unsupported browsers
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
  await deleteChunksForAttachment(attId);

  const totalBytes = mediaBlob.size;
  const chunkCount = Math.max(1, Math.ceil(totalBytes / LOCAL_MEDIA_CHUNK_BYTES));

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

  return chunkCount;
}

async function readMediaBlobFromChunks(
  attId: string,
  mimeType: AttachmentMimeType,
  chunkCountHint?: number,
  dekOverride?: CryptoKey | null
): Promise<Blob | null> {
  const dek = dekOverride !== undefined ? dekOverride : activeStoreDek;
  let keys: string[];
  if (chunkCountHint && chunkCountHint > 0) {
    keys = Array.from({ length: chunkCountHint }, (_, idx) => `${attId}:${idx}`);
  } else {
    keys = await readAllChunkKeysForAttachment(attId);
  }
  if (keys.length === 0) return null;

  const parts: BlobPart[] = [];
  for (const key of keys) {
    const chunk = await readChunkRecord(key);
    if (!chunk) {
      return null;
    }
    if (chunk.encrypted) {
      if (!dek || !chunk.iv || !chunk.cipher) {
        return null;
      }
      const ivBytes =
        chunk.iv instanceof Uint8Array ? chunk.iv : new Uint8Array(chunk.iv);
      const plainBuf = await decryptBinaryWithDek(dek, ivBytes, chunk.cipher);
      parts.push(new Blob([plainBuf]));
    } else if (chunk.blob instanceof Blob) {
      parts.push(chunk.blob);
    } else if (chunk.cipher) {
      parts.push(new Blob([chunk.cipher]));
    } else {
      return null;
    }
  }

  return new Blob(parts, { type: mimeType });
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
  void requestPersistentStorage();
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
      const assembled = await readMediaBlobFromChunks(
        attachment.id,
        attachment.mimeType,
        chunkCount,
        readDek
      );
      if (assembled) {
        chunkCount = await writeMediaChunksFromBlob(
          attachment.id,
          assembled,
          attachment.mimeType,
          dek,
          encryptionEnabled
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
    await saveAttachmentToStore(att, dek, encryptionEnabled, {
      previousDek: options?.previousDek,
    });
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
  if (!att.mediaBlob && !att.hasLocalMediaChunks && att.dataUrl && att.dataUrl.length > 700000) {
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
  inflightMediaLoadMap.delete(id);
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
      : attachment.dataUrl
        ? dataUrlToObjectUrl(attachment.dataUrl)
        : '';
  const thumbUrl = attachment.thumbnailDataUrl
    ? dataUrlToObjectUrl(attachment.thumbnailDataUrl)
    : fullUrl;
  const entry = { fullUrl, thumbUrl, updatedAt: attachment.updatedAt };
  memoryBlobCache.set(attachment.id, entry);
  return entry;
}

export async function getAttachmentBlobAsync(
  attachment: VaultAttachment,
  dekOverride?: CryptoKey | null
): Promise<Blob | null> {
  if (attachment.mediaBlob instanceof Blob) {
    return attachment.mediaBlob;
  }
  if (attachment.dataUrl) {
    return dataUrlToBlobSync(attachment.dataUrl);
  }

  const inflightKey = `${attachment.id}:${attachment.updatedAt}`;
  const existingInflight = inflightMediaLoadMap.get(inflightKey);
  if (existingInflight) {
    return existingInflight;
  }

  const loadPromise = (async (): Promise<Blob | null> => {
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

      if (attachment.hasLocalMediaChunks || (countHint && countHint > 0)) {
        return await readMediaBlobFromChunks(
          attachment.id,
          mime,
          countHint,
          effectiveDek
        );
      }

      // Edge-case fallback if legacy v1 record somehow exists directly
      if (rec?.encrypted && rec.mediaIv && rec.mediaCipher && effectiveDek) {
        const plainBuffer = await decryptBinaryWithDek(
          effectiveDek,
          rec.mediaIv instanceof Uint8Array
            ? rec.mediaIv
            : new Uint8Array(rec.mediaIv),
          rec.mediaCipher
        );
        return new Blob([plainBuffer], { type: mime });
      }
      return null;
    } catch (err) {
      console.warn(`Failed to assemble media chunks for "${attachment.id}":`, err);
      return null;
    } finally {
      inflightMediaLoadMap.delete(inflightKey);
    }
  })();

  inflightMediaLoadMap.set(inflightKey, loadPromise);
  return loadPromise;
}

export async function resolveAttachmentMediaUrlAsync(
  attachment: VaultAttachment,
  dekOverride?: CryptoKey | null
): Promise<string> {
  const cached = getCachedAttachmentUrls(attachment);
  if (cached.fullUrl) return cached.fullUrl;

  const blob = await getAttachmentBlobAsync(attachment, dekOverride);
  if (!blob) return '';

  const latestCached = memoryBlobCache.get(attachment.id);
  if (latestCached && latestCached.updatedAt === attachment.updatedAt && latestCached.fullUrl) {
    return latestCached.fullUrl;
  }
  const fullUrl = URL.createObjectURL(blob);
  const thumbUrl =
    latestCached?.thumbUrl ||
    (attachment.thumbnailDataUrl ? dataUrlToObjectUrl(attachment.thumbnailDataUrl) : fullUrl);
  memoryBlobCache.set(attachment.id, {
    fullUrl,
    thumbUrl,
    updatedAt: attachment.updatedAt,
  });
  return fullUrl;
}

export async function getAttachmentDataUrlAsync(
  attachment: VaultAttachment
): Promise<string> {
  if (attachment.dataUrl) return attachment.dataUrl;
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
