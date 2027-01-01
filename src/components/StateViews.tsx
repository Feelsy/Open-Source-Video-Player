import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  RotateCcw,
  WifiOff,
  X,
} from 'lucide-react';
import { addBreadcrumb, buildRecoveryReport } from '../utils/reliabilityLog';

export type EmptyVisualKind =
  | 'presets'
  | 'rules'
  | 'queue'
  | 'bookmarks'
  | 'history'
  | 'clips'
  | 'notes'
  | 'chapters'
  | 'offline'
  | 'extensions'
  | 'shared'
  | 'chat'
  | 'playlists'
  | 'filter';

export type ErrorVisualKind =
  | 'sync'
  | 'network'
  | 'media'
  | 'auth'
  | 'generic'
  | 'not-found';

export interface StateAction {
  label: string;
  onClick: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  icon?: React.ReactNode;
  disabled?: boolean;
}

const EmptyVisualSvg: React.FC<{ kind: EmptyVisualKind }> = ({ kind }) => {
  // Theme-reactive geometric line-art adapting to every theme, Daylight, High-Contrast & custom accents
  const surface = 'var(--vx-svg-surface)';
  const deep = 'var(--vx-surface-deep)';
  const stroke = 'var(--vx-svg-stroke)';
  const accent = 'var(--vx-accent)';
  const muted = 'var(--vx-svg-muted)';
  const soft = 'var(--vx-text-soft)';

  switch (kind) {
    case 'presets':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <rect x="6" y="8" width="16" height="16" rx="4" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <rect x="26" y="8" width="16" height="16" rx="4" fill={surface} stroke={accent} strokeWidth="1.5" />
          <rect x="46" y="8" width="16" height="16" rx="4" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <rect x="66" y="8" width="16" height="16" rx="4" fill={surface} stroke={stroke} strokeWidth="1.5" strokeDasharray="3 2" />
          <line x1="12" y1="38" x2="76" y2="38" stroke={stroke} strokeWidth="3" strokeLinecap="round" />
          <line x1="12" y1="38" x2="40" y2="38" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <rect x="35" y="32" width="10" height="12" rx="2" fill={accent} />
        </svg>
      );
    case 'rules':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <circle cx="44" cy="28" r="19" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <ellipse cx="44" cy="28" rx="9" ry="19" fill="none" stroke={stroke} strokeWidth="1.3" />
          <line x1="25" y1="28" x2="63" y2="28" stroke={stroke} strokeWidth="1.3" />
          <circle cx="62" cy="16" r="8" fill={deep} stroke={accent} strokeWidth="1.5" />
          <path d="M58.5 16l2.3 2.3 4.5-4.6" fill="none" stroke={accent} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'queue':
    case 'bookmarks':
    case 'playlists':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <rect x="12" y="9" width="64" height="11" rx="3" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <rect x="12" y="23" width="64" height="11" rx="3" fill={surface} stroke={accent} strokeWidth="1.3" strokeOpacity="0.7" />
          <rect x="12" y="37" width="48" height="11" rx="3" fill={surface} stroke={stroke} strokeWidth="1.5" strokeDasharray="3 2" />
          <polygon points="18,26 18,31 23,28.5" fill={accent} />
          <line x1="28" y1="14.5" x2="54" y2="14.5" stroke={muted} strokeWidth="2" strokeLinecap="round" />
          <line x1="28" y1="28.5" x2="62" y2="28.5" stroke={soft} strokeWidth="2" strokeLinecap="round" strokeOpacity="0.65" />
        </svg>
      );
    case 'history':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <circle cx="44" cy="28" r="19" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <path d="M44 17v11l7.5 4.5" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M25 18.5a21 21 0 0 1 6-6" fill="none" stroke={muted} strokeWidth="1.5" strokeLinecap="round" />
          <polyline points="23,12 24.5,19 31,17.5" fill="none" stroke={muted} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'clips':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <rect x="10" y="13" width="68" height="30" rx="5" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <rect x="26" y="13" width="36" height="30" fill={accent} fillOpacity="0.14" stroke={accent} strokeWidth="1.5" />
          <line x1="26" y1="8" x2="26" y2="48" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <line x1="62" y1="8" x2="62" y2="48" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <polygon points="41,23 41,33 50,28" fill={accent} />
        </svg>
      );
    case 'notes':
    case 'chapters':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <rect x="18" y="8" width="52" height="40" rx="5" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <line x1="26" y1="19" x2="40" y2="19" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="45" y1="19" x2="62" y2="19" stroke={muted} strokeWidth="2" strokeLinecap="round" />
          <line x1="26" y1="29" x2="36" y2="29" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.7" />
          <line x1="41" y1="29" x2="58" y2="29" stroke={muted} strokeWidth="2" strokeLinecap="round" />
          <line x1="26" y1="39" x2="50" y2="39" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeDasharray="3 2" />
        </svg>
      );
    case 'offline':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <rect x="16" y="30" width="56" height="16" rx="4" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <circle cx="62" cy="38" r="2.2" fill={accent} />
          <line x1="44" y1="8" x2="44" y2="26" stroke={accent} strokeWidth="2.2" strokeLinecap="round" />
          <polyline points="37,20 44,27 51,20" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'extensions':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <rect x="18" y="14" width="22" height="22" rx="4" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <rect x="46" y="14" width="22" height="22" rx="4" fill={surface} stroke={accent} strokeWidth="1.5" strokeDasharray="4 3" />
          <line x1="57" y1="20" x2="57" y2="30" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <line x1="52" y1="25" x2="62" y2="25" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <line x1="18" y1="44" x2="68" y2="44" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case 'shared':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <circle cx="22" cy="28" r="7" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <circle cx="66" cy="16" r="7" fill={surface} stroke={accent} strokeWidth="1.5" />
          <circle cx="66" cy="40" r="7" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <line x1="28.5" y1="26" x2="59.5" y2="18" stroke={accent} strokeWidth="1.5" strokeDasharray="3 2" />
          <line x1="28.5" y1="30" x2="59.5" y2="38" stroke={stroke} strokeWidth="1.5" />
        </svg>
      );
    case 'chat':
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <path d="M16 12h42a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H34l-10 8v-8h-8a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4z" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <line x1="24" y1="21" x2="50" y2="21" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          <line x1="24" y1="29" x2="42" y2="29" stroke={muted} strokeWidth="2" strokeLinecap="round" />
          <circle cx="70" cy="20" r="5" fill={surface} stroke={accent} strokeWidth="1.5" />
        </svg>
      );
    case 'filter':
    default:
      return (
        <svg viewBox="0 0 88 56" className="w-[88px] h-[56px]" aria-hidden="true">
          <circle cx="40" cy="25" r="14" fill={surface} stroke={stroke} strokeWidth="1.5" />
          <line x1="50" y1="35" x2="62" y2="47" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          <line x1="34" y1="25" x2="46" y2="25" stroke={muted} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
  }
};

