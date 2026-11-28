import type { EncryptedBlob, VaultData } from '../types/vault';

const PBKDF2_ITERATIONS = 310000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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
