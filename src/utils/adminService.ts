import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AdminDiagnosticsSnapshot,
  AdminRole,
  AdminServerHealthSnapshot,
  AuditLogRecord,
  AuditModule,
  BufferingPresetId,
  ExtensionAllowRecord,
  ExtensionAllowStatus,
  ExtensionStoreKind,
  GlobalFeatureConfig,
  GlobalSiteRuleRecord,
  RoleInviteRecord,
  StaffRole,
  UserAccountStatus,
  VeloxUserProfile,
} from '../types';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  firebaseAuth,
  firebaseDb,
  handleFirestoreError,
  isPermissionDeniedError,
  isUnavailableError,
  OperationType,
} from './firebaseClient';
import {
  sanitizeAvatarPreset,
  sanitizeDefaultSpeed,
  sanitizeHexColor,
} from './userCustomization';

export const ROLE_RANK: Record<AdminRole, number> = {
  owner: 4,
  admin: 3,
  moderator: 2,
  viewer: 1,
  user: 0,
};

export const ROLE_META: Record<
  AdminRole,
  { label: string; description: string; colorClass: string }
> = {
  owner: {
    label: 'Owner',
    description: 'Full access, maintenance mode, role grants, and audit retention',
    colorClass: 'text-[#00F0FF]',
  },
  admin: {
    label: 'Admin',
    description: 'Manage flags, rules, extensions, probes, and Moderator/Viewer roles',
    colorClass: 'text-[#FF6B9A]',
  },
  moderator: {
    label: 'Moderator',
    description: 'Curate site rules and extension allowlist; view users, health, and logs',
    colorClass: 'text-[#FCEE0A]',
  },
  viewer: {
    label: 'Viewer',
    description: 'Read-only visibility across all dashboards, configs, and audit trails',
    colorClass: 'text-[#00FF88]',
  },
  user: {
    label: 'User',
    description: 'Standard Velox viewer with no admin panel access',
    colorClass: 'text-[#8A9BB8]',
  },
};

export const PERMISSION_MATRIX: Array<{
  capability: string;
  owner: boolean;
  admin: boolean;
  moderator: boolean;
  viewer: boolean;
}> = [
  { capability: 'View KPIs, users, health & audit logs', owner: true, admin: true, moderator: true, viewer: true },
  { capability: 'Manage global site rules & extension allowlist', owner: true, admin: true, moderator: true, viewer: false },
  { capability: 'Edit feature flags & global player defaults', owner: true, admin: true, moderator: false, viewer: false },
  { capability: 'Trigger FFmpeg capability re-probe', owner: true, admin: true, moderator: false, viewer: false },
  { capability: 'Assign Moderator / Viewer roles & suspend users', owner: true, admin: true, moderator: false, viewer: false },
  { capability: 'Assign or revoke Admin roles', owner: true, admin: false, moderator: false, viewer: false },
  { capability: 'Toggle Maintenance Mode banner', owner: true, admin: false, moderator: false, viewer: false },
  { capability: 'Purge audit log entries', owner: true, admin: false, moderator: false, viewer: false },
];

export const DEFAULT_GLOBAL_CONFIG: GlobalFeatureConfig = {
  multiSyncEnabled: true,
  pluginEcosystemEnabled: true,
  ambilightDefault: false,
  lowLatencyLiveDefault: true,
  dynamicThreadScalingDefault: true,
  sponsorBlockDefault: true,
  maintenanceMode: false,
  maintenanceMessage: '',
  globalMaxSpeed: 20,
  defaultAutoplayCountdownSec: 5,
  defaultBufferingPreset: 'balanced',
  updatedAt: 0,
  updatedBy: 'system',
};

const VALID_BUFFERING_PRESETS: BufferingPresetId[] = [
  'low-data',
  'balanced',
  'smooth-20x',
  'max-preload',
];

export function isStaffRole(role: AdminRole): role is StaffRole {
  return role === 'owner' || role === 'admin' || role === 'moderator' || role === 'viewer';
}

