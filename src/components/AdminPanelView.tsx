import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  FileText,
  Flag,
  Globe,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  AdminRole,
  AdminSectionId,
  AdminServerHealthSnapshot,
  AuditLogRecord,
  ExtensionAllowRecord,
  GlobalFeatureConfig,
  GlobalSiteRuleRecord,
  RoleInviteRecord,
  SiteRule,
  StaffRole,
  UserAccountStatus,
  VeloxUserProfile,
} from '../types';
import {
  canManageUsers,
  createRoleInvite,
  deleteAuditLogEntry,
  deleteExtensionEntry,
  deleteGlobalSiteRule,
  deleteRoleInvite,
  fetchAdminServerHealth,
  fetchAuditLogs,
  fetchExtensionAllowlist,
  fetchGlobalSiteRules,
  fetchRoleInvites,
  fetchUsersList,
  ROLE_META,
  saveExtensionEntry,
  saveGlobalConfig,
  saveGlobalSiteRule,
  triggerAdminReprobe,
  updateUserRoleOrStatus,
} from '../utils/adminService';
import { formatFriendlyFirestoreError } from '../utils/firebaseClient';
import { ActionableErrorBanner } from './StateViews';
import { AdminAuditSection } from './admin/AdminAuditSection';
import { AdminFlagsSection } from './admin/AdminFlagsSection';
import { AdminHealthSection } from './admin/AdminHealthSection';
import { AdminRulesExtensionsSection } from './admin/AdminRulesExtensionsSection';
import { AdminUsersSection } from './admin/AdminUsersSection';

interface AdminPanelViewProps {
  actorUid: string;
  actorEmail: string;
  actorRole: StaffRole;
  globalConfig: GlobalFeatureConfig;
  onGlobalConfigChange: (next: GlobalFeatureConfig) => void;
  onMergeGlobalRulesToLocal: (rules: SiteRule[]) => void;
}

