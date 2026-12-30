import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreInstance() {
  if (typeof window !== 'undefined') {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 25 },
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      // Already initialized (e.g., module re-evaluation)
    }
  }
  return getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const firebaseDb = createFirestoreInstance();
export const firebaseAuth = getAuth(app);

export const BOOTSTRAPPED_OWNER_EMAIL = 'thekinggb12@gmail.com';

const accountProvider = new GoogleAuthProvider();
accountProvider.setCustomParameters({
  prompt: 'select_account',
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = firebaseAuth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isPermissionDeniedError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions');
}

export function isUnavailableError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('unavailable') ||
    msg.includes('client is offline') ||
    msg.includes('network-request-failed') ||
    msg.includes('could not reach cloud firestore')
  );
}

export function formatFriendlyFirestoreError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('Quota exceeded')) {
    return 'Daily cloud database quota reached. Quotas reset at midnight Pacific time.';
  }
  if (raw.includes('client is offline') || raw.includes('unavailable')) {
    return 'Unable to reach the cloud database. Check your connection and try again.';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return 'Your current role does not have permission for this action.';
  }
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string' && parsed.error.length > 0 && parsed.error.length < 180) {
      return parsed.error;
    }
  } catch {
    // Plain error string
  }
  return raw.length > 0 && raw.length < 180 ? raw : fallback;
}

let connectionCheckStarted = false;

export async function testFirestoreConnection(): Promise<void> {
  if (connectionCheckStarted) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'online',
        () => {
          void testFirestoreConnection();
        },
        { once: true }
      );
    }
    return;
  }
  connectionCheckStarted = true;
  try {
    await getDocFromServer(doc(firebaseDb, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testFirestoreConnection();

export async function signInWithVeloxGoogle(): Promise<User> {
  const result = await signInWithPopup(firebaseAuth, accountProvider);
  return result.user;
}

export async function signOutVeloxAccount(): Promise<void> {
  await signOut(firebaseAuth);
}

export async function reauthenticateWithVeloxGoogle(): Promise<User> {
  const current = firebaseAuth.currentUser;
  if (!current) {
    throw new Error('No active sign-in session found. Sign in with Google first.');
  }
  const reauthProvider = new GoogleAuthProvider();
  reauthProvider.setCustomParameters({
    prompt: 'select_account',
    ...(current.email ? { login_hint: current.email } : {}),
  });
  const result = await reauthenticateWithPopup(current, reauthProvider);
  if (result.user.uid !== current.uid) {
    throw new Error('Please verify using the same Google account that is currently signed in.');
  }
  return result.user;
}

export async function reauthenticateWithVeloxPassword(password: string): Promise<User> {
  const current = firebaseAuth.currentUser;
  if (!current || !current.email) {
    throw new Error('No active email/password session found.');
  }
  if (!password) {
    throw new Error('Enter your current password to continue.');
  }
  const cred = EmailAuthProvider.credential(current.email, password);
  const result = await reauthenticateWithCredential(current, cred);
  return result.user;
}

export function formatFriendlyAuthError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  if (lower.includes('auth/operation-not-allowed')) {
    return 'Email & Password sign-in is not enabled yet. Enable it in your Firebase Console (Authentication → Sign-in method → Email/Password), or use Google Sign-In.';
  }
  if (lower.includes('auth/email-already-in-use')) {
    return 'An account already exists with this email. Try signing in instead.';
  }
  if (lower.includes('auth/invalid-credential') || lower.includes('auth/wrong-password')) {
    return 'Incorrect email or password. Please check your details and try again.';
  }
  if (lower.includes('auth/user-not-found')) {
    return 'No account found for that email address.';
  }
  if (lower.includes('auth/weak-password')) {
    return 'Choose a stronger password (at least 12 characters).';
  }
  if (lower.includes('auth/invalid-email')) {
    return 'Enter a valid email address.';
  }
  if (lower.includes('auth/too-many-requests')) {
    return 'Too many attempts right now. Please wait a moment and try again.';
  }
  if (lower.includes('auth/network-request-failed')) {
    return 'Network error. Check your internet connection and try again.';
  }
  if (lower.includes('popup-closed-by-user') || lower.includes('cancelled-popup-request')) {
    return '';
  }
  return formatFriendlyFirestoreError(error, fallback);
}

export async function signUpWithVeloxEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = displayName.trim().slice(0, 120);
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (password.length < 12) {
    throw new Error('Choose a stronger password (at least 12 characters).');
  }
  const cred = await createUserWithEmailAndPassword(firebaseAuth, cleanEmail, password);
  if (cleanName) {
    try {
      await updateProfile(cred.user, { displayName: cleanName });
    } catch {
      // Non-fatal profile name update
    }
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // User can resend from the verification banner
  }
  return cred.user;
}

export async function signInWithVeloxEmail(email: string, password: string): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (!password) {
    throw new Error('Enter your password.');
  }
  const cred = await signInWithEmailAndPassword(firebaseAuth, cleanEmail, password);
  return cred.user;
}

export async function sendVeloxPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter the email address for your account first.');
  }
  await sendPasswordResetEmail(firebaseAuth, cleanEmail);
}

export async function resendVeloxVerificationEmail(): Promise<void> {
  const current = firebaseAuth.currentUser;
  if (!current) {
    throw new Error('Sign in first to resend your verification email.');
  }
  await sendEmailVerification(current);
}

export async function refreshVeloxAuthUser(): Promise<User | null> {
  const current = firebaseAuth.currentUser;
  if (!current) return null;
  await reload(current);
  // Force a fresh ID token so Firestore security rules immediately observe updated email_verified claim
  await current.getIdToken(true);
  return firebaseAuth.currentUser;
}

