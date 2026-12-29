import React, { useMemo, useState } from 'react';
import { DownloadCloud, ExternalLink, Plus, Search, Trash2 } from 'lucide-react';
import {
  ExtensionAllowRecord,
  ExtensionAllowStatus,
  ExtensionStoreKind,
  GlobalSiteRuleRecord,
  StaffRole,
} from '../../types';
import {
  canEditRulesOrExtensions,
  isValidDomain,
  isValidHttpUrl,
  sanitizeDomain,
} from '../../utils/adminService';
import { ActionableErrorBanner, EmptyStateCard } from '../StateViews';

interface AdminRulesExtensionsSectionProps {
  rules: GlobalSiteRuleRecord[];
  extensions: ExtensionAllowRecord[];
  actorRole: StaffRole;
  loading: boolean;
  onSaveRule: (
    rule: Omit<GlobalSiteRuleRecord, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string }
  ) => Promise<void>;
  onDeleteRule: (rule: GlobalSiteRuleRecord) => Promise<void>;
  onSyncRulesToLocal: (rules: GlobalSiteRuleRecord[]) => void;
  onSaveExtension: (
    entry: Omit<ExtensionAllowRecord, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string }
  ) => Promise<void>;
  onDeleteExtension: (entry: ExtensionAllowRecord) => Promise<void>;
}

const STORE_LABELS: Record<ExtensionStoreKind, string> = {
  chrome: 'Chrome Web Store',
  edge: 'Edge Add-ons',
  firefox: 'Firefox AMO',
  userscript: 'Userscript',
};

const EXT_STATUS_CLASS: Record<ExtensionAllowStatus, string> = {
  approved: 'text-[#00FF88]',
  review: 'text-[#FCEE0A]',
  blocked: 'text-[#FF6B9A]',
};

