import React, { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Plus,
  Puzzle,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ExtensionStoreKind, TrustedExtensionEntry, VeloxAppSettings } from '../types';
import {
  ALLOWED_EXTENSION_STORE_HOSTS,
  validateExtensionStoreUrl,
} from '../utils/appSettings';
import { sanitizePlainText } from '../utils/runtimeValidation';
import { EmptyStateCard } from './StateViews';

interface PluginEcosystemSettingsSectionProps {
  settings: VeloxAppSettings;
  onUpdateSettings: (next: VeloxAppSettings) => void;
}

const STORE_LABELS: Record<ExtensionStoreKind, string> = {
  chrome: 'Chrome Web Store',
  edge: 'Edge Add-ons',
  firefox: 'Firefox AMO',
  userscript: 'Userscript',
};

function detectStoreFromUrl(rawUrl: string): ExtensionStoreKind {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host.includes('addons.mozilla.org')) return 'firefox';
    if (host.includes('microsoftedge.microsoft.com')) return 'edge';
    if (host.includes('greasyfork.org') || host.includes('openuserjs.org')) return 'userscript';
    return 'chrome';
  } catch {
    return 'chrome';
  }
}

const CHROMIUM_MV3_MANIFEST = JSON.stringify(
  {
    manifest_version: 3,
    name: 'Velox Companion Bridge',
    version: '1.0.0',
    description: 'Connects Chromium browsers (Chrome, Edge, Brave, Opera, Vivaldi, Arc) with Velox player tools.',
    permissions: ['activeTab', 'storage'],
    host_permissions: ['https://*/*'],
    content_scripts: [
      {
        matches: ['https://*/*'],
        js: ['velox-bridge.js'],
        run_at: 'document_idle',
      },
    ],
  },
  null,
  2
);

const FIREFOX_AMO_MANIFEST = JSON.stringify(
  {
    manifest_version: 2,
    name: 'Velox Companion Bridge',
    version: '1.0.0',
    description: 'Firefox Add-ons (AMO) companion bridge for Velox playback controls.',
    browser_specific_settings: {
      gecko: {
        id: 'velox-bridge@velox.app',
        strict_min_version: '109.0',
      },
    },
    permissions: ['activeTab', 'storage', 'https://*/*'],
    content_scripts: [
      {
        matches: ['https://*/*'],
        js: ['velox-bridge.js'],
        run_at: 'document_idle',
      },
    ],
  },
  null,
  2
);

