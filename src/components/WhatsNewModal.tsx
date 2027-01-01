import React from 'react';
import { Sparkles } from 'lucide-react';
import { getCurrentAppVersion, WHATS_NEW_ENTRIES } from '../utils/whatsNew';
import { AppDialog } from './AppDialog';

interface WhatsNewModalProps {
  open: boolean;
  onClose: () => void;
}

export const WhatsNewModal: React.FC<WhatsNewModalProps> = ({ open, onClose }) => {
  const entry = WHATS_NEW_ENTRIES[0];
  const version = getCurrentAppVersion();

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      size="md"
      title={`What's new in Velox`}
      subtitle={`Version ${version} · ${entry.date}`}
      icon={<Sparkles className="w-4 h-4" />}
      footer={
        <button
          type="button"
          onClick={onClose}
          className="vx-btn-primary min-h-[40px] px-5 rounded-lg bg-[var(--vx-accent)] text-xs font-bold text-[var(--vx-accent-contrast)] hover:opacity-90 transition whitespace-nowrap"
        >
          Close
        </button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm font-medium text-[var(--vx-text-primary)] leading-relaxed">
          {entry.headline}
        </p>

        <ul className="divide-y divide-[var(--vx-border)] border-t border-b border-[var(--vx-border)]">
          {entry.items.map((item) => (
            <li key={item.title} className="py-3 space-y-0.5">
              <p className="text-xs sm:text-sm font-semibold text-[var(--vx-text-primary)]">
                {item.title}
              </p>
              <p className="text-xs text-[var(--vx-text-muted)] leading-relaxed">
                {item.detail}
              </p>
            </li>
          ))}
        </ul>

        <p className="text-[11px] text-[var(--vx-text-muted)]">
          You can reopen this summary anytime from the Setup Guide.
        </p>
      </div>
    </AppDialog>
  );
};
