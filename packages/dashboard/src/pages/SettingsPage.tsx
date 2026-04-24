import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, LogOut } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { ChangePasswordModal } from '../components/modals/ChangePasswordModal.js';
import { DeleteWorkspaceModal } from '../components/modals/DeleteWorkspaceModal.js';
import { InviteTeammateModal, type InvitePayload } from '../components/modals/InviteTeammateModal.js';
import { BotScheduleSection } from '../components/settings/BotScheduleSection.js';
import { EmailSection } from '../components/settings/EmailSection.js';
import { MembersSection } from '../components/settings/MembersSection.js';
import { canManageTeam } from '../lib/role-helpers.js';
import {
  LoadingSkeleton,
  useToast,
  SectionHeader,
} from '../components/ui/index.js';

interface TenantData {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  platform: string;
  siteUrl: string | null;
  apiKey: string | null;
  config: Record<string, unknown>;
  settings: Record<string, unknown>;
}

const NAV_ITEMS = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'account', label: 'Account' },
  { id: 'members', label: 'Members' },
  { id: 'bot-schedule', label: 'Bot schedule' },
  { id: 'email', label: 'Email' },
  { id: 'password', label: 'Password' },
  { id: 'danger', label: 'Danger zone' },
] as const;

type NavId = (typeof NAV_ITEMS)[number]['id'];

const PLATFORMS = ['WOOCOMMERCE', 'SHOPIFY', 'CUSTOM'] as const;
const TIMEZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Tokyo',
] as const;

const NAME_MAX = 64;

