import React from 'react';
import { Smartphone } from 'lucide-react';

export const SetupGuideView: React.FC = () => {
  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]">
        <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
          Mobile Setup Guide — iOS &amp; Android
        </h1>
        <p className="text-sm text-[#8A9BB8] mt-1.5 max-w-3xl leading-relaxed">
          Follow the platform section below for your device to install Velox, enable up to 20x playback with smooth pitch correction across Brave, DuckDuckGo, Safari, Chrome, and in-app video players, and prevent host players from resetting speed.
        </p>
      </section>

      {/* Two Dedicated Setup Sections: iOS and Android */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Section 1: iOS Setup */}
        <section
          aria-labelledby="ios-setup-heading"
          className="rounded-xl bg-[#0D111C] border border-[#00F0FF]/35 p-5 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.06)] flex flex-col justify-between gap-5"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#8A9BB8]">iPhone &amp; iPad · Safari · Brave · DuckDuckGo</p>
                <h2
                  id="ios-setup-heading"
                  className="font-display text-lg font-bold text-[#00F0FF] mt-0.5"
                >
                  iOS Setup
                </h2>
              </div>
              <Smartphone className="w-5 h-5 text-[#00F0FF] shrink-0" />
            </div>

            <ol className="mt-4 space-y-3.5 text-xs text-[#C7D4EA] leading-relaxed">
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
          </div>
        </section>

        {/* Section 2: Android Setup */}
        <section
          aria-labelledby="android-setup-heading"
          className="rounded-xl bg-[#0D111C] border border-[#FF2A6D]/35 p-5 sm:p-6 shadow-[0_0_24px_rgba(255,42,109,0.06)] flex flex-col justify-between gap-5"
        >
          <div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#8A9BB8]">Android Phones &amp; Tablets · Brave · DuckDuckGo · Chrome · Kiwi</p>
                <h2
                  id="android-setup-heading"
                  className="font-display text-lg font-bold text-[#FF2A6D] mt-0.5"
                >
                  Android Setup
                </h2>
              </div>
              <Smartphone className="w-5 h-5 text-[#FF2A6D] shrink-0" />
            </div>

            <ol className="mt-4 space-y-3.5 text-xs text-[#C7D4EA] leading-relaxed">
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
          </div>
        </section>
      </div>

      {/* Technical Architecture Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <article className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5">
          <h2 className="font-display text-base font-bold text-[#00F0FF]">
            01. Safe 16x–20x Hybrid Bridge
          </h2>
          <p className="text-xs text-[#C7D4EA] leading-relaxed mt-2.5">
            Chromium (Brave) and WebKit cap native <code className="font-mono-tabular text-[#00F0FF]">playbackRate</code> at 16.0x and throw an error if pushed higher. Velox detects your browser ceiling, runs the native decoder at its smooth maximum, and advances the remaining delta via <code className="font-mono-tabular">requestAnimationFrame</code> time-stepping so 20x never crashes the player.
          </p>
        </article>

        <article className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5">
          <h2 className="font-display text-base font-bold text-[#00F0FF]">
            02. Brave &amp; DuckDuckGo Privacy Safe
          </h2>
          <p className="text-xs text-[#C7D4EA] leading-relaxed mt-2.5">
            Built-in embeds use <code className="font-mono-tabular text-[#00F0FF]">youtube-nocookie.com</code> and Vimeo <code className="font-mono-tabular">dnt=1</code> with <code className="font-mono-tabular">strict-origin-when-cross-origin</code> headers so Brave Shields and DuckDuckGo Tracker Radar allow video playback cleanly. The Floating HUD avoids <code className="font-mono-tabular">innerHTML</code> to pass strict Trusted Types checks.
          </p>
        </article>

        <article className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5">
          <h2 className="font-display text-base font-bold text-[#FF2A6D]">
            03. Smooth Audio Pitch Lock
          </h2>
          <p className="text-xs text-[#C7D4EA] leading-relaxed mt-2.5">
            Velox sets <code className="font-mono-tabular">preservesPitch</code> across Blink, WebKit, and Gecko engines and pairs same-origin/local media with a vocal formant peaking filter and dynamics compressor so rapid speech remains crisp instead of clipping or sounding metallic.
          </p>
        </article>
      </div>
    </div>
  );
};
