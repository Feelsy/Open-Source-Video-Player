import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
import {
  firebaseAuth,
  firebaseDb,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';
import { getAuthHeaders } from './mediaAuthClient';

export interface PasskeyRecord {
  id: string;
  label: string;
  credentialIdB64Url: string;
  publicKeySpkiB64: string;
  signCount: number;
  createdAt: number;
}

export interface StaffMfaDoc {
  enabled: boolean;
  encryptedSecret: string;
  hashedRecoveryCodes: string[];
  enrolledAt: number;
}

export interface UserSecuritySummary {
  mfa: StaffMfaDoc | null;
  passkeys: PasskeyRecord[];
  sessionInvalidatedAtMs: number;
}

function bufToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bufToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64UrlToUint8(b64url: string): Uint8Array {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
  const binary = atob(b64 + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

export async function loadUserSecuritySummary(uid: string): Promise<UserSecuritySummary> {
  const mfaRef = doc(firebaseDb, 'users', uid, 'security', 'mfa');
  const pkRef = doc(firebaseDb, 'users', uid, 'security', 'passkeys');
  const sessRef = doc(firebaseDb, 'users', uid, 'security', 'session');

  try {
    const [mfaSnap, pkSnap, sessSnap] = await Promise.all([
      getDoc(mfaRef),
      getDoc(pkRef),
      getDoc(sessRef),
    ]);

    let mfa: StaffMfaDoc | null = null;
    if (mfaSnap.exists()) {
      const d = mfaSnap.data();
      mfa = {
        enabled: Boolean(d.enabled),
        encryptedSecret: typeof d.encryptedSecret === 'string' ? d.encryptedSecret : '',
        hashedRecoveryCodes: Array.isArray(d.hashedRecoveryCodes)
          ? d.hashedRecoveryCodes.filter((x: unknown): x is string => typeof x === 'string')
          : [],
        enrolledAt: typeof d.enrolledAt === 'number' ? d.enrolledAt : 0,
      };
    }

    let passkeys: PasskeyRecord[] = [];
    if (pkSnap.exists()) {
      const d = pkSnap.data();
      if (Array.isArray(d.items)) {
        passkeys = d.items
          .filter((item): item is PasskeyRecord => {
            if (!item || typeof item !== 'object') return false;
            const rec = item as Partial<PasskeyRecord>;
            return Boolean(rec.id && rec.credentialIdB64Url && rec.publicKeySpkiB64);
          })
          .slice(0, 10);
      }
    }

    const sessionInvalidatedAtMs = sessSnap.exists()
      ? Number(sessSnap.data().invalidatedAtMs || 0)
      : 0;

    return { mfa, passkeys, sessionInvalidatedAtMs };
  } catch {
    return { mfa: null, passkeys: [], sessionInvalidatedAtMs: 0 };
  }
}

export async function startTotpEnrollment(): Promise<{
  secretBase32: string;
  encryptedSecret: string;
  otpauthUri: string;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/security/totp/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
  });
  const data = (await res.json().catch(() => ({}))) as {
    secretBase32?: string;
    encryptedSecret?: string;
    otpauthUri?: string;
    error?: string;
  };
  if (!res.ok || !data.secretBase32 || !data.encryptedSecret || !data.otpauthUri) {
    throw new Error(data.error || 'Could not start authenticator app setup.');
  }
  return {
    secretBase32: data.secretBase32,
    encryptedSecret: data.encryptedSecret,
    otpauthUri: data.otpauthUri,
  };
}

export async function confirmTotpEnrollment(
  uid: string,
  encryptedSecret: string,
  code: string
): Promise<{ plainRecoveryCodes: string[]; mfa: StaffMfaDoc }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/security/totp/confirm-enroll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ encryptedSecret, code }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    encryptedSecret?: string;
    plainRecoveryCodes?: string[];
    hashedRecoveryCodes?: string[];
    error?: string;
  };
  if (!res.ok || !data.ok || !data.hashedRecoveryCodes || !data.plainRecoveryCodes) {
    throw new Error(data.error || 'Invalid 6-digit verification code.');
  }

  const enrolledAt = Date.now();
  const mfa: StaffMfaDoc = {
    enabled: true,
    encryptedSecret,
    hashedRecoveryCodes: data.hashedRecoveryCodes.slice(0, 12),
    enrolledAt,
  };
  const path = `users/${uid}/security/mfa`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'security', 'mfa'), {
      ownerId: uid,
      kind: 'mfa',
      enabled: true,
      encryptedSecret,
      hashedRecoveryCodes: mfa.hashedRecoveryCodes,
      enrolledAt,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return { plainRecoveryCodes: data.plainRecoveryCodes, mfa };
}