export function SettingsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { toast } = useToast();

  const handleSignOut = () => {
    logout();
    queryClient.clear();
    toast.success('Signed out');
    navigate('/login', { replace: true });
  };

  const { data: tenant, isLoading, isError, error, refetch } = useQuery<TenantData>({
    queryKey: ['tenant', user?.tenantId],
    queryFn: () => api.get(`/tenants/${user?.tenantId}`).then((r) => r.data),
    enabled: !!user?.tenantId,
  });

  const [form, setForm] = useState({ name: '', domain: '', timezone: 'UTC' });
  const [isDirty, setIsDirty] = useState(false);
  const [active, setActive] = useState<NavId>('workspace');
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [deleteWorkspaceOpen, setDeleteWorkspaceOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  useEffect(() => {
    if (tenant && !isDirty) {
      const tz =
        typeof tenant.config?.['timezone'] === 'string'
          ? (tenant.config['timezone'] as string)
          : 'UTC';
      setForm({ name: tenant.name, domain: tenant.domain ?? '', timezone: tz });
    }
  }, [tenant, isDirty]);

  const saveMutation = useMutation({
    mutationFn: (data: { name: string; domain: string; timezone: string }) =>
      api.patch(`/tenants/${user?.tenantId}`, {
        name: data.name.trim(),
        domain: data.domain.trim(),
        config: { timezone: data.timezone },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
      toast.success('Workspace saved');
      setIsDirty(false);
    },
    onError: () => {
      toast.error('Failed to save workspace');
    },
  });

  const inviteMutation = useMutation({
    mutationFn: (payload: InvitePayload) =>
      api.post('/admin/members/invite', payload).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['members'] });
      toast.success('Invite sent');
      setInviteOpen(false);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/tenants/${user?.tenantId}`).then((r) => r.data),
    onSuccess: () => {
      setDeleteWorkspaceOpen(false);
      toast.success('Workspace scheduled for deletion. You have 7 days to restore.');
      // Kick every cached query so admin endpoints now 404 cleanly and the
      // restoration banner picks up the fresh status on next render.
      queryClient.invalidateQueries();
      navigate('/settings', { replace: true });
    },
    onError: (err: unknown) => {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to delete workspace';
      toast.error(message);
    },
  });

  const nameError = nameValidationError(form.name);
  const domainError = domainValidationError(form.domain);
  const hasValidationErrors = Boolean(nameError) || Boolean(domainError);

  const clickedAtRef = useRef<number>(0);

  const scrollTo = (id: NavId) => {
    setActive(id);
    clickedAtRef.current = Date.now();
    const el = document.getElementById(`settings-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    if (isLoading) return;
    const root = document.getElementById('app-scroll');
    if (!root) return;

    const targets = NAV_ITEMS
      .map((item) => document.getElementById(`settings-${item.id}`))
      .filter((el): el is HTMLElement => !!el);
    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        // Honor a recent click for ~700ms so the smooth-scroll lands on the
        // clicked item without the observer racing it as sections cross in.
        if (Date.now() - clickedAtRef.current < 700) return;

        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const top = visible[0]?.target as HTMLElement | undefined;
        if (!top) return;
        const id = top.id.replace(/^settings-/, '') as NavId;
        setActive(id);
      },
      {
        root,
        rootMargin: '-25% 0px -65% 0px',
        threshold: 0,
      },
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [isLoading]);

  if (isLoading) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Admin" title="Settings" />
        <div className="px-8 py-6">
          <LoadingSkeleton variant="page" />
        </div>
      </div>
    );
  }
  if (isError) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Admin" title="Settings" />
        <div className="px-8 py-6">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      </div>
    );
  }

  const role = user?.role ?? 'member';
  // Workspace name / domain / timezone are admin+ (they go through
  // PATCH /tenants/:id with fields outside the member allowlist).
  const canEditWorkspaceIdentity = canManageTeam(role);
  const initials = (user?.name ?? user?.email ?? 'U')
    .split(/\s+|@/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Admin"
        title="Settings"
        subtitle="Tenant, account, and workspace preferences"
      />

      <div className="px-8 py-6 grid grid-cols-12 gap-6">
        {/* Left nav */}
        <aside className="col-span-12 lg:col-span-3">
          <ul className="cf-card p-1 sticky top-4">
            {NAV_ITEMS.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => scrollTo(item.id)}
                  className={`nav-item w-full text-left ${
                    active === item.id ? 'is-active' : ''
                  }`}
                  style={{ margin: 0 }}
                >
                  {item.label}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {/* Right column: stacked cards */}
        <div className="col-span-12 lg:col-span-9 space-y-4">
          {/* Workspace */}
          <section id="settings-workspace" className="cf-card p-6">
            <div className="lbl mb-4">Workspace</div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[12.5px] text-fg-muted">Name</label>
                <input
                  className="input mt-1"
                  value={form.name}
                  maxLength={NAME_MAX}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    setIsDirty(true);
                  }}
                />
                {nameError && (
                  <p className="text-[11.5px] text-[color:var(--danger)] mt-1">
                    {nameError}
                  </p>
                )}
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Slug</label>
                <input
                  className="input mono mt-1"
                  value={tenant?.slug ?? ''}
                  readOnly
                />
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Primary domain</label>
                <input
                  className="input mt-1"
                  value={form.domain}
                  onChange={(e) => {
                    setForm({ ...form, domain: e.target.value });
                    setIsDirty(true);
                  }}
                  placeholder="chat.yourdomain.com"
                />
                {domainError && (
                  <p className="text-[11.5px] text-[color:var(--danger)] mt-1">
                    {domainError}
                  </p>
                )}
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Platform</label>
                <select
                  className="input mt-1"
                  value={tenant?.platform ?? 'CUSTOM'}
                  disabled
                >
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-[12.5px] text-fg-muted">Time zone</label>
                <select
                  className="input mt-1"
                  value={form.timezone}
                  onChange={(e) => {
                    setForm({ ...form, timezone: e.target.value });
                    setIsDirty(true);
                  }}
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <SaveErrorBanner error={saveMutation.error} />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!isDirty || saveMutation.isPending}
                onClick={() => {
                  setIsDirty(false);
                  if (tenant) {
                    const tz =
                      typeof tenant.config?.['timezone'] === 'string'
                        ? (tenant.config['timezone'] as string)
                        : 'UTC';
                    setForm({ name: tenant.name, domain: tenant.domain ?? '', timezone: tz });
                  }
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={
                  !canEditWorkspaceIdentity ||
                  !isDirty ||
                  hasValidationErrors ||
                  saveMutation.isPending
                }
                title={
                  canEditWorkspaceIdentity
                    ? undefined
                    : 'Only owners and admins can change workspace name, domain, or timezone'
                }
                onClick={() => saveMutation.mutate(form)}
              >
                {saveMutation.isPending ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </section>

          {/* Account */}
          <section id="settings-account" className="cf-card p-6">
            <div className="lbl mb-4">Account</div>
            <div className="flex items-center gap-4 mb-4">
              <div className="w-14 h-14 rounded-full bg-bg-sunken border border-line grid place-items-center text-[18px] font-semibold text-fg">
                {initials || 'U'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-medium text-fg">
                  {user?.name ?? '—'}
                </div>
                <div className="text-[12.5px] text-fg-muted mono">
                  {user?.email ?? '—'}
                </div>
              </div>
              <span className="chip chip-accent">{role}</span>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-[12.5px] text-fg-muted">Email</label>
                <input
                  className="input mt-1 mono"
                  value={user?.email ?? ''}
                  readOnly
                />
              </div>
              <div>
                <label className="text-[12.5px] text-fg-muted">Display name</label>
                <input
                  className="input mt-1"
                  value={user?.name ?? ''}
                  readOnly
                />
              </div>
            </div>
            <div className="mt-5 pt-4 border-t border-line flex items-center justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-fg">Sign out</div>
                <div className="text-[12.5px] text-fg-muted mt-0.5">
                  You'll be returned to the sign-in page.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleSignOut}
              >
                <LogOut size={14} /> Sign out
              </button>
            </div>
          </section>

          {/* Members */}
          <MembersSection onInvite={() => setInviteOpen(true)} />

          {/* Bot schedule */}
          <BotScheduleSection />

          {/* Email */}
          <EmailSection
            tenantId={user?.tenantId ?? ''}
            tenantSlug={tenant?.slug ?? ''}
            tenantConfig={tenant?.config ?? {}}
          />

          {/* Password */}
          <section id="settings-password" className="cf-card p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="lbl">Password</div>
                <div className="text-[13.5px] mt-1 text-fg-muted">
                  Changing it signs you out on other devices.
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setChangePasswordOpen(true)}
              >
                Change password
              </button>
            </div>
          </section>

          {/* Danger zone */}
          <section
            id="settings-danger"
            className="cf-card p-6"
            style={{ borderColor: 'var(--danger)' }}
          >
            <div className="lbl mb-4" style={{ color: 'var(--danger)' }}>
              Danger zone
            </div>
            <div className="space-y-3">
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-medium text-fg">
                    Reset all conversations
                  </div>
                  <div className="text-[12.5px] text-fg-muted">
                    Permanently deletes transcripts. Cannot be undone.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled
                  title="Bulk reset endpoint ships in v1.1"
                  style={{
                    color: 'var(--danger)',
                    borderColor: 'var(--danger)',
                    opacity: 0.6,
                    cursor: 'not-allowed',
                  }}
                >
                  Reset · v1.1
                </button>
              </div>
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-medium text-fg">
                    Delete workspace
                  </div>
                  <div className="text-[12.5px] text-fg-muted">
                    {role === 'owner'
                      ? 'Schedules the workspace for deletion. You have 7 days to restore before everything is permanently removed.'
                      : 'Only the workspace owner can delete this workspace.'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{
                    color: 'var(--danger)',
                    borderColor: 'var(--danger)',
                    opacity: role === 'owner' ? 1 : 0.5,
                    cursor: role === 'owner' ? 'pointer' : 'not-allowed',
                  }}
                  disabled={role !== 'owner'}
                  onClick={() => role === 'owner' && setDeleteWorkspaceOpen(true)}
                >
                  Delete workspace
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />

      <DeleteWorkspaceModal
        open={deleteWorkspaceOpen}
        onClose={() => setDeleteWorkspaceOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        workspaceSlug={tenant?.slug ?? 'workspace'}
        conversationCount={0}
        leadCount={0}
        documentCount={0}
        loading={deleteMutation.isPending}
      />

      <InviteTeammateModal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        loading={inviteMutation.isPending}
        error={inviteErrorMessage(inviteMutation.error)}
        actorRole={role as 'owner' | 'admin' | 'member' | 'viewer'}
        onSubmit={(payload) => inviteMutation.mutate(payload)}
      />
    </div>
  );
}

function inviteErrorMessage(err: unknown): string | null {
  if (!err) return null;
  const msg =
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
    (err as Error)?.message ??
    'Failed to send invite';
  return msg;
}

function SaveErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  const msg =
    (error as { response?: { data?: { error?: string } } }).response?.data?.error ??
    (error as Error).message ??
    'Failed to save settings';
  return (
    <div
      className="mt-4 flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
      style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
    >
      <AlertCircle size={16} className="shrink-0 mt-0.5" />
      <div>{msg}</div>
    </div>
  );
}

function nameValidationError(name: string): string | undefined {
  const trimmed = name.trim();
  if (trimmed.length === 0) return 'Name is required';
  if (trimmed.length > NAME_MAX) return `Name must be ${NAME_MAX} characters or fewer`;
  return undefined;
}

function domainValidationError(domain: string): string | undefined {
  const trimmed = domain.trim();
  if (trimmed.length === 0) return undefined;
  if (/\s/.test(trimmed)) return 'Domain cannot contain spaces';
  if (/^https?:\/\//i.test(trimmed)) return 'Omit the protocol (no http:// or https://)';
  if (trimmed.includes('/') || trimmed.includes('?')) {
    return 'Hostname only — no paths or query strings';
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(trimmed))
    return 'Enter a valid domain like chat.example.com';
  return undefined;
}

