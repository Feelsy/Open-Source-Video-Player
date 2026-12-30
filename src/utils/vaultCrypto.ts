export type VaultAutoLockOption = 5 | 15 | 30 | 60 | 'hidden';

export interface VaultEncryptionMeta {
  enabled: boolean;
  saltB64: string;
  verifierIvB64: string;
  verifierCipherB64: string;
  autoLock: VaultAutoLockOption;
  updatedAt: number;
}

export type VaultLockState = 'disabled' | 'locked' | 'unlocked';

export const VAULT_META_STORAGE_KEY = 'velox_offline_vault_crypto_v1';
const VERIFIER_PLAINTEXT = 'VELOX_VAULT_OK_V1';
const PBKDF2_ITERATIONS = 310_000;

let activeCryptoKey: CryptoKey | null = null;
let inactivityTimer: number | null = null;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function emitVaultState(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('velox:vault-lock-change', { detail: getVaultLockState() })
  );
}

export function loadVaultEncryptionMeta(): VaultEncryptionMeta | null {
  try {
    const raw = localStorage.getItem(VAULT_META_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VaultEncryptionMeta> | null;
    if (!parsed || typeof parsed !== 'object' || !parsed.enabled) return null;
    if (!parsed.saltB64 || !parsed.verifierIvB64 || !parsed.verifierCipherB64) return null;
    const autoLock: VaultAutoLockOption =
      parsed.autoLock === 5 ||
      parsed.autoLock === 15 ||
      parsed.autoLock === 30 ||
      parsed.autoLock === 60 ||
      parsed.autoLock === 'hidden'
        ? parsed.autoLock
        : 15;
    return {
      enabled: true,
      saltB64: parsed.saltB64,
      verifierIvB64: parsed.verifierIvB64,
      verifierCipherB64: parsed.verifierCipherB64,
      autoLock,
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveVaultEncryptionMeta(meta: VaultEncryptionMeta | null): void {
  try {
    if (!meta) {
      localStorage.removeItem(VAULT_META_STORAGE_KEY);
    } else {
      localStorage.setItem(VAULT_META_STORAGE_KEY, JSON.stringify(meta));
    }
  } catch {
    // Ignore storage error
  }
  emitVaultState();
}

export function getVaultLockState(): VaultLockState {
  const meta = loadVaultEncryptionMeta();
  if (!meta) return 'disabled';
  return activeCryptoKey ? 'unlocked' : 'locked';
}

export function getActiveVaultKey(): CryptoKey | null {
  return activeCryptoKey;
}

export function isWebCryptoAvailable(): boolean {
  return typeof crypto !== 'undefined' && Boolean(crypto.subtle);
}

async function deriveAesKeyFromPassphrase(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  if (!isWebCryptoAvailable()) {
    throw new Error('Browser encryption (Web Crypto) is unavailable in this environment.');
  }
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function createVaultEncryptionKey(
  passphrase: string,
  autoLock: VaultAutoLockOption
): Promise<{ meta: VaultEncryptionMeta; key: CryptoKey }> {
  if (passphrase.length < 8) {
    throw new Error('Use a vault passphrase with at least 8 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKeyFromPassphrase(passphrase, salt);
  const verifierIv = crypto.getRandomValues(new Uint8Array(12));
  const verifierCipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: verifierIv as BufferSource },
    key,
    new TextEncoder().encode(VERIFIER_PLAINTEXT)
  );
  const meta: VaultEncryptionMeta = {
    enabled: true,
    saltB64: bytesToBase64(salt),
    verifierIvB64: bytesToBase64(verifierIv),
    verifierCipherB64: bytesToBase64(new Uint8Array(verifierCipher)),
    autoLock,
    updatedAt: Date.now(),
  };
  activeCryptoKey = key;
  saveVaultEncryptionMeta(meta);
  touchVaultActivity();
  return { meta, key };
}

export async function unlockVaultWithPassphrase(passphrase: string): Promise<CryptoKey> {
  const meta = loadVaultEncryptionMeta();
  if (!meta) {
    throw new Error('Vault encryption is not enabled.');
  }
  const salt = base64ToBytes(meta.saltB64);
  const key = await deriveAesKeyFromPassphrase(passphrase, salt);
  try {
    const iv = base64ToBytes(meta.verifierIvB64);
    const cipher = base64ToBytes(meta.verifierCipherB64);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      cipher as BufferSource
    );
    const text = new TextDecoder().decode(decrypted);
    if (text !== VERIFIER_PLAINTEXT) {
      throw new Error('Incorrect passphrase.');
    }
  } catch {
    throw new Error('Incorrect vault passphrase. Please try again.');
  }
  activeCryptoKey = key;
  touchVaultActivity();
  emitVaultState();
  return key;
}

export function lockVaultNow(): void {
  activeCryptoKey = null;
  if (inactivityTimer !== null) {
    window.clearTimeout(inactivityTimer);
    inactivityTimer = null;
  }
  emitVaultState();
}

export function setVaultAutoLockOption(autoLock: VaultAutoLockOption): void {
  const meta = loadVaultEncryptionMeta();
  if (!meta) return;
  saveVaultEncryptionMeta({ ...meta, autoLock, updatedAt: Date.now() });
  touchVaultActivity();
}

export function touchVaultActivity(): void {
  if (typeof window === 'undefined') return;
  if (inactivityTimer !== null) {
    window.clearTimeout(inactivityTimer);
    inactivityTimer = null;
  }
  const meta = loadVaultEncryptionMeta();
  if (!meta || !activeCryptoKey || meta.autoLock === 'hidden') return;
  const ms = meta.autoLock * 60 * 1000;
  inactivityTimer = window.setTimeout(() => {
    lockVaultNow();
  }, ms);
}

export async function encryptBytesWithVaultKey(
  data: ArrayBuffer,
  key: CryptoKey
): Promise<{ ivB64: string; ciphertext: ArrayBuffer }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    data
  );
  return { ivB64: bytesToBase64(iv), ciphertext };
}

export async function decryptBytesWithVaultKey(
  ciphertext: ArrayBuffer,
  ivB64: string,
  key: CryptoKey
): Promise<ArrayBuffer> {
  const iv = base64ToBytes(ivB64);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext
  );
}

export async function encryptJsonWithVaultKey<T>(
  value: T,
  key: CryptoKey
): Promise<{ ivB64: string; cipherB64: string }> {
  const raw = new TextEncoder().encode(JSON.stringify(value));
  const enc = await encryptBytesWithVaultKey(raw.buffer, key);
  return { ivB64: enc.ivB64, cipherB64: bytesToBase64(new Uint8Array(enc.ciphertext)) };
}

export async function decryptJsonWithVaultKey<T>(
  cipherB64: string,
  ivB64: string,
  key: CryptoKey
): Promise<T> {
  const cipher = base64ToBytes(cipherB64);
  const plain = await decryptBytesWithVaultKey(
    cipher.buffer.slice(cipher.byteOffset, cipher.byteOffset + cipher.byteLength) as ArrayBuffer,
    ivB64,
    key
  );
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

if (typeof window !== 'undefined') {
  window.addEventListener('velox:session-reset', () => {
    lockVaultNow();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      const meta = loadVaultEncryptionMeta();
      if (meta?.autoLock === 'hidden' && activeCryptoKey) {
        lockVaultNow();
      }
    }
  });
}
