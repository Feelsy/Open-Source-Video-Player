import React from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { addBreadcrumb, buildRecoveryReport } from '../utils/reliabilityLog';
import { reportCrash } from '../utils/telemetryClient';
import { classifyAppError } from './StateViews';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  showDetails: boolean;
  copied: boolean;
  clearingCache: boolean;
  cacheCleared: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      showDetails: false,
      copied: false,
      clearingCache: false,
      cacheCleared: false,
    };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    const raw =
      error instanceof Error && error.message
        ? error.message
        : 'An unexpected rendering issue interrupted the app.';
    return {
      hasError: true,
      errorMessage: raw.slice(0, 260),
    };
  }

  componentDidCatch(error: Error): void {
    addBreadcrumb('error', error.message || 'App render error');
    reportCrash({
      source: 'error-boundary',
      errorText: error.message || 'App render error',
      stack: error.stack,
    });
    if (import.meta.env.DEV) {
      console.error('Velox ErrorBoundary caught error:', error);
    }
  }

  private handleReset = (): void => {
    this.setState({
      hasError: false,
      errorMessage: '',
      showDetails: false,
      copied: false,
    });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleCopy = async (): Promise<void> => {
    try {
      const report = buildRecoveryReport({
        scope: 'App',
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
      this.setState({ cacheCleared: true, clearingCache: false });
      window.setTimeout(() => window.location.reload(), 650);
    } catch {
      this.setState({ clearingCache: false });
      window.location.reload();
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const info = classifyAppError(this.state.errorMessage, 'generic');

    return (
      <main
        role="alert"
        className="vx-app-shell min-h-[100dvh] w-full bg-[#07080D] text-[#E6F1FF] flex items-center justify-center p-5 sm:p-8"
      >
        <section className="rounded-xl border border-[#FF2A6D]/35 w-full max-w-lg bg-[#0C0F18] p-6 sm:p-8 flex flex-col items-center text-center gap-5 shadow-2xl">
          {/* Custom paused-frame signal illustration */}
          <svg viewBox="0 0 140 84" className="w-[140px] h-[84px]" aria-hidden="true">
            <rect
              x="12"
              y="10"
              width="116"
              height="64"
              rx="10"
              fill="#070910"
              stroke="#23304C"
              strokeWidth="1.5"
            />
            <line
              x1="28"
              y1="28"
              x2="72"
              y2="28"
              stroke="#293858"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <line
              x1="28"
              y1="40"
              x2="58"
              y2="40"
              stroke="#293858"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="4 3"
            />
            <line
              x1="28"
              y1="56"
              x2="112"
              y2="56"
              stroke="#1B2338"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <line
              x1="28"
              y1="56"
              x2="66"
              y2="56"
              stroke="#00F0FF"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <circle cx="94" cy="34" r="15" fill="#24121D" stroke="#FF4D7D" strokeWidth="1.5" />
            <line
              x1="94"
              y1="26"
              x2="94"
              y2="36"
              stroke="#FF6B9A"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <circle cx="94" cy="41" r="1.5" fill="#FF6B9A" />
          </svg>

          <div className="space-y-2 max-w-md">
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-wide text-[#E6F1FF]">
              {info.title === 'Something went wrong' ? 'Velox paused safely' : info.title}
            </h1>
            <p className="text-sm text-[#8A9BB8] leading-relaxed">
              {info.summary} Your saved presets, site rules, watch history, and offline videos are
              still stored safely on this device.
            </p>
            <p className="text-xs text-[#6E81A2] leading-relaxed">{info.hint}</p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 w-full">
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 min-h-[44px] inline-flex items-center justify-center gap-2 px-5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleReset}
              className="rounded-lg border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#00F0FF]/50 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try Again
            </button>
            <button
              type="button"
              disabled={this.state.clearingCache}
              onClick={() => void this.handleRefreshCache()}
              className="rounded-lg min-h-[44px] inline-flex items-center justify-center gap-2 bg-[#121726] border border-[#2A3A5C] px-4 text-xs font-semibold text-[#C7D4EA] hover:border-[#FF6B9A]/50 hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {this.state.cacheCleared
                ? 'Refreshing...'
                : this.state.clearingCache
                  ? 'Clearing...'
                  : 'Refresh App Cache'}
            </button>
          </div>

          {this.state.errorMessage && (
            <div className="w-full pt-2 border-t border-[#23304C]/70 space-y-2.5">
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => void this.handleCopy()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#293858] bg-[#151B2B] px-3 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 hover:text-[#00F0FF] transition-colors"
                >
                  {this.state.copied ? (
                    <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {this.state.copied ? 'Report copied' : 'Copy report'}
                </button>
                <button
                  type="button"
                  onClick={() => this.setState((s) => ({ showDetails: !s.showDetails }))}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#8A9BB8] hover:text-[#E6F1FF]"
                >
                  {this.state.showDetails ? 'Hide technical details' : 'View technical details'}
                  {this.state.showDetails ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {this.state.showDetails && (
                <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3 text-left">
                  <pre className="text-[11px] font-mono-tabular text-[#C7D4EA] whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                    {buildRecoveryReport({
                      scope: 'App',
                      errorMessage: this.state.errorMessage,
                    })}
                  </pre>
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    );
  }
}
