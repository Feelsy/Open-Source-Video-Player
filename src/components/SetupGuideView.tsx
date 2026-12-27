import React from 'react';
import { ShieldCheck, Sliders, Smartphone, Zap } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection';

export const SetupGuideView: React.FC = () => {
  return (
    <div className="space-y-4">
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]">
        <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
          Mobile Setup Guide — iOS &amp; Android
        </h1>
        <p className="text-sm text-[#8A9BB8] mt-1.5 max-w-3xl leading-relaxed">
          Open the section for your device to install Velox, enable up to 20x playback with smooth pitch correction across Brave, DuckDuckGo, Safari, Chrome, and in-app video players, and prevent host players from resetting speed.
        </p>
      </section>

      <CollapsibleSection
        id="vx-guide-ios"
        title="iOS Setup"
        summary="iPhone & iPad · Safari · Brave · DuckDuckGo"
        icon={<Smartphone className="w-4 h-4" />}
        defaultOpen={true}
        storageKey="velox_guide_ios_open_v1"
      >
        <ol className="space-y-3 text-xs text-[#C7D4EA] leading-relaxed">
          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">1. Install Velox as an iOS App</span>
            <p className="mt-1">
              Open Velox in Safari, tap the <strong className="text-[#00F0FF]">Share</strong> button in the bottom bar, and select <strong className="text-[#00F0FF]">Add to Home Screen</strong> for full-screen standalone playback controls.
            </p>
          </li>

          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">2. Auto-Run in Safari (Userscripts / Stay)</span>
            <p className="mt-1">
              Go to the <strong className="text-white">Bridge</strong> tab and tap <strong className="text-[#00F0FF]">Download velox-bridge.user.js</strong>. Save it to the free <strong className="text-white">Userscripts</strong> or <strong className="text-white">Stay</strong> Safari extension so the 20x Floating HUD attaches automatically on YouTube, DuckDuckGo Videos, Vimeo, and course sites.
            </p>
          </li>

          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">3. Cross Over in Brave, DuckDuckGo &amp; In-App Browsers</span>
            <p className="mt-1">
              In <strong className="text-white">Brave iOS</strong> or <strong className="text-white">DuckDuckGo iOS</strong>, copy the <strong className="text-[#00F0FF]">Universal Bookmarklet</strong>, bookmark any page as <strong className="text-white">Velox 20x</strong>, and replace its URL with the copied code—or use the <strong className="text-[#FF2A6D]">iOS Share-Sheet Shortcut</strong> (<strong className="text-white">Run JavaScript on Webpage</strong>) to launch the HUD in two taps.
            </p>
          </li>

          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">4. Copy-Paste Links from Any iOS App</span>
            <p className="mt-1">
              Copy any YouTube, Vimeo, DuckDuckGo video result, or <code className="font-mono-tabular">.mp4</code>/<code className="font-mono-tabular">.m3u8</code> link and tap <strong className="text-[#00F0FF]">Paste</strong> inside <strong className="text-white">Speed Lab</strong> to play immediately with smooth pitch lock.
            </p>
          </li>
        </ol>
      </CollapsibleSection>

      <CollapsibleSection
        id="vx-guide-android"
        title="Android Setup"
        summary="Android Phones & Tablets · Brave · DuckDuckGo · Chrome · Kiwi"
        icon={<Smartphone className="w-4 h-4 text-[#FF2A6D]" />}
        defaultOpen={false}
        storageKey="velox_guide_android_open_v1"
      >
        <ol className="space-y-3 text-xs text-[#C7D4EA] leading-relaxed">
          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">1. Install the Android App (PWA)</span>
            <p className="mt-1">
              In <strong className="text-white">Brave Android</strong> or <strong className="text-white">Chrome Android</strong>, tap <strong className="text-[#00F0FF]">Install App</strong> in the top bar (or browser menu → <strong className="text-white">Add to Home screen</strong>) to install Velox offline with Brave Shields active.
            </p>
          </li>

          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">2. Floating Bookmarklet in Brave, DuckDuckGo &amp; Chrome</span>
            <p className="mt-1">
              In the <strong className="text-white">Bridge</strong> tab, tap <strong className="text-[#00F0FF]">Copy Bookmarklet Code</strong> and save a bookmark named <strong className="text-white">Velox 20x</strong>. While watching any video in Brave, DuckDuckGo Browser, or Chrome, tap the address bar, type <code className="font-mono-tabular text-[#00F0FF]">Velox 20x</code>, and tap the bookmark suggestion to float the 20x HUD over the player.
            </p>
          </li>

          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">3. Zero-Tap Automation (Kiwi / Firefox + Tampermonkey)</span>
            <p className="mt-1">
              Want the 20x controller to appear automatically without tapping anything? Install <strong className="text-white">Tampermonkey</strong> or <strong className="text-white">Violentmonkey</strong> inside <strong className="text-white">Kiwi Browser</strong> or <strong className="text-white">Firefox Android</strong>, then import <code className="font-mono-tabular">velox-bridge.user.js</code> from the Bridge tab.
            </p>
          </li>

          <li className="rounded-lg bg-[#070910] border border-[#23304C] p-3.5">
            <span className="font-semibold text-[#E6F1FF]">4. Picture-in-Picture &amp; DuckDuckGo Search</span>
            <p className="mt-1">
              Load local phone videos or pasted links in <strong className="text-white">Speed Lab</strong>, set your speed up to <strong className="text-[#FF2A6D]">20.00x</strong>, and tap <strong className="text-[#00F0FF]">Picture-in-Picture</strong> to keep the accelerated video floating while switching to other Android apps.
            </p>
          </li>
        </ol>
      </CollapsibleSection>

      <div className="space-y-3">
        <CollapsibleSection
          id="vx-guide-arch-1"
          title="01. Safe 16x–20x Hybrid Bridge"
          summary="How 20x works without crashing browsers"
          icon={<Zap className="w-4 h-4" />}
          defaultOpen={false}
          storageKey="velox_guide_arch1_open_v1"
          compact
        >
          <p className="text-xs text-[#C7D4EA] leading-relaxed">
            Chromium (Brave) and WebKit cap native <code className="font-mono-tabular text-[#00F0FF]">playbackRate</code> at 16.0x and throw an error if pushed higher. Velox detects your browser ceiling, runs the native decoder at its smooth maximum, and advances the remaining delta via <code className="font-mono-tabular">requestAnimationFrame</code> time-stepping so 20x never crashes the player.
          </p>
        </CollapsibleSection>

        <CollapsibleSection
          id="vx-guide-arch-2"
          title="02. Brave & DuckDuckGo Privacy Safe"
          summary="Tracker-safe embeds & Trusted Types"
          icon={<ShieldCheck className="w-4 h-4" />}
          defaultOpen={false}
          storageKey="velox_guide_arch2_open_v1"
          compact
        >
          <p className="text-xs text-[#C7D4EA] leading-relaxed">
            Built-in embeds use <code className="font-mono-tabular text-[#00F0FF]">youtube-nocookie.com</code> and Vimeo <code className="font-mono-tabular">dnt=1</code> with <code className="font-mono-tabular">strict-origin-when-cross-origin</code> headers so Brave Shields and DuckDuckGo Tracker Radar allow video playback cleanly. The Floating HUD avoids <code className="font-mono-tabular">innerHTML</code> to pass strict Trusted Types checks.
          </p>
        </CollapsibleSection>

        <CollapsibleSection
          id="vx-guide-arch-3"
          title="03. Smooth Audio Pitch Lock"
          summary="Vocal clarity at elevated speeds"
          icon={<Sliders className="w-4 h-4 text-[#FF2A6D]" />}
          defaultOpen={false}
          storageKey="velox_guide_arch3_open_v1"
          compact
        >
          <p className="text-xs text-[#C7D4EA] leading-relaxed">
            Velox sets <code className="font-mono-tabular">preservesPitch</code> across Blink, WebKit, and Gecko engines and pairs same-origin/local media with a vocal formant peaking filter and dynamics compressor so rapid speech remains crisp instead of clipping or sounding metallic.
          </p>
        </CollapsibleSection>
      </div>
    </div>
  );
};
