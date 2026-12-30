import React, { useState } from 'react';
import { Fingerprint, KeyRound, Lock, ShieldCheck, Smartphone, X } from 'lucide-react';
import { ActionableErrorBanner } from '../StateViews';

export type ReauthMethod = 'google' | 'password' | 'passkey' | 'totp';

interface AdminReauthModalProps {
  open: boolean;
  actionTitle: string;
  actionDescription: string;
  userEmail: string;
  busy: boolean;
  errorMsg: string;
  requireFresh?: boolean;
  hasGoogleProvider?: boolean;
  hasPasswordProvider?: boolean;
  hasPasskey?: boolean;
  hasTotp?: boolean;
  onConfirmMethod: (method: ReauthMethod, secretInput?: string) => void;
  onCancel: () => void;
}

export const AdminReauthModal: React.FC<AdminReauthModalProps> = ({
  open,
  actionTitle,
  actionDescription,
  userEmail,
  busy,
  errorMsg,
  requireFresh = false,
  hasGoogleProvider = true,
  hasPasswordProvider = false,
  hasPasskey = false,
  hasTotp = false,
  onConfirmMethod,
  onCancel,
}) => {
  const [selectedTab, setSelectedTab] = useState<'primary' | 'passkey' | 'totp' | 'password'>(
    hasPasskey ? 'passkey' : hasTotp ? 'totp' : hasPasswordProvider && !hasGoogleProvider ? 'password' : 'primary'
  );
  const [totpCode, setTotpCode] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vx-reauth-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[#23304C] p-5 sm:p-6 space-y-4 bg-[#0D111C] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldCheck className="w-6 h-6 text-[#FF6B9A] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2 id="vx-reauth-title" className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
                {requireFresh ? 'Fresh Sign-In Required' : 'Verify Identity to Continue'}
              </h2>
              <p className="text-xs text-[#8A9BB8] mt-1">
                Sensitive change: <span className="text-[#E6F1FF] font-semibold">{actionTitle}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Cancel verification"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md border border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-[#8A9BB8] leading-relaxed">
          {actionDescription}{' '}
          {requireFresh
            ? `Always confirm freshly as ${userEmail} before changing account roles or status.`
            : `Confirm as ${userEmail} to continue.`}
        </p>

        {/* Method Selector */}
        <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-[#070910] border border-[#23304C]">
          {hasGoogleProvider && (
            <button
              type="button"
              onClick={() => setSelectedTab('primary')}
              className={`min-h-[34px] px-2.5 inline-flex items-center gap-1.5 rounded text-[11px] font-semibold transition ${
                selectedTab === 'primary'
                  ? 'bg-[#00F0FF] text-[#07080D]'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              Google
            </button>
          )}
          {hasPasswordProvider && (
            <button
              type="button"
              onClick={() => setSelectedTab('password')}
              className={`min-h-[34px] px-2.5 inline-flex items-center gap-1.5 rounded text-[11px] font-semibold transition ${
                selectedTab === 'password'
                  ? 'bg-[#00F0FF] text-[#07080D]'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              Password
            </button>
          )}
          {hasPasskey && (
            <button
              type="button"
              onClick={() => setSelectedTab('passkey')}
              className={`min-h-[34px] px-2.5 inline-flex items-center gap-1.5 rounded text-[11px] font-semibold transition ${
                selectedTab === 'passkey'
                  ? 'bg-[#00F0FF] text-[#07080D]'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <Fingerprint className="w-3.5 h-3.5" />
              Passkey
            </button>
          )}
          {hasTotp && (
            <button
              type="button"
              onClick={() => setSelectedTab('totp')}
              className={`min-h-[34px] px-2.5 inline-flex items-center gap-1.5 rounded text-[11px] font-semibold transition ${
                selectedTab === 'totp'
                  ? 'bg-[#00F0FF] text-[#07080D]'
                  : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              2FA Code
            </button>
          )}
        </div>

        {selectedTab === 'password' && (
          <div className="space-y-1.5">
            <label htmlFor="vx-reauth-pw" className="text-xs text-[#C7D4EA] font-medium">
              Current Password
            </label>
            <input
              id="vx-reauth-pw"
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]/60"
            />
          </div>
        )}

        {selectedTab === 'totp' && (
          <div className="space-y-1.5">
            <label htmlFor="vx-reauth-totp" className="text-xs text-[#C7D4EA] font-medium">
              6-digit Authenticator Code or Recovery Code
            </label>
            <input
              id="vx-reauth-totp"
              type="text"
              inputMode="numeric"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="123456 or ABCD-EF12"
              className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 font-mono-tabular text-sm tracking-wider text-[#E6F1FF] focus:outline-none focus:border-[#00F0FF]/60"
            />
          </div>
        )}

        {errorMsg && (
          <ActionableErrorBanner
            compact
            error={errorMsg}
            title="Re-verification failed"
          />
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg min-h-[40px] px-4 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedTab === 'password') {
                onConfirmMethod('password', passwordInput);
              } else if (selectedTab === 'totp') {
                onConfirmMethod('totp', totpCode);
              } else if (selectedTab === 'passkey') {
                onConfirmMethod('passkey');
              } else {
                onConfirmMethod('google');
              }
            }}
            disabled={
              busy ||
              (selectedTab === 'password' && !passwordInput) ||
              (selectedTab === 'totp' && !totpCode.trim())
            }
            className="rounded-lg min-h-[40px] px-4 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busy
              ? 'Verifying...'
              : selectedTab === 'passkey'
                ? 'Verify Passkey & Continue'
                : selectedTab === 'totp'
                  ? 'Verify Code & Continue'
                  : selectedTab === 'password'
                    ? 'Confirm Password & Continue'
                    : 'Verify with Google & Continue'}
          </button>
        </div>
      </div>
    </div>
  );
};
