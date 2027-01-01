import React, { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface CollapsibleSectionProps {
  id?: string;
  title: React.ReactNode;
  summary?: React.ReactNode;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  storageKey?: string;
  headerActions?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  className?: string;
  contentClassName?: string;
  compact?: boolean;
  children: React.ReactNode;
}

function readStoredOpen(storageKey: string | undefined, fallback: boolean): boolean {
  if (!storageKey || typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage read errors
  }
  return fallback;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  id,
  title,
  summary,
  icon,
  defaultOpen = false,
  storageKey,
  headerActions,
  open: controlledOpen,
  onOpenChange,
  className = '',
  contentClassName = '',
  compact = false,
  children,
}) => {
  const [internalOpen, setInternalOpen] = useState<boolean>(() =>
    readStoredOpen(storageKey, defaultOpen)
  );

  const isControlled = typeof controlledOpen === 'boolean';
  const isOpen = isControlled ? controlledOpen : internalOpen;

  useEffect(() => {
    if (!storageKey || isControlled) return;
    try {
      window.localStorage.setItem(storageKey, isOpen ? 'true' : 'false');
    } catch {
      // Ignore storage write errors
    }
  }, [storageKey, isOpen, isControlled]);

  const toggle = () => {
    const next = !isOpen;
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  const panelId = id ? `${id}-content` : undefined;

  return (
    <section
      id={id}
      className={`rounded-xl bg-[#0D111C] border transition-colors ${
        isOpen ? 'border-[#293858]' : 'border-[#23304C] hover:border-[#293858]'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          aria-controls={panelId}
          className={`flex-1 min-w-0 flex items-center justify-between gap-3 text-left transition ${
            compact ? 'min-h-[44px] px-3.5 py-2.5' : 'min-h-[50px] px-4 sm:px-5 py-3'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            {icon && <span className="shrink-0 text-[#00F0FF]">{icon}</span>}
            <span className="min-w-0 flex flex-col sm:flex-row sm:items-baseline sm:gap-2.5">
              <span
                className={`font-display font-bold text-[#E6F1FF] truncate ${
                  compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
                }`}
              >
                {title}
              </span>
              {summary && (
                <span className="text-[11px] text-[#8A9BB8] font-mono-tabular truncate">
                  {summary}
                </span>
              )}
            </span>
          </span>

          <ChevronDown
            className={`w-4 h-4 text-[#8A9BB8] shrink-0 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-[#00F0FF]' : ''
            }`}
          />
        </button>

        {headerActions && (
          <div className="pr-3 shrink-0 flex items-center gap-1.5">{headerActions}</div>
        )}
      </div>

      {isOpen && (
        <div
          id={panelId}
          className={`border-t border-[#1E2A42] ${
            compact ? 'p-3.5' : 'p-4 sm:p-5'
          } ${contentClassName}`}
        >
          {children}
        </div>
      )}
    </section>
  );
};