export const EmptyStateCard: React.FC<{
  visual: EmptyVisualKind;
  title: string;
  description: string;
  actions?: StateAction[];
  compact?: boolean;
  className?: string;
}> = ({ visual, title, description, actions = [], compact = false, className = '' }) => {
  return (
    <div
      className={`rounded-xl bg-[var(--vx-surface)] border border-[var(--vx-border)] flex flex-col items-center justify-center text-center ${
        compact ? 'px-4 py-5 gap-2.5' : 'px-5 py-7 gap-3'
      } ${className}`}
    >
      <div className="opacity-95">
        <EmptyVisualSvg kind={visual} />
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className={`vx-type-heading text-[var(--vx-text)] ${compact ? 'text-sm' : ''}`}>
          {title}
        </h3>
        <p className="vx-type-body text-xs text-[var(--vx-text-muted)]">{description}</p>
      </div>
      {actions.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {actions.map((action) => {
            const variant = action.variant || 'secondary';
            const classes =
              variant === 'primary'
                ? 'rounded-lg border border-[var(--vx-accent-border)] bg-[var(--vx-accent-soft)] text-[var(--vx-accent)] hover:bg-[var(--vx-accent)] hover:text-[var(--vx-accent-contrast)] font-semibold'
                : variant === 'ghost'
                  ? 'bg-transparent text-[var(--vx-accent)] hover:underline px-2 font-medium'
                  : 'rounded-lg border border-[var(--vx-border)] bg-[var(--vx-surface-raised)] text-[var(--vx-text)] hover:border-[var(--vx-accent-border)] font-semibold';
            return (
              <button
                key={action.label}
                type="button"
                onClick={action.onClick}
                disabled={action.disabled}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 text-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${classes}`}
              >
                {action.icon}
                {action.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface ClassifiedError {
  kind: ErrorVisualKind;
  title: string;
  summary: string;
  hint: string;
}

export function classifyAppError(rawMessage: string, fallbackKind: ErrorVisualKind = 'generic'): ClassifiedError {
  const lower = (rawMessage || '').toLowerCase();

  if (
    (typeof navigator !== 'undefined' && !navigator.onLine) ||
    lower.includes('offline') ||
    lower.includes('networkerror') ||
    lower.includes('failed to fetch') ||
    lower.includes('load failed') ||
    lower.includes('err_internet')
  ) {
    return {
      kind: 'network',
      title: 'Connection unavailable',
      summary: 'Velox could not reach the remote service right now.',
      hint: 'Check your Wi-Fi or mobile connection, or switch to a saved offline video until you are back online.',
    };
  }

  if (
    lower.includes('session expired') ||
    lower.includes('token') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    lower.includes('sign in') ||
    lower.includes('oauth')
  ) {
    return {
      kind: 'auth',
      title: 'Account sign-in expired',
      summary: 'Your connected session needs to be refreshed before syncing again.',
      hint: 'Reconnect your account to continue loading playlists and synced history.',
    };
  }

  if (
    lower.includes('quota') ||
    lower.includes('429') ||
    lower.includes('rate limit')
  ) {
    return {
      kind: 'sync',
      title: 'Sync paused temporarily',
      summary: 'The external host asked Velox to slow down requests for a moment.',
      hint: 'Wait a minute and try syncing again. Your local library and settings remain safe.',
    };
  }

  if (
    lower.includes('cors') ||
    lower.includes('decode') ||
    lower.includes('embed') ||
    lower.includes('codec') ||
    lower.includes('unsupported') ||
    lower.includes('not playable')
  ) {
    return {
      kind: 'media',
      title: 'This stream could not play directly',
      summary: 'The hosting website blocked direct playback or used an unsupported format.',
      hint: 'Try opening the link in your browser with the Cross-Browser Bridge, or load a direct MP4/WebM or HLS link.',
    };
  }

  if (lower.includes('chunk') || lower.includes('dynamically imported module')) {
    return {
      kind: 'sync',
      title: 'App update ready',
      summary: 'A newer version of Velox was deployed while this tab was open.',
      hint: 'Reload once to fetch the updated modules cleanly. Your saved data will stay intact.',
    };
  }

  if (lower.includes('not found') || lower.includes('404')) {
    return {
      kind: 'not-found',
      title: 'Item could not be found',
      summary: 'The requested video, playlist, or resource is no longer reachable.',
      hint: 'Double-check the link or make sure the video is public or unlisted.',
    };
  }

  return {
    kind: fallbackKind,
    title:
      fallbackKind === 'sync'
        ? 'Sync interrupted'
        : fallbackKind === 'media'
          ? 'Playback error'
          : fallbackKind === 'auth'
            ? 'Sign-in interrupted'
            : fallbackKind === 'network'
              ? 'Connection issue'
              : 'Something went wrong',
    summary: rawMessage?.trim() || 'An unexpected issue interrupted this action.',
    hint: 'Try again below. If the issue persists, your local library and settings remain saved.',
  };
}

const ErrorVisualBadge: React.FC<{ kind: ErrorVisualKind }> = ({ kind }) => {
  const icon =
    kind === 'network' ? (
      <WifiOff className="w-5 h-5 text-[var(--vx-status-danger)]" />
    ) : (
      <AlertTriangle className="w-5 h-5 text-[var(--vx-status-danger)]" />
    );
  return (
    <div className="w-10 h-10 rounded-lg bg-[var(--vx-magenta-soft)] border border-[var(--vx-magenta-border)] flex items-center justify-center shrink-0">
      {icon}
    </div>
  );
};

export const ActionableErrorBanner: React.FC<{
  error: string;
  kind?: ErrorVisualKind;
  title?: string;
  hint?: string;
  actions?: StateAction[];
  onDismiss?: () => void;
  compact?: boolean;
  className?: string;
}> = ({
  error,
  kind = 'generic',
  title,
  hint,
  actions = [],
  onDismiss,
  compact = false,
  className = '',
}) => {
  const [showDetail, setShowDetail] = useState(false);
  const [copied, setCopied] = useState(false);
  const info = classifyAppError(error, kind);
  const finalTitle = title || info.title;
  const finalSummary = info.summary;
  const finalHint = hint || info.hint;
  const hasDistinctRawDetail =
    Boolean(error?.trim()) && error.trim() !== finalSummary.trim();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${finalTitle}: ${error}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      role="alert"
      className={`rounded-xl bg-[var(--vx-surface)] border border-[var(--vx-magenta-border)] ${
        compact ? 'p-3' : 'p-4'
      } space-y-2.5 ${className}`}
    >
      <div className="flex items-start gap-3">
        <ErrorVisualBadge kind={info.kind} />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="vx-type-heading text-sm text-[var(--vx-text)]">{finalTitle}</p>
          <p className="vx-type-body text-xs text-[var(--vx-text-soft)]">{finalSummary}</p>
          <p className="text-xs text-[var(--vx-text-muted)] leading-relaxed">{finalHint}</p>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error message"
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[var(--vx-text-muted)] hover:text-[var(--vx-text)] transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {(actions.length > 0 || hasDistinctRawDetail) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {actions.map((action) => {
              const variant = action.variant || 'secondary';
              const classes =
                variant === 'primary'
                  ? 'rounded-lg border border-[var(--vx-accent-border)] bg-[var(--vx-accent-soft)] text-[var(--vx-accent)] hover:bg-[var(--vx-accent)] hover:text-[var(--vx-accent-contrast)] font-semibold'
                  : 'rounded-lg border border-[var(--vx-border)] bg-[var(--vx-surface-raised)] text-[var(--vx-text)] hover:border-[var(--vx-accent-border)] font-semibold';
              return (
                <button
                  key={action.label}
                  type="button"
                  onClick={action.onClick}
                  disabled={action.disabled}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 text-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${classes}`}
                >
                  {action.icon}
                  {action.label}
                </button>
              );
            })}
          </div>

          {hasDistinctRawDetail && (
            <button
              type="button"
              onClick={() => setShowDetail((v) => !v)}
              className="min-h-[32px] inline-flex items-center gap-1 text-xs font-medium text-[var(--vx-text-muted)] hover:text-[var(--vx-text)]"
            >
              {showDetail ? 'Hide details' : 'View details'}
              {showDetail ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      )}

      {showDetail && hasDistinctRawDetail && (
        <div className="rounded-lg bg-[var(--vx-surface-deep)] border border-[var(--vx-border)] p-2.5 flex items-start justify-between gap-2">
          <p className="text-xs font-mono-tabular text-[var(--vx-text-soft)] break-words flex-1">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="Copy error details"
            aria-label="Copy error details"
            className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded bg-[var(--vx-surface-raised)] border border-[var(--vx-border-soft)] text-[var(--vx-text-soft)] hover:text-[var(--vx-accent)] shrink-0"
          >
            {copied ? (
              <Check className="w-3 h-3 text-[var(--vx-accent)]" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>
        </div>
      )}
    </div>
  );
};

interface TabErrorBoundaryProps {
  sectionName: string;
  onGoHome?: () => void;
  resetKey?: string;
  children: React.ReactNode;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
  clearingCache: boolean;
  showTechnical: boolean;
  copied: boolean;
}

function isDynamicChunkError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('loading chunk') ||
    lower.includes('chunkloaderror') ||
    lower.includes('importing a module script failed')
  );
}

export class TabErrorBoundary extends React.Component<
  TabErrorBoundaryProps,
  TabErrorBoundaryState
> {
  constructor(props: TabErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isChunkError: false,
      clearingCache: false,
      showTechnical: false,
      copied: false,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<TabErrorBoundaryState> {
    const raw =
      error instanceof Error && error.message
        ? error.message
        : 'An unexpected error interrupted this section.';
    return {
      hasError: true,
      errorMessage: raw.slice(0, 240),
      isChunkError: isDynamicChunkError(raw),
    };
  }

  componentDidUpdate(prevProps: TabErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({
        hasError: false,
        errorMessage: '',
        isChunkError: false,
        clearingCache: false,
        showTechnical: false,
        copied: false,
      });
    }
  }

  componentDidCatch(error: Error): void {
    addBreadcrumb('error', `[${this.props.sectionName}] ${error.message || 'Section render error'}`);
    if (import.meta.env.DEV) {
      console.error(`Velox section boundary (${this.props.sectionName}):`, error);
    }
  }

  private handleCopy = async (): Promise<void> => {
    try {
      const report = buildRecoveryReport({
        scope: this.props.sectionName,
        errorMessage: this.state.errorMessage,
      });
      await navigator.clipboard.writeText(report);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  private handleRefreshCache = async (): Promise<void> => {
    this.setState({ clearingCache: true });
    try {
      if ('caches' in window) {
        const names = await window.caches.keys();
        await Promise.all(names.map((name) => window.caches.delete(name)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch {
      // Proceed to reload even if cache cleanup fails
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const info = classifyAppError(this.state.errorMessage, 'generic');

    return (
      <section
        role="alert"
        className="rounded-xl border border-[var(--vx-magenta-border)] bg-[var(--vx-surface)] p-6 sm:p-8 flex flex-col items-center text-center gap-4"
      >
        <svg viewBox="0 0 112 72" className="w-[112px] h-[72px]" aria-hidden="true">
          <rect x="10" y="10" width="92" height="52" rx="8" fill="var(--vx-svg-surface)" stroke="var(--vx-svg-stroke)" strokeWidth="1.5" />
          <line x1="22" y1="24" x2="54" y2="24" stroke="var(--vx-svg-stroke)" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="22" y1="34" x2="46" y2="34" stroke="var(--vx-svg-stroke)" strokeWidth="2" strokeLinecap="round" strokeDasharray="4 3" />
          <circle cx="76" cy="36" r="14" fill="var(--vx-magenta-soft)" stroke="var(--vx-status-danger)" strokeWidth="1.5" />
          <line x1="76" y1="29" x2="76" y2="37" stroke="var(--vx-status-danger)" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="76" cy="42" r="1.4" fill="var(--vx-status-danger)" />
        </svg>

        <div className="space-y-1.5 max-w-md">
          <h2 className="vx-type-heading text-[var(--vx-text)]">
            {this.state.isChunkError
              ? `${this.props.sectionName} needs a quick refresh`
              : `${this.props.sectionName} paused safely`}
          </h2>
          <p className="vx-type-body text-xs text-[var(--vx-text-muted)]">
            {this.state.isChunkError
              ? 'A newer version of Velox was loaded in the background or your connection dropped briefly while fetching this view.'
              : `${info.summary} The rest of Velox is still working and your saved library, rules, and presets were not affected.`}
          </p>
          <p className="text-xs text-[var(--vx-text-muted)] leading-relaxed">
            {this.state.isChunkError
              ? 'Refresh App Cache clears stale temporary files without removing your saved videos or settings.'
              : info.hint}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() =>
              this.setState({
                hasError: false,
                errorMessage: '',
                isChunkError: false,
                showTechnical: false,
              })
            }
            className="rounded-lg border border-[var(--vx-accent-border)] bg-[var(--vx-accent-soft)] text-[var(--vx-accent)] hover:bg-[var(--vx-accent)] hover:text-[var(--vx-accent-contrast)] min-h-[42px] inline-flex items-center gap-1.5 px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Section
          </button>
          {this.state.isChunkError && (
            <button
              type="button"
              disabled={this.state.clearingCache}
              onClick={() => void this.handleRefreshCache()}
              className="rounded-lg min-h-[42px] inline-flex items-center gap-1.5 bg-[var(--vx-surface-raised)] border border-[var(--vx-magenta-border)] px-4 text-xs font-semibold text-[var(--vx-status-danger)] hover:text-[var(--vx-text)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {this.state.clearingCache ? 'Refreshing...' : 'Refresh App Cache'}
            </button>
          )}
          {this.props.onGoHome && (
            <button
              type="button"
              onClick={this.props.onGoHome}
              className="rounded-lg min-h-[42px] inline-flex items-center gap-1.5 bg-[var(--vx-surface-raised)] border border-[var(--vx-border-soft)] px-4 text-xs font-semibold text-[var(--vx-text)] hover:border-[var(--vx-accent-border)] transition-colors whitespace-nowrap shrink-0"
            >
              Return to Speed Lab
            </button>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-lg min-h-[42px] inline-flex items-center gap-1.5 bg-[var(--vx-surface-raised)] border border-[var(--vx-border-soft)] px-3.5 text-xs font-semibold text-[var(--vx-text-soft)] hover:text-[var(--vx-text)] transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reload App
          </button>
        </div>

        {this.state.errorMessage && (
          <div className="w-full max-w-md pt-1 space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void this.handleCopy()}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[var(--vx-border-soft)] bg-[var(--vx-surface-raised)] px-3 text-xs font-semibold text-[var(--vx-text)] hover:border-[var(--vx-accent-border)] hover:text-[var(--vx-accent)] transition-colors"
              >
                {this.state.copied ? (
                  <Check className="w-3.5 h-3.5 text-[var(--vx-accent)]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {this.state.copied ? 'Report copied' : 'Copy report'}
              </button>
              <button
                type="button"
                onClick={() =>
                  this.setState((s) => ({ showTechnical: !s.showTechnical }))
                }
                className="text-xs font-medium text-[var(--vx-text-muted)] hover:text-[var(--vx-text)] inline-flex items-center gap-1"
              >
                {this.state.showTechnical ? 'Hide details' : 'View technical details'}
                {this.state.showTechnical ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            {this.state.showTechnical && (
              <div className="rounded-lg bg-[var(--vx-surface-deep)] border border-[var(--vx-border)] p-2.5 text-left">
                <pre className="text-[11px] font-mono-tabular text-[var(--vx-text-soft)] whitespace-pre-wrap break-words max-h-44 overflow-y-auto">
                  {buildRecoveryReport({
                    scope: this.props.sectionName,
                    errorMessage: this.state.errorMessage,
                  })}
                </pre>
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
}
