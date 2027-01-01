import React, { useEffect, useState } from 'react';
import { AlertTriangle, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { SiteRule } from '../types';
import { getSiteFailureWarning, subscribeStreamStats } from '../utils/telemetryClient';
import { CollapsibleSection } from './CollapsibleSection';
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
  const [, setStatsRev] = useState(0);

  useEffect(() => subscribeStreamStats(() => setStatsRev((r) => r + 1)), []);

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
    <div className="max-w-5xl mx-auto space-y-6">
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#E6F1FF]">
              Site Rules
            </h1>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1 max-w-2xl leading-relaxed">
              Configure per-site guards so players do not reset to 1x or drop audio above 4x.
              Enabled domains are automatically included in your exported userscript.
            </p>
          </div>
          {onRestoreDefaults && rules.length > 0 && rules.length < 4 && (
            <button
              type="button"
              onClick={onRestoreDefaults}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3 text-xs font-semibold text-[#C7D4EA] hover:text-[#E6F1FF] hover:border-[#00F0FF]/50 transition whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Defaults
            </button>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-5 pt-4 border-t border-[#1E2A42] grid grid-cols-1 sm:grid-cols-12 gap-3"
        >
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="Domain (e.g. khanacademy.org)"
            aria-label="Site domain"
            className="sm:col-span-5 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Label (optional)"
            aria-label="Site label"
            className="sm:col-span-3 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />
          <select
            value={speedInput}
            onChange={(e) => setSpeedInput(parseFloat(e.target.value))}
            aria-label="Default speed for new site"
            className="sm:col-span-2 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
          >
            {[1.5, 2, 3, 4, 8, 12, 16, 20].map((v) => (
              <option key={v} value={v}>
                {v}x default
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="sm:col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#00F0FF] px-4 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] transition whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]/60"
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
        <div className="space-y-3">
          {rules.map((rule) => {
            const warning = getSiteFailureWarning(rule.domain);
            return (
            <CollapsibleSection
              key={rule.id}
              id={`vx-rule-${rule.id}`}
              title={
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span className="truncate">{rule.name}</span>
                  {warning?.elevated && (
                    <span
                      title={`Higher failure rate detected (${Math.round(warning.failureRate * 100)}% errors)`}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-[#FCEE0A]/12 text-[#FCEE0A] border border-[#FCEE0A]/40 whitespace-nowrap shrink-0"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      {Math.round(warning.failureRate * 100)}% fail
                    </span>
                  )}
                </span>
              }
              summary={`${rule.domain} · ${rule.defaultSpeed}x · ${rule.enabled ? 'Active' : 'Paused'}${
                warning?.elevated && warning.suggestedMode
                  ? ` · Try ${warning.suggestedMode} mode`
                  : ''
              }`}
              defaultOpen={Boolean(warning?.elevated)}
              compact
              headerActions={
                <>
                  {warning?.elevated && (
                    <span className="hidden sm:inline-flex items-center gap-1 font-mono-tabular text-[10px] text-[#8A9BB8] mr-1">
                      D:{warning.byMode.direct.fatalErrors} P:{warning.byMode.proxy.fatalErrors} R:
                      {warning.byMode.relay.fatalErrors} E:{warning.byMode.embed.fatalErrors}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleRule(rule.id)}
                    aria-pressed={rule.enabled}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                      rule.enabled
                        ? 'bg-[#00F0FF]/14 border-[#00F0FF]/60 text-[#00F0FF]'
                        : 'bg-[#151B2B] border-[#293858] text-[#8A9BB8] hover:text-[#E6F1FF]'
                    }`}
                  >
                    {rule.enabled ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteRule(rule.id)}
                    aria-label={`Remove ${rule.name}`}
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg bg-[#151B2B] border border-[#293858] text-[#8A9BB8] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/50 transition shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs text-[#8A9BB8]">Target Speed</span>
                  <select
                    value={rule.defaultSpeed}
                    onChange={(e) => onUpdateRuleSpeed(rule.id, parseFloat(e.target.value))}
                    aria-label={`Default speed for ${rule.name}`}
                    className="min-h-[38px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs font-mono-tabular text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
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
                    aria-pressed={rule.antiResetGuard}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                      rule.antiResetGuard
                        ? 'bg-[#00F0FF]/14 border-[#00F0FF]/60 text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                    }`}
                  >
                    Anti-Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleRuleOption(rule.id, 'preservePitch')}
                    aria-pressed={rule.preservePitch}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                      rule.preservePitch
                        ? 'bg-[#00F0FF]/14 border-[#00F0FF]/60 text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                    }`}
                  >
                    Pitch Lock
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleRuleOption(rule.id, 'hybridFrameBridge')}
                    aria-pressed={rule.hybridFrameBridge}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                      rule.hybridFrameBridge
                        ? 'bg-[#00F0FF]/14 border-[#00F0FF]/60 text-[#00F0FF]'
                        : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF]'
                    }`}
                  >
                    20x Bridge
                  </button>
                </div>
              </div>
            </CollapsibleSection>
            );
          })}
        </div>
      )}
    </div>
  );
};
