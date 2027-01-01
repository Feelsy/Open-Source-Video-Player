import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  FileText,
  Flag,
  Globe,
  Lock,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  AdminDiagnosticsSnapshot,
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
  acknowledgeAdminAlert,
  acknowledgeAllAdminAlerts,
  canManageUsers,
  clearAdminCrashes,
  createRoleInvite,
  deleteAuditLogEntry,
  deleteExtensionEntry,
  deleteGlobalSiteRule,
  deleteRoleInvite,
  fetchAdminDiagnostics,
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
import {
  firebaseAuth,
  formatFriendlyFirestoreError,
  reauthenticateWithVeloxGoogle,
  reauthenticateWithVeloxPassword,
} from '../utils/firebaseClient';
import {
  loadUserSecuritySummary,
  UserSecuritySummary,
  verifyTotpOrRecoveryCode,
  verifyWithBrowserPasskey,
} from '../utils/staffSecurityClient';
import { ActionableErrorBanner } from './StateViews';
import { AdminAuditSection } from './admin/AdminAuditSection';
import { AdminFlagsSection } from './admin/AdminFlagsSection';
import { AdminHealthSection } from './admin/AdminHealthSection';
import { AdminReauthModal, ReauthMethod } from './admin/AdminReauthModal';
import { AdminRulesExtensionsSection } from './admin/AdminRulesExtensionsSection';
import { AdminUsersSection } from './admin/AdminUsersSection';

const REAUTH_GRACE_MS = 5 * 60 * 1000;

interface PendingSensitiveAction {
  title: string;
  description: string;
  requireFresh?: boolean;
  run: () => Promise<void>;
}

interface AdminPanelViewProps {
  actorUid: string;
  actorEmail: string;
  actorRole: StaffRole;
  globalConfig: GlobalFeatureConfig;
  lastReauthAt: number | null;
  idleSecondsLeft: number | null;
  onReauthVerified: (ts: number) => void;
  onStayActive: () => void;
  onLockNow: () => void;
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
  lastReauthAt,
  idleSecondsLeft,
  onReauthVerified,
  onStayActive,
  onLockNow,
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
  const [diagnostics, setDiagnostics] = useState<AdminDiagnosticsSnapshot | null>(null);

  const [loadingCloud, setLoadingCloud] = useState(true);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [reprobing, setReprobing] = useState(false);
  const [cloudError, setCloudError] = useState('');
  const [healthError, setHealthError] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingSensitiveAction | null>(null);
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState('');
  const [actorSecurity, setActorSecurity] = useState<UserSecuritySummary>({
    mfa: null,
    passkeys: [],
    sessionInvalidatedAtMs: 0,
  });

