import React from 'react';
import { LogOut, ShieldCheck, UserCircle2 } from 'lucide-react';
import { AdminRole, VeloxUserProfile } from '../types';
import { ROLE_META } from '../utils/adminService';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ActionableErrorBanner } from './StateViews';

interface AccountCloudCardProps {
  authReady: boolean;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  profile: VeloxUserProfile | null;
  effectiveRole: AdminRole;
  hasAdminAccess: boolean;
  signingIn: boolean;
  authError: string;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAdmin: () => void;
}

export const AccountCloudCard: React.FC<AccountCloudCardProps> = ({
  authReady,
  email,
  displayName,
  photoURL,
  effectiveRole,
  hasAdminAccess,
  signingIn,
  authError,
  onSignIn,
  onSignOut,
  onOpenAdmin,
}) => {
  const roleMeta = ROLE_META[effectiveRole];

  return (
    <section className="vx-panel rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          {photoURL ? (
            <img
              src={photoURL}
              alt={displayName || 'Account avatar'}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-[#00F0FF]/40 shrink-0"
            />
          ) : (
            <UserCircle2 className="w-10 h-10 text-[#00F0FF] shrink-0" />
          )}
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#E6F1FF]">
              Account &amp; Cloud Access
            </h2>
            {!authReady ? (
              <p className="text-xs text-[#8A9BB8] mt-1">Checking sign-in session...</p>
            ) : email ? (
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-0.5 truncate">
                <span className="text-[#E6F1FF] font-medium">{displayName || email}</span>
                {' · '}
                <span>{email}</span>
                {' · '}
                <span className={`font-semibold ${roleMeta.colorClass}`}>{roleMeta.label}</span>
              </p>
            ) : (
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1 max-w-xl">
                Sign in with your Google account to sync your role permissions and unlock the Admin Access Panel if authorized.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
          {!email ? (
            <div className="w-full sm:w-auto min-w-[210px]">
              <GoogleSignInButton
                onClick={onSignIn}
                disabled={!authReady || signingIn}
                label={signingIn ? 'Signing in...' : 'Sign in with Google'}
              />
            </div>
          ) : (
            <>
              {hasAdminAccess && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="vx-btn-cyber vx-chamfer-sm min-h-[42px] inline-flex items-center gap-1.5 px-4 text-xs font-bold uppercase whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Open Admin Panel
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="vx-btn-dashed vx-chamfer-sm min-h-[42px] inline-flex items-center gap-1.5 px-3.5 text-xs font-bold uppercase whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </>
          )}
        </div>
      </div>

      {authError && (
        <div className="mt-4">
          <ActionableErrorBanner
            compact
            error={authError}
            title="Account sync error"
            hint="Verify pop-ups are allowed for this site and try signing in again."
          />
        </div>
      )}
    </section>
  );
};