export function canEditFlags(role: AdminRole): boolean {
  return role === 'owner' || role === 'admin';
}

export function canEditRulesOrExtensions(role: AdminRole): boolean {
  return role === 'owner' || role === 'admin' || role === 'moderator';
}

export function canManageUsers(role: AdminRole): boolean {
  return role === 'owner' || role === 'admin';
}

export function canChangeTargetUserRole(
  actorRole: AdminRole,
  actorUid: string,
  target: VeloxUserProfile,
  nextRole: AdminRole
): boolean {
  if (actorRole === 'owner') {
    if (target.uid === actorUid && nextRole !== 'owner') return false;
    return true;
  }
  if (actorRole === 'admin') {
    if (target.uid === actorUid) return false;
    if (target.role === 'owner' || target.role === 'admin') return false;
    return nextRole === 'moderator' || nextRole === 'viewer' || nextRole === 'user';
  }
  return false;
}

export function canSuspendTargetUser(
  actorRole: AdminRole,
  actorUid: string,
  target: VeloxUserProfile
): boolean {
  if (target.uid === actorUid) return false;
  if (actorRole === 'owner') return true;
  if (actorRole === 'admin') {
    return target.role === 'moderator' || target.role === 'viewer' || target.role === 'user';
  }
  return false;
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return Date.now();
}

function clampStr(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

export function sanitizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/[^a-z0-9.-]/g, '')
    .slice(0, 160);
}

export function isValidDomain(domain: string): boolean {
  return domain.length >= 3 && domain.length <= 160 && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain);
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function hashEmailForInviteId(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const encoded = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `inv_${hex.slice(0, 32)}`;
}

function makeDocId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function sanitizeSnapshotMap(
  input?: Record<string, unknown>
): Record<string, string | number | boolean | null> {
  if (!input) return {};
  const out: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [key, val] of Object.entries(input)) {
    if (count >= 25) break;
    const cleanKey = key.slice(0, 48);
    if (
      val === null ||
      typeof val === 'boolean' ||
      typeof val === 'number'
    ) {
      out[cleanKey] = typeof val === 'number' && !Number.isFinite(val) ? 0 : val;
    } else if (typeof val === 'string') {
      out[cleanKey] = val.slice(0, 120);
    } else {
      out[cleanKey] = String(val).slice(0, 120);
    }
    count++;
  }
  return out;
}

