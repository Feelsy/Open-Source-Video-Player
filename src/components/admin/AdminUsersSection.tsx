import React, { useMemo, useState } from 'react';
import { Check, Minus, Search, Trash2, UserPlus } from 'lucide-react';
import {
  AdminRole,
  RoleInviteRecord,
  StaffRole,
  UserAccountStatus,
  VeloxUserProfile,
} from '../../types';
import {
  canChangeTargetUserRole,
  canManageUsers,
  canSuspendTargetUser,
  PERMISSION_MATRIX,
  ROLE_META,
} from '../../utils/adminService';
import { ActionableErrorBanner, EmptyStateCard } from '../StateViews';

interface AdminUsersSectionProps {
  users: VeloxUserProfile[];
  invites: RoleInviteRecord[];
  actorUid: string;
  actorRole: StaffRole;
  loading: boolean;
  onUpdateUser: (target: VeloxUserProfile, role: AdminRole, status: UserAccountStatus) => Promise<void>;
  onCreateInvite: (email: string, role: 'admin' | 'moderator' | 'viewer', note: string) => Promise<void>;
  onDeleteInvite: (invite: RoleInviteRecord) => Promise<void>;
}

const ROLE_FILTERS: Array<{ id: 'all' | AdminRole; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'owner', label: 'Owner' },
  { id: 'admin', label: 'Admin' },
  { id: 'moderator', label: 'Moderator' },
  { id: 'viewer', label: 'Viewer' },
  { id: 'user', label: 'User' },
];