export const PluginEcosystemSettingsSection: React.FC<PluginEcosystemSettingsSectionProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [extName, setExtName] = useState('');
  const [extUrl, setExtUrl] = useState('');
  const [extError, setExtError] = useState('');
  const [copiedManifest, setCopiedManifest] = useState<'mv3' | 'amo' | null>(null);

  const toggleBool = (
    key:
      | 'pluginChromiumEnabled'
      | 'pluginFirefoxAmoEnabled'
      | 'pluginUserscriptBridgeEnabled'
  ) => {
    onUpdateSettings({ ...settings, [key]: !settings[key] });
  };

  const handleAddExtension = () => {
    setExtError('');
    const safeUrl = validateExtensionStoreUrl(extUrl);
    if (!safeUrl) {
      setExtError(
        `Enter an HTTPS URL from a trusted store (${Array.from(ALLOWED_EXTENSION_STORE_HOSTS).slice(0, 4).join(', ')}).`
      );
      return;
    }
    const cleanName = sanitizePlainText(extName, 100);
    if (!cleanName) {
      setExtError('Enter a short display name for this extension or script.');
      return;
    }
    const store = detectStoreFromUrl(safeUrl);
    const nextItem: TrustedExtensionEntry = {
      id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      store,
      url: safeUrl,
      enabled: true,
    };
    onUpdateSettings({
      ...settings,
      trustedExtensions: [...settings.trustedExtensions.slice(0, 49), nextItem],
    });
    setExtName('');
    setExtUrl('');
  };

  const handleToggleExt = (id: string) => {
    onUpdateSettings({
      ...settings,
      trustedExtensions: settings.trustedExtensions.map((item) =>
        item.id === id ? { ...item, enabled: !item.enabled } : item
      ),
    });
  };

  const handleRemoveExt = (id: string) => {
    onUpdateSettings({
      ...settings,
      trustedExtensions: settings.trustedExtensions.filter((item) => item.id !== id),
    });
  };

  const handleCopyManifest = async (kind: 'mv3' | 'amo') => {
    try {
      await navigator.clipboard?.writeText(
        kind === 'mv3' ? CHROMIUM_MV3_MANIFEST : FIREFOX_AMO_MANIFEST
      );
      setCopiedManifest(kind);
      window.setTimeout(() => setCopiedManifest(null), 2000);
    } catch {
      // Ignore clipboard denials
    }
  };

  return (
    <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6 space-y-5">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-[#151B2B] border border-[#00F0FF]/30 flex items-center justify-center shrink-0">
          <Puzzle className="w-4 h-4 text-[#00F0FF]" />
        </div>
        <div>
          <h2 className="font-display text-base font-bold text-[#E6F1FF]">
            Plugin &amp; Script Ecosystems
          </h2>
          <p className="text-xs text-[#8A9BB8] leading-relaxed mt-0.5">
            Configure compatibility for third-party extensions from the Chrome Web Store,
            Chromium-based browsers (Edge, Brave, Opera, Vivaldi, Arc), Firefox Add-ons (AMO), and
            userscript managers.
          </p>
        </div>
      </div>

      {/* Security Boundary Note */}
      <div className="rounded-lg bg-[#070910] border border-[#23304C] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#8A9BB8]">
        <ShieldCheck className="w-4 h-4 text-[#00F0FF] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Modern browsers sandbox web pages from installing extension packages directly. These
          controls manage store compatibility, trusted companion links, userscript bridge flags,
          and downloadable Manifest V3 / Firefox AMO templates.
        </p>
      </div>

      {/* Ecosystem Switches */}
      <div className="divide-y divide-[#23304C]">
        {[
          {
            key: 'pluginChromiumEnabled' as const,
            title: 'Chromium Extensions (Chrome Web Store & Edge/Brave/Opera/Vivaldi)',
            desc: 'Enable Manifest V3 companion compatibility and Chrome Web Store / Edge Add-ons links.',
            checked: settings.pluginChromiumEnabled,
          },
          {
            key: 'pluginFirefoxAmoEnabled' as const,
            title: 'Firefox Add-ons (AMO)',
            desc: 'Enable Gecko WebExtension compatibility and Firefox Add-ons store integration.',
            checked: settings.pluginFirefoxAmoEnabled,
          },
          {
            key: 'pluginUserscriptBridgeEnabled' as const,
            title: 'Userscript Managers (Tampermonkey / Violentmonkey / Greasemonkey)',
            desc: 'Allow companion userscripts on your desktop or mobile browser to sync with Velox.',
            checked: settings.pluginUserscriptBridgeEnabled,
          },
        ].map((row) => (
          <div
            key={row.key}
            className="flex items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-1"
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">{row.title}</p>
              <p className="text-xs text-[#8A9BB8] leading-relaxed mt-0.5">{row.desc}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={row.checked}
              onClick={() => toggleBool(row.key)}
              className={`min-h-[44px] min-w-[74px] px-3.5 rounded-lg font-mono-tabular text-xs font-bold border transition whitespace-nowrap shrink-0 ${
                row.checked
                  ? 'bg-[#00F0FF] border-[#00F0FF] text-[#07080D]'
                  : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
              }`}
            >
              {row.checked ? 'ON' : 'OFF'}
            </button>
          </div>
        ))}
      </div>

      {/* Store Directory Links */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <a
          href="https://chromewebstore.google.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] flex items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#23304C] px-3.5 py-2.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 transition"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Globe className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
            Chrome Web Store
          </span>
          <ExternalLink className="w-3.5 h-3.5 text-[#8A9BB8] shrink-0" />
        </a>
        <a
          href="https://microsoftedge.microsoft.com/addons/Microsoft-Edge-Extensions-Home"
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] flex items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#23304C] px-3.5 py-2.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 transition"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Globe className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
            Edge / Chromium Add-ons
          </span>
          <ExternalLink className="w-3.5 h-3.5 text-[#8A9BB8] shrink-0" />
        </a>
        <a
          href="https://addons.mozilla.org/"
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] flex items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#23304C] px-3.5 py-2.5 text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/55 transition"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Globe className="w-3.5 h-3.5 text-[#00F0FF] shrink-0" />
            Firefox Add-ons (AMO)
          </span>
          <ExternalLink className="w-3.5 h-3.5 text-[#8A9BB8] shrink-0" />
        </a>
      </div>

      {/* Manifest Exports */}
      <div className="space-y-2 pt-2 border-t border-[#23304C]">
        <p className="text-xs font-semibold text-[#E6F1FF] inline-flex items-center gap-1.5">
          <Code2 className="w-3.5 h-3.5 text-[#00F0FF]" />
          Companion Extension Manifest Templates
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleCopyManifest('mv3')}
            className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/60 transition"
          >
            {copiedManifest === 'mv3' ? (
              <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />
            )}
            {copiedManifest === 'mv3' ? 'Copied MV3 Manifest' : 'Copy Chromium MV3 Manifest'}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyManifest('amo')}
            className="min-h-[38px] px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/60 transition"
          >
            {copiedManifest === 'amo' ? (
              <Check className="w-3.5 h-3.5 text-[#00F0FF]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#00F0FF]" />
            )}
            {copiedManifest === 'amo' ? 'Copied Firefox AMO Manifest' : 'Copy Firefox AMO Manifest'}
          </button>
        </div>
      </div>

      {/* Trusted Extensions / Scripts Registry */}
      <div className="space-y-3 pt-2 border-t border-[#23304C]">
        <p className="text-xs font-semibold text-[#E6F1FF]">
          Trusted Extensions &amp; Scripts Registry
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2">
          <input
            type="text"
            value={extName}
            onChange={(e) => setExtName(e.target.value)}
            placeholder="Extension name"
            aria-label="Extension display name"
            className="min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder-[#5E708F] focus:outline-none focus:border-[#00F0FF]/60"
          />
          <input
            type="url"
            value={extUrl}
            onChange={(e) => setExtUrl(e.target.value)}
            placeholder="https://chromewebstore.google.com/... or https://addons.mozilla.org/..."
            aria-label="Trusted extension store URL"
            className="min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs text-[#E6F1FF] placeholder-[#5E708F] focus:outline-none focus:border-[#00F0FF]/60"
          />
          <button
            type="button"
            onClick={handleAddExtension}
            className="min-h-[40px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </div>

        {extError && (
          <p role="alert" className="text-xs text-[#FF6B9A]">
            {extError}
          </p>
        )}

        {settings.trustedExtensions.length > 0 ? (
          <ul className="space-y-2">
            {settings.trustedExtensions.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#070910] border border-[#23304C] px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#E6F1FF] truncate">
                      {item.name}
                    </span>
                    <span className="text-[10px] font-mono-tabular text-[#00F0FF] shrink-0">
                      {STORE_LABELS[item.store]}
                    </span>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] text-[#8A9BB8] hover:text-[#00F0FF] inline-flex items-center gap-1 truncate max-w-full"
                  >
                    <span className="truncate">{item.url}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleExt(item.id)}
                    className={`min-h-[32px] px-2.5 rounded font-mono-tabular text-[10px] font-bold border transition ${
                      item.enabled
                        ? 'bg-[#00F0FF]/15 border-[#00F0FF] text-[#00F0FF]'
                        : 'bg-[#151B2B] border-[#293858] text-[#8A9BB8]'
                    }`}
                  >
                    {item.enabled ? 'ENABLED' : 'PAUSED'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveExt(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded bg-[#151B2B] border border-[#293858] text-[#FF6B9A] hover:border-[#FF4D7D] transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyStateCard
            compact
            visual="extensions"
            title="No custom extensions added yet"
            description="Paste a Chrome Web Store, Edge Add-ons, Firefox AMO, or Greasy Fork link above, or load a starter link below."
            actions={[
              {
                label: 'Prefill Chrome Web Store',
                onClick: () => {
                  setExtName('SponsorBlock for YouTube');
                  setExtUrl('https://chromewebstore.google.com/detail/sponsorblock-for-youtube/mnjggcdmjocbbbhaepdhchncahnbgone');
                  setExtError('');
                },
                variant: 'primary',
              },
              {
                label: 'Prefill Firefox AMO',
                onClick: () => {
                  setExtName('SponsorBlock (Firefox)');
                  setExtUrl('https://addons.mozilla.org/en-US/firefox/addon/sponsorblock/');
                  setExtError('');
                },
              },
            ]}
          />
        )}
      </div>
    </section>
  );
};
