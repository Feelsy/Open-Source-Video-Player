import React from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { ActionableErrorBanner } from '../StateViews';

interface AdminReauthModalProps {
  open: boolean;
  actionTitle: string;
  actionDescription: string;
  userEmail: string;
  busy: boolean;
  errorMsg: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const AdminReauthModal: React.FC<AdminReauthModalProps> = ({
  open,
  actionTitle,
  actionDescription,
  userEmail,
  busy,
  errorMsg,
  onConfirm,
  onCancel,
}) => {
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
                Verify Identity to Continue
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
          {actionDescription} Re-verify with <span className="text-[#E6F1FF]">{userEmail}</span> to confirm this change. Once verified, follow-up actions stay unlocked for 5 minutes.
        </p>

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
            onClick={onConfirm}
            disabled={busy}
            className="rounded-lg min-h-[40px] px-4 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busy ? 'Verifying...' : 'Verify with Google & Continue'}
          </button>
        </div>
      </div>
    </div>
  );
};