function formatDateShort(ts: number): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminUsersSection: React.FC<AdminUsersSectionProps> = ({
  users,
  invites,
  actorUid,
  actorRole,
  loading,
  onUpdateUser,
  onCreateInvite,
  onDeleteInvite,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | AdminRole>('all');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'moderator' | 'viewer'>('viewer');
  const [inviteNote, setInviteNote] = useState('');
  const [formError, setFormError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmSuspendUid, setConfirmSuspendUid] = useState<string | null>(null);

  const allowManage = canManageUsers(actorRole);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFormError('Enter a valid email address to pre-assign access.');
      return;
    }
    setFormError('');
    setBusyId('invite-create');
    try {
      await onCreateInvite(cleanEmail, inviteRole, inviteNote.trim());
      setInviteEmail('');
      setInviteNote('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create role invite.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRoleChange = async (target: VeloxUserProfile, nextRole: AdminRole) => {
    setBusyId(target.uid);
    try {
      await onUpdateUser(target, nextRole, target.status);
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusToggle = async (target: VeloxUserProfile) => {
    const nextStatus: UserAccountStatus = target.status === 'active' ? 'suspended' : 'active';
    setConfirmSuspendUid(null);
    setBusyId(target.uid);
    try {
      await onUpdateUser(target, target.role, nextStatus);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Directory & Role Controls */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#E6F1FF]">
              User Directory &amp; Role Assignments
            </h2>
            <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
              {allowManage
                ? actorRole === 'owner'
                  ? 'Assign any role tier or suspend accounts. You cannot demote or suspend yourself.'
                  : 'Manage Moderator, Viewer, and User accounts. Owner and Admin accounts are protected.'
                : 'Read-only directory view for your current role tier.'}
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#5B6B88] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name or email..."
              aria-label="Search users"
              className="w-full min-h-[40px] rounded-lg bg-[#070910] border border-[#23304C] pl-9 pr-3 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Filter users by role">
          {ROLE_FILTERS.map((f) => {
            const active = roleFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setRoleFilter(f.id)}
                className={`rounded-lg min-h-[36px] px-3 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#00F0FF]/12 border-[#00F0FF]/55 text-[#00F0FF]'
                    : 'bg-[#070910] border-[#23304C] text-[#8A9BB8] hover:text-[#E6F1FF] hover:border-[#293858]'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="mt-4 space-y-2" role="status" aria-busy="true" aria-label="Loading accounts">
            {[1, 2, 3, 4].map((k) => (
              <div key={k} className="vx-skeleton h-11 rounded-md border border-[#22304A]/60" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="mt-5">
            <EmptyStateCard
              visual="rules"
              title="No matching accounts"
              description={
                users.length === 0
                  ? 'Accounts will appear here after users sign in with Google.'
                  : 'Try clearing the search query or switching to the All role filter.'
              }
              actions={
                searchQuery || roleFilter !== 'all'
                  ? [
                      {
                        label: 'Clear Filters',
                        onClick: () => {
                          setSearchQuery('');
                          setRoleFilter('all');
                        },
                        variant: 'primary',
                      },
                    ]
                  : []
              }
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#23304C] text-xs font-semibold text-[#8A9BB8]">
                  <th className="py-2.5 pr-4">Account</th>
                  <th className="py-2.5 px-3">Role</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Last Active</th>
                  <th className="py-2.5 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A243B] text-xs sm:text-sm">
                {filteredUsers.map((u) => {
                  const canEditAnyRole =
                    allowManage &&
                    (['owner', 'admin', 'moderator', 'viewer', 'user'] as AdminRole[]).some((r) =>
                      canChangeTargetUserRole(actorRole, actorUid, u, r)
                    );
                  const canSuspend = canSuspendTargetUser(actorRole, actorUid, u);
                  const isBusy = busyId === u.uid;
                  const meta = ROLE_META[u.role];
                  const isSelf = u.uid === actorUid;

                  return (
                    <tr key={u.uid} className="h-[44px] hover:bg-[#151B2B]/40 transition-colors">
                      <td className="py-2.5 pr-4">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {u.photoURL ? (
                            <img
                              src={u.photoURL}
                              alt={u.displayName}
                              referrerPolicy="no-referrer"
                              className="w-7 h-7 rounded-full object-cover border border-[#23304C] shrink-0"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-[#151B2B] border border-[#23304C] flex items-center justify-center text-xs font-bold text-[#00F0FF] shrink-0">
                              {u.displayName.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-[#E6F1FF] truncate">
                              {u.displayName}
                              {isSelf ? (
                                <span className="ml-1.5 text-xs font-normal text-[#8A9BB8]">(you)</span>
                              ) : null}
                            </p>
                            <p className="text-xs text-[#8A9BB8] truncate">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {canEditAnyRole ? (
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            disabled={isBusy}
                            onChange={(e) => handleRoleChange(u, e.target.value as AdminRole)}
                            className={`min-h-[36px] rounded-md bg-[#070910] border border-[#23304C] px-2.5 text-xs font-semibold focus:outline-none focus:border-[#00F0FF] ${meta.colorClass}`}
                          >
                            {(['owner', 'admin', 'moderator', 'viewer', 'user'] as AdminRole[]).map(
                              (opt) => (
                                <option
                                  key={opt}
                                  value={opt}
                                  disabled={!canChangeTargetUserRole(actorRole, actorUid, u, opt)}
                                >
                                  {ROLE_META[opt].label}
                                </option>
                              )
                            )}
                          </select>
                        ) : (
                          <span className={`text-xs font-semibold ${meta.colorClass}`}>
                            {meta.label}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`text-xs font-semibold ${
                            u.status === 'active' ? 'text-[#00FF88]' : 'text-[#FF6B9A]'
                          }`}
                        >
                          {u.status === 'active' ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-xs text-[#8A9BB8] whitespace-nowrap">
                        {formatDateShort(u.lastSeenAt)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {canSuspend ? (
                          confirmSuspendUid === u.uid ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleStatusToggle(u)}
                                className="rounded-lg min-h-[34px] px-2.5 text-xs font-semibold bg-[#FF2A6D]/15 border border-[#FF2A6D]/50 text-[#FF6B9A] hover:bg-[#FF2A6D]/25 whitespace-nowrap shrink-0"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmSuspendUid(null)}
                                className="min-h-[34px] px-2 text-xs text-[#8A9BB8] hover:text-[#E6F1FF]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                u.status === 'active'
                                  ? setConfirmSuspendUid(u.uid)
                                  : handleStatusToggle(u)
                              }
                              className={`rounded-lg min-h-[34px] px-3 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                                u.status === 'active'
                                  ? 'border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:border-[#293858]'
                                  : 'border-[#00FF88]/40 bg-[#00FF88]/10 text-[#00FF88] hover:bg-[#00FF88]/18'
                              }`}
                            >
                              {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                            </button>
                          )
                        ) : (
                          <span className="text-xs text-[#5B6B88]">Protected</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Pre-Authorized Email Role Invites (Admin / Owner only) */}
      {allowManage && (
        <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
          <h3 className="font-display text-base font-bold text-[#E6F1FF]">
            Pre-Authorized Role Invites
          </h3>
          <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
            Assign a role by Google email before a teammate signs in for the first time. Grants apply automatically upon verified Google Sign-In.
          </p>

          <form onSubmit={handleInviteSubmit} className="mt-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teammate@example.com"
              className="sm:col-span-4 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
            <select
              aria-label="Invited role"
              value={inviteRole}
              onChange={(e) =>
                setInviteRole(e.target.value as 'admin' | 'moderator' | 'viewer')
              }
              className="sm:col-span-2 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3 text-xs font-semibold text-[#00F0FF] focus:outline-none focus:border-[#00F0FF]"
            >
              {actorRole === 'owner' && <option value="admin">Admin</option>}
              <option value="moderator">Moderator</option>
              <option value="viewer">Viewer</option>
            </select>
            <input
              type="text"
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
              placeholder="Optional note (e.g. Ops review)"
              className="sm:col-span-4 min-h-[42px] rounded-lg bg-[#070910] border border-[#23304C] px-3.5 text-xs sm:text-sm text-[#E6F1FF] placeholder:text-[#5B6B88] focus:outline-none focus:border-[#00F0FF]"
            />
            <button
              type="submit"
              disabled={busyId === 'invite-create'}
              className="rounded-lg sm:col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold border border-[#00F0FF]/45 bg-[#00F0FF]/12 text-[#00F0FF] hover:bg-[#00F0FF]/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Grant Role
            </button>
          </form>

          {formError && (
            <div className="mt-3">
              <ActionableErrorBanner
                compact
                error={formError}
                title="Invite validation failed"
                onDismiss={() => setFormError('')}
              />
            </div>
          )}

          {invites.length === 0 ? (
            <p className="mt-4 text-xs text-[#8A9BB8]">
              No pending invites right now. Use the form above to pre-authorize a teammate.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-[#1A243B] border-t border-[#1A243B]">
              {invites.map((inv) => {
                const canRevoke = actorRole === 'owner' || inv.role !== 'admin';
                return (
                  <div
                    key={inv.id}
                    className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#E6F1FF] truncate">{inv.email}</p>
                      <p className="text-xs text-[#8A9BB8]">
                        <span className={ROLE_META[inv.role].colorClass}>
                          {ROLE_META[inv.role].label}
                        </span>
                        {inv.note ? ` · ${inv.note}` : ''}
                        {' · '}
                        <span className="font-mono-tabular">{formatDateShort(inv.createdAt)}</span>
                      </p>
                    </div>
                    {canRevoke && (
                      <button
                        type="button"
                        onClick={() => onDeleteInvite(inv)}
                        className="rounded-lg min-h-[34px] inline-flex items-center gap-1 px-3 text-xs font-semibold border border-[#23304C] bg-[#151B2B] text-[#E6F1FF] hover:text-[#FF6B9A] hover:border-[#FF2A6D]/40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Role Permission Matrix */}
      <section className="rounded-xl bg-[#0D111C] border border-[#23304C] p-4 sm:p-6">
        <h3 className="font-display text-base font-bold text-[#E6F1FF]">Role Permission Matrix</h3>
        <p className="text-xs sm:text-sm text-[#8A9BB8] mt-1">
          Enforced identically across interface controls and Firestore database security rules.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[540px]">
            <thead>
              <tr className="border-b border-[#23304C] text-xs font-semibold">
                <th className="py-2 pr-4 text-[#8A9BB8]">Capability</th>
                <th className="py-2 px-3 text-center text-[#00F0FF]">Owner</th>
                <th className="py-2 px-3 text-center text-[#FF6B9A]">Admin</th>
                <th className="py-2 px-3 text-center text-[#FCEE0A]">Moderator</th>
                <th className="py-2 px-3 text-center text-[#00FF88]">Viewer</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A243B] text-xs">
              {PERMISSION_MATRIX.map((row) => (
                <tr key={row.capability} className="h-[38px]">
                  <td className="py-2 pr-4 text-[#E6F1FF]">{row.capability}</td>
                  {(['owner', 'admin', 'moderator', 'viewer'] as const).map((r) => (
                    <td key={r} className="py-2 px-3 text-center">
                      {row[r] ? (
                        <Check
                          className={`w-4 h-4 inline-block ${ROLE_META[r].colorClass}`}
                          aria-label="Allowed"
                        />
                      ) : (
                        <Minus
                          className="w-4 h-4 inline-block text-[#435370]"
                          aria-label="Not allowed"
                        />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
