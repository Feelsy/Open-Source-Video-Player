import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AdminRole, GlobalFeatureConfig, VeloxUserProfile } from '../types';
import {
  DEFAULT_GLOBAL_CONFIG,
  fetchGlobalConfig,
  isStaffRole,
  syncUserProfile,
} from '../utils/adminService';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  firebaseAuth,
  formatFriendlyFirestoreError,
  signInWithVeloxGoogle,
  signOutVeloxAccount,
} from './../utils/firebaseClient';

export function useVeloxAdminAuth() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<VeloxUserProfile | null>(null);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [globalConfig, setGlobalConfig] = useState<GlobalFeatureConfig>(DEFAULT_GLOBAL_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);

  const refreshGlobalConfig = useCallback(async () => {
    try {
      const cfg = await fetchGlobalConfig();
      setGlobalConfig(cfg);
      setConfigLoaded(true);
      return cfg;
    } catch {
      setConfigLoaded(true);
      return null;
    }
  }, []);

  const refreshProfile = useCallback(async (targetUser?: User | null) => {
    const active = targetUser ?? firebaseAuth.currentUser;
    if (!active) {
      setProfile(null);
      return null;
    }
    try {
      const synced = await syncUserProfile(active);
      setProfile(synced);
      setAuthError('');
      return synced;
    } catch (err) {
      setAuthError(formatFriendlyFirestoreError(err, 'Unable to sync account permissions.'));
      // Fallback bootstrapped owner recognition if profile write fails transiently
      if (
        active.emailVerified &&
        (active.email || '').trim().toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase()
      ) {
        const fallback: VeloxUserProfile = {
          uid: active.uid,
          email: (active.email || '').toLowerCase(),
          displayName: active.displayName || 'Owner',
          photoURL: active.photoURL || undefined,
          role: 'owner',
          status: 'active',
          createdAt: Date.now(),
          lastSeenAt: Date.now(),
          updatedBy: active.uid,
        };
        setProfile(fallback);
        return fallback;
      }
      setProfile(null);
      return null;
    }
  }, []);

  useEffect(() => {
    void refreshGlobalConfig();
  }, [refreshGlobalConfig]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(firebaseAuth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        await refreshProfile(nextUser);
      } else {
        setProfile(null);
        setAuthError('');
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [refreshProfile]);

  const signIn = useCallback(async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      const signedInUser = await signInWithVeloxGoogle();
      setUser(signedInUser);
      await refreshProfile(signedInUser);
      await refreshGlobalConfig();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user') && !msg.includes('cancelled-popup-request')) {
        setAuthError(formatFriendlyFirestoreError(err, 'Google sign-in failed. Try again.'));
      }
    } finally {
      setSigningIn(false);
    }
  }, [refreshProfile, refreshGlobalConfig]);

  const signOut = useCallback(async () => {
    setAuthError('');
    try {
      await signOutVeloxAccount();
      setUser(null);
      setProfile(null);
    } catch (err) {
      setAuthError(formatFriendlyFirestoreError(err, 'Unable to sign out right now.'));
    }
  }, []);

  const effectiveRole: AdminRole =
    profile && profile.status === 'active'
      ? profile.role
      : user?.emailVerified &&
          (user.email || '').trim().toLowerCase() === BOOTSTRAPPED_OWNER_EMAIL.toLowerCase()
        ? 'owner'
        : 'user';

  const hasAdminAccess = Boolean(user) && isStaffRole(effectiveRole);

  return {
    authReady,
    user,
    profile,
    effectiveRole,
    hasAdminAccess,
    authError,
    signingIn,
    globalConfig,
    configLoaded,
    setGlobalConfig,
    refreshGlobalConfig,
    refreshProfile,
    signIn,
    signOut,
  };
}
