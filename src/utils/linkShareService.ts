import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { LinkShareRequest } from '../types';
import {
  firebaseAuth,
  firebaseDb,
  handleFirestoreError,
  OperationType,
} from './firebaseClient';

const LINK_SHARES_COLLECTION = 'linkShares';
const MAX_EMAIL_LEN = 200;
const MAX_NAME_LEN = 120;
const MAX_TITLE_LEN = 200;
const MAX_URL_LEN = 1000;
const MAX_FILE_NAME_LEN = 160;
const MAX_NOTE_LEN = 320;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Date.now();
}

function mapDocToLinkShare(id: string, data: Record<string, unknown>): LinkShareRequest {
  return {
    id,
    senderUid: typeof data.senderUid === 'string' ? data.senderUid : '',
    senderName: typeof data.senderName === 'string' ? data.senderName : 'Velox User',
    recipientEmail: typeof data.recipientEmail === 'string' ? data.recipientEmail : '',
    title: typeof data.title === 'string' ? data.title : 'Shared Link',
    url: typeof data.url === 'string' ? data.url : '',
    sourceKind: data.sourceKind === 'file-bundle' ? 'file-bundle' : 'link',
    fileName: typeof data.fileName === 'string' ? data.fileName : '',
    note: typeof data.note === 'string' ? data.note : '',
    playbackSpeed:
      typeof data.playbackSpeed === 'number' && Number.isFinite(data.playbackSpeed)
        ? Math.max(0.25, Math.min(20, data.playbackSpeed))
        : 1,
    resumeSec:
      typeof data.resumeSec === 'number' && Number.isFinite(data.resumeSec)
        ? Math.max(0, Math.min(86400, data.resumeSec))
        : 0,
    status:
      data.status === 'accepted' || data.status === 'declined' ? data.status : 'pending',
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt),
  };
}

function makeSafeShareId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `ls_${rand}`.slice(0, 64);
}

export interface SendLinkShareInput {
  recipientEmail: string;
  senderName: string;
  title: string;
  url: string;
  sourceKind: 'link' | 'file-bundle';
  fileName?: string;
  note?: string;
  playbackSpeed?: number;
  resumeSec?: number;
}

export async function sendLinkShareToUser(input: SendLinkShareInput): Promise<LinkShareRequest> {
  const user = firebaseAuth.currentUser;
  if (!user) {
    throw new Error('Sign in to send links directly to another user.');
  }
  if (!user.emailVerified) {
    throw new Error('Verify your email address first before sending direct links.');
  }

  const recipientEmail = input.recipientEmail.trim().toLowerCase();
  if (recipientEmail.length < 3 || recipientEmail.length > MAX_EMAIL_LEN || !EMAIL_REGEX.test(recipientEmail)) {
    throw new Error('Enter a valid recipient email address.');
  }

  const url = input.url.trim();
  if (url.length < 8 || url.length > MAX_URL_LEN || !/^https?:\/\//i.test(url)) {
    throw new Error('Enter a valid HTTP or HTTPS link (max 1,000 characters).');
  }

  const senderName = (input.senderName.trim() || user.displayName || 'Velox User').slice(0, MAX_NAME_LEN);
  const title = (input.title.trim() || 'Shared Link').slice(0, MAX_TITLE_LEN);
  const fileName = (input.fileName || '').trim().slice(0, MAX_FILE_NAME_LEN);
  const note = (input.note || '').trim().slice(0, MAX_NOTE_LEN);
  const playbackSpeed = Math.max(0.25, Math.min(20, Number(input.playbackSpeed) || 1));
  const resumeSec = Math.max(0, Math.min(86400, Math.round(Number(input.resumeSec) || 0)));

  const shareId = makeSafeShareId();
  const docPath = `${LINK_SHARES_COLLECTION}/${shareId}`;

  try {
    await setDoc(doc(firebaseDb, LINK_SHARES_COLLECTION, shareId), {
      senderUid: user.uid,
      senderName,
      recipientEmail,
      title,
      url,
      sourceKind: input.sourceKind,
      fileName,
      note,
      playbackSpeed,
      resumeSec,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  const now = Date.now();
  return {
    id: shareId,
    senderUid: user.uid,
    senderName,
    recipientEmail,
    title,
    url,
    sourceKind: input.sourceKind,
    fileName,
    note,
    playbackSpeed,
    resumeSec,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };
}

export function subscribeIncomingLinkShares(
  recipientEmail: string,
  onUpdate: (items: LinkShareRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const user = firebaseAuth.currentUser;
  const cleanEmail = recipientEmail.trim().toLowerCase();
  if (!user || !user.emailVerified || !cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(firebaseDb, LINK_SHARES_COLLECTION),
    where('recipientEmail', '==', cleanEmail),
    limit(30)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((snap) => mapDocToLinkShare(snap.id, snap.data()))
        .sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      }
      try {
        handleFirestoreError(error, OperationType.LIST, LINK_SHARES_COLLECTION);
      } catch {
        // Already logged cleanly via handleFirestoreError
      }
    }
  );
}

export function subscribeSentLinkShares(
  senderUid: string,
  onUpdate: (items: LinkShareRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified || !senderUid) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(firebaseDb, LINK_SHARES_COLLECTION),
    where('senderUid', '==', senderUid),
    limit(30)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs
        .map((snap) => mapDocToLinkShare(snap.id, snap.data()))
        .sort((a, b) => b.createdAt - a.createdAt);
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      }
      try {
        handleFirestoreError(error, OperationType.LIST, LINK_SHARES_COLLECTION);
      } catch {
        // Already logged cleanly via handleFirestoreError
      }
    }
  );
}

export async function respondToLinkShare(
  shareId: string,
  decision: 'accepted' | 'declined'
): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified email to accept or decline links.');
  }
  const docPath = `${LINK_SHARES_COLLECTION}/${shareId}`;
  try {
    await updateDoc(doc(firebaseDb, LINK_SHARES_COLLECTION, shareId), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteLinkShare(shareId: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified email to remove this link.');
  }
  const docPath = `${LINK_SHARES_COLLECTION}/${shareId}`;
  try {
    await deleteDoc(doc(firebaseDb, LINK_SHARES_COLLECTION, shareId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
