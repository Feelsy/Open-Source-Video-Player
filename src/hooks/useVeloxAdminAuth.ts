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
  formatFriendlyAuthError,
  refreshVeloxAuthUser,
  resendVeloxVerificationEmail,
  sendVeloxPasswordReset,
  signInWithVeloxEmail,
  signInWithVeloxGoogle,
  signOutVeloxAccount,
  signUpWithVeloxEmail,
} from './../utils/firebaseClient';

export function useVeloxAdminAuth() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [, setAuthRevision] = useState(0);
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
      setAuthError(formatFriendlyAuthError(err, 'Unable to sync account permissions.'));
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
      const msg = formatFriendlyAuthError(err, 'Google sign-in failed. Try again.');
      if (msg) setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  }, [refreshProfile, refreshGlobalConfig]);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      setSigningIn(true);
      setAuthError('');
      try {
        const created = await signUpWithVeloxEmail(email, password, displayName);
        setUser(created);
        await refreshProfile(created);
        return { ok: true as const, needsVerification: !created.emailVerified };
      } catch (err) {
        const msg = formatFriendlyAuthError(err, 'Unable to create account. Try again.');
        setAuthError(msg);
        return { ok: false as const, error: msg };
      } finally {
        setSigningIn(false);
      }
    },
    [refreshProfile]
  );

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      setSigningIn(true);
      setAuthError('');
      try {
        const signedInUser = await signInWithVeloxEmail(email, password);
        setUser(signedInUser);
        await refreshProfile(signedInUser);
        await refreshGlobalConfig();
        return { ok: true as const, needsVerification: !signedInUser.emailVerified };
      } catch (err) {
        const msg = formatFriendlyAuthError(err, 'Email sign-in failed. Try again.');
        setAuthError(msg);
        return { ok: false as const, error: msg };
      } finally {
        setSigningIn(false);
      }
    },
    [refreshProfile, refreshGlobalConfig]
  );

  const resetPassword = useCallback(async (email: string) => {
    setAuthError('');
    try {
      await sendVeloxPasswordReset(email);
      return { ok: true as const };
    } catch (err) {
      const msg = formatFriendlyAuthError(err, 'Could not send password reset email.');
      setAuthError(msg);
      return { ok: false as const, error: msg };
    }
  }, []);

  const resendVerification = useCallback(async () => {
    setAuthError('');
    try {
      await resendVeloxVerificationEmail();
      return { ok: true as const };
    } catch (err) {
      const msg = formatFriendlyAuthError(err, 'Could not resend verification email.');
      setAuthError(msg);
      return { ok: false as const, error: msg };
    }
  }, []);

  const checkVerification = useCallback(async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      const reloaded = await refreshVeloxAuthUser();
      setUser(reloaded);
      setAuthRevision((rev) => rev + 1);
      if (reloaded) {
        await refreshProfile(reloaded);
        if (reloaded.emailVerified) {
          await refreshGlobalConfig();
        }
      }
      return Boolean(reloaded?.emailVerified);
    } catch (err) {
      setAuthError(formatFriendlyAuthError(err, 'Could not refresh verification status.'));
      return false;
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
      setAuthError(formatFriendlyAuthError(err, 'Unable to sign out right now.'));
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
    setProfile,
    effectiveRole,
    hasAdminAccess,
    authError,
    setAuthError,
    signingIn,
    globalConfig,
    configLoaded,
    setGlobalConfig,
    refreshGlobalConfig,
    refreshProfile,
    signIn,
    signUpWithEmail,
    signInWithEmail,
    resetPassword,
    resendVerification,
    checkVerification,
    signOut,
  };
}
