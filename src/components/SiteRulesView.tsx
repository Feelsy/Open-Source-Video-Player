import React, { useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { SiteRule } from '../types';
import { ActionableErrorBanner, EmptyStateCard } from './StateViews';

interface SiteRulesViewProps {
  rules: SiteRule[];
  onToggleRule: (id: string) => void;
  onUpdateRuleSpeed: (id: string, speed: number) => void;
  onToggleRuleOption: (
    id: string,
    field: 'preservePitch' | 'antiResetGuard' | 'hybridFrameBridge' | 'vocalCompressor'
  ) => void;
  onAddRule: (domain: string, name: string, defaultSpeed: number) => void;
  onDeleteRule: (id: string) => void;
  onRestoreDefaults?: () => void;
}

export const SiteRulesView: React.FC<SiteRulesViewProps> = ({
  rules,
  onToggleRule,
  onUpdateRuleSpeed,
  onToggleRuleOption,
  onAddRule,
  onDeleteRule,
  onRestoreDefaults,
}) => {
  const [domainInput, setDomainInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [speedInput, setSpeedInput] = useState(4);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDomain = domainInput
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!cleanDomain || !cleanDomain.includes('.')) {
      setErrorMsg('Enter a valid domain such as vimeo.com or coursera.org.');
      return;
    }
    setErrorMsg('');
    onAddRule(cleanDomain, nameInput.trim() || cleanDomain, speedInput);
    setDomainInput('');
    setNameInput('');
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6 shadow-[0_0_24px_rgba(0,240,255,0.05)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
              Site Compatibility &amp; Anti-Breakage Rules
            </h1>
            <p className="text-sm text-[#8A9BB8] mt-1 max-w-2xl">
              Configure per-platform guards so streaming players do not snap back to 1x, mute audio above 4x, or throw playback rate exceptions. Enabled domains are automatically compiled into your Userscript.
            </p>
          </div>
          {onRestoreDefaults && rules.length > 0 && rules.length < 4 && (
            <button
              type="button"
              onClick={onRestoreDefaults}
              className="vx-btn-dashed vx-chamfer-sm min-h-[40px] inline-flex items-center gap-1.5 px-3 text-xs font-bold uppercase whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Defaults
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-5 grid grid-cols-1 sm:grid-cols-12 gap-3">
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="Domain (e.g. khanacademy.org)"
            className="sm:col-span-5 min-h-[44px] rounded-lg bg-[#070910] border border-[#23304C] px-4 text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Label (optional)"
            className="sm:col-span-3 min-h-[44px] rounded-lg bg-[#070910] border border-[#23304C] px-4 text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />
          <select
            value={speedInput}
            onChange={(e) => setSpeedInput(parseFloat(e.target.value))}
            aria-label="Default speed for new site"
            className="sm:col-span-2 min-h-[44px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
          >
            {[1.5, 2, 3, 4, 8, 12, 16, 20].map((v) => (
              <option key={v} value={v}>
                {v}x default
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="vx-btn-cyber vx-chamfer-sm sm:col-span-2 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold uppercase whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Site
          </button>
        </form>
        {errorMsg && (
          <div className="mt-3">
            <ActionableErrorBanner
              compact
              error={errorMsg}
              title="Invalid domain name"
              hint="Enter a hostname without paths, for example youtube.com, vimeo.com, or coursera.org."
              onDismiss={() => setErrorMsg('')}
            />
          </div>
        )}
      </section>

      {rules.length === 0 ? (
        <EmptyStateCard
          visual="rules"
          title="No site rules saved yet"
          description="Add a website above or load popular streaming guard presets with one click so players stay locked to your chosen speed."
          actions={[
            ...(onRestoreDefaults
              ? [
                  {
                    label: 'Restore Default Rules',
                    onClick: onRestoreDefaults,
                    variant: 'primary' as const,
                    icon: <RotateCcw className="w-3.5 h-3.5" />,
                  },
                ]
              : []),
            {
              label: 'Add YouTube',
              onClick: () => onAddRule('youtube.com', 'YouTube Mobile & Web', 4),
              icon: <Plus className="w-3.5 h-3.5" />,
            },
            {
              label: 'Add Coursera',
              onClick: () => onAddRule('coursera.org', 'Coursera Lectures', 3),
              icon: <Plus className="w-3.5 h-3.5" />,
            },
            {
              label: 'Add Vimeo',
              onClick: () => onAddRule('vimeo.com', 'Vimeo Player', 4),
              icon: <Plus className="w-3.5 h-3.5" />,
            },
          ]}
        />
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {rules.map((rule, idx) => {
          const bracketVariant =
            ['vx-stat-cyan', 'vx-stat-magenta', 'vx-stat-yellow', 'vx-stat-green'][idx % 4];
          return (
          <article
            key={rule.id}
            className={`vx-stat-card ${bracketVariant} p-4 sm:p-5 flex flex-col justify-between gap-4`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#E6F1FF]">{rule.name}</h2>
                <p className="text-xs text-[#00F0FF]/80 font-mono-tabular mt-0.5">
                  {rule.domain}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onToggleRule(rule.id)}
                  className={`vx-chamfer-sm min-h-[40px] px-3.5 text-xs font-bold uppercase transition whitespace-nowrap ${
                    rule.enabled
                      ? 'vx-btn-green'
                      : 'vx-btn-dashed'
                  }`}
                >
                  {rule.enabled ? 'Active' : 'Paused'}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteRule(rule.id)}
                  aria-label={`Remove ${rule.name}`}
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF2A6D] transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#23304C]">
              <div className="flex items-center gap-2">
                <span className="text-xs text-[#8A9BB8]">Target Speed</span>
                <select
                  value={rule.defaultSpeed}
                  onChange={(e) => onUpdateRuleSpeed(rule.id, parseFloat(e.target.value))}
                  aria-label={`Default speed for ${rule.name}`}
                  className="min-h-[44px] rounded-md bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#E6F1FF]"
                >
                  {[1.5, 2, 3, 4, 6, 8, 12, 16, 20].map((v) => (
                    <option key={v} value={v}>
                      {v}x
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleRuleOption(rule.id, 'antiResetGuard')}
                  className={`min-h-[44px] px-3 rounded-md text-xs font-medium border transition ${
                    rule.antiResetGuard
                      ? 'bg-[#151B2B] border-[#00F0FF]/55 text-[#00F0FF]'
                      : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
                  }`}
                >
                  Anti-Reset
                </button>
                <button
                  type="button"
                  onClick={() => onToggleRuleOption(rule.id, 'preservePitch')}
                  className={`min-h-[44px] px-3 rounded-md text-xs font-medium border transition ${
                    rule.preservePitch
                      ? 'bg-[#151B2B] border-[#00F0FF]/55 text-[#00F0FF]'
                      : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
                  }`}
                >
                  Pitch Lock
                </button>
                <button
                  type="button"
                  onClick={() => onToggleRuleOption(rule.id, 'hybridFrameBridge')}
                  className={`min-h-[44px] px-3 rounded-md text-xs font-medium border transition ${
                    rule.hybridFrameBridge
                      ? 'bg-[#151B2B] border-[#FF2A6D]/55 text-[#FF6B9A]'
                      : 'bg-[#070910] border-[#23304C] text-[#8A9BB8]'
                  }`}
                >
                  20x Bridge
                </button>
              </div>
            </div>
          </article>
          );
        })}
      </div>
      )}
    </div>
  );
};