  useEffect(() => {
    void loadUserSecuritySummary(actorUid).then(setActorSecurity);
  }, [actorUid]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? '' : curr));
    }, 3200);
  }, []);

  const isReauthFresh = useCallback(() => {
    return typeof lastReauthAt === 'number' && Date.now() - lastReauthAt < REAUTH_GRACE_MS;
  }, [lastReauthAt]);

  const runSensitiveAction = useCallback(
    async (
      title: string,
      description: string,
      run: () => Promise<void>,
      options?: { requireFresh?: boolean }
    ) => {
      if (!options?.requireFresh && isReauthFresh()) {
        await run();
        return;
      }
      setReauthError('');
      setPendingAction({ title, description, requireFresh: options?.requireFresh, run });
    },
    [isReauthFresh]
  );

  const handleConfirmReauth = async (method: ReauthMethod, secretInput?: string) => {
    if (!pendingAction) return;
    setReauthBusy(true);
    setReauthError('');
    try {
      if (method === 'passkey') {
        const res = await verifyWithBrowserPasskey(actorUid, actorSecurity.passkeys);
        setActorSecurity((prev) => ({ ...prev, passkeys: res.updatedPasskeys }));
      } else if (method === 'totp') {
        if (!actorSecurity.mfa) {
          throw new Error('Authenticator app 2FA is not enabled on this account.');
        }
        const res = await verifyTotpOrRecoveryCode(
          actorUid,
          actorSecurity.mfa,
          secretInput || ''
        );
        if (res.updatedMfa) {
          setActorSecurity((prev) => ({ ...prev, mfa: res.updatedMfa || prev.mfa }));
        }
      } else if (method === 'password') {
        await reauthenticateWithVeloxPassword(secretInput || '');
      } else {
        await reauthenticateWithVeloxGoogle();
      }
      onReauthVerified(Date.now());
      const actionToRun = pendingAction.run;
      setPendingAction(null);
      await actionToRun();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user') && !msg.includes('cancelled-popup-request')) {
        setReauthError(
          formatFriendlyFirestoreError(err, 'Identity verification failed. Try again.')
        );
      }
    } finally {
      setReauthBusy(false);
    }
  };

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
      const [snap, diag] = await Promise.all([
        fetchAdminServerHealth(),
        fetchAdminDiagnostics().catch(() => null),
      ]);
      setHealth(snap);
      if (diag) setDiagnostics(diag);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach server health route.');
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  const handleAckAlert = useCallback(
    async (id: string) => {
      try {
        await acknowledgeAdminAlert(id);
        await loadHealth();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not acknowledge alert.');
      }
    },
    [loadHealth, showToast]
  );

  const handleAckAllAlerts = useCallback(async () => {
    try {
      await acknowledgeAllAdminAlerts();
      await loadHealth();
      showToast('All alerts acknowledged.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not acknowledge alerts.');
    }
  }, [loadHealth, showToast]);

  const handleClearCrashes = useCallback(async () => {
    try {
      await clearAdminCrashes();
      await loadHealth();
      showToast('Crash reports cleared.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear crash reports.');
    }
  }, [loadHealth, showToast]);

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
    const label =
      status !== target.status
        ? `${status === 'suspended' ? 'Suspend' : 'Reactivate'} ${target.email}`
        : `Change ${target.email} role to ${ROLE_META[role].label}`;
    await runSensitiveAction(
      label,
      'Account role and suspension changes immediately affect access permissions.',
      async () => {
        try {
          await updateUserRoleOrStatus({ target, role, status, actorRole });
          showToast(`Updated ${target.email} to ${ROLE_META[role].label} (${status}).`);
          await loadCloudData();
        } catch (err) {
          setCloudError(formatFriendlyFirestoreError(err, 'Failed to update account.'));
        }
      },
      { requireFresh: true }
    );
  };

  const handleCreateInvite = async (
    email: string,
    role: 'admin' | 'moderator' | 'viewer',
    note: string
  ) => {
    await runSensitiveAction(
      `Grant ${ROLE_META[role].label} invite to ${email}`,
      'This email will automatically receive elevated permissions on first Google Sign-In.',
      async () => {
        try {
          await createRoleInvite({ email, role, note, actorRole });
          showToast(`Pre-authorized ${email} as ${ROLE_META[role].label}.`);
          await loadCloudData();
        } catch (err) {
          setCloudError(formatFriendlyFirestoreError(err, 'Failed to create role invite.'));
        }
      }
    );
  };

  const handleDeleteInvite = async (invite: RoleInviteRecord) => {
    await runSensitiveAction(
      `Revoke invite for ${invite.email}`,
      'The pending pre-authorized role grant will be deleted.',
      async () => {
        try {
          await deleteRoleInvite(invite, actorRole);
          showToast(`Revoked invite for ${invite.email}.`);
          await loadCloudData();
        } catch (err) {
          setCloudError(formatFriendlyFirestoreError(err, 'Failed to revoke invite.'));
        }
      }
    );
  };

  const handleSaveConfig = async (next: GlobalFeatureConfig) => {
    const maintChanged = next.maintenanceMode !== globalConfig.maintenanceMode;
    await runSensitiveAction(
      maintChanged
        ? next.maintenanceMode
          ? 'Enable Maintenance Mode'
          : 'Disable Maintenance Mode'
        : 'Save Global Feature Flags',
      maintChanged
        ? 'Maintenance Mode displays a global notice banner to all Velox visitors.'
        : 'Global feature flags and defaults apply across Velox sessions.',
      async () => {
        try {
          const saved = await saveGlobalConfig(next, globalConfig, actorRole);
          onGlobalConfigChange(saved);
          showToast('Global feature flags saved and synced.');
          await loadCloudData();
        } catch (err) {
          setCloudError(formatFriendlyFirestoreError(err, 'Failed to save global flags.'));
        }
      }
    );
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
    await runSensitiveAction(
      'Purge Audit Log Entry',
      'Deleting an audit log record is permanent and cannot be undone.',
      async () => {
        try {
          await deleteAuditLogEntry(logId);
          setAuditLogs((prev) => prev.filter((l) => l.id !== logId));
          showToast('Deleted audit entry.');
        } catch (err) {
          setCloudError(formatFriendlyFirestoreError(err, 'Failed to delete audit entry.'));
        }
      }
    );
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

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={loadingCloud || loadingHealth}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#00F0FF] px-3.5 text-xs font-bold text-[#07080D] hover:bg-[#4DF5FF] disabled:opacity-50 transition whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingCloud || loadingHealth ? 'animate-spin' : ''}`}
            />
            Refresh All
          </button>
          <button
            type="button"
            onClick={onLockNow}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#151B2B] border border-[#293858] px-3.5 text-xs font-semibold text-[#C7D4EA] hover:text-[#E6F1FF] hover:border-[#00F0FF]/45 transition whitespace-nowrap shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock Now
          </button>
        </div>
      </div>

      {idleSecondsLeft !== null && idleSecondsLeft <= 60 && (
        <div
          role="status"
          className="rounded-lg bg-[#FCEE0A]/10 border border-[#FCEE0A]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
        >
          <span className="text-[#FCEE0A] font-medium">
            Inactivity protection: Admin Panel locks automatically in{' '}
            <span className="font-mono-tabular font-bold">{idleSecondsLeft}s</span>.
          </span>
          <button
            type="button"
            onClick={onStayActive}
            className="min-h-[34px] rounded-lg bg-[#FCEE0A] px-3 text-xs font-bold text-[#07080D] hover:opacity-90 transition whitespace-nowrap shrink-0"
          >
            Stay Active
          </button>
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          className="rounded-lg bg-[#00FF88]/10 border border-[#00FF88]/35 px-4 py-2.5 text-xs sm:text-sm font-medium text-[#00FF88]"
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

      {/* In-app Admin Alert Banner (from 1-minute background self-check) */}
      {diagnostics && diagnostics.unacknowledgedAlertCount > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-[#FF6B9A]/50 bg-[#FF6B9A]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#FF6B9A] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-[#E6F1FF]">
                {diagnostics.unacknowledgedAlertCount}{' '}
                {diagnostics.unacknowledgedAlertCount === 1
                  ? 'active server health alert'
                  : 'active server health alerts'}
              </p>
              <p className="text-xs text-[#C7D4EA] truncate">
                {diagnostics.alerts.find((a) => !a.acknowledgedAt)?.title ||
                  'Threshold crossed during background self-check.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {activeSection !== 'health' && (
              <button
                type="button"
                onClick={() => setActiveSection('health')}
                className="min-h-[34px] px-3 rounded-lg bg-[#FF6B9A] text-[#07080D] text-xs font-bold hover:opacity-90"
              >
                Inspect Health
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleAckAllAlerts()}
              className="min-h-[34px] px-3 rounded-lg border border-[#293858] bg-[#151B2B] text-xs font-semibold text-[#E6F1FF] hover:border-[#00F0FF]/50"
            >
              Acknowledge all
            </button>
          </div>
        </div>
      )}

      {/* 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5">
          <p className="text-[#E6F1FF] font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {loadingCloud ? '—' : users.length}
          </p>
          <p className="text-xs text-[#8A9BB8] mt-1">Total Accounts</p>
        </div>
        <div className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5">
          <p className="text-[#00F0FF] font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {activeFlagCount} / 6
          </p>
          <p className="text-xs text-[#8A9BB8] mt-1">Active Flags</p>
        </div>
        <div className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5">
          <p className="text-[#E6F1FF] font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {health ? `${health.media.activeJobs}/${health.media.maxConcurrentJobs}` : '—'}
          </p>
          <p className="text-xs text-[#8A9BB8] mt-1">Live Media Jobs</p>
        </div>
        <div className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-5">
          <p className="text-[#E6F1FF] font-display text-2xl sm:text-3xl font-bold font-mono-tabular">
            {loadingCloud ? '—' : auditLogs.length}
          </p>
          <p className="text-xs text-[#8A9BB8] mt-1">Audit Events</p>
        </div>
      </div>

      {/* Responsive Sidebar Workspace */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <aside
          aria-label="Admin sections"
          className="w-full lg:w-[236px] shrink-0 lg:sticky lg:top-20"
        >
          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {SECTIONS.map((sec) => {
              const isActive = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`min-h-[42px] px-3.5 flex items-center gap-2.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap shrink-0 text-left ${
                    isActive
                      ? 'bg-[#00F0FF]/12 border-[#00F0FF]/60 text-[#00F0FF]'
                      : 'bg-transparent border-transparent text-[#8A9BB8] hover:text-[#E6F1FF] hover:bg-[#0D111C]'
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
              diagnostics={diagnostics}
              loading={loadingHealth}
              reprobing={reprobing}
              errorMsg={healthError}
              actorRole={actorRole}
              onRefresh={loadHealth}
              onReprobe={handleReprobe}
              onAckAlert={(id) => void handleAckAlert(id)}
              onAckAllAlerts={() => void handleAckAllAlerts()}
              onClearCrashes={() => void handleClearCrashes()}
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

      <AdminReauthModal
        open={pendingAction !== null}
        actionTitle={pendingAction?.title || ''}
        actionDescription={pendingAction?.description || ''}
        userEmail={actorEmail}
        busy={reauthBusy}
        errorMsg={reauthError}
        requireFresh={Boolean(pendingAction?.requireFresh)}
        hasGoogleProvider={Boolean(
          firebaseAuth.currentUser?.providerData.some((p) => p.providerId === 'google.com')
        )}
        hasPasswordProvider={Boolean(
          firebaseAuth.currentUser?.providerData.some((p) => p.providerId === 'password')
        )}
        hasPasskey={actorSecurity.passkeys.length > 0}
        hasTotp={Boolean(actorSecurity.mfa?.enabled)}
        onConfirmMethod={(method, secretInput) => void handleConfirmReauth(method, secretInput)}
        onCancel={() => {
          if (!reauthBusy) {
            setPendingAction(null);
            setReauthError('');
          }
        }}
      />
    </div>
  );
};
