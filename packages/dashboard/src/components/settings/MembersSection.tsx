import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, UserPlus, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { useAuth } from '../../hooks/use-auth.js';
import { useToast } from '../ui/index.js';

type Role = 'owner' | 'admin' | 'member' | 'viewer';

interface ActiveMember {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
  isSelf: boolean;
}

interface PendingInvite {
  id: string;
  email: string;
  role: Role;
  invitedBy: { id: string; name: string; email: string };
  expiresAt: string;
  createdAt: string;
}

interface MembersResponse {
  members: ActiveMember[];
  invites: PendingInvite[];
}

interface MembersSectionProps {
  onInvite: () => void;
}

export function MembersSection({ onInvite }: MembersSectionProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const actorRole = (user?.role ?? 'member') as Role;
  const canManage = actorRole === 'owner' || actorRole === 'admin';

  const { data, isLoading, isError } = useQuery<MembersResponse>({
    queryKey: ['members'],
    queryFn: () => api.get('/admin/members').then((r) => r.data),
  });

  const resendMutation = useMutation({
    mutationFn: (id: string) =>
      api.post(`/admin/members/invites/${id}/resend`).then((r) => r.data),
    onSuccess: () => {
      toast.success('Invite resent');
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: unknown) => toast.error(errorMessage(err, 'Failed to resend invite')),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) =>
      api.post(`/admin/members/invites/${id}/revoke`).then((r) => r.data),
    onSuccess: () => {
      toast.success('Invite revoked');
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: unknown) => toast.error(errorMessage(err, 'Failed to revoke invite')),
  });

  const updateInviteMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) =>
      api.patch(`/admin/members/invites/${id}`, { role }).then((r) => r.data),
    onSuccess: () => {
      toast.success('Invite role updated');
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: unknown) => toast.error(errorMessage(err, 'Failed to update invite role')),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/members/${id}`).then((r) => r.data),
    onSuccess: () => {
      toast.success('Member removed');
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: unknown) => toast.error(errorMessage(err, 'Failed to remove member')),
  });

  const updateMemberMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) =>
      api.patch(`/admin/members/${id}`, { role }).then((r) => r.data),
    onSuccess: () => {
      toast.success('Role updated');
      queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err: unknown) => toast.error(errorMessage(err, 'Failed to update role')),
  });

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  return (
    <section id="settings-members" className="cf-card p-6">
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <div className="lbl">Members</div>
          <div className="text-[13.5px] mt-1 text-fg-muted">
            Invite teammates and manage their access to this workspace.
          </div>
        </div>
        {canManage && (
          <button type="button" className="btn btn-ghost" onClick={onInvite}>
            <UserPlus size={14} /> Invite teammate
          </button>
        )}
      </div>

      {isLoading && <div className="text-[12.5px] text-fg-muted">Loading…</div>}
      {isError && (
        <div
          className="text-[12.5px] rounded-md px-3 py-2"
          style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
        >
          Failed to load members.
        </div>
      )}

      {data && (
        <div className="space-y-6">
          <div>
            <div className="text-[11px] uppercase tracking-wider mono text-fg-subtle mb-2">
              Active · {data.members.length}
            </div>
            <div className="divide-y divide-line rounded-md border border-line">
              {data.members.map((m) => (
                <ActiveMemberRow
                  key={m.id}
                  member={m}
                  actorRole={actorRole}
                  onChangeRole={(role) => updateMemberMutation.mutate({ id: m.id, role })}
                  onRemove={() => setConfirmRemoveId(m.id)}
                  changing={updateMemberMutation.isPending}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-wider mono text-fg-subtle mb-2">
              Pending invites · {data.invites.length}
            </div>
            {data.invites.length === 0 ? (
              <div className="text-[12.5px] text-fg-muted py-3 px-4 rounded-md border border-dashed border-line">
                No invites pending.
              </div>
            ) : (
              <div className="divide-y divide-line rounded-md border border-line">
                {data.invites.map((inv) => (
                  <PendingInviteRow
                    key={inv.id}
                    invite={inv}
                    actorRole={actorRole}
                    resending={resendMutation.isPending}
                    revoking={revokeMutation.isPending}
                    onResend={() => resendMutation.mutate(inv.id)}
                    onRevoke={() => revokeMutation.mutate(inv.id)}
                    onChangeRole={(role) =>
                      updateInviteMutation.mutate({ id: inv.id, role })
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {confirmRemoveId && (
        <RemoveMemberConfirm
          member={data?.members.find((m) => m.id === confirmRemoveId) ?? null}
          pending={removeMemberMutation.isPending}
          onCancel={() => setConfirmRemoveId(null)}
          onConfirm={() => {
            removeMemberMutation.mutate(confirmRemoveId, {
              onSettled: () => setConfirmRemoveId(null),
            });
          }}
        />
      )}
    </section>
  );
}

function ActiveMemberRow({
  member,
  actorRole,
  onChangeRole,
  onRemove,
  changing,
}: {
  member: ActiveMember;
  actorRole: Role;
  onChangeRole: (role: Role) => void;
  onRemove: () => void;
  changing: boolean;
}) {
  const canAct = actorCanTouchTarget(actorRole, member.role, member.isSelf);
  const changeableRoles = assignableRoles(actorRole);

  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-medium text-fg truncate">
          {member.name}
          {member.isSelf && <span className="text-fg-subtle"> · you</span>}
        </div>
        <div className="text-[12px] text-fg-muted mono truncate">{member.email}</div>
      </div>
      {canAct && changeableRoles.includes(member.role) && !member.isSelf ? (
        <select
          className="input text-[12.5px] h-8 py-0"
          value={member.role}
          disabled={changing}
          onChange={(e) => onChangeRole(e.target.value as Role)}
          style={{ width: '110px' }}
        >
          {changeableRoles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      ) : (
        <span className="chip">{member.role}</span>
      )}
      {canAct && !member.isSelf ? (
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onRemove}
          style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
        >
          Remove
        </button>
      ) : (
        <span className="text-[11.5px] text-fg-subtle" style={{ width: '64px' }} />
      )}
    </div>
  );
}

function PendingInviteRow({
  invite,
  actorRole,
  resending,
  revoking,
  onResend,
  onRevoke,
  onChangeRole,
}: {
  invite: PendingInvite;
  actorRole: Role;
  resending: boolean;
  revoking: boolean;
  onResend: () => void;
  onRevoke: () => void;
  onChangeRole: (role: Role) => void;
}) {
  const changeableRoles = assignableRoles(actorRole);
  const canAct = changeableRoles.includes(invite.role);
  const expiresInDays = Math.max(
    0,
    Math.round((new Date(invite.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)),
  );

  return (
    <div className="flex items-center gap-3 px-4 py-3 flex-wrap">
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-medium text-fg truncate">{invite.email}</div>
        <div className="text-[11.5px] text-fg-subtle">
          invited by {invite.invitedBy.name} · expires in {expiresInDays} day
          {expiresInDays === 1 ? '' : 's'}
        </div>
      </div>
      {canAct ? (
        <select
          className="input text-[12.5px] h-8 py-0"
          value={invite.role}
          onChange={(e) => onChangeRole(e.target.value as Role)}
          style={{ width: '110px' }}
        >
          {changeableRoles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      ) : (
        <span className="chip">{invite.role}</span>
      )}
      {canAct && (
        <>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onResend}
            disabled={resending}
            title="Resend the invitation email (rotates the token)"
          >
            <RefreshCw size={12} className={resending ? 'animate-spin' : ''} /> Resend
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onRevoke}
            disabled={revoking}
            style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
          >
            <X size={12} /> Revoke
          </button>
        </>
      )}
    </div>
  );
}

function RemoveMemberConfirm({
  member,
  pending,
  onCancel,
  onConfirm,
}: {
  member: ActiveMember | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!member) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.5)' }}
      role="dialog"
      aria-modal="true"
    >
      <div className="cf-card p-5 w-[420px] max-w-full">
        <div className="text-[15px] font-semibold text-fg mb-2">Remove teammate</div>
        <p className="text-[13px] text-fg-muted mb-4">
          {member.name} ({member.email}) will lose access to this workspace immediately.
          They can be re-invited later.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={pending}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onConfirm}
            disabled={pending}
            style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
          >
            {pending ? 'Removing…' : 'Remove'}
          </button>
        </div>
      </div>
    </div>
  );
}

function assignableRoles(actor: Role): Role[] {
  if (actor === 'owner') return ['admin', 'member', 'viewer'];
  if (actor === 'admin') return ['member', 'viewer'];
  return [];
}

function actorCanTouchTarget(actor: Role, target: Role, isSelf: boolean): boolean {
  if (isSelf) return false;
  if (actor === 'owner') return true;
  if (actor === 'admin') return target === 'member' || target === 'viewer';
  return false;
}

function errorMessage(err: unknown, fallback: string): string {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
    (err as Error)?.message ??
    fallback
  );
}
