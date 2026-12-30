import crypto from 'node:crypto';

// Ephemeral in-memory fallback when MFA_SECRET_KEY is unset (never hardcoded)
const MFA_KEY_SOURCE =
  (process.env.MFA_SECRET_KEY || '').trim() ||
  crypto.randomBytes(32).toString('hex');

const MFA_ENC_KEY = crypto.createHash('sha256').update(MFA_KEY_SOURCE).digest();

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

interface IssuedChallenge {
  challenge: string;
  uid: string;
  kind: 'register' | 'verify';
  origin: string;
  expiresAt: number;
}

const pendingChallenges = new Map<string, IssuedChallenge>();

function pruneChallenges(): void {
  const now = Date.now();
  for (const [k, v] of pendingChallenges.entries()) {
    if (now > v.expiresAt) pendingChallenges.delete(k);
  }
  while (pendingChallenges.size > 2000) {
    const first = pendingChallenges.keys().next().value;
    if (first) pendingChallenges.delete(first);
    else break;
  }
}

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function encryptTotpSecret(uid: string, secretBase32: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MFA_ENC_KEY, iv);
  cipher.setAAD(Buffer.from(uid, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptTotpSecret(uid: string, envelope: string): string | null {
  try {
    const parts = envelope.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', MFA_ENC_KEY, iv);
    decipher.setAAD(Buffer.from(uid, 'utf8'));
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function hotp(secret: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const hmac = crypto.createHmac('sha1', secret).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function generateTotpSetup(uid: string, email: string): {
  secretBase32: string;
  encryptedSecret: string;
  otpauthUri: string;
} {
  const rawSecret = crypto.randomBytes(20);
  const secretBase32 = base32Encode(rawSecret);
  const encryptedSecret = encryptTotpSecret(uid, secretBase32);
  const issuer = 'Velox';
  const account = (email || uid).trim().slice(0, 120);
  const otpauthUri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(
    account
  )}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(
    issuer
  )}&algorithm=SHA1&digits=6&period=30`;
  return { secretBase32, encryptedSecret, otpauthUri };
}

export function verifyTotpCode(secretBase32: string, candidateCode: string): boolean {
  const code = String(candidateCode || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return false;
  const secret = base32Decode(secretBase32);
  if (secret.length < 10) return false;
  const step = Math.floor(Date.now() / 30_000);
  const codeBuf = Buffer.from(code, 'utf8');
  for (const offset of [-1, 0, 1]) {
    const expected = Buffer.from(hotp(secret, step + offset), 'utf8');
    if (expected.length === codeBuf.length && crypto.timingSafeEqual(expected, codeBuf)) {
      return true;
    }
  }
  return false;
}

export function generateRecoveryCodes(): { plainCodes: string[]; hashedCodes: string[] } {
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < 8; i++) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const plain = `${partA}-${partB}`;
    plainCodes.push(plain);
    hashedCodes.push(hashRecoveryCode(plain));
  }
  return { plainCodes, hashedCodes };
}

export function hashRecoveryCode(code: string): string {
  const normalized = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(`velox-recovery:${normalized}`).digest('hex');
}

export function issueWebAuthnChallenge(
  uid: string,
  kind: 'register' | 'verify',
  origin: string
): { challengeId: string; challenge: string; expiresAt: number } {
  pruneChallenges();
  const challengeId = crypto.randomBytes(16).toString('base64url');
  const challenge = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + CHALLENGE_TTL_MS;
  pendingChallenges.set(challengeId, { challenge, uid, kind, origin, expiresAt });
  return { challengeId, challenge, expiresAt };
}

export function consumeWebAuthnChallenge(
  challengeId: string,
  uid: string,
  kind: 'register' | 'verify'
): IssuedChallenge | null {
  pruneChallenges();
  const entry = pendingChallenges.get(challengeId);
  if (!entry) return null;
  pendingChallenges.delete(challengeId);
  if (entry.uid !== uid || entry.kind !== kind || Date.now() > entry.expiresAt) {
    return null;
  }
  return entry;
}

export function verifyWebAuthnAssertionSignature(params: {
  expectedChallenge: string;
  clientDataJSONB64: string;
  authenticatorDataB64: string;
  signatureB64: string;
  publicKeySpkiB64: string;
  expectedOrigin?: string;
}): { ok: true; signCount: number } | { ok: false; error: string } {
  try {
    const clientDataBuf = Buffer.from(params.clientDataJSONB64, 'base64url');
    const clientData = JSON.parse(clientDataBuf.toString('utf8')) as {
      type?: unknown;
      challenge?: unknown;
      origin?: unknown;
    };
    if (clientData.type !== 'webauthn.get') {
      return { ok: false, error: 'Invalid passkey assertion type.' };
    }
    if (clientData.challenge !== params.expectedChallenge) {
      return { ok: false, error: 'Passkey challenge mismatch or expired.' };
    }
    if (
      params.expectedOrigin &&
      typeof clientData.origin === 'string' &&
      clientData.origin !== params.expectedOrigin
    ) {
      return { ok: false, error: 'Passkey origin mismatch.' };
    }

    const authDataBuf = Buffer.from(params.authenticatorDataB64, 'base64url');
    if (authDataBuf.length < 37) {
      return { ok: false, error: 'Malformed passkey authenticator data.' };
    }
    // User Present (UP) flag bit 0 must be set
    const flags = authDataBuf[32];
    if ((flags & 0x01) === 0) {
      return { ok: false, error: 'Passkey user presence check failed.' };
    }
    const signCount = authDataBuf.readUInt32BE(33);

    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signedData = Buffer.concat([authDataBuf, clientDataHash]);
    const signatureBuf = Buffer.from(params.signatureB64, 'base64url');

    const spkiBuf = Buffer.from(params.publicKeySpkiB64, 'base64');
    const publicKey = crypto.createPublicKey({ key: spkiBuf, format: 'der', type: 'spki' });

    const valid = crypto.verify('sha256', signedData, publicKey, signatureBuf);
    if (!valid) {
      return { ok: false, error: 'Passkey signature verification failed.' };
    }
    return { ok: true, signCount };
  } catch {
    return { ok: false, error: 'Could not verify passkey assertion.' };
  }
}

export function issueFreshVerificationProof(uid: string, method: 'passkey' | 'totp' | 'recovery'): {
  proof: string;
  verifiedAt: number;
  method: string;
} {
  const verifiedAt = Date.now();
  const payload = Buffer.from(JSON.stringify({ uid, method, verifiedAt }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', MFA_ENC_KEY).update(payload).digest('base64url');
  return { proof: `${payload}.${sig}`, verifiedAt, method };
}
