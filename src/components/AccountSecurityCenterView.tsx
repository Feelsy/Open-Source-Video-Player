import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Fingerprint,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import { AdminRole } from '../types';
import { ROLE_META } from '../utils/adminService';
import { firebaseAuth } from '../utils/firebaseClient';
import { fetchMyMediaQuota, MediaQuotaSnapshot } from '../utils/mediaAuthClient';
import {
  clearAllOfflineVideos,
  countEncryptedOfflineItems,
  migrateAllOfflineVideosToEncrypted,
  migrateAllOfflineVideosToPlaintext,
} from '../utils/offlineVault';
import {
  addTrustedDomain,
  loadTrustedDomains,
  removeTrustedDomain,
} from '../utils/safeLinkGuard';
import {
  broadcastSignOutEverywhere,
  confirmTotpEnrollment,
  disableTotpEnrollment,
  getActiveSignInProviders,
  isWebAuthnSupported,
  loadUserSecuritySummary,
  registerBrowserPasskey,
  removeBrowserPasskey,
  startTotpEnrollment,
  UserSecuritySummary,
} from '../utils/staffSecurityClient';
import {
  createVaultEncryptionKey,
  getActiveVaultKey,
  getVaultLockState,
  isWebCryptoAvailable,
  loadVaultEncryptionMeta,
  lockVaultNow,
  saveVaultEncryptionMeta,
  setVaultAutoLockOption,
  unlockVaultWithPassphrase,
  VaultAutoLockOption,
  VaultLockState,
} from '../utils/vaultCrypto';

interface AccountSecurityCenterViewProps {
  userUid: string | null;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  effectiveRole: AdminRole;
  onResendVerification: () => Promise<{ ok: boolean; error?: string }>;
  onCheckVerification: () => Promise<boolean>;
  onSignOutEverywhere: () => Promise<void>;
  onClearAllLocalData: () => Promise<void>;
  onOpenAdmin?: () => void;
  onVaultChanged?: () => void;
}

const AUTO_LOCK_OPTIONS: Array<{ value: VaultAutoLockOption; label: string }> = [
  { value: 5, label: '5 min idle' },
  { value: 15, label: '15 min idle' },
  { value: 30, label: '30 min idle' },
  { value: 60, label: '60 min idle' },
  { value: 'hidden', label: 'When tab hidden' },
];

