import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <span className="text-xs font-medium text-[#00FF88] whitespace-nowrap shrink-0">
        Installed
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="rounded-lg border border-[#00FF88]/40 bg-[#00FF88]/10 text-[#00FF88] hover:bg-[#00FF88]/18 min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowIOSGuide(true)}
        className="rounded-lg border border-[#00FF88]/40 bg-[#00FF88]/10 text-[#00FF88] hover:bg-[#00FF88]/18 min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
      >
        {isIOS ? <Share className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
        {isIOS ? 'Install iOS' : 'Get App'}
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="rounded-xl w-full max-w-md bg-[#0C0F18] border border-[#2A3A5C] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <h3 className="font-display text-lg font-bold text-[#E6F1FF]">
                {isIOS ? 'Install Velox on iPhone' : 'Install Velox'}
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install instructions"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#8A9BB8] hover:text-white hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-4 space-y-3 text-sm text-[#C7D4EA] leading-relaxed">
                <li>1. Tap the Safari <strong className="text-[#00F0FF]">Share</strong> button in the bottom bar.</li>
                <li>2. Scroll down and select <strong className="text-[#00F0FF]">Add to Home Screen</strong>.</li>
                <li>3. Open Velox from your home screen for full-screen standalone controls.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-3 text-sm text-[#C7D4EA] leading-relaxed">
                <li>1. Open your browser menu (or look for the install icon in the address bar).</li>
                <li>2. Choose <strong className="text-[#00F0FF]">Install Velox</strong> or <strong className="text-[#00F0FF]">Add to Home Screen</strong>.</li>
                <li>3. Launch Velox in its own window with offline playback ready.</li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 mt-6 w-full min-h-[44px] text-sm font-semibold transition-colors"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};