export async function appendAuditLog(params: {
  actorRole: StaffRole;
  module: AuditModule;
  action: string;
  targetId: string;
  targetLabel: string;
  summary: string;
  beforeSnapshot?: Record<string, unknown>;
  afterSnapshot?: Record<string, unknown>;
}): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.email || params.actorRole === 'viewer') return;

  const path = 'auditLogs';
  try {
    await addDoc(collection(firebaseDb, path), {
      actorUid: user.uid,
      actorEmail: user.email.toLowerCase().slice(0, 200),
      actorRole: params.actorRole,
      module: params.module,
      action: clampStr(params.action, 64) || 'UPDATE',
      targetId: clampStr(params.targetId, 128),
      targetLabel: clampStr(params.targetLabel, 160),
      summary: clampStr(params.summary, 400) || 'Administrative change applied.',
      beforeSnapshot: sanitizeSnapshotMap(params.beforeSnapshot),
      afterSnapshot: sanitizeSnapshotMap(params.afterSnapshot),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncUserProfile(user: User): Promise<VeloxUserProfile> {
  const email = (user.email || '').trim().toLowerCase();
  const displayName = clampStr(user.displayName || email.split('@')[0] || 'Velox User', 120);
  const photoURL =
    user.photoURL && isValidHttpUrl(user.photoURL) ? user.photoURL.slice(0, 600) : '';
  const userRef = doc(firebaseDb, 'users', user.uid);
  const userPath = `users/${user.uid}`;

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const isBootstrappedOwner =
    Boolean(user.emailVerified) && email === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase();

  if (existingSnap && existingSnap.exists()) {
    const data = existingSnap.data();
    const role = isBootstrappedOwner
      ? 'owner'
      : ((data.role as AdminRole) || 'user');
    const savedName = clampStr(data.displayName, 120);
    const savedPhoto =
      typeof data.photoURL === 'string' && (data.photoURL === '' || isValidHttpUrl(data.photoURL))
        ? data.photoURL.slice(0, 600)
        : '';
    const effectiveName = savedName || displayName;
    const effectivePhoto = savedPhoto || photoURL;
    const avatarPresetId = sanitizeAvatarPreset(data.avatarPresetId);
    const accentColor = sanitizeHexColor(data.accentColor);
    const defaultSpeed = sanitizeDefaultSpeed(data.defaultSpeed);

    if (user.emailVerified) {
      try {
        await updateDoc(userRef, {
          displayName: effectiveName,
          photoURL: effectivePhoto,
          lastSeenAt: serverTimestamp(),
        });
      } catch (error) {
        // Non-fatal if profile refresh is rate-limited, read-only, or transiently offline
        if (!isPermissionDeniedError(error) && !isUnavailableError(error)) {
          handleFirestoreError(error, OperationType.UPDATE, userPath);
        }
      }
    }
    return {
      uid: user.uid,
      email: typeof data.email === 'string' ? data.email : email,
      displayName: effectiveName,
      photoURL: effectivePhoto || undefined,
      avatarPresetId,
      accentColor,
      defaultSpeed,
      role,
      status: (data.status as UserAccountStatus) || 'active',
      createdAt: toMillis(data.createdAt),
      lastSeenAt: Date.now(),
      updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : user.uid,
    };
  }

  // Unverified email accounts stay local until the user clicks their verification link
  if (!user.emailVerified) {
    return {
      uid: user.uid,
      email,
      displayName,
      photoURL: photoURL || undefined,
      avatarPresetId: 'none',
      accentColor: '',
      defaultSpeed: 1,
      role: 'user',
      status: 'active',
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
      updatedBy: user.uid,
    };
  }

  // First-time sign-in: determine initial role from bootstrapped owner or invite
  let assignedRole: AdminRole = isBootstrappedOwner ? 'owner' : 'user';
  let matchedInviteId = '';

  if (!isBootstrappedOwner && email && user.emailVerified) {
    const inviteId = await hashEmailForInviteId(email);
    try {
      const inviteSnap = await getDoc(doc(firebaseDb, 'roleInvites', inviteId));
      if (inviteSnap.exists()) {
        const invData = inviteSnap.data();
        if (
          typeof invData.email === 'string' &&
          invData.email.toLowerCase() === email &&
          (invData.role === 'admin' || invData.role === 'moderator' || invData.role === 'viewer')
        ) {
          assignedRole = invData.role;
          matchedInviteId = inviteId;
        }
      }
    } catch {
      // No invite or permission denied (expected for standard users)
    }
  }

  try {
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email,
      displayName,
      photoURL,
      role: assignedRole,
      status: 'active',
      createdAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
      updatedBy: user.uid,
    };
    if (matchedInviteId) {
      payload.inviteId = matchedInviteId;
    }
    await setDoc(userRef, payload);

    // Best-effort cleanup of consumed invite after profile creation
    if (matchedInviteId) {
      try {
        await deleteDoc(doc(firebaseDb, 'roleInvites', matchedInviteId));
      } catch {
        // Non-fatal
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  return {
    uid: user.uid,
    email,
    displayName,
    photoURL: photoURL || undefined,
    role: assignedRole,
    status: 'active',
    inviteId: matchedInviteId || undefined,
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
    updatedBy: user.uid,
  };
}

export async function fetchGlobalConfig(): Promise<GlobalFeatureConfig> {
  try {
    const snap = await getDoc(doc(firebaseDb, 'config', 'global'));
    if (!snap.exists()) return { ...DEFAULT_GLOBAL_CONFIG };
    const d = snap.data();
    const rawPreset = d.defaultBufferingPreset;
    const preset: BufferingPresetId = VALID_BUFFERING_PRESETS.includes(rawPreset)
      ? rawPreset
      : 'balanced';
    return {
      multiSyncEnabled: typeof d.multiSyncEnabled === 'boolean' ? d.multiSyncEnabled : true,
      pluginEcosystemEnabled:
        typeof d.pluginEcosystemEnabled === 'boolean' ? d.pluginEcosystemEnabled : true,
      ambilightDefault: typeof d.ambilightDefault === 'boolean' ? d.ambilightDefault : false,
      lowLatencyLiveDefault:
        typeof d.lowLatencyLiveDefault === 'boolean' ? d.lowLatencyLiveDefault : true,
      dynamicThreadScalingDefault:
        typeof d.dynamicThreadScalingDefault === 'boolean' ? d.dynamicThreadScalingDefault : true,
      sponsorBlockDefault:
        typeof d.sponsorBlockDefault === 'boolean' ? d.sponsorBlockDefault : true,
      maintenanceMode: typeof d.maintenanceMode === 'boolean' ? d.maintenanceMode : false,
      maintenanceMessage: clampStr(d.maintenanceMessage, 280),
      globalMaxSpeed:
        typeof d.globalMaxSpeed === 'number' && Number.isFinite(d.globalMaxSpeed)
          ? Math.max(1, Math.min(20, d.globalMaxSpeed))
          : 20,
      defaultAutoplayCountdownSec:
        typeof d.defaultAutoplayCountdownSec === 'number' &&
        Number.isFinite(d.defaultAutoplayCountdownSec)
          ? Math.max(0, Math.min(30, Math.round(d.defaultAutoplayCountdownSec)))
          : 5,
      defaultBufferingPreset: preset,
      updatedAt: toMillis(d.updatedAt),
      updatedBy: clampStr(d.updatedBy, 200) || 'system',
    };
  } catch (error) {
    if (isPermissionDeniedError(error) || isUnavailableError(error)) {
      return { ...DEFAULT_GLOBAL_CONFIG };
    }
    throw error;
  }
}

export async function saveGlobalConfig(
  next: GlobalFeatureConfig,
  previous: GlobalFeatureConfig,
  actorRole: StaffRole
): Promise<GlobalFeatureConfig> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required to save global configuration.');
  const path = 'config/global';
  const payload = {
    multiSyncEnabled: Boolean(next.multiSyncEnabled),
    pluginEcosystemEnabled: Boolean(next.pluginEcosystemEnabled),
    ambilightDefault: Boolean(next.ambilightDefault),
    lowLatencyLiveDefault: Boolean(next.lowLatencyLiveDefault),
    dynamicThreadScalingDefault: Boolean(next.dynamicThreadScalingDefault),
    sponsorBlockDefault: Boolean(next.sponsorBlockDefault),
    maintenanceMode: actorRole === 'owner' ? Boolean(next.maintenanceMode) : previous.maintenanceMode,
    maintenanceMessage:
      actorRole === 'owner'
        ? clampStr(next.maintenanceMessage, 280)
        : previous.maintenanceMessage,
    globalMaxSpeed: Math.max(1, Math.min(20, Number(next.globalMaxSpeed) || 20)),
    defaultAutoplayCountdownSec: Math.max(
      0,
      Math.min(30, Math.round(Number(next.defaultAutoplayCountdownSec) || 5))
    ),
    defaultBufferingPreset: VALID_BUFFERING_PRESETS.includes(next.defaultBufferingPreset)
      ? next.defaultBufferingPreset
      : 'balanced',
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  try {
    await setDoc(doc(firebaseDb, 'config', 'global'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const changedKeys = Object.keys(payload).filter(
    (k) =>
      k !== 'updatedAt' &&
      k !== 'updatedBy' &&
      (payload as Record<string, unknown>)[k] !==
        (previous as unknown as Record<string, unknown>)[k]
  );

  await appendAuditLog({
    actorRole,
    module: 'flags',
    action: 'CONFIG_UPDATE',
    targetId: 'global',
    targetLabel: 'Global Feature Flags',
    summary:
      changedKeys.length > 0
        ? `Updated ${changedKeys.join(', ')}.`
        : 'Saved global feature configuration.',
    beforeSnapshot: {
      multiSyncEnabled: previous.multiSyncEnabled,
      pluginEcosystemEnabled: previous.pluginEcosystemEnabled,
      maintenanceMode: previous.maintenanceMode,
      globalMaxSpeed: previous.globalMaxSpeed,
      defaultBufferingPreset: previous.defaultBufferingPreset,
    },
    afterSnapshot: {
      multiSyncEnabled: payload.multiSyncEnabled,
      pluginEcosystemEnabled: payload.pluginEcosystemEnabled,
      maintenanceMode: payload.maintenanceMode,
      globalMaxSpeed: payload.globalMaxSpeed,
      defaultBufferingPreset: payload.defaultBufferingPreset,
    },
  });

  return {
    ...next,
    maintenanceMode: payload.maintenanceMode,
    maintenanceMessage: payload.maintenanceMessage,
    globalMaxSpeed: payload.globalMaxSpeed,
    defaultAutoplayCountdownSec: payload.defaultAutoplayCountdownSec,
    defaultBufferingPreset: payload.defaultBufferingPreset,
    updatedAt: Date.now(),
    updatedBy: user.uid,
  };
}

export async function fetchUsersList(): Promise<VeloxUserProfile[]> {
  const path = 'users';
  try {
    const q = query(
      collection(firebaseDb, path),
      where('role', 'in', ['owner', 'admin', 'moderator', 'viewer', 'user']),
      limit(100)
    );
    const snap = await getDocs(q);
    const users: VeloxUserProfile[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: d.id,
        email: clampStr(data.email, 200),
        displayName: clampStr(data.displayName, 120) || 'Velox User',
        photoURL: typeof data.photoURL === 'string' && data.photoURL ? data.photoURL : undefined,
        role: (data.role as AdminRole) || 'user',
        status: (data.status as UserAccountStatus) || 'active',
        createdAt: toMillis(data.createdAt),
        lastSeenAt: toMillis(data.lastSeenAt),
        updatedBy: clampStr(data.updatedBy, 128),
      };
    });
    users.sort((a, b) => ROLE_RANK[b.role] - ROLE_RANK[a.role] || b.lastSeenAt - a.lastSeenAt);
    return users;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateUserRoleOrStatus(params: {
  target: VeloxUserProfile;
  role: AdminRole;
  status: UserAccountStatus;
  actorRole: StaffRole;
}): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const path = `users/${params.target.uid}`;
  try {
    await updateDoc(doc(firebaseDb, 'users', params.target.uid), {
      role: params.role,
      status: params.status,
      updatedBy: user.uid,
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await appendAuditLog({
    actorRole: params.actorRole,
    module: 'users',
    action: params.status !== params.target.status ? 'USER_STATUS_UPDATE' : 'USER_ROLE_UPDATE',
    targetId: params.target.uid,
    targetLabel: params.target.email,
    summary: `Set ${params.target.email} to role ${params.role} (${params.status}).`,
    beforeSnapshot: { role: params.target.role, status: params.target.status },
    afterSnapshot: { role: params.role, status: params.status },
  });
}

export async function fetchRoleInvites(): Promise<RoleInviteRecord[]> {
  const path = 'roleInvites';
  try {
    const q = query(
      collection(firebaseDb, path),
      where('role', 'in', ['admin', 'moderator', 'viewer']),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          email: clampStr(data.email, 200),
          role: (data.role as 'admin' | 'moderator' | 'viewer') || 'viewer',
          note: clampStr(data.note, 240),
          createdAt: toMillis(data.createdAt),
          createdBy: clampStr(data.createdBy, 128),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createRoleInvite(params: {
  email: string;
  role: 'admin' | 'moderator' | 'viewer';
  note: string;
  actorRole: StaffRole;
}): Promise<RoleInviteRecord> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const cleanEmail = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 200) {
    throw new Error('Enter a valid email address.');
  }
  const inviteId = await hashEmailForInviteId(cleanEmail);
  const path = `roleInvites/${inviteId}`;
  const cleanNote = clampStr(params.note, 240);

  try {
    await setDoc(doc(firebaseDb, 'roleInvites', inviteId), {
      email: cleanEmail,
      role: params.role,
      note: cleanNote,
      createdAt: serverTimestamp(),
      createdBy: user.uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await appendAuditLog({
    actorRole: params.actorRole,
    module: 'users',
    action: 'INVITE_CREATE',
    targetId: inviteId,
    targetLabel: cleanEmail,
    summary: `Pre-assigned ${params.role} access to ${cleanEmail}.`,
    beforeSnapshot: {},
    afterSnapshot: { email: cleanEmail, role: params.role, note: cleanNote },
  });

  return {
    id: inviteId,
    email: cleanEmail,
    role: params.role,
    note: cleanNote,
    createdAt: Date.now(),
    createdBy: user.uid,
  };
}

export async function deleteRoleInvite(invite: RoleInviteRecord, actorRole: StaffRole): Promise<void> {
  const path = `roleInvites/${invite.id}`;
  try {
    await deleteDoc(doc(firebaseDb, 'roleInvites', invite.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await appendAuditLog({
    actorRole,
    module: 'users',
    action: 'INVITE_REVOKE',
    targetId: invite.id,
    targetLabel: invite.email,
    summary: `Revoked pre-assigned ${invite.role} invite for ${invite.email}.`,
    beforeSnapshot: { email: invite.email, role: invite.role },
    afterSnapshot: {},
  });
}

export async function fetchGlobalSiteRules(staffAccess: boolean): Promise<GlobalSiteRuleRecord[]> {
  const path = 'globalSiteRules';
  try {
    const q = staffAccess
      ? query(collection(firebaseDb, path), limit(100))
      : query(collection(firebaseDb, path), where('enabled', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          domain: clampStr(data.domain, 160),
          name: clampStr(data.name, 100),
          defaultSpeed:
            typeof data.defaultSpeed === 'number'
              ? Math.max(1, Math.min(20, data.defaultSpeed))
              : 2,
          preservePitch: Boolean(data.preservePitch),
          antiResetGuard: Boolean(data.antiResetGuard),
          hybridFrameBridge: Boolean(data.hybridFrameBridge),
          vocalCompressor: Boolean(data.vocalCompressor),
          enabled: Boolean(data.enabled),
          updatedAt: toMillis(data.updatedAt),
          updatedBy: clampStr(data.updatedBy, 200),
        };
      })
      .sort((a, b) => a.domain.localeCompare(b.domain));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveGlobalSiteRule(
  rule: Omit<GlobalSiteRuleRecord, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string },
  actorRole: StaffRole
): Promise<GlobalSiteRuleRecord> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const cleanDomain = sanitizeDomain(rule.domain);
  if (!isValidDomain(cleanDomain)) {
    throw new Error('Enter a valid domain such as youtube.com or coursera.org.');
  }
  const id = rule.id || makeDocId('rule');
  const path = `globalSiteRules/${id}`;
  const cleanName = clampStr(rule.name, 100) || cleanDomain;
  const payload = {
    domain: cleanDomain,
    name: cleanName,
    defaultSpeed: Math.max(1, Math.min(20, Number(rule.defaultSpeed) || 2)),
    preservePitch: Boolean(rule.preservePitch),
    antiResetGuard: Boolean(rule.antiResetGuard),
    hybridFrameBridge: Boolean(rule.hybridFrameBridge),
    vocalCompressor: Boolean(rule.vocalCompressor),
    enabled: Boolean(rule.enabled),
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  try {
    await setDoc(doc(firebaseDb, 'globalSiteRules', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  await appendAuditLog({
    actorRole,
    module: 'rules',
    action: rule.id ? 'RULE_UPDATE' : 'RULE_CREATE',
    targetId: id,
    targetLabel: cleanDomain,
    summary: `${rule.id ? 'Updated' : 'Created'} global rule for ${cleanDomain} (${payload.defaultSpeed}x, ${payload.enabled ? 'enabled' : 'paused'}).`,
    beforeSnapshot: {},
    afterSnapshot: {
      domain: cleanDomain,
      defaultSpeed: payload.defaultSpeed,
      enabled: payload.enabled,
    },
  });

  return {
    id,
    ...payload,
    updatedAt: Date.now(),
    updatedBy: user.uid,
  };
}

export async function deleteGlobalSiteRule(
  rule: GlobalSiteRuleRecord,
  actorRole: StaffRole
): Promise<void> {
  const path = `globalSiteRules/${rule.id}`;
  try {
    await deleteDoc(doc(firebaseDb, 'globalSiteRules', rule.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await appendAuditLog({
    actorRole,
    module: 'rules',
    action: 'RULE_DELETE',
    targetId: rule.id,
    targetLabel: rule.domain,
    summary: `Deleted global site rule for ${rule.domain}.`,
    beforeSnapshot: { domain: rule.domain, name: rule.name },
    afterSnapshot: {},
  });
}

export async function fetchExtensionAllowlist(
  staffAccess: boolean
): Promise<ExtensionAllowRecord[]> {
  const path = 'extensionAllowlist';
  try {
    const q = staffAccess
      ? query(collection(firebaseDb, path), limit(100))
      : query(collection(firebaseDb, path), where('status', '==', 'approved'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: clampStr(data.name, 100),
          store: (data.store as ExtensionStoreKind) || 'chrome',
          extensionUrl: clampStr(data.extensionUrl, 500),
          status: (data.status as ExtensionAllowStatus) || 'review',
          notes: clampStr(data.notes, 400),
          updatedAt: toMillis(data.updatedAt),
          updatedBy: clampStr(data.updatedBy, 200),
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveExtensionEntry(
  entry: Omit<ExtensionAllowRecord, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string },
  actorRole: StaffRole
): Promise<ExtensionAllowRecord> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const cleanUrl = entry.extensionUrl.trim();
  if (!isValidHttpUrl(cleanUrl) || cleanUrl.length > 500) {
    throw new Error('Provide a valid http:// or https:// extension store URL.');
  }
  const id = entry.id || makeDocId('ext');
  const path = `extensionAllowlist/${id}`;
  const cleanName = clampStr(entry.name, 100);
  if (!cleanName) throw new Error('Extension name is required.');

  const payload = {
    name: cleanName,
    store: entry.store,
    extensionUrl: cleanUrl,
    status: entry.status,
    notes: clampStr(entry.notes, 400),
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  try {
    await setDoc(doc(firebaseDb, 'extensionAllowlist', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  await appendAuditLog({
    actorRole,
    module: 'extensions',
    action: entry.id ? 'EXTENSION_UPDATE' : 'EXTENSION_CREATE',
    targetId: id,
    targetLabel: cleanName,
    summary: `Set extension "${cleanName}" (${entry.store}) to ${entry.status}.`,
    beforeSnapshot: {},
    afterSnapshot: { name: cleanName, store: entry.store, status: entry.status },
  });

  return {
    id,
    ...payload,
    updatedAt: Date.now(),
    updatedBy: user.uid,
  };
}

export async function deleteExtensionEntry(
  entry: ExtensionAllowRecord,
  actorRole: StaffRole
): Promise<void> {
  const path = `extensionAllowlist/${entry.id}`;
  try {
    await deleteDoc(doc(firebaseDb, 'extensionAllowlist', entry.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await appendAuditLog({
    actorRole,
    module: 'extensions',
    action: 'EXTENSION_DELETE',
    targetId: entry.id,
    targetLabel: entry.name,
    summary: `Removed extension "${entry.name}" from allowlist.`,
    beforeSnapshot: { name: entry.name, store: entry.store, status: entry.status },
    afterSnapshot: {},
  });
}

export async function fetchAuditLogs(): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const q = query(
      collection(firebaseDb, path),
      where('module', 'in', ['users', 'flags', 'rules', 'extensions', 'server']),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          actorUid: clampStr(data.actorUid, 128),
          actorEmail: clampStr(data.actorEmail, 200),
          actorRole: (data.actorRole as StaffRole) || 'viewer',
          module: (data.module as AuditModule) || 'server',
          action: clampStr(data.action, 64),
          targetId: clampStr(data.targetId, 128),
          targetLabel: clampStr(data.targetLabel, 160),
          summary: clampStr(data.summary, 400),
          beforeSnapshot:
            data.beforeSnapshot && typeof data.beforeSnapshot === 'object'
              ? (data.beforeSnapshot as Record<string, string | number | boolean | null>)
              : {},
          afterSnapshot:
            data.afterSnapshot && typeof data.afterSnapshot === 'object'
              ? (data.afterSnapshot as Record<string, string | number | boolean | null>)
              : {},
          createdAt: toMillis(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteAuditLogEntry(logId: string): Promise<void> {
  const path = `auditLogs/${logId}`;
  try {
    await deleteDoc(doc(firebaseDb, 'auditLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function buildAuditLogsCsv(logs: AuditLogRecord[]): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['Timestamp', 'Actor', 'Role', 'Module', 'Action', 'Target', 'Summary'].join(',');
  const rows = logs.map((l) =>
    [
      esc(new Date(l.createdAt).toISOString()),
      esc(l.actorEmail),
      esc(l.actorRole),
      esc(l.module),
      esc(l.action),
      esc(l.targetLabel),
      esc(l.summary),
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

export async function fetchAdminServerHealth(): Promise<AdminServerHealthSnapshot> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required to inspect server health.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/health', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = (await res.json()) as AdminServerHealthSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Server health check failed (${res.status}).`);
  }
  return payload;
}

export async function triggerAdminReprobe(actorRole: StaffRole): Promise<AdminServerHealthSnapshot> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/reprobe', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = (await res.json()) as AdminServerHealthSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Capability re-probe failed (${res.status}).`);
  }
  await appendAuditLog({
    actorRole,
    module: 'server',
    action: 'ENCODER_REPROBE',
    targetId: 'media-capabilities',
    targetLabel: 'FFmpeg / FFprobe',
    summary: `Re-probed server media encoders (FFmpeg: ${payload.media.ffmpegAvailable ? 'yes' : 'no'}, FFprobe: ${payload.media.ffprobeAvailable ? 'yes' : 'no'}).`,
    beforeSnapshot: {},
    afterSnapshot: {
      ffmpegAvailable: payload.media.ffmpegAvailable,
      ffprobeAvailable: payload.media.ffprobeAvailable,
      activeJobs: payload.media.activeJobs,
    },
  });
  return payload;
}

export async function fetchAdminDiagnostics(): Promise<AdminDiagnosticsSnapshot> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required to inspect diagnostics.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/diagnostics', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = (await res.json()) as AdminDiagnosticsSnapshot & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Diagnostics request failed (${res.status}).`);
  }
  return payload;
}

export async function acknowledgeAdminAlert(id: string): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  const res = await fetch(`/api/admin/alerts/${encodeURIComponent(id)}/ack`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Could not acknowledge alert.');
  }
}

export async function acknowledgeAllAdminAlerts(): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/alerts/ack-all', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Could not acknowledge alerts.');
  }
}

export async function clearAdminCrashes(): Promise<void> {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  const res = await fetch('/api/admin/crashes', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Could not clear crash reports.');
  }
}
