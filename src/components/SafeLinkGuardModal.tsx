import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  addTrustedDomain,
  openVerifiedExternalAnchor,
  SafeLinkEvaluation,
  SafeLinkRequest,
  subscribeSafeLinkGuard,
} from '../utils/safeLinkGuard';

const SOURCE_LABELS: Record<SafeLinkRequest['source'], string> = {
  bookmark: 'Saved Bookmark',
  import: 'Imported Queue',
  share: 'Shared Link',
  external: 'External Link',
};

export const SafeLinkGuardModal: React.FC = () => {
  const [pending, setPending] = useState<{
    req: SafeLinkRequest;
    evaluation: SafeLinkEvaluation;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const unsub = subscribeSafeLinkGuard((req, evaluation) => {
      setCopied(false);
      setPending({ req, evaluation });
    });
    const onReset = () => setPending(null);
    window.addEventListener('velox:session-reset', onReset);
    return () => {
      unsub();
      window.removeEventListener('velox:session-reset', onReset);
    };
  }, []);

  if (!pending) return null;

  const { req, evaluation } = pending;

  const handleClose = () => {
    setPending(null);
    setCopied(false);
  };

  const handleCopy = () => {
    if (!evaluation.normalizedUrl) return;
    navigator.clipboard?.writeText(evaluation.normalizedUrl).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const proceed = (trustDomain: boolean) => {
    if (!evaluation.valid || !evaluation.normalizedUrl) return;
    if (trustDomain && evaluation.hostname) {
      addTrustedDomain(evaluation.hostname);
    }
    const targetUrl = evaluation.normalizedUrl;
    const cb = req.onApproved;
    setPending(null);
    setCopied(false);
    if (cb) {
      cb(targetUrl);
    } else {
      openVerifiedExternalAnchor(targetUrl);
    }
  };

  const dangerTone = !evaluation.valid || evaluation.isDifferentFromSaved || evaluation.isInsecureHttp;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vx-safe-link-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-[#23304C] bg-[#0D111C] p-5 sm:p-6 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {dangerTone ? (
              <ShieldAlert className="w-6 h-6 text-[#FF6B9A] shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-6 h-6 text-[#FFC857] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <h2 id="vx-safe-link-title" className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
                {evaluation.valid ? 'Review External Link' : 'Blocked Unsafe Link'}
              </h2>
              <p className="text-xs text-[#8A9BB8] mt-0.5">
                Source: <span className="text-[#C7D4EA] font-medium">{SOURCE_LABELS[req.source]}</span>
                {req.label ? ` · ${req.label}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close link guard"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md border border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`rounded-lg border p-3 text-xs leading-relaxed ${
            dangerTone
              ? 'border-[#FF2A6D]/45 bg-[#FF2A6D]/10 text-[#FFB3C9]'
              : 'border-[#FFC857]/40 bg-[#FFC857]/10 text-[#FFE29E]'
          }`}
        >
          {evaluation.reason}
        </div>

        {evaluation.valid && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
                <p className="text-[11px] text-[#8A9BB8]">Destination Host</p>
                <p className="font-mono-tabular text-sm font-bold text-[#00F0FF] break-all mt-0.5">
                  {evaluation.hostname}
                </p>
              </div>
              <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
                <p className="text-[11px] text-[#8A9BB8]">
                  {evaluation.isDifferentFromSaved ? 'Saved Origin Host' : 'Protocol'}
                </p>
                <p
                  className={`font-mono-tabular text-sm font-bold mt-0.5 break-all ${
                    evaluation.isInsecureHttp || evaluation.isDifferentFromSaved
                      ? 'text-[#FFC857]'
                      : 'text-[#6BFFB8]'
                  }`}
                >
                  {evaluation.isDifferentFromSaved
                    ? evaluation.savedHostname
                    : evaluation.protocol.replace(':', '').toUpperCase()}
                </p>
              </div>
            </div>

            <div className="rounded-lg bg-[#070910] border border-[#23304C] p-3">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] text-[#8A9BB8]">Full Destination URL</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#00F0FF] hover:text-[#4DF5FF]"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="font-mono-tabular text-xs text-[#E6F1FF] break-all select-all">
                {evaluation.normalizedUrl}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={handleClose}
            className="min-h-[38px] px-3.5 rounded-lg border border-[#23304C] bg-[#151B2B] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
          >
            Cancel
          </button>
          {evaluation.valid && (
            <>
              <button
                type="button"
                onClick={() => proceed(false)}
                className="min-h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-[#293858] bg-[#151B2B] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Once
              </button>
              {!evaluation.isInsecureHttp && (
                <button
                  type="button"
                  onClick={() => proceed(true)}
                  className="min-h-[38px] px-4 inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Trust Domain &amp; Open
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
