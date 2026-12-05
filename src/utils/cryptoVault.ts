import type { EncryptedBlob, VaultData } from '../types/vault';

const PBKDF2_ITERATIONS = 310000;

function toBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

function fromBase64(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const chunkChars = 65536;
  if (clean.length <= chunkChars) {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  for (let offset = 0; offset < clean.length; offset += chunkChars) {
    const binary = atob(clean.slice(offset, offset + chunkChars));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    chunks.push(bytes);
    totalLen += bytes.length;
  }
  const merged = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  return merged;
}

export function generateRandomSalt(): string {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return toBase64(salt);
}

/**
 * Generates a 256-bit extractable Data Encryption Key (DEK) for AES-GCM vault storage.
 */
export async function generateVaultDek(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

/**
 * Derives an AES-256-GCM Key Encryption Key (KEK) from a user passphrase/PIN using PBKDF2-SHA256.
 */
async function deriveKek(passphrase: string, saltB64: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: fromBase64(saltB64) as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Wraps the raw DEK using a passphrase-derived KEK.
 */
export async function wrapDekWithPassphrase(
  dek: CryptoKey,
  passphrase: string,
  saltB64: string
): Promise<EncryptedBlob> {
  const kek = await deriveKek(passphrase, saltB64);
  const rawDek = await crypto.subtle.exportKey('raw', dek);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    kek,
    rawDek
  );

  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(cipherBuffer)),
  };
}

/**
 * Unwraps the DEK using a passphrase/PIN; throws if passphrase is incorrect (GCM auth tag fails).
 */
export async function unwrapDekWithPassphrase(
  wrapped: EncryptedBlob,
  passphrase: string,
  saltB64: string
): Promise<CryptoKey> {
  const kek = await deriveKek(passphrase, saltB64);
  const iv = fromBase64(wrapped.iv);
  const ciphertext = fromBase64(wrapped.ciphertext);

  const rawDek = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    kek,
    ciphertext as BufferSource
  );

  return crypto.subtle.importKey(
    'raw',
    rawDek,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

export async function encryptJsonWithDek<T>(
  dek: CryptoKey,
  payload: T
): Promise<EncryptedBlob> {
  const encoder = new TextEncoder();
  const plaintext = encoder.encode(JSON.stringify(payload));
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    dek,
    plaintext
  );

  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptJsonWithDek<T>(
  dek: CryptoKey,
  blob: EncryptedBlob
): Promise<T> {
  const iv = fromBase64(blob.iv);
  const ciphertext = fromBase64(blob.ciphertext);

  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    dek,
    ciphertext as BufferSource
  );

  const decoder = new TextDecoder();
  return JSON.parse(decoder.decode(plainBuffer)) as T;
}

export async function encryptVaultPayload(
  dek: CryptoKey,
  data: VaultData
): Promise<EncryptedBlob> {
  return encryptJsonWithDek(dek, data);
}

export async function decryptVaultPayload(
  dek: CryptoKey,
  blob: EncryptedBlob
): Promise<VaultData> {
  return decryptJsonWithDek<VaultData>(dek, blob);
}

export async function encryptJsonWithStandalonePassphrase<T>(
  passphrase: string,
  data: T
): Promise<{ salt: string; blob: EncryptedBlob }> {
  const salt = generateRandomSalt();
  const kek = await deriveKek(passphrase, salt);
  const encoder = new TextEncoder();
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    kek,
    encoder.encode(JSON.stringify(data))
  );
  return {
    salt,
    blob: {
      iv: toBase64(iv),
      ciphertext: toBase64(new Uint8Array(cipherBuffer)),
    },
  };
}

export async function decryptJsonWithStandalonePassphrase<T>(
  passphrase: string,
  salt: string,
  blob: EncryptedBlob
): Promise<T> {
  const kek = await deriveKek(passphrase, salt);
  const iv = fromBase64(blob.iv);
  const ciphertext = fromBase64(blob.ciphertext);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    kek,
    ciphertext as BufferSource
  );
  const decoder = new TextDecoder();
  return JSON.parse(decoder.decode(plainBuffer)) as T;
}

export async function encryptWithStandalonePassphrase(
  passphrase: string,
  data: VaultData
): Promise<{ salt: string; blob: EncryptedBlob }> {
  return encryptJsonWithStandalonePassphrase(passphrase, data);
}

export async function decryptWithStandalonePassphrase(
  passphrase: string,
  salt: string,
  blob: EncryptedBlob
): Promise<VaultData> {
  return decryptJsonWithStandalonePassphrase<VaultData>(passphrase, salt, blob);
}

export async function encryptBinaryWithDek(
  dek: CryptoKey,
  buffer: ArrayBuffer
): Promise<{ iv: Uint8Array; ciphertext: ArrayBuffer }> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    dek,
    buffer
  );
  return { iv, ciphertext };
}

export async function decryptBinaryWithDek(
  dek: CryptoKey,
  iv: Uint8Array,
  ciphertext: ArrayBuffer
): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    dek,
    ciphertext
  );
}

export async function deriveStandaloneKey(
  passphrase: string,
  saltB64: string
): Promise<CryptoKey> {
  return deriveKek(passphrase, saltB64);
}

export async function encryptBinaryWithKey(
  key: CryptoKey,
  buffer: ArrayBuffer
): Promise<Uint8Array> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    buffer
  );
  const packed = new Uint8Array(12 + cipherBuf.byteLength);
  packed.set(iv, 0);
  packed.set(new Uint8Array(cipherBuf), 12);
  return packed;
}

export async function decryptBinaryWithKey(
  key: CryptoKey,
  packed: Uint8Array
): Promise<ArrayBuffer> {
  if (packed.byteLength <= 12) {
    throw new Error('Corrupted encrypted binary media payload.');
  }
  const iv = packed.subarray(0, 12);
  const ciphertext = packed.subarray(12);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
}
