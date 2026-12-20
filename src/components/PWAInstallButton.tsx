import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <span className="text-xs font-mono-tabular font-medium vx-glow-green whitespace-nowrap shrink-0">
        INSTALLED
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="vx-btn-green vx-chamfer-sm min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-[11px] font-bold uppercase active:scale-[0.98] whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="vx-btn-green vx-chamfer-sm min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-[11px] font-bold uppercase active:scale-[0.98] whitespace-nowrap shrink-0"
        >
          <Share className="w-3.5 h-3.5" />
          Install iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="vx-panel w-full max-w-md bg-[#0C0F18] border border-[#2A3A5C] p-6">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-bold text-[#E6F1FF]">
                  Install Velox on iPhone
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#8A9BB8] hover:text-white hover:bg-white/5"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-[#C7D4EA] leading-relaxed">
                <li>1. Tap the Safari <strong className="text-[#00F0FF]">Share</strong> button in the bottom bar.</li>
                <li>2. Scroll down and select <strong className="text-[#00F0FF]">Add to Home Screen</strong>.</li>
                <li>3. Open Velox from your home screen for full-screen standalone controls.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="vx-btn-cyber vx-chamfer-sm mt-6 w-full min-h-[44px] text-sm font-bold uppercase"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setShowIOSGuide(true)}
      className="vx-btn-green vx-chamfer-sm min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-[11px] font-bold uppercase active:scale-[0.98] whitespace-nowrap shrink-0"
    >
      <Download className="w-3.5 h-3.5" />
      Get App
    </button>
  );
};