export const AdminRulesExtensionsSection: React.FC<AdminRulesExtensionsSectionProps> = ({
  rules,
  extensions,
  actorRole,
  loading,
  onSaveRule,
  onDeleteRule,
  onSyncRulesToLocal,
  onSaveExtension,
  onDeleteExtension,
}) => {
  const [subTab, setSubTab] = useState<'rules' | 'extensions'>('rules');
  const [search, setSearch] = useState('');
  const [extStatusFilter, setExtStatusFilter] = useState<'all' | ExtensionAllowStatus>('all');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // New global rule form
  const [domainInput, setDomainInput] = useState('');
  const [ruleNameInput, setRuleNameInput] = useState('');
  const [ruleSpeedInput, setRuleSpeedInput] = useState(4);

  // New extension allowlist form
  const [extName, setExtName] = useState('');
  const [extStore, setExtStore] = useState<ExtensionStoreKind>('chrome');
  const [extUrl, setExtUrl] = useState('');
  const [extStatus, setExtStatus] = useState<ExtensionAllowStatus>('approved');
  const [extNotes, setExtNotes] = useState('');

  const canEdit = canEditRulesOrExtensions(actorRole);

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) => r.domain.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)
    );
  }, [rules, search]);

  const filteredExtensions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return extensions.filter((e) => {
      if (extStatusFilter !== 'all' && e.status !== extStatusFilter) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.store.toLowerCase().includes(q) ||
        e.notes.toLowerCase().includes(q)
      );
    });
  }, [extensions, search, extStatusFilter]);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const domain = sanitizeDomain(domainInput);
    if (!isValidDomain(domain)) {
      setErrorMsg('Enter a valid hostname such as youtube.com, vimeo.com, or coursera.org.');
      return;
    }
    setErrorMsg('');
    setBusy(true);
    try {
      await onSaveRule({
        domain,
        name: ruleNameInput.trim() || domain,
        defaultSpeed: ruleSpeedInput,
        preservePitch: true,
        antiResetGuard: true,
        hybridFrameBridge: true,
        vocalCompressor: true,
        enabled: true,
      });
      setDomainInput('');
      setRuleNameInput('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save global rule.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extName.trim()) {
      setErrorMsg('Enter an extension name.');
      return;
    }
    if (!isValidHttpUrl(extUrl)) {
      setErrorMsg('Provide a valid http:// or https:// store URL.');
      return;
    }
    setErrorMsg('');
    setBusy(true);
    try {
      await onSaveExtension({
        name: extName.trim(),
        store: extStore,
        extensionUrl: extUrl.trim(),
        status: extStatus,
        notes: extNotes.trim(),
      });
      setExtName('');
      setExtUrl('');
      setExtNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save extension entry.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-[#070910] border border-[#23304C]">
          <button
            type="button"
            onClick={() => {
              setSubTab('rules');
              setErrorMsg('');
            }}
            className={`rounded-md min-h-[34px] px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'rules'
                ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            Global Site Rules ({rules.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('extensions');
              setErrorMsg('');
            }}
            className={`rounded-md min-h-[34px] px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'extensions'
                ? 'bg-[#00F0FF]/12 text-[#00F0FF]'
                : 'text-[#8A9BB8] hover:text-[#E6F1FF]'
            }`}
          >
            Extension Allowlist ({extensions.length})
          </button>
        </div>

        <div className="relative w-full sm:w-60">
          <Search className="w-4 h-4 text-[#5B6B88] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={subTab === 'rules' ? 'Filter domains...' : 'Filter extensions...'}
            className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] pl-9 pr-3 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
          />
        </div>
      </div>

      {errorMsg && (
        <ActionableErrorBanner
          compact
          error={errorMsg}
          title="Validation error"
          onDismiss={() => setErrorMsg('')}
        />
      )}

      {subTab === 'rules' ? (
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
                Cloud-Managed Site Rules
              </h2>
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
                Curate shared anti-reset, pitch-lock, and 20x frame bridge rules across Velox deployments.
              </p>
            </div>
            {rules.some((r) => r.enabled) && (
              <button
                type="button"
                onClick={() => onSyncRulesToLocal(rules.filter((r) => r.enabled))}
                className="rounded-lg min-h-[38px] inline-flex items-center gap-1.5 px-3.5 text-xs font-semibold border border-[#00FF88]/40 bg-[#00FF88]/10 text-[#00FF88] hover:bg-[#00FF88]/18 transition-colors whitespace-nowrap shrink-0"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                Sync to My Rules
              </button>
            )}
          </div>

          {canEdit && (
            <form onSubmit={handleAddRule} className="mt-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                type="text"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="Domain (e.g. edx.org)"
                className="sm:col-span-4 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <input
                type="text"
                value={ruleNameInput}
                onChange={(e) => setRuleNameInput(e.target.value)}
                placeholder="Display label"
                className="sm:col-span-4 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <select
                aria-label="Global rule default speed"
                value={ruleSpeedInput}
                onChange={(e) => setRuleSpeedInput(Number(e.target.value))}
                className="sm:col-span-2 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 font-mono-tabular text-xs text-[#00F0FF]"
              >
                {[1.5, 2, 3, 4, 6, 8, 12, 16, 20].map((v) => (
                  <option key={v} value={v}>
                    {v}x
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg sm:col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Rule
              </button>
            </form>
          )}

          {loading ? (
            <div className="mt-4 space-y-2" role="status" aria-busy="true" aria-label="Loading rules">
              {[1, 2, 3].map((k) => (
                <div key={k} className="vx-skeleton h-11 rounded-md border border-[#22304A]/60" />
              ))}
            </div>
          ) : filteredRules.length === 0 ? (
            <div className="mt-5">
              <EmptyStateCard
                visual="rules"
                title="No global site rules yet"
                description="Add a domain above to publish a shared speed guard rule for all operators and Velox users."
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                    <th className="py-2.5 pr-4">Site</th>
                    <th className="py-2.5 px-3">Speed</th>
                    <th className="py-2.5 px-3">Guards</th>
                    <th className="py-2.5 px-3">Status</th>
                    {canEdit && <th className="py-2.5 pl-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A243B] text-xs sm:text-sm">
                  {filteredRules.map((rule) => (
                    <tr key={rule.id} className="h-[44px] hover:bg-[#151B2B]/40">
                      <td className="py-2.5 pr-4">
                        <p className="font-semibold text-[#E6F1FF]">{rule.name}</p>
                        <p className="text-xs font-mono-tabular text-[#00F0FF]/80">{rule.domain}</p>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-[#E6F1FF]">
                        {rule.defaultSpeed}x
                      </td>
                      <td className="py-2.5 px-3 text-xs text-[#8A9BB8]">
                        {[
                          rule.antiResetGuard ? 'Anti-Reset' : null,
                          rule.preservePitch ? 'Pitch Lock' : null,
                          rule.hybridFrameBridge ? '20x Bridge' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'None'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`text-xs font-semibold ${
                            rule.enabled ? 'text-[#00FF88]' : 'text-[#8A9BB8]'
                          }`}
                        >
                          {rule.enabled ? 'Enabled' : 'Paused'}
                        </span>
                      </td>
                      {canEdit && (
                        <td className="py-2.5 pl-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onSaveRule({ ...rule, enabled: !rule.enabled })}
                              className={`rounded-lg min-h-[34px] px-3 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                                rule.enabled
                                  ? 'border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#293858]'
                                  : 'border-[#00FF88]/40 bg-[#00FF88]/10 text-[#00FF88] hover:bg-[#00FF88]/18'
                              }`}
                            >
                              {rule.enabled ? 'Pause' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRule(rule)}
                              aria-label={`Delete ${rule.domain}`}
                              className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[#23304C] bg-[#070910] text-[#8A9BB8] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
                Extension &amp; Userscript Allowlist
              </h2>
              <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
                Approve, flag for review, or block third-party extensions from Chrome Web Store, Edge Add-ons, Firefox AMO, and userscript managers.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'approved', 'review', 'blocked'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setExtStatusFilter(st)}
                  className={`rounded-lg min-h-[34px] px-3 text-xs font-semibold border capitalize transition-colors whitespace-nowrap shrink-0 ${
                    extStatusFilter === st
                      ? 'bg-[#00F0FF]/12 border-[#00F0FF]/55 text-[#00F0FF]'
                      : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#293858]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {canEdit && (
            <form onSubmit={handleAddExtension} className="mt-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                type="text"
                value={extName}
                onChange={(e) => setExtName(e.target.value)}
                placeholder="Extension name"
                className="sm:col-span-3 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <select
                aria-label="Extension store"
                value={extStore}
                onChange={(e) => setExtStore(e.target.value as ExtensionStoreKind)}
                className="sm:col-span-2 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-2.5 text-xs text-[#E6F1FF]"
              >
                <option value="chrome">Chrome</option>
                <option value="edge">Edge</option>
                <option value="firefox">Firefox AMO</option>
                <option value="userscript">Userscript</option>
              </select>
              <input
                type="url"
                value={extUrl}
                onChange={(e) => setExtUrl(e.target.value)}
                placeholder="https://chromewebstore.google.com/..."
                className="sm:col-span-4 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
              <select
                aria-label="Extension approval status"
                value={extStatus}
                onChange={(e) => setExtStatus(e.target.value as ExtensionAllowStatus)}
                className="sm:col-span-1 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-2 text-xs text-[#00F0FF]"
              >
                <option value="approved">OK</option>
                <option value="review">Review</option>
                <option value="blocked">Block</option>
              </select>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg sm:col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Save
              </button>
              <input
                type="text"
                value={extNotes}
                onChange={(e) => setExtNotes(e.target.value)}
                placeholder="Optional review note (permissions, compatibility, reason)"
                className="sm:col-span-12 min-h-[38px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
              />
            </form>
          )}

          {loading ? (
            <div className="mt-4 space-y-2" role="status" aria-busy="true" aria-label="Loading extensions">
              {[1, 2, 3].map((k) => (
                <div key={k} className="vx-skeleton h-11 rounded-md border border-[#22304A]/60" />
              ))}
            </div>
          ) : filteredExtensions.length === 0 ? (
            <div className="mt-5">
              <EmptyStateCard
                visual="extensions"
                title="No extensions in this view"
                description="Add trusted Chrome, Edge, Firefox AMO, or userscript URLs above to maintain a shared compatibility list."
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[660px]">
                <thead>
                  <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                    <th className="py-2.5 pr-4">Extension</th>
                    <th className="py-2.5 px-3">Store</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Notes</th>
                    {canEdit && <th className="py-2.5 pl-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A243B] text-xs sm:text-sm">
                  {filteredExtensions.map((ext) => (
                    <tr key={ext.id} className="h-[46px] hover:bg-[#151B2B]/40">
                      <td className="py-2.5 pr-4">
                        <a
                          href={ext.extensionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-semibold text-[#E6F1FF] hover:text-[#00F0FF]"
                        >
                          <span>{ext.name}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 text-[#8A9BB8]" />
                        </a>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-[#8A9BB8]">
                        {STORE_LABELS[ext.store]}
                      </td>
                      <td className="py-2.5 px-3">
                        {canEdit ? (
                          <select
                            aria-label={`Status for ${ext.name}`}
                            value={ext.status}
                            onChange={(e) =>
                              onSaveExtension({
                                ...ext,
                                status: e.target.value as ExtensionAllowStatus,
                              })
                            }
                            className={`min-h-[34px] rounded-md bg-[#070910] border border-[#23304C] px-2 text-xs font-semibold capitalize ${EXT_STATUS_CLASS[ext.status]}`}
                          >
                            <option value="approved">Approved</option>
                            <option value="review">Review</option>
                            <option value="blocked">Blocked</option>
                          </select>
                        ) : (
                          <span className={`text-xs font-semibold capitalize ${EXT_STATUS_CLASS[ext.status]}`}>
                            {ext.status}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-[#8A9BB8] max-w-[240px] truncate">
                        {ext.notes || '—'}
                      </td>
                      {canEdit && (
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteExtension(ext)}
                            aria-label={`Remove ${ext.name}`}
                            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[#23304C] bg-[#070910] text-[#8A9BB8] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/40 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