export async function disableTotpEnrollment(uid: string): Promise<void> {
  const path = `users/${uid}/security/mfa`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'security', 'mfa'), {
      ownerId: uid,
      kind: 'mfa',
      enabled: false,
      encryptedSecret: '',
      hashedRecoveryCodes: [],
      enrolledAt: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function verifyTotpOrRecoveryCode(
  uid: string,
  mfa: StaffMfaDoc,
  code: string
): Promise<{ verifiedAt: number; method: string; updatedMfa?: StaffMfaDoc }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/security/totp/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      encryptedSecret: mfa.encryptedSecret,
      hashedRecoveryCodes: mfa.hashedRecoveryCodes,
      code,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    usedRecoveryHash?: string;
    verifiedAt?: number;
    method?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Verification code was rejected.');
  }

  let updatedMfa: StaffMfaDoc | undefined;
  if (data.usedRecoveryHash) {
    const remaining = mfa.hashedRecoveryCodes.filter((h) => h !== data.usedRecoveryHash);
    updatedMfa = { ...mfa, hashedRecoveryCodes: remaining };
    try {
      await setDoc(doc(firebaseDb, 'users', uid, 'security', 'mfa'), {
        ownerId: uid,
        kind: 'mfa',
        enabled: mfa.enabled,
        encryptedSecret: mfa.encryptedSecret,
        hashedRecoveryCodes: remaining,
        enrolledAt: mfa.enrolledAt,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal recovery hash cleanup
    }
  }
  return {
    verifiedAt: data.verifiedAt || Date.now(),
    method: data.method || 'totp',
    updatedMfa,
  };
}

export async function registerBrowserPasskey(
  uid: string,
  email: string,
  displayName: string,
  label: string,
  existingPasskeys: PasskeyRecord[]
): Promise<PasskeyRecord[]> {
  if (!isWebAuthnSupported()) {
    throw new Error('This browser does not support passkeys (WebAuthn).');
  }
  if (existingPasskeys.length >= 10) {
    throw new Error('Remove an older passkey before adding another (10 max).');
  }

  const headers = await getAuthHeaders();
  const chalRes = await fetch('/api/security/webauthn/challenge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ kind: 'register' }),
  });
  const chalData = (await chalRes.json().catch(() => ({}))) as {
    challenge?: string;
    error?: string;
  };
  if (!chalRes.ok || !chalData.challenge) {
    throw new Error(chalData.error || 'Could not start passkey registration.');
  }

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: base64UrlToUint8(chalData.challenge) as BufferSource,
      rp: { name: 'Velox Video Player', id: window.location.hostname },
      user: {
        id: new TextEncoder().encode(uid).slice(0, 64),
        name: email || uid,
        displayName: displayName || email || 'Velox User',
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' },   // ES256
        { alg: -257, type: 'public-key' }, // RS256
      ],
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Passkey registration was cancelled.');
  }

  const attResp = credential.response as AuthenticatorAttestationResponse & {
    getPublicKey?: () => ArrayBuffer | null;
  };
  const spkiBuf = typeof attResp.getPublicKey === 'function' ? attResp.getPublicKey() : null;
  if (!spkiBuf) {
    throw new Error(
      'Your browser did not expose the passkey public key. Try Chrome, Edge, or Safari 16+, or use Authenticator App 2FA.'
    );
  }

  const newRecord: PasskeyRecord = {
    id: `pk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: (label || 'Device Passkey').trim().slice(0, 60),
    credentialIdB64Url: bufToBase64Url(credential.rawId),
    publicKeySpkiB64: bufToBase64(spkiBuf),
    signCount: 0,
    createdAt: Date.now(),
  };

  const nextList = [...existingPasskeys, newRecord].slice(0, 10);
  const path = `users/${uid}/security/passkeys`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'security', 'passkeys'), {
      ownerId: uid,
      kind: 'passkeys',
      items: nextList,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return nextList;
}

export async function removeBrowserPasskey(
  uid: string,
  passkeyId: string,
  existingPasskeys: PasskeyRecord[]
): Promise<PasskeyRecord[]> {
  const nextList = existingPasskeys.filter((p) => p.id !== passkeyId);
  const path = `users/${uid}/security/passkeys`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'security', 'passkeys'), {
      ownerId: uid,
      kind: 'passkeys',
      items: nextList,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return nextList;
}

export async function verifyWithBrowserPasskey(
  uid: string,
  passkeys: PasskeyRecord[]
): Promise<{ verifiedAt: number; updatedPasskeys: PasskeyRecord[] }> {
  if (!isWebAuthnSupported()) {
    throw new Error('This browser does not support passkeys.');
  }
  if (passkeys.length === 0) {
    throw new Error('No passkeys registered for this account yet.');
  }

  const headers = await getAuthHeaders();
  const chalRes = await fetch('/api/security/webauthn/challenge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ kind: 'verify' }),
  });
  const chalData = (await chalRes.json().catch(() => ({}))) as {
    challengeId?: string;
    challenge?: string;
    error?: string;
  };
  if (!chalRes.ok || !chalData.challengeId || !chalData.challenge) {
    throw new Error(chalData.error || 'Could not start passkey verification.');
  }

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8(chalData.challenge) as BufferSource,
      rpId: window.location.hostname,
      allowCredentials: passkeys.map((pk) => ({
        id: base64UrlToUint8(pk.credentialIdB64Url) as BufferSource,
        type: 'public-key',
      })),
      userVerification: 'required',
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Passkey verification was cancelled.');
  }

  const credId = bufToBase64Url(assertion.rawId);
  const matched = passkeys.find((p) => p.credentialIdB64Url === credId);
  if (!matched) {
    throw new Error('Unrecognized passkey for this account.');
  }

  const resp = assertion.response as AuthenticatorAssertionResponse;
  const verifyRes = await fetch('/api/security/webauthn/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      challengeId: chalData.challengeId,
      clientDataJSON: bufToBase64Url(resp.clientDataJSON),
      authenticatorData: bufToBase64Url(resp.authenticatorData),
      signature: bufToBase64Url(resp.signature),
      publicKeySpki: matched.publicKeySpkiB64,
    }),
  });
  const verifyData = (await verifyRes.json().catch(() => ({}))) as {
    ok?: boolean;
    signCount?: number;
    verifiedAt?: number;
    error?: string;
  };
  if (!verifyRes.ok || !verifyData.ok) {
    throw new Error(verifyData.error || 'Passkey verification failed.');
  }

  const nextSignCount =
    typeof verifyData.signCount === 'number' ? verifyData.signCount : matched.signCount;
  const updatedPasskeys = passkeys.map((p) =>
    p.id === matched.id ? { ...p, signCount: Math.max(p.signCount, nextSignCount) } : p
  );
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'security', 'passkeys'), {
      ownerId: uid,
      kind: 'passkeys',
      items: updatedPasskeys,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal signCount update
  }

  return {
    verifiedAt: verifyData.verifiedAt || Date.now(),
    updatedPasskeys,
  };
}

export async function broadcastSignOutEverywhere(uid: string): Promise<number> {
  const ts = Date.now();
  const path = `users/${uid}/security/session`;
  try {
    await setDoc(doc(firebaseDb, 'users', uid, 'security', 'session'), {
      ownerId: uid,
      kind: 'session',
      invalidatedAtMs: ts,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
  return ts;
}

export function subscribeSessionInvalidation(
  uid: string,
  sessionStartedAtMs: number,
  onInvalidated: () => void
): Unsubscribe {
  const sessRef = doc(firebaseDb, 'users', uid, 'security', 'session');
  return onSnapshot(
    sessRef,
    (snap) => {
      if (!snap.exists()) return;
      const invalidatedAtMs = Number(snap.data().invalidatedAtMs || 0);
      if (invalidatedAtMs > sessionStartedAtMs + 1500) {
        onInvalidated();
      }
    },
    () => {
      // Ignore transient listener error
    }
  );
}

export function getActiveSignInProviders(): string[] {
  const user = firebaseAuth.currentUser;
  if (!user) return [];
  return user.providerData.map((p) => {
    if (p.providerId === 'google.com') return 'Google';
    if (p.providerId === 'password') return 'Email & Password';
    return p.providerId;
  });
}
