import type { EncryptedBlob, VaultData, VaultSecurityMeta } from '../types/vault';
import {
  decryptVaultPayload,
  encryptVaultPayload,
  generateRandomSalt,
  generateVaultDek,
  unwrapDekWithPassphrase,
  wrapDekWithPassphrase,
} from './cryptoVault';

const STORAGE_PLAINTEXT_KEY = 'inkvault_vault_plain_v2';
const LEGACY_PLAINTEXT_KEY = 'inkvault_vault_plain_v1';
const STORAGE_ENCRYPTED_KEY = 'inkvault_vault_enc_v1';
const STORAGE_SECURITY_META_KEY = 'inkvault_security_meta_v1';

export function loadSecurityMeta(): VaultSecurityMeta | null {
  try {
    const raw = localStorage.getItem(STORAGE_SECURITY_META_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as VaultSecurityMeta;
  } catch {
    return null;
  }
}

export function saveSecurityMeta(meta: VaultSecurityMeta | null) {
  if (!meta) {
    localStorage.removeItem(STORAGE_SECURITY_META_KEY);
    return;
  }
  localStorage.setItem(STORAGE_SECURITY_META_KEY, JSON.stringify(meta));
}

export function loadPlainVault(): VaultData | null {
  try {
    // Clear legacy seeded preview key if present
    localStorage.removeItem(LEGACY_PLAINTEXT_KEY);
    const raw = localStorage.getItem(STORAGE_PLAINTEXT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as VaultData;
  } catch {
    return null;
  }
}

export function savePlainVault(data: VaultData) {
  localStorage.removeItem(LEGACY_PLAINTEXT_KEY);
  localStorage.setItem(STORAGE_PLAINTEXT_KEY, JSON.stringify(data));
}

export function loadEncryptedVaultBlob(): EncryptedBlob | null {
  try {
    const raw = localStorage.getItem(STORAGE_ENCRYPTED_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as EncryptedBlob;
  } catch {
    return null;
  }
}

export async function saveEncryptedVault(dek: CryptoKey, data: VaultData) {
  const blob = await encryptVaultPayload(dek, data);
  localStorage.setItem(STORAGE_ENCRYPTED_KEY, JSON.stringify(blob));
}

/**
 * Enables AES-256-GCM encryption on the vault using a Master Password and optional quick PIN.
 * Removes plaintext storage immediately once encrypted payload is persisted.
 */
export async function enableVaultEncryption(
  data: VaultData,
  masterPassword: string,
  pin?: string,
  autoLockMinutes = 15
): Promise<{ dek: CryptoKey; meta: VaultSecurityMeta }> {
  const dek = await generateVaultDek();
  const masterSalt = generateRandomSalt();
  const wrappedDekByMaster = await wrapDekWithPassphrase(dek, masterPassword, masterSalt);

  let pinSalt: string | undefined;
  let wrappedDekByPin: EncryptedBlob | undefined;
  const pinEnabled = Boolean(pin && pin.trim().length >= 4);

  if (pinEnabled && pin) {
    pinSalt = generateRandomSalt();
    wrappedDekByPin = await wrapDekWithPassphrase(dek, pin.trim(), pinSalt);
  }

  const meta: VaultSecurityMeta = {
    encryptionEnabled: true,
    masterSalt,
    wrappedDekByMaster,
    pinEnabled,
    pinSalt,
    wrappedDekByPin,
    autoLockMinutes,
    failedAttempts: 0,
    lockoutUntil: null,
  };

  await saveEncryptedVault(dek, data);
  saveSecurityMeta(meta);
  localStorage.removeItem(STORAGE_PLAINTEXT_KEY);
  localStorage.removeItem(LEGACY_PLAINTEXT_KEY);

  return { dek, meta };
}

export async function changeMasterPasswordWithDek(
  dek: CryptoKey,
  meta: VaultSecurityMeta,
  newMasterPassword: string
): Promise<VaultSecurityMeta> {
  const masterSalt = generateRandomSalt();
  const wrappedDekByMaster = await wrapDekWithPassphrase(dek, newMasterPassword, masterSalt);
  const updated: VaultSecurityMeta = {
    ...meta,
    masterSalt,
    wrappedDekByMaster,
  };
  saveSecurityMeta(updated);
  return updated;
}

export async function updatePinWithDek(
  dek: CryptoKey,
  meta: VaultSecurityMeta,
  newPin: string | null
): Promise<VaultSecurityMeta> {
  if (!newPin || newPin.trim().length < 4) {
    const updated: VaultSecurityMeta = {
      ...meta,
      pinEnabled: false,
      pinSalt: undefined,
      wrappedDekByPin: undefined,
    };
    saveSecurityMeta(updated);
    return updated;
  }
  const pinSalt = generateRandomSalt();
  const wrappedDekByPin = await wrapDekWithPassphrase(dek, newPin.trim(), pinSalt);
  const updated: VaultSecurityMeta = {
    ...meta,
    pinEnabled: true,
    pinSalt,
    wrappedDekByPin,
  };
  saveSecurityMeta(updated);
  return updated;
}

export async function disableVaultEncryption(data: VaultData) {
  savePlainVault(data);
  localStorage.removeItem(STORAGE_ENCRYPTED_KEY);
  localStorage.removeItem(STORAGE_SECURITY_META_KEY);
}

export async function unlockVaultWithCredential(
  credential: string,
  mode: 'master' | 'pin'
): Promise<{ dek: CryptoKey; data: VaultData; meta: VaultSecurityMeta }> {
  const meta = loadSecurityMeta();
  const blob = loadEncryptedVaultBlob();
  if (!meta || !blob) {
    throw new Error('Encrypted vault data not found.');
  }

  if (meta.lockoutUntil && Date.now() < meta.lockoutUntil) {
    const remainingSec = Math.ceil((meta.lockoutUntil - Date.now()) / 1000);
    throw new Error(`Security lockout active. Try again in ${remainingSec}s.`);
  }

  try {
    let dek: CryptoKey;
    if (mode === 'pin') {
      if (!meta.pinEnabled || !meta.pinSalt || !meta.wrappedDekByPin) {
        throw new Error('Quick PIN is not configured.');
      }
      dek = await unwrapDekWithPassphrase(meta.wrappedDekByPin, credential, meta.pinSalt);
    } else {
      dek = await unwrapDekWithPassphrase(meta.wrappedDekByMaster, credential, meta.masterSalt);
    }

    const data = await decryptVaultPayload(dek, blob);
    const resetMeta: VaultSecurityMeta = {
      ...meta,
      failedAttempts: 0,
      lockoutUntil: null,
    };
    saveSecurityMeta(resetMeta);
    return { dek, data, meta: resetMeta };
  } catch (err) {
    const nextAttempts = (meta.failedAttempts || 0) + 1;
    const shouldLockout = nextAttempts >= 5;
    const updatedMeta: VaultSecurityMeta = {
      ...meta,
      failedAttempts: shouldLockout ? 0 : nextAttempts,
      lockoutUntil: shouldLockout ? Date.now() + 30000 : null,
    };
    saveSecurityMeta(updatedMeta);
    if (shouldLockout) {
      throw new Error('Too many failed attempts. Vault locked for 30 seconds.');
    }
    throw err instanceof Error && err.message.includes('Security lockout')
      ? err
      : new Error(
          `Incorrect ${mode === 'pin' ? 'PIN' : 'Master Password'} (${nextAttempts}/5 attempts).`
        );
  }
}
