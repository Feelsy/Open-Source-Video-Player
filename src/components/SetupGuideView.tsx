import React from 'react';
import { PlayCircle, ShieldCheck, Sliders, Smartphone, Sparkles, Zap } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection';

interface SetupGuideViewProps {
  onReplayWelcomeTour?: () => void;
  onOpenWhatsNew?: () => void;
}

export const SetupGuideView: React.FC<SetupGuideViewProps> = ({
  onReplayWelcomeTour,
  onOpenWhatsNew,
}) => {
  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
              Mobile Setup Guide — iOS &amp; Android
            </h1>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1.5 max-w-3xl leading-relaxed">
              Open the section for your device to install the app, enable up to 20x playback with
              smooth pitch correction across Brave, DuckDuckGo, Safari, Chrome, and in-app players, and
              keep host players from resetting your speed.
            </p>
          </div>
          {(onOpenWhatsNew || onReplayWelcomeTour) && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenWhatsNew && (
                <button
                  type="button"
                  onClick={onOpenWhatsNew}
                  title="See what changed in the latest version"
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/60 hover:text-[#00F0FF] transition whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4 text-[#00F0FF]" />
                  What&apos;s new
                </button>
              )}
              {onReplayWelcomeTour && (
                <button
                  type="button"
                  onClick={onReplayWelcomeTour}
                  title="Replay the quick welcome tour"
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/60 hover:text-[#00F0FF] transition whitespace-nowrap"
                >
                  <PlayCircle className="w-4 h-4 text-[#00F0FF]" />
                  Replay welcome tour
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      <CollapsibleSection
        id="vx-guide-ios"
        title="iOS Setup"
        summary="iPhone & iPad · Safari · Brave · DuckDuckGo"
        icon={<Smartphone className="w-4 h-4" />}
        defaultOpen={true}
        storageKey="velox_guide_ios_open_v1"
      >
        <ol className="divide-y divide-[#1E2A42] text-xs sm:text-sm text-[#8A9BB8] leading-relaxed">
          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">1. Install as an iOS App</span>
            <p className="mt-1">
              Open Velox in Safari, tap the <span className="text-[#E6F1FF] font-medium">Share</span>{' '}
              button, and select{' '}
              <span className="text-[#E6F1FF] font-medium">Add to Home Screen</span> for full-screen
              standalone playback controls.
            </p>
          </li>

          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">
              2. Auto-Run in Safari (Userscripts / Stay)
            </span>
            <p className="mt-1">
              Open the <span className="text-[#E6F1FF] font-medium">Bridge</span> tab and download{' '}
              <code className="font-mono-tabular text-[#C7D4EA]">velox-bridge.user.js</code>. Save
              it to the free <span className="text-[#E6F1FF] font-medium">Userscripts</span> or{' '}
              <span className="text-[#E6F1FF] font-medium">Stay</span> Safari extension so the
              floating HUD attaches automatically on YouTube, DuckDuckGo Videos, Vimeo, and course
              sites.
            </p>
          </li>

          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">
              3. Use in Brave, DuckDuckGo &amp; In-App Browsers
            </span>
            <p className="mt-1">
              In Brave iOS or DuckDuckGo iOS, copy the{' '}
              <span className="text-[#E6F1FF] font-medium">Universal Bookmarklet</span>, bookmark
              any page as <span className="text-[#E6F1FF] font-medium">Velox</span>, and replace its
              URL with the copied code—or run the{' '}
              <span className="text-[#E6F1FF] font-medium">iOS Share-Sheet Shortcut</span> (Run
              JavaScript on Webpage) to launch the HUD in two taps.
            </p>
          </li>

          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">
              4. Paste Links from Any iOS App
            </span>
            <p className="mt-1">
              Copy any YouTube, Vimeo, Odysee, Rumble, BitChute, or direct{' '}
              <code className="font-mono-tabular text-[#C7D4EA]">.mp4</code>/
              <code className="font-mono-tabular text-[#C7D4EA]">.m3u8</code> link and paste it
              inside <span className="text-[#E6F1FF] font-medium">Speed Lab</span> to play with
              smooth pitch lock.
            </p>
          </li>
        </ol>
      </CollapsibleSection>

      <CollapsibleSection
        id="vx-guide-android"
        title="Android Setup"
        summary="Android Phones & Tablets · Brave · DuckDuckGo · Chrome · Kiwi"
        icon={<Smartphone className="w-4 h-4" />}
        defaultOpen={false}
        storageKey="velox_guide_android_open_v1"
      >
        <ol className="divide-y divide-[#1E2A42] text-xs sm:text-sm text-[#8A9BB8] leading-relaxed">
          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">1. Install the Android App (PWA)</span>
            <p className="mt-1">
              In Brave Android or Chrome Android, tap{' '}
              <span className="text-[#E6F1FF] font-medium">Install App</span> in the top bar (or
              browser menu → Add to Home screen) to install Velox offline with Shields active.
            </p>
          </li>

          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">
              2. Floating Bookmarklet in Brave, DuckDuckGo &amp; Chrome
            </span>
            <p className="mt-1">
              In the <span className="text-[#E6F1FF] font-medium">Bridge</span> tab, copy the
              bookmarklet code and save a bookmark named{' '}
              <span className="text-[#E6F1FF] font-medium">Velox</span>. While watching any video,
              type <code className="font-mono-tabular text-[#C7D4EA]">Velox</code> in the address
              bar and tap the bookmark to float the HUD over the player.
            </p>
          </li>

          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">
              3. Zero-Tap Automation (Kiwi / Firefox + Tampermonkey)
            </span>
            <p className="mt-1">
              Install <span className="text-[#E6F1FF] font-medium">Tampermonkey</span> or{' '}
              <span className="text-[#E6F1FF] font-medium">Violentmonkey</span> inside Kiwi Browser
              or Firefox Android, then import{' '}
              <code className="font-mono-tabular text-[#C7D4EA]">velox-bridge.user.js</code> from
              the Bridge tab.
            </p>
          </li>

          <li className="py-3.5 first:pt-0 last:pb-0">
            <span className="font-semibold text-[#E6F1FF]">
              4. Picture-in-Picture &amp; Local Playback
            </span>
            <p className="mt-1">
              Load local phone videos or pasted links in{' '}
              <span className="text-[#E6F1FF] font-medium">Speed Lab</span>, pick a speed up to{' '}
              <span className="font-mono-tabular text-[#E6F1FF]">20.00x</span>, and tap{' '}
              <span className="text-[#E6F1FF] font-medium">Picture-in-Picture</span> to keep the
              video floating while switching apps.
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
          <p className="text-xs sm:text-sm text-[#8A9BB8] leading-relaxed">
            Chromium (Brave) and WebKit cap native{' '}
            <code className="font-mono-tabular text-[#C7D4EA]">playbackRate</code> at 16.0x and
            throw an error if pushed higher. Velox detects your browser ceiling, runs the native
            decoder at its smooth maximum, and advances the remaining delta via{' '}
            <code className="font-mono-tabular text-[#C7D4EA]">requestAnimationFrame</code>{' '}
            time-stepping so 20x never crashes the player.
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
          <p className="text-xs sm:text-sm text-[#8A9BB8] leading-relaxed">
            Built-in embeds use{' '}
            <code className="font-mono-tabular text-[#C7D4EA]">youtube-nocookie.com</code> and
            Vimeo <code className="font-mono-tabular text-[#C7D4EA]">dnt=1</code> with{' '}
            <code className="font-mono-tabular text-[#C7D4EA]">
              strict-origin-when-cross-origin
            </code>{' '}
            headers so Shields and Tracker Radar allow playback cleanly. The Floating HUD avoids{' '}
            <code className="font-mono-tabular text-[#C7D4EA]">innerHTML</code> to pass strict
            Trusted Types checks.
          </p>
        </CollapsibleSection>

        <CollapsibleSection
          id="vx-guide-arch-3"
          title="03. Smooth Audio Pitch Lock"
          summary="Vocal clarity at elevated speeds"
          icon={<Sliders className="w-4 h-4" />}
          defaultOpen={false}
          storageKey="velox_guide_arch3_open_v1"
          compact
        >
          <p className="text-xs sm:text-sm text-[#8A9BB8] leading-relaxed">
            Velox sets <code className="font-mono-tabular text-[#C7D4EA]">preservesPitch</code>{' '}
            across Blink, WebKit, and Gecko engines and pairs same-origin or local media with a
            vocal formant peaking filter and dynamics compressor so rapid speech stays crisp.
          </p>
        </CollapsibleSection>
      </div>
    </div>
  );
};