const SECTIONS: Array<{
  id: AdminSectionId;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'users', label: 'Users & Roles', icon: <Users className="w-4 h-4 shrink-0" /> },
  { id: 'flags', label: 'Feature Flags', icon: <Flag className="w-4 h-4 shrink-0" /> },
  { id: 'rules', label: 'Rules & Extensions', icon: <Globe className="w-4 h-4 shrink-0" /> },
  { id: 'health', label: 'Server Health', icon: <Activity className="w-4 h-4 shrink-0" /> },
  { id: 'audit', label: 'Audit Log', icon: <FileText className="w-4 h-4 shrink-0" /> },
];

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  actorUid,
  actorEmail,
  actorRole,
  globalConfig,
  onGlobalConfigChange,
  onMergeGlobalRulesToLocal,
}) => {
  const [activeSection, setActiveSection] = useState<AdminSectionId>('users');
  const [users, setUsers] = useState<VeloxUserProfile[]>([]);
  const [invites, setInvites] = useState<RoleInviteRecord[]>([]);
  const [rules, setRules] = useState<GlobalSiteRuleRecord[]>([]);
  const [extensions, setExtensions] = useState<ExtensionAllowRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [health, setHealth] = useState<AdminServerHealthSnapshot | null>(null);

  const [loadingCloud, setLoadingCloud] = useState(true);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [reprobing, setReprobing] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [healthError, setHealthError] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? '' : curr));
    }, 3200);
  }, []);

  const loadCloudData = useCallback(async () => {
    setLoadingCloud(true);
    setCloudError('');
    try {
      const [uList, rList, eList, aList, invList] = await Promise.all([
        fetchUsersList(),
        fetchGlobalSiteRules(true),
        fetchExtensionAllowlist(true),
        fetchAuditLogs(),
        canManageUsers(actorRole) ? fetchRoleInvites() : Promise.resolve([]),
      ]);
      setUsers(uList);
      setRules(rList);
      setExtensions(eList);
      setAuditLogs(aList);
      setInvites(invList);
    } catch (err) {
      setCloudError(
        formatFriendlyFirestoreError(err, 'Unable to load admin records from cloud database.')
      );
    } finally {
      setLoadingCloud(false);
    }
  }, [actorRole]);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    setHealthError('');
    try {
      const snap = await fetchAdminServerHealth();
      setHealth(snap);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach server health route.');
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    void loadCloudData();
    void loadHealth();
  }, [loadCloudData, loadHealth]);

  const handleRefreshAll = () => {
    void loadCloudData();
    void loadHealth();
  };

  const handleUpdateUser = async (
    target: VeloxUserProfile,
    role: AdminRole,
    status: UserAccountStatus
  ) => {
    try {
      await updateUserRoleOrStatus({ target, role, status, actorRole });
      showToast(`Updated ${target.email} to ${ROLE_META[role].label} (${status}).`);
      await loadCloudData();
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err, 'Failed to update account.'));
    }
  };

  const handleCreateInvite = async (
    email: string,
    role: 'admin' | 'moderator' | 'viewer',
    note: string
  ) => {
    await createRoleInvite({ email, role, note, actorRole });
    showToast(`Pre-authorized ${email} as ${ROLE_META[role].label}.`);
    await loadCloudData();
  };

  const handleDeleteInvite = async (invite: RoleInviteRecord) => {
    try {
      await deleteRoleInvite(invite, actorRole);
      showToast(`Revoked invite for ${invite.email}.`);
      await loadCloudData();
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err, 'Failed to revoke invite.'));
    }
  };

  const handleSaveConfig = async (next: GlobalFeatureConfig) => {
    const saved = await saveGlobalConfig(next, globalConfig, actorRole);
    onGlobalConfigChange(saved);
    showToast('Global feature flags saved and synced.');
    await loadCloudData();
  };

  const handleSaveRule = async (
    rule: Omit<GlobalSiteRuleRecord, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string }
  ) => {
    await saveGlobalSiteRule(rule, actorRole);
    showToast(`Saved global rule for ${rule.domain}.`);
    await loadCloudData();
  };

  const handleDeleteRule = async (rule: GlobalSiteRuleRecord) => {
    try {
      await deleteGlobalSiteRule(rule, actorRole);
      showToast(`Removed global rule for ${rule.domain}.`);
      await loadCloudData();
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err, 'Failed to remove site rule.'));
    }
  };

  const handleSyncRulesToLocal = (enabledRules: GlobalSiteRuleRecord[]) => {
    const mapped: SiteRule[] = enabledRules.map((r) => ({
      id: `global-${r.id}`,
      domain: r.domain,
      name: r.name,
      defaultSpeed: r.defaultSpeed,
      preservePitch: r.preservePitch,
      antiResetGuard: r.antiResetGuard,
      hybridFrameBridge: r.hybridFrameBridge,
      vocalCompressor: r.vocalCompressor,
      enabled: true,
    }));
    onMergeGlobalRulesToLocal(mapped);
    showToast(`Synced ${mapped.length} enabled global rules into your local Site Rules.`);
  };

  const handleSaveExtension = async (
    entry: Omit<ExtensionAllowRecord, 'id' | 'updatedAt' | 'updatedBy'> & { id?: string }
  ) => {
    await saveExtensionEntry(entry, actorRole);
    showToast(`Saved extension "${entry.name}" (${entry.status}).`);
    await loadCloudData();
  };

  const handleDeleteExtension = async (entry: ExtensionAllowRecord) => {
    try {
      await deleteExtensionEntry(entry, actorRole);
      showToast(`Removed "${entry.name}" from allowlist.`);
      await loadCloudData();
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err, 'Failed to remove extension entry.'));
    }
  };

  const handleReprobe = async () => {
    setReprobing(true);
    setHealthError('');
    try {
      const snap = await triggerAdminReprobe(actorRole);
      setHealth(snap);
      showToast('Re-probed server media encoders.');
      await loadCloudData();
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Encoder re-probe failed.');
    } finally {
      setReprobing(false);
    }
  };

  const handleDeleteAuditLog = async (logId: string) => {
    try {
      await deleteAuditLogEntry(logId);
      setAuditLogs((prev) => prev.filter((l) => l.id !== logId));
      showToast('Deleted audit entry.');
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err, 'Failed to delete audit entry.'));
    }
  };

  const activeFlagCount = [
    globalConfig.multiSyncEnabled,
    globalConfig.pluginEcosystemEnabled,
    globalConfig.ambilightDefault,
    globalConfig.lowLatencyLiveDefault,
    globalConfig.dynamicThreadScalingDefault,
    globalConfig.sponsorBlockDefault,
  ].filter(Boolean).length;

  const activeSectionMeta = SECTIONS.find((s) => s.id === activeSection) || SECTIONS[0];

  return (
    <div className="space-y-6">
      {/* Contextual Top Header & Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#8A9BB8]">
            Admin <span aria-hidden="true">/</span>{' '}
            <span className="text-[#00F0FF]">{activeSectionMeta.label}</span>
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#E6F1FF] mt-0.5 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#00F0FF]" />
            Admin Access Panel
          </h1>
          <p className="text-xs text-[#8A9BB8] mt-1">
            Signed in as <span className="text-[#E6F1FF]">{actorEmail}</span> ·{' '}
            <span className={`font-semibold ${ROLE_META[actorRole].colorClass}`}>
              {ROLE_META[actorRole].label}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={loadingCloud || loadingHealth}
          className="vx-btn-cyber vx-chamfer-sm min-h-[40px] inline-flex items-center gap-1.5 px-4 text-xs font-bold uppercase whitespace-nowrap"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loadingCloud || loadingHealth ? 'animate-spin' : ''}`}
          />
          Refresh All
        </button>
      </div>

      {toastMsg && (
        <div
          role="status"
          className="vx-stat-card vx-stat-green px-4 py-2.5 text-xs sm:text-sm font-medium text-[#00FF88]"
        >
          {toastMsg}
        </div>
      )}

      {cloudError && (
        <ActionableErrorBanner
          error={cloudError}
          title="Cloud database sync warning"
          actions={[{ label: 'Retry Sync', onClick: loadCloudData, variant: 'primary' }]}
          onDismiss={() => setCloudError('')}
        />
      )}

      {/* 4-Card KPI Strip (Full-Width Row, Glowing Tabular Numerals) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="vx-stat-card vx-stat-cyan p-4 sm:p-5">
          <p className="vx-glow-cyan font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {loadingCloud ? '—' : users.length}
          </p>
          <p className="text-xs uppercase tracking-[0.08em] text-[#8A9BB8] mt-1">Total Accounts</p>
        </div>
        <div className="vx-stat-card vx-stat-green p-4 sm:p-5">
          <p className="vx-glow-green font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {activeFlagCount} / 6
          </p>
          <p className="text-xs uppercase tracking-[0.08em] text-[#8A9BB8] mt-1">Active Flags</p>
        </div>
        <div className="vx-stat-card vx-stat-yellow p-4 sm:p-5">
          <p className="vx-glow-yellow font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {health ? `${health.media.activeJobs}/${health.media.maxConcurrentJobs}` : '—'}
          </p>
          <p className="text-xs uppercase tracking-[0.08em] text-[#8A9BB8] mt-1">Live Media Jobs</p>
        </div>
        <div className="vx-stat-card vx-stat-magenta p-4 sm:p-5">
          <p className="vx-glow-magenta font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {loadingCloud ? '—' : auditLogs.length}
          </p>
          <p className="text-xs uppercase tracking-[0.08em] text-[#8A9BB8] mt-1">Audit Events</p>
        </div>
      </div>

      {/* Responsive Sidebar Workspace */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <aside
          aria-label="Admin sections"
          className="w-full lg:w-[248px] shrink-0 lg:sticky lg:top-20"
        >
          <nav className="flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {SECTIONS.map((sec) => {
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`vx-chamfer-sm min-h-[44px] px-3.5 flex items-center gap-2.5 text-xs font-display font-semibold uppercase tracking-[0.08em] border transition whitespace-nowrap shrink-0 text-left ${
                    isActive
                      ? 'bg-[#00F0FF]/12 border-[#00F0FF] text-[#00F0FF]'
                      : 'bg-[#0D111C]/80 border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#384A70]'
                  }`}
                >
                  {sec.icon}
                  <span>{sec.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="flex-1 min-w-0 w-full">
          {activeSection === 'users' && (
            <AdminUsersSection
              users={users}
              invites={invites}
              actorUid={actorUid}
              actorRole={actorRole}
              loading={loadingCloud}
              onUpdateUser={handleUpdateUser}
              onCreateInvite={handleCreateInvite}
              onDeleteInvite={handleDeleteInvite}
            />
          )}
          {activeSection === 'flags' && (
            <AdminFlagsSection
              config={globalConfig}
              actorRole={actorRole}
              onSaveConfig={handleSaveConfig}
            />
          )}
          {activeSection === 'rules' && (
            <AdminRulesExtensionsSection
              rules={rules}
              extensions={extensions}
              actorRole={actorRole}
              loading={loadingCloud}
              onSaveRule={handleSaveRule}
              onDeleteRule={handleDeleteRule}
              onSyncRulesToLocal={handleSyncRulesToLocal}
              onSaveExtension={handleSaveExtension}
              onDeleteExtension={handleDeleteExtension}
            />
          )}
          {activeSection === 'health' && (
            <AdminHealthSection
              health={health}
              loading={loadingHealth}
              reprobing={reprobing}
              errorMsg={healthError}
              actorRole={actorRole}
              onRefresh={loadHealth}
              onReprobe={handleReprobe}
            />
          )}
          {activeSection === 'audit' && (
            <AdminAuditSection
              logs={auditLogs}
              actorRole={actorRole}
              loading={loadingCloud}
              onDeleteLog={handleDeleteAuditLog}
            />
          )}
        </div>
      </div>
    </div>
  );
};
