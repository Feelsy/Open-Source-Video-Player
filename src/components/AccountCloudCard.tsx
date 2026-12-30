import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudOff,
  Eye,
  EyeOff,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle2,
} from 'lucide-react';
import {
  AdminRole,
  CloudSyncStatus,
  UserAvatarPresetId,
  UserCustomization,
  VeloxUserProfile,
} from '../types';
import { ROLE_META } from '../utils/adminService';
import {
  ACCENT_COLOR_SWATCHES,
  AVATAR_PRESETS,
  getInitials,
  sanitizeDefaultSpeed,
  sanitizeHexColor,
} from '../utils/userCustomization';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ActionableErrorBanner } from './StateViews';

interface AccountCloudCardProps {
  authReady: boolean;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoURL: string | null;
  profile: VeloxUserProfile | null;
  effectiveRole: AdminRole;
  hasAdminAccess: boolean;
  signingIn: boolean;
  authError: string;
  onClearAuthError?: () => void;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: number | null;
  customization: UserCustomization;
  onSignInGoogle: () => void;
  onSignUpEmail: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<{ ok: boolean; needsVerification?: boolean; error?: string }>;
  onSignInEmail: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; needsVerification?: boolean; error?: string }>;
  onResetPassword: (email: string) => Promise<{ ok: boolean; error?: string }>;
  onResendVerification: () => Promise<{ ok: boolean; error?: string }>;
  onCheckVerification: () => Promise<boolean>;
  onSaveCustomization: (next: UserCustomization) => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSignOut: () => void;
  onOpenSecurityCenter?: () => void;
  onOpenAdmin: () => void;
  signOutNotice?: string;
  syncCounts?: {
    queue: number;
    queueLimit: number;
    history: number;
    historyLimit: number;
    presets: number;
    presetsLimit: number;
  };
}

const SPEED_QUICK_PICKS = [0.75, 1, 1.25, 1.5, 2, 3, 4];