export const AccountSecurityCenterView: React.FC<AccountSecurityCenterViewProps> = ({
  userUid,
  email,
  emailVerified,
  displayName,
  effectiveRole,
  onResendVerification,
  onCheckVerification,
  onSignOutEverywhere,
  onClearAllLocalData,
  onOpenAdmin,
  onVaultChanged,
}) => {
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string>('');

  // Security summary (passkeys + TOTP)
  const [secSummary, setSecSummary] = useState<UserSecuritySummary>({
    mfa: null,
    passkeys: [],
    sessionInvalidatedAtMs: 0,
  });
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [totpSetup, setTotpSetup] = useState<{
    secretBase32: string;
    encryptedSecret: string;
    otpauthUri: string;
  } | null>(null);
  const [totpConfirmCode, setTotpConfirmCode] = useState('');
  const [newRecoveryCodes, setNewRecoveryCodes] = useState<string[] | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  // Offline vault encryption
  const [vaultState, setVaultState] = useState<VaultLockState>(getVaultLockState);
  const [vaultAutoLock, setVaultAutoLock] = useState<VaultAutoLockOption>(
    loadVaultEncryptionMeta()?.autoLock ?? 15
  );
  const [vaultCounts, setVaultCounts] = useState<{ total: number; encrypted: number }>({
    total: 0,
    encrypted: 0,
  });
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultPassphraseConfirm, setVaultPassphraseConfirm] = useState('');
  const [unlockPassphrase, setUnlockPassphrase] = useState('');

  // Safe Link Guard allowlist
  const [trustedDomains, setTrustedDomains] = useState<string[]>(loadTrustedDomains);
  const [domainDraft, setDomainDraft] = useState('');

  // Media proxy quota snapshot
  const [mediaQuota, setMediaQuota] = useState<MediaQuotaSnapshot | null>(null);

  // Confirmation toggles for destructive quick actions
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const [confirmSignOutAll, setConfirmSignOutAll] = useState(false);

  const isStaff =
    effectiveRole === 'owner' || effectiveRole === 'admin' || effectiveRole === 'moderator';
  const providers = getActiveSignInProviders();
  const lastSignInRaw = firebaseAuth.currentUser?.metadata?.lastSignInTime;
  const lastSignInLabel = lastSignInRaw
    ? new Date(lastSignInRaw).toLocaleString()
    : 'Not signed in';

  const flash = useCallback((tone: 'ok' | 'err', text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const refreshCounts = useCallback(async () => {
    const counts = await countEncryptedOfflineItems();
    setVaultCounts(counts);
  }, []);

  useEffect(() => {
    void refreshCounts();
    if (userUid && emailVerified) {
      void loadUserSecuritySummary(userUid).then(setSecSummary);
      void fetchMyMediaQuota().then(setMediaQuota);
    }
    const onVaultChange = () => {
      setVaultState(getVaultLockState());
      setVaultAutoLock(loadVaultEncryptionMeta()?.autoLock ?? 15);
      void refreshCounts();
    };
    const onDomainsChange = () => {
      setTrustedDomains(loadTrustedDomains());
    };
    window.addEventListener('velox:vault-lock-change', onVaultChange);
    window.addEventListener('velox:trusted-domains-changed', onDomainsChange);
    return () => {
      window.removeEventListener('velox:vault-lock-change', onVaultChange);
      window.removeEventListener('velox:trusted-domains-changed', onDomainsChange);
    };
  }, [userUid, emailVerified, refreshCounts]);

  const handleAddPasskey = async () => {
    if (!userUid || !emailVerified) {
      flash('err', 'Sign in with a verified email to add a passkey.');
      return;
    }
    setBusyKey('passkey-add');
    try {
      const next = await registerBrowserPasskey(
        userUid,
        email || '',
        displayName || '',
        passkeyLabel || 'Velox Device Passkey',
        secSummary.passkeys
      );
      setSecSummary((prev) => ({ ...prev, passkeys: next }));
      setPasskeyLabel('');
      flash('ok', 'Passkey added for fresh identity verification.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to register passkey.');
    } finally {
      setBusyKey('');
    }
  };

  const handleRemovePasskey = async (pkId: string) => {
    if (!userUid) return;
    setBusyKey(`pk-${pkId}`);
    try {
      const next = await removeBrowserPasskey(userUid, pkId, secSummary.passkeys);
      setSecSummary((prev) => ({ ...prev, passkeys: next }));
      flash('ok', 'Passkey removed.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to remove passkey.');
    } finally {
      setBusyKey('');
    }
  };

  const handleStartTotp = async () => {
    if (!userUid || !emailVerified) {
      flash('err', 'Sign in with a verified email to set up an authenticator app.');
      return;
    }
    setBusyKey('totp-start');
    try {
      const setup = await startTotpEnrollment();
      setTotpSetup(setup);
      setTotpConfirmCode('');
      setNewRecoveryCodes(null);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not start 2FA setup.');
    } finally {
      setBusyKey('');
    }
  };

  const handleConfirmTotp = async () => {
    if (!userUid || !totpSetup) return;
    setBusyKey('totp-confirm');
    try {
      const res = await confirmTotpEnrollment(
        userUid,
        totpSetup.encryptedSecret,
        totpConfirmCode
      );
      setSecSummary((prev) => ({ ...prev, mfa: res.mfa }));
      setNewRecoveryCodes(res.plainRecoveryCodes);
      setTotpSetup(null);
      setTotpConfirmCode('');
      flash('ok', 'Authenticator app 2FA enabled. Save your recovery codes.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setBusyKey('');
    }
  };

  const handleDisableTotp = async () => {
    if (!userUid) return;
    setBusyKey('totp-disable');
    try {
      await disableTotpEnrollment(userUid);
      setSecSummary((prev) => ({ ...prev, mfa: null }));
      setNewRecoveryCodes(null);
      flash('ok', 'Authenticator app 2FA disabled.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not disable 2FA.');
    } finally {
      setBusyKey('');
    }
  };

  const handleEnableVaultEncryption = async () => {
    if (!isWebCryptoAvailable()) {
      flash('err', 'Browser Web Crypto API is unavailable.');
      return;
    }
    if (vaultPassphrase.length < 8) {
      flash('err', 'Choose a vault passphrase with at least 8 characters.');
      return;
    }
    if (vaultPassphrase !== vaultPassphraseConfirm) {
      flash('err', 'Passphrases do not match.');
      return;
    }
    setBusyKey('vault-enable');
    try {
      const { key } = await createVaultEncryptionKey(vaultPassphrase, vaultAutoLock);
      const migrated = await migrateAllOfflineVideosToEncrypted(key);
      setVaultPassphrase('');
      setVaultPassphraseConfirm('');
      await refreshCounts();
      onVaultChanged?.();
      flash(
        'ok',
        migrated > 0
          ? `Offline vault encrypted (${migrated} existing video(s) protected).`
          : 'Offline vault encryption enabled.'
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not enable vault encryption.');
    } finally {
      setBusyKey('');
    }
  };

  const handleUnlockVault = async () => {
    setBusyKey('vault-unlock');
    try {
      await unlockVaultWithPassphrase(unlockPassphrase);
      setUnlockPassphrase('');
      await refreshCounts();
      onVaultChanged?.();
      flash('ok', 'Offline vault unlocked.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Incorrect passphrase.');
    } finally {
      setBusyKey('');
    }
  };

  const handleDisableVaultEncryption = async () => {
    const key = getActiveVaultKey();
    if (!key) {
      flash('err', 'Unlock the vault first before turning off encryption.');
      return;
    }
    setBusyKey('vault-disable');
    try {
      const count = await migrateAllOfflineVideosToPlaintext(key);
      lockVaultNow();
      saveVaultEncryptionMeta(null);
      await refreshCounts();
      onVaultChanged?.();
      flash(
        'ok',
        count > 0
          ? `Encryption turned off (${count} video(s) decrypted).`
          : 'Vault encryption turned off.'
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to decrypt offline videos.');
    } finally {
      setBusyKey('');
    }
  };

  const handleSignOutEverywhereClick = async () => {
    setBusyKey('signout-all');
    try {
      if (userUid && emailVerified) {
        await broadcastSignOutEverywhere(userUid);
      }
      lockVaultNow();
      setConfirmSignOutAll(false);
      await onSignOutEverywhere();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not sign out all sessions.');
    } finally {
      setBusyKey('');
    }
  };

  const handleClearLocalConfirmed = async () => {
    setBusyKey('clear-local');
    try {
      lockVaultNow();
      await clearAllOfflineVideos().catch(() => {});
      await onClearAllLocalData();
      setTrustedDomains(loadTrustedDomains());
      await refreshCounts();
      setConfirmClearLocal(false);
      flash('ok', 'Local offline library, trusted links, and browser caches cleared.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not clear all local data.');
    } finally {
      setBusyKey('');
    }
  };

  const handleAddDomain = () => {
    if (!domainDraft.trim()) return;
    const next = addTrustedDomain(domainDraft);
    setTrustedDomains(next);
    setDomainDraft('');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
            Account Security Center
          </h1>
          <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
            Review your sign-in status, active protections, staff second-factor methods, and quick
            local privacy actions in one place.
          </p>
        </div>
        {isStaff && onOpenAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-[#00F0FF]/50 bg-[#00F0FF]/12 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/20 transition whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-4 h-4" />
            Open Admin Panel
          </button>
        )}
      </div>

      {notice && (
        <div
          role={notice.tone === 'err' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
            notice.tone === 'ok'
              ? 'border-[#25D366]/45 bg-[#25D366]/10 text-[#9BFFBD]'
              : 'border-[#FF2A6D]/45 bg-[#FF2A6D]/10 text-[#FFB3C9]'
          }`}
        >
          {notice.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Quick Actions */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#8A9BB8]">Quick Actions</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (!userUid) return;
              setConfirmSignOutAll(true);
            }}
            disabled={!userUid || busyKey === 'signout-all'}
            className="min-h-[40px] px-4 inline-flex items-center gap-2 rounded-lg border border-[#FF2A6D]/50 bg-[#FF2A6D]/12 text-xs font-semibold text-[#FF6B9A] hover:bg-[#FF2A6D]/20 disabled:opacity-40 transition"
          >
            <LogOut className="w-4 h-4" />
            Sign Out Everywhere
          </button>
          <button
            type="button"
            onClick={() => {
              lockVaultNow();
              onVaultChanged?.();
              flash('ok', 'Local encrypted vault locked.');
            }}
            disabled={vaultState === 'disabled'}
            className="min-h-[40px] px-4 inline-flex items-center gap-2 rounded-lg border border-[#293858] bg-[#151B2B] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 disabled:opacity-40 transition"
          >
            <Lock className="w-4 h-4 text-[#00F0FF]" />
            Lock Local Data
          </button>
          <button
            type="button"
            onClick={() => setConfirmClearLocal(true)}
            className="min-h-[40px] px-4 inline-flex items-center gap-2 rounded-lg border border-[#293858] bg-[#151B2B] text-xs font-semibold text-[#FFC857] hover:border-[#FFC857]/60 transition"
          >
            <Trash2 className="w-4 h-4" />
            Clear Local Data
          </button>
        </div>

        {confirmSignOutAll && (
          <div className="rounded-lg border border-[#FF2A6D]/45 bg-[#FF2A6D]/10 p-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#FFD1E0]">
              This signs out all open Velox tabs and devices for your account and clears cached local
              data on this browser.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmSignOutAll(false)}
                className="min-h-[34px] px-3 rounded-md border border-[#293858] bg-[#0D111C] text-xs text-[#E6F1FF]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSignOutEverywhereClick()}
                className="min-h-[34px] px-3 rounded-md bg-[#FF2A6D] text-xs font-bold text-white"
              >
                Confirm Sign Out All
              </button>
            </div>
          </div>
        )}

        {confirmClearLocal && (
          <div className="rounded-lg border border-[#FFC857]/45 bg-[#FFC857]/10 p-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#FFE7AD]">
              Deletes offline saved videos, history/queue cache, presets, notes, and trusted link
              domains stored on this browser. Your cloud account stays intact.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearLocal(false)}
                className="min-h-[34px] px-3 rounded-md border border-[#293858] bg-[#0D111C] text-xs text-[#E6F1FF]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleClearLocalConfirmed()}
                className="min-h-[34px] px-3 rounded-md bg-[#FFC857] text-xs font-bold text-[#07080D]"
              >
                Clear This Browser
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Identity & Sign-In Summary */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#00F0FF]" />
          <h2 className="text-sm font-bold text-[#E6F1FF]">Identity &amp; Sign-In</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <p className="text-[11px] text-[#8A9BB8]">Account</p>
            <p className="text-xs font-semibold text-[#E6F1FF] truncate mt-1">
              {email || 'Guest (not signed in)'}
            </p>
            <p className="text-[11px] text-[#00F0FF] mt-0.5">
              Role: {ROLE_META[effectiveRole]?.label || 'Member'}
            </p>
          </div>
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <p className="text-[11px] text-[#8A9BB8]">Sign-In Method</p>
            <p className="text-xs font-semibold text-[#E6F1FF] mt-1">
              {providers.length > 0 ? providers.join(', ') : 'None'}
            </p>
            <p className="text-[11px] text-[#8A9BB8] mt-0.5">12-char min for new passwords</p>
          </div>
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <p className="text-[11px] text-[#8A9BB8]">Email Verification</p>
            <p
              className={`text-xs font-semibold mt-1 ${
                emailVerified ? 'text-[#6BFFB8]' : userUid ? 'text-[#FFC857]' : 'text-[#8A9BB8]'
              }`}
            >
              {emailVerified ? 'Verified' : userUid ? 'Pending verification' : 'Not signed in'}
            </p>
            {userUid && !emailVerified && (
              <div className="flex items-center gap-2 mt-1.5">
                <button
                  type="button"
                  onClick={() => void onResendVerification().then((r) => flash(r.ok ? 'ok' : 'err', r.ok ? 'Verification email sent.' : r.error || 'Could not send email.'))}
                  className="text-[11px] font-semibold text-[#00F0FF] hover:underline"
                >
                  Resend
                </button>
                <button
                  type="button"
                  onClick={() => void onCheckVerification().then((ok) => flash(ok ? 'ok' : 'err', ok ? 'Email verified!' : 'Still unverified.'))}
                  className="text-[11px] font-semibold text-[#C7D4EA] hover:underline"
                >
                  Refresh
                </button>
              </div>
            )}
          </div>
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
            <p className="text-[11px] text-[#8A9BB8]">Last Sign-In</p>
            <p className="font-mono-tabular text-xs font-semibold text-[#E6F1FF] mt-1">
              {lastSignInLabel}
            </p>
          </div>
        </div>
      </section>

      {/* Staff Passkeys & Authenticator App 2FA */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-[#00F0FF]" />
            <h2 className="text-sm font-bold text-[#E6F1FF]">
              Passkeys &amp; Authenticator App 2FA
            </h2>
          </div>
          {isStaff && (
            <span
              className={`text-[11px] font-semibold ${
                secSummary.passkeys.length > 0 || secSummary.mfa?.enabled
                  ? 'text-[#6BFFB8]'
                  : 'text-[#FFC857]'
              }`}
            >
              {secSummary.passkeys.length > 0 || secSummary.mfa?.enabled
                ? 'Second factor active for staff account'
                : 'Recommended for owner, admin & moderator'}
            </span>
          )}
        </div>

        <p className="text-xs text-[#8A9BB8]">
          Changes to user roles or suspension status in the Admin Panel always require fresh
          verification using your Google account, password, passkey, or authenticator code.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Passkeys column */}
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E6F1FF]">Device Passkeys</span>
              <span className="font-mono-tabular text-[11px] text-[#8A9BB8]">
                {secSummary.passkeys.length}/10
              </span>
            </div>

            {secSummary.passkeys.length > 0 && (
              <ul className="space-y-1.5">
                {secSummary.passkeys.map((pk) => (
                  <li
                    key={pk.id}
                    className="flex items-center justify-between gap-2 rounded-md bg-[#0D111C] border border-[#23304C] px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="text-[#E6F1FF] font-medium truncate">{pk.label}</p>
                      <p className="text-[10px] text-[#8A9BB8] font-mono-tabular">
                        Added {new Date(pk.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemovePasskey(pk.id)}
                      disabled={busyKey === `pk-${pk.id}`}
                      aria-label={`Remove ${pk.label}`}
                      className="text-[#FF6B9A] hover:text-[#FF95B6] p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={passkeyLabel}
                onChange={(e) => setPasskeyLabel(e.target.value)}
                placeholder="Label (e.g. MacBook Touch ID)"
                className="flex-1 min-h-[36px] rounded-md bg-[#0D111C] border border-[#23304C] px-2.5 text-xs text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]/60"
              />
              <button
                type="button"
                onClick={() => void handleAddPasskey()}
                disabled={!userUid || !emailVerified || !isWebAuthnSupported() || busyKey === 'passkey-add'}
                className="min-h-[36px] px-3 inline-flex items-center gap-1 rounded-md bg-[#00F0FF] text-xs font-bold text-[#07080D] disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
            {!isWebAuthnSupported() && (
              <p className="text-[11px] text-[#FFC857]">
                Passkeys are unavailable in this browser; use Authenticator App 2FA below.
              </p>
            )}
          </div>

          {/* TOTP column */}
          <div className="rounded-lg bg-[#070910] border border-[#23304C] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E6F1FF] inline-flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-[#00F0FF]" />
                Authenticator App (TOTP)
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  secSummary.mfa?.enabled ? 'text-[#6BFFB8]' : 'text-[#8A9BB8]'
                }`}
              >
                {secSummary.mfa?.enabled ? 'Enabled' : 'Off'}
              </span>
            </div>

            {secSummary.mfa?.enabled && !newRecoveryCodes && (
              <div className="flex items-center justify-between gap-2 text-xs text-[#C7D4EA]">
                <span className="font-mono-tabular">
                  {secSummary.mfa.hashedRecoveryCodes.length} recovery code(s) left
                </span>
                <button
                  type="button"
                  onClick={() => void handleDisableTotp()}
                  disabled={busyKey === 'totp-disable'}
                  className="min-h-[32px] px-2.5 rounded border border-[#FF2A6D]/45 text-[#FF6B9A] text-[11px] font-semibold hover:bg-[#FF2A6D]/10"
                >
                  Disable 2FA
                </button>
              </div>
            )}

            {!secSummary.mfa?.enabled && !totpSetup && (
              <button
                type="button"
                onClick={() => void handleStartTotp()}
                disabled={!userUid || !emailVerified || busyKey === 'totp-start'}
                className="min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-md border border-[#00F0FF]/55 bg-[#00F0FF]/12 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/20 disabled:opacity-40"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Set Up Authenticator App
              </button>
            )}

            {totpSetup && (
              <div className="space-y-2.5">
                <p className="text-[11px] text-[#C7D4EA]">
                  Add this setup key to Google Authenticator, 1Password, or Authy:
                </p>
                <div className="rounded bg-[#0D111C] border border-[#23304C] p-2 font-mono-tabular text-xs text-[#00F0FF] break-all select-all">
                  {totpSetup.secretBase32}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(totpSetup.otpauthUri).catch(() => {});
                      setCopiedUri(true);
                      window.setTimeout(() => setCopiedUri(false), 1800);
                    }}
                    className="min-h-[30px] px-2 inline-flex items-center gap-1 rounded bg-[#151B2B] border border-[#293858] text-[11px] text-[#C7D4EA]"
                  >
                    {copiedUri ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedUri ? 'URI Copied' : 'Copy otpauth URI'}
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={totpConfirmCode}
                    onChange={(e) => setTotpConfirmCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    className="flex-1 min-h-[36px] rounded-md bg-[#0D111C] border border-[#23304C] px-2.5 font-mono-tabular text-xs text-[#E6F1FF]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleConfirmTotp()}
                    disabled={busyKey === 'totp-confirm' || totpConfirmCode.replace(/\D/g, '').length !== 6}
                    className="min-h-[36px] px-3 rounded-md bg-[#00F0FF] text-xs font-bold text-[#07080D] disabled:opacity-40"
                  >
                    Verify
                  </button>
                </div>
              </div>
            )}

            {newRecoveryCodes && (
              <div className="rounded-md border border-[#FFC857]/45 bg-[#FFC857]/10 p-2.5 space-y-2">
                <p className="text-[11px] font-semibold text-[#FFE7AD]">
                  Save these single-use recovery codes now:
                </p>
                <div className="grid grid-cols-2 gap-1 font-mono-tabular text-xs text-[#E6F1FF]">
                  {newRecoveryCodes.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(newRecoveryCodes.join('\n')).catch(() => {});
                    flash('ok', 'Recovery codes copied.');
                  }}
                  className="text-[11px] font-semibold text-[#00F0FF] hover:underline"
                >
                  Copy all codes
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Active Protections: Encrypted Vault, Safe Link Guard, & Media Proxy Quotas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Encrypted Offline Vault */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {vaultState === 'locked' ? (
                <Lock className="w-4 h-4 text-[#FFC857]" />
              ) : (
                <Unlock className="w-4 h-4 text-[#00F0FF]" />
              )}
              <h2 className="text-sm font-bold text-[#E6F1FF]">Encrypted Offline Vault</h2>
            </div>
            <span className="font-mono-tabular text-[11px] text-[#8A9BB8]">
              {vaultCounts.encrypted}/{vaultCounts.total} encrypted
            </span>
          </div>

          {vaultState === 'disabled' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[#8A9BB8]">
                Optionally protect saved offline videos with AES-256 browser encryption and an
                auto-lock timer.
              </p>
              <input
                type="password"
                value={vaultPassphrase}
                onChange={(e) => setVaultPassphrase(e.target.value)}
                placeholder="New vault passphrase (8+ chars)"
                className="w-full min-h-[38px] rounded-md bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF]"
              />
              <input
                type="password"
                value={vaultPassphraseConfirm}
                onChange={(e) => setVaultPassphraseConfirm(e.target.value)}
                placeholder="Confirm vault passphrase"
                className="w-full min-h-[38px] rounded-md bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={vaultAutoLock}
                  onChange={(e) =>
                    setVaultAutoLock(
                      e.target.value === 'hidden'
                        ? 'hidden'
                        : (Number(e.target.value) as VaultAutoLockOption)
                    )
                  }
                  aria-label="Vault auto-lock timer"
                  className="min-h-[38px] rounded-md bg-[#070910] border border-[#23304C] px-2.5 text-xs text-[#E6F1FF]"
                >
                  {AUTO_LOCK_OPTIONS.map((opt) => (
                    <option key={String(opt.value)} value={String(opt.value)}>
                      Auto-lock: {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleEnableVaultEncryption()}
                  disabled={busyKey === 'vault-enable'}
                  className="min-h-[38px] px-4 rounded-md bg-[#00F0FF] text-xs font-bold text-[#07080D] disabled:opacity-40"
                >
                  {busyKey === 'vault-enable' ? 'Encrypting...' : 'Enable Encryption'}
                </button>
              </div>
            </div>
          )}

          {vaultState === 'locked' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[#FFE7AD]">
                Your offline library is locked. Enter your passphrase to decrypt and play saved
                videos.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={unlockPassphrase}
                  onChange={(e) => setUnlockPassphrase(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleUnlockVault();
                  }}
                  placeholder="Enter vault passphrase"
                  className="flex-1 min-h-[38px] rounded-md bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF]"
                />
                <button
                  type="button"
                  onClick={() => void handleUnlockVault()}
                  disabled={busyKey === 'vault-unlock' || !unlockPassphrase}
                  className="min-h-[38px] px-4 rounded-md bg-[#00F0FF] text-xs font-bold text-[#07080D] disabled:opacity-40"
                >
                  Unlock
                </button>
              </div>
            </div>
          )}

          {vaultState === 'unlocked' && (
            <div className="space-y-3">
              <p className="text-xs text-[#6BFFB8]">
                Vault is unlocked in memory for this session. Locking clears the key immediately.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={vaultAutoLock}
                  onChange={(e) => {
                    const next: VaultAutoLockOption =
                      e.target.value === 'hidden'
                        ? 'hidden'
                        : (Number(e.target.value) as VaultAutoLockOption);
                    setVaultAutoLock(next);
                    setVaultAutoLockOption(next);
                  }}
                  aria-label="Vault auto-lock timer"
                  className="min-h-[36px] rounded-md bg-[#070910] border border-[#23304C] px-2.5 text-xs text-[#E6F1FF]"
                >
                  {AUTO_LOCK_OPTIONS.map((opt) => (
                    <option key={String(opt.value)} value={String(opt.value)}>
                      Auto-lock: {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    lockVaultNow();
                    onVaultChanged?.();
                  }}
                  className="min-h-[36px] px-3 rounded-md border border-[#293858] bg-[#151B2B] text-xs font-semibold text-[#E6F1FF]"
                >
                  Lock Now
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisableVaultEncryption()}
                  disabled={busyKey === 'vault-disable'}
                  className="min-h-[36px] px-3 rounded-md border border-[#FF2A6D]/45 text-xs font-semibold text-[#FF6B9A]"
                >
                  Turn Off
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Safe Link Guard Allowlist + Signed Media Proxy Quota */}
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5 space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#00F0FF]" />
                <h2 className="text-sm font-bold text-[#E6F1FF]">Safe Link Guard Allowlist</h2>
              </div>
              <span className="font-mono-tabular text-[11px] text-[#8A9BB8]">
                {trustedDomains.length} trusted
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={domainDraft}
                onChange={(e) => setDomainDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddDomain();
                }}
                placeholder="example.com"
                className="flex-1 min-h-[36px] rounded-md bg-[#070910] border border-[#23304C] px-2.5 text-xs text-[#E6F1FF]"
              />
              <button
                type="button"
                onClick={handleAddDomain}
                className="min-h-[36px] px-3 rounded-md bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#00F0FF]"
              >
                Trust
              </button>
            </div>
            <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
              {trustedDomains.map((dom) => (
                <span
                  key={dom}
                  className="inline-flex items-center gap-1 rounded bg-[#070910] border border-[#23304C] px-2 py-1 text-[11px] font-mono-tabular text-[#C7D4EA]"
                >
                  {dom}
                  <button
                    type="button"
                    onClick={() => setTrustedDomains(removeTrustedDomain(dom))}
                    aria-label={`Remove ${dom}`}
                    className="text-[#8A9BB8] hover:text-[#FF6B9A]"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="border-t border-[#23304C] pt-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#E6F1FF] inline-flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-[#00F0FF]" />
                Signed Media Proxy Quotas
              </h3>
              {userUid && (
                <button
                  type="button"
                  onClick={() => void fetchMyMediaQuota().then(setMediaQuota)}
                  className="text-[11px] text-[#00F0FF] hover:underline"
                >
                  Refresh
                </button>
              )}
            </div>
            {mediaQuota ? (
              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-tabular">
                <div className="rounded bg-[#070910] border border-[#23304C] p-2">
                  <p className="text-[#8A9BB8]">Streams/hr</p>
                  <p className="text-[#E6F1FF] font-semibold">
                    {mediaQuota.streamUsedHour}/{mediaQuota.streamLimitHour}
                  </p>
                </div>
                <div className="rounded bg-[#070910] border border-[#23304C] p-2">
                  <p className="text-[#8A9BB8]">Downloads</p>
                  <p className="text-[#E6F1FF] font-semibold">
                    {mediaQuota.downloadMbToday}/{mediaQuota.downloadLimitMbDay} MB
                  </p>
                </div>
                <div className="rounded bg-[#070910] border border-[#23304C] p-2">
                  <p className="text-[#8A9BB8]">Encodes/hr</p>
                  <p className="text-[#E6F1FF] font-semibold">
                    {mediaQuota.encodeUsedHour}/{mediaQuota.encodeLimitHour}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#8A9BB8]">
                {userUid
                  ? 'Quota telemetry loads after verification.'
                  : 'Sign in to use session-bound stream, download, and clip-encode routes.'}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
