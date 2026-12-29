import React from 'react';
import { ArrowLeft, Lock, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AdminRole } from '../../types';
import { ROLE_META } from '../../utils/adminService';
import { GoogleSignInButton } from '../GoogleSignInButton';
import { ActionableErrorBanner } from '../StateViews';

export type AdminGateMode = 'loading' | 'signed-out' | 'restricted' | 'locked';

interface AdminAccessGateProps {
  mode: AdminGateMode;
  userEmail: string | null;
  effectiveRole: AdminRole;
  busy: boolean;
  errorMsg: string;
  lockReason?: string;
  onSignIn: () => void;
  onUnlock: () => void;
  onSwitchAccount: () => void;
  onSignOut: () => void;
  onReturnToPlayer: () => void;
}

export const AdminAccessGate: React.FC<AdminAccessGateProps> = ({
  mode,
  userEmail,
  effectiveRole,
  busy,
  errorMsg,
  lockReason,
  onSignIn,
  onUnlock,
  onSwitchAccount,
  onSignOut,
  onReturnToPlayer,
}) => {
  if (mode === 'loading') {
    return (
      <div className="max-w-lg mx-auto py-12">
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-6 sm:p-8 text-center">
          <p className="font-display text-base font-bold text-[#E6F1FF]">
            Checking authorization...
          </p>
          <p className="text-xs text-[#8A9BB8] mt-1.5">
            Verifying your Google session and role permissions.
          </p>
        </section>
      </div>
    );
  }

  if (mode === 'signed-out') {
    return (
      <div className="max-w-lg mx-auto py-8 sm:py-14">
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-6 h-6 text-[#00F0FF] shrink-0 mt-0.5" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#E6F1FF]">
                Admin Sign-In Required
              </h1>
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1.5 leading-relaxed">
                This workspace is restricted to authorized Velox operators. Sign in with your verified Google account to continue.
              </p>
            </div>
          </div>

          {errorMsg && (
            <ActionableErrorBanner
              compact
              error={errorMsg}
              title="Sign-in failed"
              hint="Make sure pop-ups are allowed for this site and try again."
            />
          )}

          <div className="space-y-3 pt-1">
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={busy}
              label={busy ? 'Signing in...' : 'Sign in with Google'}
            />
            <button
              type="button"
              onClick={onReturnToPlayer}
              className="rounded-lg w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Speed Lab
            </button>
          </div>

          <p className="text-xs text-[#6B7E9D]">
            Shortcut: press <span className="font-mono-tabular text-[#8A9BB8]">Ctrl+Shift+A</span>{' '}
            or visit <span className="font-mono-tabular text-[#8A9BB8]">#admin</span> anytime.
          </p>
        </section>
      </div>
    );
  }

  if (mode === 'restricted') {
    const roleLabel = ROLE_META[effectiveRole].label;
    return (
      <div className="max-w-lg mx-auto py-8 sm:py-14">
        <section className="rounded-xl bg-[#0D111C] border border-[#FF2A6D]/35 p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-[#FF6B9A] shrink-0 mt-0.5" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#E6F1FF]">
                Access Restricted
              </h1>
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1.5 leading-relaxed">
                Signed in as <span className="text-[#E6F1FF] font-medium">{userEmail}</span> ({roleLabel}). This account does not have permission to open the Admin Access Panel.
              </p>
            </div>
          </div>

          {errorMsg && (
            <ActionableErrorBanner
              compact
              error={errorMsg}
              title="Account error"
            />
          )}

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={onSwitchAccount}
              disabled={busy}
              className="rounded-lg flex-1 min-h-[42px] px-4 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors whitespace-nowrap shrink-0"
            >
              Switch Account
            </button>
            <button
              type="button"
              onClick={onReturnToPlayer}
              className="rounded-lg flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Speed Lab
            </button>
          </div>
        </section>
      </div>
    );
  }

  // mode === 'locked'
  return (
    <div className="max-w-lg mx-auto py-8 sm:py-14">
      <section className="rounded-xl bg-[#0D111C] border border-[#FCEE0A]/35 p-6 sm:p-8 space-y-5">
        <div className="flex items-start gap-3">
          <Lock className="w-6 h-6 text-[#FCEE0A] shrink-0 mt-0.5" />
          <div>
            <h1 className="font-display text-xl font-bold text-[#E6F1FF]">
              Admin Session Locked
            </h1>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1.5 leading-relaxed">
              {lockReason ||
                'Your Admin workspace was locked for security. Re-verify your Google account to resume.'}
            </p>
            {userEmail && (
              <p className="text-xs text-[#8A9BB8] mt-2">
                Active account: <span className="text-[#E6F1FF] font-medium">{userEmail}</span>
              </p>
            )}
          </div>
        </div>

        {errorMsg && (
          <ActionableErrorBanner
            compact
            error={errorMsg}
            title="Verification failed"
            hint="Confirm the pop-up with the same Google account shown above."
          />
        )}

        <div className="space-y-3 pt-1">
          <button
            type="button"
            onClick={onUnlock}
            disabled={busy}
            className="rounded-lg w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-4 h-4" />
            {busy ? 'Verifying with Google...' : 'Verify with Google to Unlock'}
          </button>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onReturnToPlayer}
              className="rounded-lg flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Player
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="rounded-lg min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 text-xs font-semibold border border-[#23304C] bg-[#070910] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#293858] transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