function formatSyncTime(ts: number | null): string {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const AccountAvatar: React.FC<{
  displayName: string;
  photoURL?: string;
  avatarPresetId: UserAvatarPresetId;
  sizeClass?: string;
  textClass?: string;
}> = ({
  displayName,
  photoURL,
  avatarPresetId,
  sizeClass = 'w-11 h-11',
  textClass = 'text-sm',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoURL]);

  const preset = AVATAR_PRESETS.find((p) => p.id === avatarPresetId);
  const canShowPhoto = Boolean(photoURL) && !imgFailed;

  if (avatarPresetId === 'none' && canShowPhoto) {
    return (
      <img
        src={photoURL}
        alt={displayName || 'Account avatar'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-[#00F0FF]/45 shrink-0`}
      />
    );
  }
  if (preset) {
    return (
      <div
        aria-hidden="true"
        style={{ background: preset.gradient, color: preset.textColor, borderColor: preset.ring }}
        className={`${sizeClass} ${textClass} rounded-full border font-display font-bold flex items-center justify-center shrink-0 select-none`}
      >
        {getInitials(displayName || 'V')}
      </div>
    );
  }
  if (canShowPhoto) {
    return (
      <img
        src={photoURL}
        alt={displayName || 'Account avatar'}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border border-[#00F0FF]/45 shrink-0`}
      />
    );
  }
  if (displayName) {
    return (
      <div
        aria-hidden="true"
        className={`${sizeClass} ${textClass} rounded-full bg-[#151B2B] border border-[#293858] text-[#00F0FF] font-display font-bold flex items-center justify-center shrink-0 select-none`}
      >
        {getInitials(displayName)}
      </div>
    );
  }
  return <UserCircle2 className={`${sizeClass} text-[#00F0FF] shrink-0`} />;
};

export const AccountCloudCard: React.FC<AccountCloudCardProps> = ({
  authReady,
  email,
  emailVerified,
  displayName,
  photoURL,
  effectiveRole,
  hasAdminAccess,
  signingIn,
  authError,
  onClearAuthError,
  syncStatus,
  lastSyncedAt,
  customization,
  onSignInGoogle,
  onSignUpEmail,
  onSignInEmail,
  onResetPassword,
  onResendVerification,
  onCheckVerification,
  onSaveCustomization,
  onSyncNow,
  onSignOut,
  onOpenSecurityCenter,
  onOpenAdmin,
  signOutNotice,
  syncCounts,
}) => {
  const roleMeta = ROLE_META[effectiveRole];
  const [authTab, setAuthTab] = useState<'google' | 'email'>('google');
  const [emailMode, setEmailMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formNotice, setFormNotice] = useState('');

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [draftName, setDraftName] = useState(customization.displayName || displayName || '');
  const [draftPhoto, setDraftPhoto] = useState(customization.photoURL || photoURL || '');
  const [draftAvatarPreset, setDraftAvatarPreset] = useState<UserAvatarPresetId>(
    customization.avatarPresetId
  );
  const [draftAccent, setDraftAccent] = useState(customization.accentColor);
  const [draftSpeed, setDraftSpeed] = useState(customization.defaultSpeed || 1);
  const [savingCustom, setSavingCustom] = useState(false);
  const [customNotice, setCustomNotice] = useState<{ text: string; tone: 'success' | 'error' } | null>(
    null
  );

  useEffect(() => {
    setDraftName(customization.displayName || displayName || '');
    setDraftPhoto(customization.photoURL || '');
    setDraftAvatarPreset(customization.avatarPresetId);
    setDraftAccent(customization.accentColor);
    setDraftSpeed(customization.defaultSpeed || 1);
  }, [customization, displayName]);

  const effectiveDisplayName = customization.displayName || displayName || email || 'Velox User';
  const effectivePhoto = customization.photoURL || photoURL || '';

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormNotice('');
    if (emailMode === 'reset') {
      const res = await onResetPassword(formEmail);
      if (res.ok) {
        setFormNotice('Password reset email sent. Check your inbox to pick a new password.');
      }
      return;
    }
    if (emailMode === 'signup') {
      const res = await onSignUpEmail(formEmail, formPassword, formName);
      if (res.ok) {
        setFormPassword('');
        setFormNotice(
          res.needsVerification
            ? 'Account created. We sent a verification link to your email so cloud sync can turn on.'
            : 'Account created and ready to sync.'
        );
      }
      return;
    }
    const res = await onSignInEmail(formEmail, formPassword);
    if (res.ok) {
      setFormPassword('');
      if (res.needsVerification) {
        setFormNotice('Signed in. Verify your email address to turn on cloud sync.');
      }
    }
  };

  const handleSaveCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPhoto = draftPhoto.trim();
    if (cleanedPhoto && !/^https?:\/\/.+/i.test(cleanedPhoto)) {
      setCustomNotice({
        text: 'Avatar image URL must start with https:// or http://.',
        tone: 'error',
      });
      return;
    }
    setSavingCustom(true);
    setCustomNotice(null);
    try {
      await onSaveCustomization({
        displayName: draftName.trim() || effectiveDisplayName,
        photoURL: cleanedPhoto,
        avatarPresetId: draftAvatarPreset,
        accentColor: sanitizeHexColor(draftAccent),
        defaultSpeed: sanitizeDefaultSpeed(draftSpeed),
      });
      setCustomNotice({ text: 'Profile customization saved.', tone: 'success' });
    } catch (err) {
      setCustomNotice({
        text: err instanceof Error ? err.message : 'Unable to save customization.',
        tone: 'error',
      });
    } finally {
      setSavingCustom(false);
    }
  };

  const syncLabel =
    syncStatus === 'syncing'
      ? 'Syncing...'
      : syncStatus === 'loading'
        ? 'Loading cloud data...'
        : syncStatus === 'synced'
          ? lastSyncedAt
            ? `Synced ${formatSyncTime(lastSyncedAt)}`
            : 'Synced'
          : syncStatus === 'unverified'
            ? 'Verify email to sync'
            : syncStatus === 'error'
              ? 'Saved locally'
              : 'Local only';

  const syncIcon =
    syncStatus === 'synced' ? (
      <Cloud className="w-3.5 h-3.5 text-[#00FF88] shrink-0" />
    ) : syncStatus === 'unverified' || syncStatus === 'error' ? (
      <CloudOff className="w-3.5 h-3.5 text-[#FCEE0A] shrink-0" />
    ) : (
      <RefreshCw
        className={`w-3.5 h-3.5 text-[#00F0FF] shrink-0 ${
          syncStatus === 'syncing' || syncStatus === 'loading' ? 'animate-spin' : ''
        }`}
      />
    );

  return (
    <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <AccountAvatar
            displayName={effectiveDisplayName}
            photoURL={effectivePhoto}
            avatarPresetId={customization.avatarPresetId}
            sizeClass="w-11 h-11"
          />
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#E6F1FF]">
              Account &amp; Cloud Sync
            </h2>
            {!authReady ? (
              <div
                role="status"
                aria-busy="true"
                aria-label="Checking sign-in session"
                className="mt-1.5 space-y-1.5 max-w-xs"
              >
                <span className="sr-only">Checking sign-in session...</span>
                <div className="vx-skeleton h-3.5 w-48 rounded border border-[#22304A]/60" />
                <div className="vx-skeleton h-3 w-32 rounded border border-[#22304A]/50" />
              </div>
            ) : email ? (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-[#8A9BB8]">
                <span className="text-[#E6F1FF] font-semibold truncate max-w-[200px]">
                  {effectiveDisplayName}
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[240px]">{email}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold whitespace-nowrap ${roleMeta.colorClass}`}>
                  {roleMeta.label}
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs text-[#C7D4EA] whitespace-nowrap">
                  {syncIcon}
                  {syncLabel}
                </span>
              </div>
            ) : (
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1 max-w-xl leading-relaxed">
                Sign in to sync your watch history, settings, speed presets, queue, theme, and
                profile across devices.
              </p>
            )}
          </div>
        </div>

        {email && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {emailVerified && (
              <button
                type="button"
                onClick={() => void onSyncNow()}
                disabled={syncStatus === 'syncing' || syncStatus === 'loading'}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#00F0FF] ${
                    syncStatus === 'syncing' || syncStatus === 'loading' ? 'animate-spin' : ''
                  }`}
                />
                Sync Now
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setCustomNotice(null);
                setCustomizeOpen((prev) => !prev);
              }}
              aria-expanded={customizeOpen}
              className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50 ${
                customizeOpen
                  ? 'bg-[#00F0FF]/14 border-[#00F0FF] text-[#00F0FF]'
                  : 'bg-[#151B2B] border-[#293858] text-[#E6F1FF] hover:border-[#00F0FF]/50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Customize
              {customizeOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {onOpenSecurityCenter && (
              <button
                type="button"
                onClick={onOpenSecurityCenter}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50"
              >
                <Shield className="w-3.5 h-3.5 text-[#00F0FF]" />
                Security
              </button>
            )}
            {hasAdminAccess && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF]/12 border border-[#00F0FF]/50 px-3 text-xs font-semibold text-[#00F0FF] hover:bg-[#00F0FF]/20 transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#C7D4EA] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/50 transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2A6D]/40"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        )}
      </div>

      {/* Signed-Out Auth Flow */}
      {authReady && !email && (
        <div className="pt-5 border-t border-[#1E2A42] space-y-4">
          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#070910] border border-[#23304C]"
            role="tablist"
            aria-label="Sign-in method"
          >
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'google'}
              onClick={() => {
                setAuthTab('google');
                setFormNotice('');
                onClearAuthError?.();
              }}
              className={`min-h-[36px] px-3.5 rounded-md text-xs font-semibold transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50 ${
                authTab === 'google'
                  ? 'bg-[#00F0FF] text-[#07080D]'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              Google
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'email'}
              onClick={() => {
                setAuthTab('email');
                setFormNotice('');
                onClearAuthError?.();
              }}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-md text-xs font-semibold transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/50 ${
                authTab === 'email'
                  ? 'bg-[#00F0FF] text-[#07080D]'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              Email &amp; Password
            </button>
          </div>

          {authTab === 'google' ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <p className="text-xs sm:text-sm text-[#8A9BB8] max-w-md leading-relaxed">
                Fastest way to create your Velox account and sync your history, settings, presets,
                queue, and theme across devices.
              </p>
              <div className="w-full sm:w-auto min-w-[216px] shrink-0">
                <GoogleSignInButton
                  onClick={onSignInGoogle}
                  disabled={!authReady || signingIn}
                  label={signingIn ? 'Signing in...' : 'Continue with Google'}
                />
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-4">
              <div className="flex flex-wrap items-center gap-4 border-b border-[#1E2A42] pb-2">
                {(['signin', 'signup', 'reset'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setEmailMode(mode);
                      setFormNotice('');
                      onClearAuthError?.();
                    }}
                    className={`text-xs font-semibold pb-1 border-b-2 transition whitespace-nowrap shrink-0 ${
                      emailMode === mode
                        ? 'text-[#00F0FF] border-[#00F0FF]'
                        : 'text-[#8A9BB8] border-transparent hover:text-[#E6F1FF]'
                    }`}
                  >
                    {mode === 'signin'
                      ? 'Sign In'
                      : mode === 'signup'
                        ? 'Create Account'
                        : 'Forgot Password'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {emailMode === 'signup' && (
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#C7D4EA]">Display Name</span>
                    <input
                      type="text"
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      maxLength={80}
                      placeholder="Alex Rivera"
                      className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                    />
                  </label>
                )}
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-[#C7D4EA]">Email</span>
                  <input
                    type="email"
                    required
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                  />
                </label>
                {emailMode !== 'reset' && (
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-[#C7D4EA]">Password</span>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={emailMode === 'signup' ? 12 : 6}
                        value={formPassword}
                        onChange={(e) => setFormPassword(e.target.value)}
                        placeholder={emailMode === 'signup' ? 'At least 12 characters' : 'Your password'}
                        autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                        className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] pl-3 pr-10 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#8A9BB8] hover:text-[#E6F1FF]"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </label>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-[#8A9BB8]">
                  {emailMode === 'signup'
                    ? 'A verification link will be sent before cloud sync starts.'
                    : emailMode === 'reset'
                      ? 'Enter your account email to receive a reset link.'
                      : 'Load your synced history, presets, queue, and theme.'}
                </p>
                <button
                  type="submit"
                  disabled={signingIn}
                  className="min-h-[40px] px-4 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {signingIn
                    ? 'Working...'
                    : emailMode === 'signup'
                      ? 'Create Account'
                      : emailMode === 'reset'
                        ? 'Send Reset Link'
                        : 'Sign In'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Email Verification Notice */}
      {email && !emailVerified && (
        <div className="pt-4 border-t border-[#1E2A42] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#FCEE0A]">
              Verify your email to turn on cloud sync
            </p>
            <p className="text-xs text-[#8A9BB8] mt-0.5 leading-relaxed">
              Your data is saved locally for now. Open the verification link sent to {email}, then
              refresh.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={signingIn}
              onClick={async () => {
                const res = await onResendVerification();
                if (res.ok) setFormNotice(`Verification email resent to ${email}.`);
              }}
              className="min-h-[38px] px-3 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#FCEE0A]/60 transition whitespace-nowrap shrink-0"
            >
              Resend Email
            </button>
            <button
              type="button"
              disabled={signingIn}
              onClick={async () => {
                const verified = await onCheckVerification();
                setFormNotice(
                  verified
                    ? 'Email verified! Cloud sync is now active.'
                    : 'Not verified yet. Open the link in your inbox and try again.'
                );
              }}
              className="min-h-[38px] px-3 rounded-lg bg-[#FCEE0A] text-xs font-bold text-[#07080D] hover:opacity-90 transition whitespace-nowrap shrink-0"
            >
              Refresh Status
            </button>
          </div>
        </div>
      )}

      {/* Inline Profile Customization Drawer */}
      {email && customizeOpen && (
        <form
          onSubmit={(e) => void handleSaveCustom(e)}
          className="pt-5 border-t border-[#1E2A42] space-y-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[#E6F1FF]">
              Profile Customization
            </h3>
            <span className="text-xs text-[#8A9BB8]">
              {emailVerified ? 'Syncs across your devices' : 'Saved locally until email is verified'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#C7D4EA]">Display Name</span>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                maxLength={80}
                placeholder="Your display name"
                className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#C7D4EA]">
                Avatar Image URL{' '}
                <span className="text-[#8A9BB8] font-normal">(optional HTTPS)</span>
              </span>
              <input
                type="url"
                value={draftPhoto}
                onChange={(e) => {
                  setDraftPhoto(e.target.value);
                  if (e.target.value.trim()) setDraftAvatarPreset('none');
                }}
                placeholder="https://..."
                className="w-full min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </label>
          </div>

          {/* Avatar Style Selector */}
          <div className="space-y-2 pt-4 border-t border-[#1E2A42]">
            <p className="text-xs font-medium text-[#C7D4EA]">Avatar Style</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDraftAvatarPreset('none')}
                className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition whitespace-nowrap shrink-0 ${
                  draftAvatarPreset === 'none'
                    ? 'bg-[#00F0FF]/14 border-[#00F0FF] text-[#E6F1FF]'
                    : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                }`}
              >
                <AccountAvatar
                  displayName={draftName || effectiveDisplayName}
                  photoURL={draftPhoto || photoURL || ''}
                  avatarPresetId="none"
                  sizeClass="w-6 h-6"
                  textClass="text-[10px]"
                />
                Photo / Initials
              </button>
              {AVATAR_PRESETS.map((preset) => {
                const active = draftAvatarPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setDraftAvatarPreset(preset.id)}
                    aria-pressed={active}
                    className={`min-h-[40px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#00F0FF]/14 border-[#00F0FF] text-[#E6F1FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                    }`}
                  >
                    <span
                      style={{ background: preset.gradient, color: preset.textColor }}
                      className="w-6 h-6 rounded-full text-[10px] font-display font-bold flex items-center justify-center shrink-0"
                    >
                      {getInitials(draftName || effectiveDisplayName)}
                    </span>
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Speed & Accent side-by-side */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#1E2A42]">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#C7D4EA]">Default Playback Speed</p>
                <span className="font-mono-tabular text-xs font-bold text-[#00F0FF]">
                  {draftSpeed.toFixed(draftSpeed >= 10 ? 0 : 2)}x
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {SPEED_QUICK_PICKS.map((spd) => {
                  const active = Math.abs(draftSpeed - spd) < 0.01;
                  return (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setDraftSpeed(spd)}
                      className={`min-h-[34px] px-2.5 rounded-md font-mono-tabular text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                          : 'bg-[#070910] border-[#23304C] text-[#C7D4EA] hover:border-[#00F0FF]/50'
                      }`}
                    >
                      {spd}x
                    </button>
                  );
                })}
              </div>
              <input
                type="range"
                min={0.25}
                max={20}
                step={0.25}
                value={draftSpeed}
                onChange={(e) => setDraftSpeed(sanitizeDefaultSpeed(Number(e.target.value)))}
                aria-label="Default playback speed slider"
                className="w-full accent-[#00F0FF]"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[#C7D4EA]">Custom Accent Color</p>
                {draftAccent && (
                  <button
                    type="button"
                    onClick={() => setDraftAccent('')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A9BB8] hover:text-[#E6F1FF] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_COLOR_SWATCHES.map((sw) => {
                  const active = sanitizeHexColor(draftAccent) === sw.hex;
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setDraftAccent(sw.hex)}
                      title={sw.label}
                      aria-label={`Select accent color ${sw.label}`}
                      aria-pressed={active}
                      style={{ backgroundColor: sw.hex }}
                      className={`w-8 h-8 rounded-full border-2 flex items-center justify-center transition ${
                        active ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
                      }`}
                    >
                      {active && <Check className="w-4 h-4 text-[#07080D]" />}
                    </button>
                  );
                })}
                <label className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-[11px] text-[#C7D4EA] cursor-pointer hover:border-[#293858]">
                  <span>Custom</span>
                  <input
                    type="color"
                    value={sanitizeHexColor(draftAccent) || '#00F0FF'}
                    onChange={(e) => setDraftAccent(e.target.value.toUpperCase())}
                    aria-label="Pick custom accent color"
                    className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#1E2A42]">
            <p
              className={`text-xs ${
                customNotice?.tone === 'error' ? 'text-[#FF6B9A]' : 'text-[#00F0FF]'
              }`}
              role={customNotice?.tone === 'error' ? 'alert' : 'status'}
            >
              {customNotice?.text || ''}
            </p>
            <button
              type="submit"
              disabled={savingCustom}
              className="min-h-[40px] px-4 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {savingCustom ? 'Saving...' : 'Save Customization'}
            </button>
          </div>
        </form>
      )}

      {syncCounts && email && emailVerified && (
        <div className="pt-3 border-t border-[#1E2A42] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8A9BB8]">
          <span>
            Cloud sync stores up to{' '}
            <span className="font-mono-tabular text-[#C7D4EA]">{syncCounts.queueLimit}</span> queue items,{' '}
            <span className="font-mono-tabular text-[#C7D4EA]">{syncCounts.historyLimit}</span> history items, and{' '}
            <span className="font-mono-tabular text-[#C7D4EA]">{syncCounts.presetsLimit}</span> presets.
          </span>
          {(syncCounts.queue > syncCounts.queueLimit ||
            syncCounts.history > syncCounts.historyLimit ||
            syncCounts.presets > syncCounts.presetsLimit) && (
            <span className="font-mono-tabular text-[#FCEE0A]">
              Local exceeds cloud cap ({syncCounts.queue}/{syncCounts.queueLimit} queue · {syncCounts.history}/{syncCounts.historyLimit} history · {syncCounts.presets}/{syncCounts.presetsLimit} presets)
            </span>
          )}
        </div>
      )}

      {signOutNotice && !email && (
        <p className="text-xs text-[#00F0FF] pt-3 border-t border-[#1E2A42]" role="status">
          {signOutNotice}
        </p>
      )}

      {formNotice && (
        <p className="text-xs text-[#C7D4EA] pt-3 border-t border-[#1E2A42]" role="status">
          {formNotice}
        </p>
      )}

      {authError && (
        <ActionableErrorBanner
          compact
          error={authError}
          title="Account & sign-in notice"
          hint="Use Google Sign-In for instant access, or enable Email/Password in your Firebase Console."
        />
      )}
    </section>
  );
};
