import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client.js';
import { useAuth } from '../../hooks/use-auth.js';
import { canManageTeam } from '../../lib/role-helpers.js';
import { Callout, useToast } from '../ui/index.js';

interface EmailStatus {
  provider: 'brevo' | 'smtp' | 'log-only' | 'mock';
  brevoConfigured: boolean;
  smtpConfigured: boolean;
  fromAddress: string;
  emailDomain: string;
}

interface EmailConfig {
  senderName?: string;
  replyTo?: string;
  brandColor?: string;
  footerText?: string;
}

interface Props {
  tenantId: string;
  tenantSlug: string;
  tenantConfig: Record<string, unknown>;
}

/**
 * Email Settings card. Shows the resolved provider state, lets an admin
 * override the tenant-branded sender name / reply-to used on end-user
 * emails (team invites today), and fires a test delivery to the acting
 * admin's own inbox to verify the pipeline end-to-end.
 *
 * When BREVO_API_KEY is missing on the server, the Callout makes the
 * honest-disabled state explicit: everything else still persists, but
 * outgoing mail is log-only.
 */
export function EmailSection({ tenantId, tenantSlug, tenantConfig }: Props) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { toast } = useToast();

  const role = user?.role ?? 'member';
  const canEdit = canManageTeam(role); // admin+ only — same tier as workspace identity

  const initialConfig =
    (tenantConfig?.['email'] as EmailConfig | undefined) ?? {};

  const [senderName, setSenderName] = useState(initialConfig.senderName ?? '');
  const [replyTo, setReplyTo] = useState(initialConfig.replyTo ?? '');
  const [isDirty, setIsDirty] = useState(false);

  useEffect(() => {
    if (!isDirty) {
      setSenderName(initialConfig.senderName ?? '');
      setReplyTo(initialConfig.replyTo ?? '');
    }
    // tenantConfig is a fresh object on each re-render; derive stable deps.
  }, [initialConfig.senderName, initialConfig.replyTo, isDirty]);

  const { data: status } = useQuery<EmailStatus>({
    queryKey: ['email-status'],
    queryFn: () => api.get('/admin/email/status').then((r) => r.data),
    staleTime: 60_000,
  });

  const saveMutation = useMutation({
    mutationFn: (patch: EmailConfig) =>
      api.patch(`/tenants/${tenantId}`, {
        config: { email: patch },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant', tenantId] });
      toast.success('Email settings saved');
      setIsDirty(false);
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to save email settings';
      toast.error(msg);
    },
  });

  const testSendMutation = useMutation({
    mutationFn: () => api.post('/admin/email/test', {}).then((r) => r.data),
    onSuccess: (data: { provider: string; to: string }) => {
      toast.success(`Test email sent to ${data.to} via ${data.provider}`);
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Test email failed. Check server logs.';
      toast.error(msg);
    },
  });

  const replyToError = validateReplyTo(replyTo);
  const hasError = Boolean(replyToError);

  const handleSave = () => {
    if (hasError) return;
    const patch: EmailConfig = {};
    if (senderName.trim()) patch.senderName = senderName.trim();
    if (replyTo.trim()) patch.replyTo = replyTo.trim();
    saveMutation.mutate(patch);
  };

  const handleCancel = () => {
    setSenderName(initialConfig.senderName ?? '');
    setReplyTo(initialConfig.replyTo ?? '');
    setIsDirty(false);
  };

  const brevoMissing = status && !status.brevoConfigured && !status.smtpConfigured;
  const providerLabel =
    status?.provider === 'brevo'
      ? 'Brevo'
      : status?.provider === 'smtp'
        ? 'SMTP'
        : status?.provider === 'log-only'
          ? 'Log-only (dev)'
          : status?.provider ?? '—';

  return (
    <section id="settings-email" className="cf-card p-6">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <div className="lbl">Email</div>
          <div className="text-[13.5px] mt-1 text-fg-muted">
            Sender identity used on team invites and future end-user emails.
            Password resets stay ChatForge-branded.
          </div>
        </div>
        <span className="chip chip-accent">Provider: {providerLabel}</span>
      </div>

      {brevoMissing && (
        <div className="mb-4">
          <Callout kind="accent">
            <div className="text-[12.5px] leading-snug">
              Email delivery requires <code>BREVO_API_KEY</code> (or SMTP
              credentials) on the server. Without one, sends are logged to
              the server console only — tenants won't receive them. Configure
              and restart the server to enable real delivery.
            </div>
          </Callout>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="text-[12.5px] text-fg-muted">Sender name</label>
          <input
            className="input mt-1"
            value={senderName}
            maxLength={100}
            placeholder="Defaults to workspace name"
            disabled={!canEdit}
            onChange={(e) => {
              setSenderName(e.target.value);
              setIsDirty(true);
            }}
          />
          <div className="text-[11.5px] text-fg-muted mt-1">
            Appears in the From header on team invites.
          </div>
        </div>
        <div>
          <label className="text-[12.5px] text-fg-muted">Reply-to</label>
          <input
            className="input mt-1 mono"
            type="email"
            value={replyTo}
            maxLength={254}
            placeholder="support@yourdomain.com"
            disabled={!canEdit}
            onChange={(e) => {
              setReplyTo(e.target.value);
              setIsDirty(true);
            }}
          />
          {replyToError ? (
            <p className="text-[11.5px] text-[color:var(--danger)] mt-1">
              {replyToError}
            </p>
          ) : (
            <div className="text-[11.5px] text-fg-muted mt-1">
              Where replies land — on your domain, not ChatForge's.
            </div>
          )}
        </div>
        <div className="col-span-2">
          <label className="text-[12.5px] text-fg-muted">Sending address</label>
          <input
            className="input mt-1 mono"
            value={status ? `${tenantSlug}@${status.emailDomain}` : ''}
            readOnly
          />
          <div className="text-[11.5px] text-fg-muted mt-1">
            Always a ChatForge-controlled domain so DKIM/SPF are handled for
            you. The display name uses your sender name, and replies flow to
            the reply-to address above.
          </div>
        </div>
      </div>

      <div className="mt-5 flex justify-between items-center gap-2 flex-wrap">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={testSendMutation.isPending}
          onClick={() => testSendMutation.mutate()}
          title="Sends a test email to your own address using the current provider"
        >
          {testSendMutation.isPending ? 'Sending…' : 'Send test email'}
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={!isDirty || saveMutation.isPending}
            onClick={handleCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canEdit || !isDirty || hasError || saveMutation.isPending}
            title={canEdit ? undefined : 'Only owners and admins can edit email settings'}
            onClick={handleSave}
          >
            {saveMutation.isPending ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </section>
  );
}

function validateReplyTo(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  // Loose client-side check; the server Zod schema is the authority.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Enter a valid email address';
  }
  return undefined;
}
