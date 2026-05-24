import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  RefreshCw,
  KeyRound,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { canWrite, canManageTeam } from '../lib/role-helpers.js';
import { formatRelative } from '../lib/format.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  LoadingSkeleton,
  useToast,
  SectionHeader,
} from '../components/ui/index.js';
import { ConnectIntegrationModal } from '../components/modals/ConnectIntegrationModal.js';
import { DisconnectIntegrationModal } from '../components/modals/DisconnectIntegrationModal.js';

interface IntegrationStatus {
  platform: string;
  siteUrl: string | null;
  productCount: number;
  woocommerce: {
    connected: boolean;
    siteUrl: string | null;
  };
}

// Mirrors server's `IntegrationsConfigSchema.webhookSourceName` regex. Keep in
// sync with `packages/server/src/modules/tenant/tenant.schema.ts`.
const WEBHOOK_SOURCE_RE = /^[a-z0-9][a-z0-9_-]*$/;
const WEBHOOK_SOURCE_MAX = 64;

function webhookSourceError(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined; // empty is valid (clears the override)
  if (trimmed.length > WEBHOOK_SOURCE_MAX) {
    return `Must be ${WEBHOOK_SOURCE_MAX} characters or fewer`;
  }
  if (!WEBHOOK_SOURCE_RE.test(trimmed)) {
    return 'Lowercase letters, digits, underscore, dash only; must start with a letter or digit';
  }
  return undefined;
}

// Lead payloads carry PII; require HTTPS so they never transit in the clear.
// 2048 is a pragmatic max URL length across servers and browsers; the server's
// validateOutboundUrl SSRF guard will re-check at dispatch regardless.
const WEBHOOK_URL_MAX = 2048;

function webhookUrlError(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined; // empty clears the URL
  if (trimmed.length > WEBHOOK_URL_MAX) {
    return `Must be ${WEBHOOK_URL_MAX} characters or fewer`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'Enter a valid URL like https://hooks.example.com/chatforge';
  }
  if (parsed.protocol !== 'https:') {
    return 'Webhook URL must start with https:// — lead payloads carry PII';
  }
  return undefined;
}

interface TenantConfigData {
  id: string;
  config: Record<string, unknown>;
}

type TestResult =
  | { ok: true; storeName: string; productCount: number }
  | {
      ok: false;
      reason: 'unreachable' | 'invalid_credentials' | 'not_woocommerce' | 'unknown';
      message: string;
    };

interface WooForm {
  siteUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

const EMPTY_FORM: WooForm = { siteUrl: '', consumerKey: '', consumerSecret: '' };

// Backend tenant.schema WooCommerceConfigSchema enforces min(10) on both
// consumerKey and consumerSecret, and url() on the site URL. Gate the
// primary button locally so Test & Save only fires with plausibly-valid
// credentials — avoids a noisy 400 round-trip.
const WC_SECRET_MIN = 10;

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function wooFormError(form: WooForm): {
  urlError?: string;
  keyError?: string;
  secretError?: string;
  canSubmit: boolean;
} {
  const siteUrl = form.siteUrl.trim();
  const consumerKey = form.consumerKey.trim();
  const consumerSecret = form.consumerSecret.trim();

  const urlError =
    siteUrl.length === 0
      ? undefined
      : isValidUrl(siteUrl)
        ? undefined
        : 'Enter a full URL like https://yourstore.com';
  const keyError =
    consumerKey.length === 0
      ? undefined
      : consumerKey.length < WC_SECRET_MIN
        ? `Consumer key must be at least ${WC_SECRET_MIN} characters`
        : undefined;
  const secretError =
    consumerSecret.length === 0
      ? undefined
      : consumerSecret.length < WC_SECRET_MIN
        ? `Consumer secret must be at least ${WC_SECRET_MIN} characters`
        : undefined;

  const canSubmit =
    siteUrl.length > 0 &&
    consumerKey.length >= WC_SECRET_MIN &&
    consumerSecret.length >= WC_SECRET_MIN &&
    isValidUrl(siteUrl);

  return {
    ...(urlError !== undefined ? { urlError } : {}),
    ...(keyError !== undefined ? { keyError } : {}),
    ...(secretError !== undefined ? { secretError } : {}),
    canSubmit,
  };
}

interface JobSummary {
  id?: string | null;
  name: string;
  data: { tenantId?: string } & Record<string, unknown>;
  timestamp: number;
  finishedOn?: number;
  failedReason?: string;
}

interface JobsResponse {
  waiting: JobSummary[];
  active: JobSummary[];
  completed: JobSummary[];
  failed: JobSummary[];
}

type JobStatus = 'idle' | 'running' | 'ok' | 'failed';

interface TenantJobStatus {
  status: JobStatus;
  lastFinishedAt: Date | null;
  lastError: string | null;
  activeCount: number;
}

function useTenantJobStatus(tenantId: string | undefined): TenantJobStatus {
  const { data } = useQuery<JobsResponse>({
    queryKey: ['integration-jobs'],
    queryFn: () => api.get('/integration/jobs').then((r) => r.data),
    enabled: !!tenantId,
    refetchInterval: (query) => {
      const d = query.state.data as JobsResponse | undefined;
      if (!d || !tenantId) return 60_000;
      const hasActive =
        forTenant(d.active, tenantId).length > 0 ||
        forTenant(d.waiting, tenantId).length > 0;
      return hasActive ? 15_000 : 60_000;
    },
  });

  return useMemo<TenantJobStatus>(() => {
    if (!data || !tenantId) {
      return { status: 'idle', lastFinishedAt: null, lastError: null, activeCount: 0 };
    }
    const active = forTenant(data.active, tenantId);
    const waiting = forTenant(data.waiting, tenantId);
    const completed = forTenant(data.completed, tenantId);
    const failed = forTenant(data.failed, tenantId);

    const activeCount = active.length + waiting.length;
    if (activeCount > 0) {
      return { status: 'running', lastFinishedAt: null, lastError: null, activeCount };
    }

    const lastCompleted = completed[0];
    const lastFailed = failed[0];
    const completedAt = lastCompleted?.finishedOn ?? 0;
    const failedAt = lastFailed?.finishedOn ?? 0;

    if (!completedAt && !failedAt) {
      return { status: 'idle', lastFinishedAt: null, lastError: null, activeCount: 0 };
    }
    if (failedAt > completedAt) {
      return {
        status: 'failed',
        lastFinishedAt: new Date(failedAt),
        lastError: lastFailed?.failedReason ?? 'Sync failed',
        activeCount: 0,
      };
    }
    return {
      status: 'ok',
      lastFinishedAt: new Date(completedAt),
      lastError: null,
      activeCount: 0,
    };
  }, [data, tenantId]);
}

function forTenant(jobs: JobSummary[] | undefined, tenantId: string): JobSummary[] {
  if (!jobs) return [];
  return jobs
    .filter((j) => j.data?.tenantId === tenantId)
    .sort((a, b) => (b.finishedOn ?? b.timestamp) - (a.finishedOn ?? a.timestamp));
}

interface AvailableIntegration {
  name: string;
  description: string;
  iconBg: string;
  icon: string;
  comingSoon?: boolean;
}

const AVAILABLE_INTEGRATIONS: AvailableIntegration[] = [
  {
    name: 'Shopify',
    description: 'Sync products, orders, customers from Shopify storefronts.',
    iconBg: '#95BF47',
    icon: '🛒',
    comingSoon: true,
  },
  {
    name: 'HubSpot',
    description: 'Push leads as contacts and deals into your CRM.',
    iconBg: '#FF7A59',
    icon: '🧲',
    comingSoon: true,
  },
  {
    name: 'Salesforce',
    description: 'CRM leads + opportunities via Connected App.',
    iconBg: '#00A1E0',
    icon: '☁',
    comingSoon: true,
  },
  {
    name: 'Slack',
    description: 'Handoff notifications into a channel, reply from Slack.',
    iconBg: '#4A154B',
    icon: '#',
    comingSoon: true,
  },
  {
    name: 'Zendesk',
    description: 'Escalate handoffs into support tickets.',
    iconBg: '#03363D',
    icon: '🎫',
    comingSoon: true,
  },
  {
    name: 'Webhook',
    description: 'Custom POST on lead and conversation events.',
    iconBg: 'var(--fg)',
    icon: '⚡',
    comingSoon: true,
  },
];

interface WebhookHeatmapBucket {
  hourStart: string;
  delivered: number;
  failed: number;
  dead: number;
  queued: number;
}

interface WebhookHeatmapData {
  bucketSize: 'hour';
  windowHours: number;
  generatedAt: string;
  buckets: WebhookHeatmapBucket[];
  totals: { delivered: number; failed: number; dead: number; queued: number };
}

type HeatmapCellKind = 'success' | 'partial' | 'fail' | 'none';

function classifyBucket(bucket: WebhookHeatmapBucket): HeatmapCellKind {
  const total =
    bucket.delivered + bucket.failed + bucket.dead + bucket.queued;
  if (total === 0) return 'none';
  const hasHardFailure = bucket.dead > 0;
  const hasRetrying = bucket.failed > 0 || bucket.queued > 0;
  if (hasHardFailure && bucket.delivered === 0) return 'fail';
  if (hasHardFailure || hasRetrying) return 'partial';
  return 'success';
}

function formatHourLabel(iso: string): string {
  const d = new Date(iso);
  const hh = d.getHours().toString().padStart(2, '0');
  return `${hh}:00`;
}

export function IntegrationsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  // Integrations page: webhook URL + source name are member+; WooCommerce
  // credentials are admin+ (sensitive). Viewer is always read-only.
  const canEditCredentials = canManageTeam(user?.role); // admin+
  const canEditWebhookFields = canWrite(user?.role); // member+
  const { toast } = useToast();

  const { data: status, isLoading, isError, error, refetch } = useQuery<IntegrationStatus>({
    queryKey: ['integrations'],
    queryFn: () => api.get('/admin/integrations').then((r) => r.data),
  });

  // Tenant config is fetched separately so the webhook-source card can
  // populate the current value and save without racing the WooCommerce card.
  const { data: tenant } = useQuery<TenantConfigData>({
    queryKey: ['tenant', user?.tenantId],
    queryFn: () => api.get(`/tenants/${user?.tenantId}`).then((r) => r.data),
    enabled: !!user?.tenantId,
  });

  const jobStatus = useTenantJobStatus(user?.tenantId);

  const { data: webhookHeatmap } = useQuery<WebhookHeatmapData>({
    queryKey: ['webhook-deliveries', 24],
    queryFn: () =>
      api
        .get('/admin/integrations/webhook-deliveries', { params: { hours: 24 } })
        .then((r) => r.data),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const [wooForm, setWooForm] = useState<WooForm>(EMPTY_FORM);
  const [showDisconnect, setShowDisconnect] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateForm, setRotateForm] = useState<WooForm>(EMPTY_FORM);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [rotateTestResult, setRotateTestResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [rotateTesting, setRotateTesting] = useState(false);
  const [connectContext, setConnectContext] = useState<string | null>(null);

  // Webhook source name: controlled input hydrated from tenant.config.
  const currentWebhookSource = useMemo(() => {
    const integrations = tenant?.config?.['integrations'];
    if (
      integrations &&
      typeof integrations === 'object' &&
      !Array.isArray(integrations) &&
      'webhookSourceName' in integrations
    ) {
      const v = (integrations as Record<string, unknown>)['webhookSourceName'];
      return typeof v === 'string' ? v : '';
    }
    return '';
  }, [tenant]);
  const [webhookSource, setWebhookSource] = useState<string>('');
  const [webhookSourceDirty, setWebhookSourceDirty] = useState(false);
  useEffect(() => {
    if (!webhookSourceDirty) setWebhookSource(currentWebhookSource);
  }, [currentWebhookSource, webhookSourceDirty]);
  const webhookSourceValidation = webhookSourceError(webhookSource);

  // Webhook URL: controlled input hydrated from tenant.config.webhookUrl.
  // Empty string disables dispatch (webhook worker short-circuits on !url).
  const currentWebhookUrl = useMemo(() => {
    const v = tenant?.config?.['webhookUrl'];
    return typeof v === 'string' ? v : '';
  }, [tenant]);
  const [webhookUrl, setWebhookUrl] = useState<string>('');
  const [webhookUrlDirty, setWebhookUrlDirty] = useState(false);
  useEffect(() => {
    if (!webhookUrlDirty) setWebhookUrl(currentWebhookUrl);
  }, [currentWebhookUrl, webhookUrlDirty]);
  const webhookUrlValidation = webhookUrlError(webhookUrl);

  // WooCommerce order-status labels (read-only here; auto-discovered server-side
  // from the merchant's store, refreshable on demand). Keyed by WC status slug.
  const wooStatusLabels = useMemo<Record<string, string>>(() => {
    const woo = tenant?.config?.['woocommerce'];
    if (woo && typeof woo === 'object' && !Array.isArray(woo)) {
      const sl = (woo as Record<string, unknown>)['statusLabels'];
      if (sl && typeof sl === 'object' && !Array.isArray(sl)) {
        return sl as Record<string, string>;
      }
    }
    return {};
  }, [tenant]);
  const wooStatusLabelsUpdatedAt = useMemo<string | null>(() => {
    const woo = tenant?.config?.['woocommerce'];
    if (woo && typeof woo === 'object' && !Array.isArray(woo)) {
      const v = (woo as Record<string, unknown>)['statusLabelsUpdatedAt'];
      return typeof v === 'string' ? v : null;
    }
    return null;
  }, [tenant]);

  const saveMutation = useMutation({
    mutationFn: (data: WooForm) =>
      api.patch(`/tenants/${user?.tenantId}`, {
        config: {
          woocommerce: {
            url: data.siteUrl,
            consumerKey: data.consumerKey,
            consumerSecret: data.consumerSecret,
          },
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations'] });
      setWooForm(EMPTY_FORM);
      setRotateForm(EMPTY_FORM);
      setTestResult(null);
      setRotateTestResult(null);
      setRotating(false);
      toast.success('WooCommerce saved');
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to save credentials';
      toast.error(msg);
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () =>
      api.patch(`/tenants/${user?.tenantId}`, { config: { woocommerce: null } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations'] });
      setShowDisconnect(false);
      toast.success('WooCommerce disconnected');
    },
    onError: () => {
      toast.error('Failed to disconnect WooCommerce');
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => api.post('/integration/sync'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integration-jobs'] });
      toast.success('Sync queued');
    },
    onError: () => {
      toast.error('Failed to queue sync');
    },
  });

  const refreshStatusLabelsMutation = useMutation({
    mutationFn: () =>
      api.post('/admin/integrations/woocommerce/status-labels/refresh').then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant', user?.tenantId] });
      toast.success('Order status labels refreshed from your store');
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to refresh order status labels';
      toast.error(msg);
    },
  });

  const saveWebhookSourceMutation = useMutation({
    mutationFn: (value: string) =>
      api.patch(`/tenants/${user?.tenantId}`, {
        // Empty string clears the override — deep-merge on the server keeps
        // sibling integrations keys untouched.
        config: { integrations: { webhookSourceName: value.trim() || undefined } },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant', user?.tenantId] });
      setWebhookSourceDirty(false);
      toast.success('Webhook payload source saved');
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to save webhook source';
      toast.error(msg);
    },
  });

  const saveWebhookUrlMutation = useMutation({
    mutationFn: (value: string) =>
      api.patch(`/tenants/${user?.tenantId}`, {
        // Empty string disables dispatch; webhook.worker short-circuits when
        // the URL is falsy. Deep-merge preserves sibling config keys.
        config: { webhookUrl: value.trim() },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant', user?.tenantId] });
      setWebhookUrlDirty(false);
      toast.success('Webhook URL saved');
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to save webhook URL';
      toast.error(msg);
    },
  });

  async function runTest(form: WooForm, target: 'connect' | 'rotate'): Promise<TestResult | null> {
    const setter = target === 'connect' ? setTestResult : setRotateTestResult;
    const loader = target === 'connect' ? setTesting : setRotateTesting;
    setter(null);
    loader(true);
    try {
      const { data } = await api.post<TestResult>('/integration/test-connection', {
        url: form.siteUrl,
        consumerKey: form.consumerKey,
        consumerSecret: form.consumerSecret,
      });
      setter(data);
      return data;
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Test failed — check the form fields';
      const result: TestResult = { ok: false, reason: 'unknown', message: msg };
      setter(result);
      return result;
    } finally {
      loader(false);
    }
  }

  async function handleTestAndConnect() {
    const result = await runTest(wooForm, 'connect');
    if (result?.ok) saveMutation.mutate(wooForm);
  }

  async function handleTestAndRotate() {
    const result = await runTest(rotateForm, 'rotate');
    if (result?.ok) saveMutation.mutate(rotateForm);
  }

  if (isLoading) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Connect" title="Integrations" />
        <div className="px-8 py-6">
          <LoadingSkeleton variant="page" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Connect" title="Integrations" />
        <div className="px-8 py-6">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      </div>
    );
  }

  const connected = !!status?.woocommerce.connected;
  const canSync = connected && jobStatus.status !== 'running';
  const connectValidation = wooFormError(wooForm);
  const rotateValidation = wooFormError(rotateForm);

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Connect"
        title="Integrations"
        subtitle="Wire ChatForge into the tools your team already uses"
      />

      <div className="px-8 py-6 space-y-10">
        {/* ── Group 1: Store & catalog ─────────────────────────────────── */}
        <div className="space-y-4">
          <GroupHeading
            title="Store & catalog"
            caption="Connect your store so the assistant can answer product, pricing, stock, and order questions."
          />

        {/* WooCommerce card — connected state */}
        {connected ? (
          <section className="cf-card p-5">
            <div className="flex items-start gap-5">
              <div
                className="w-10 h-10 rounded-lg grid place-items-center text-[18px] shrink-0"
                style={{ background: '#96588a', color: '#fff' }}
              >
                🛍️
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="text-[16px] font-semibold text-fg">WooCommerce</h2>
                  <span className="chip chip-success">connected</span>
                </div>
                <p className="text-[12.5px] text-fg-muted mt-1">
                  Connected to{' '}
                  {status?.siteUrl ? (
                    <a
                      href={status.siteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mono text-accent-ink hover:underline"
                    >
                      {cleanHostname(status.siteUrl)}
                    </a>
                  ) : (
                    <span className="mono">(configured)</span>
                  )}
                  {jobStatus.lastFinishedAt && (
                    <>
                      {' · synced '}
                      {formatRelative(jobStatus.lastFinishedAt)}
                    </>
                  )}
                </p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4">
                  <Stat label="Products synced" value={(status?.productCount ?? 0).toLocaleString()} />
                  <Stat label="Last sync" value={<LastSyncValue jobStatus={jobStatus} />} />
                  <Stat label="Platform" value={<span className="uppercase">{status?.platform ?? '—'}</span>} />
                  <Stat
                    label="Status"
                    value={
                      jobStatus.status === 'failed' ? (
                        <span className="text-[color:var(--danger)]">Needs attention</span>
                      ) : (
                        <span className="text-[color:var(--success)]">Healthy</span>
                      )
                    }
                  />
                </div>
              </div>
              {/* Action column — Resync is the main action (primary), Configure
                  toggles the rotate form (ghost), Disconnect is destructive (danger).
                  All three use tokens.css btn-* variants; no inline color overrides. */}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => syncMutation.mutate()}
                  disabled={!canEditCredentials || !canSync || syncMutation.isPending}
                  title={
                    !canEditCredentials
                      ? 'Only admins can trigger integration sync'
                      : undefined
                  }
                >
                  <RefreshCw
                    size={14}
                    className={
                      syncMutation.isPending || jobStatus.status === 'running'
                        ? 'animate-spin'
                        : ''
                    }
                  />
                  {jobStatus.status === 'running' ? 'Syncing…' : 'Resync'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setRotating((v) => !v);
                    setRotateForm(EMPTY_FORM);
                    setRotateTestResult(null);
                  }}
                  disabled={!canEditCredentials}
                  title={
                    !canEditCredentials
                      ? 'Only admins can rotate WooCommerce credentials'
                      : undefined
                  }
                >
                  <KeyRound size={14} />
                  {rotating ? 'Close' : 'Configure'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => setShowDisconnect(true)}
                  disabled={!canEditCredentials}
                  title={
                    !canEditCredentials
                      ? 'Only admins can disconnect integrations'
                      : undefined
                  }
                >
                  Disconnect
                </button>
              </div>
            </div>

            {rotating && (
              <div className="mt-5 rounded-lg border border-line bg-bg-sunken p-4">
                <p className="text-[11.5px] text-fg-muted mb-3">
                  Save only fires after the new keys pass a live Test & Save.
                </p>
                <div className="space-y-3">
                  <div className="field">
                    <label htmlFor="rotate-site-url">New Site URL</label>
                    <input
                      id="rotate-site-url"
                      type="url"
                      className="input"
                      value={rotateForm.siteUrl}
                      onChange={(e) => setRotateForm({ ...rotateForm, siteUrl: e.target.value })}
                      placeholder={status?.siteUrl ?? 'https://yourstore.com'}
                    />
                    {rotateValidation.urlError && (
                      <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                        {rotateValidation.urlError}
                      </p>
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="rotate-consumer-key">New Consumer Key</label>
                    <input
                      id="rotate-consumer-key"
                      type="text"
                      className="input mono"
                      value={rotateForm.consumerKey}
                      onChange={(e) => setRotateForm({ ...rotateForm, consumerKey: e.target.value })}
                      placeholder="ck_..."
                    />
                    {rotateValidation.keyError && (
                      <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                        {rotateValidation.keyError}
                      </p>
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="rotate-consumer-secret">New Consumer Secret</label>
                    <input
                      id="rotate-consumer-secret"
                      type="password"
                      className="input mono"
                      value={rotateForm.consumerSecret}
                      onChange={(e) =>
                        setRotateForm({ ...rotateForm, consumerSecret: e.target.value })
                      }
                      placeholder="cs_..."
                    />
                    {rotateValidation.secretError && (
                      <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                        {rotateValidation.secretError}
                      </p>
                    )}
                  </div>
                  <TestResultBanner result={rotateTestResult} />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleTestAndRotate}
                      disabled={
                        !rotateValidation.canSubmit ||
                        rotateTesting ||
                        saveMutation.isPending
                      }
                    >
                      {rotateTesting
                        ? 'Testing…'
                        : saveMutation.isPending
                          ? 'Saving…'
                          : 'Test & Save'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="cf-card p-5">
            <div className="flex items-start gap-5">
              <div
                className="w-10 h-10 rounded-lg grid place-items-center text-[18px] shrink-0"
                style={{ background: '#96588a', color: '#fff' }}
              >
                🛍️
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 flex-wrap">
                  <h2 className="text-[16px] font-semibold text-fg">WooCommerce</h2>
                  <span className="chip">not connected</span>
                </div>
                <p className="text-[12.5px] text-fg-muted mt-1">
                  Sync products, orders, and shipment tracking from your WooCommerce store.
                </p>

                <div className="mt-4 space-y-3 max-w-xl">
                  <div className="field">
                    <label htmlFor="connect-site-url">Site URL</label>
                    <input
                      id="connect-site-url"
                      type="url"
                      className="input"
                      value={wooForm.siteUrl}
                      onChange={(e) => setWooForm({ ...wooForm, siteUrl: e.target.value })}
                      placeholder="https://yourstore.com"
                    />
                    {connectValidation.urlError && (
                      <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                        {connectValidation.urlError}
                      </p>
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="connect-consumer-key">Consumer Key</label>
                    <input
                      id="connect-consumer-key"
                      type="text"
                      className="input mono"
                      value={wooForm.consumerKey}
                      onChange={(e) => setWooForm({ ...wooForm, consumerKey: e.target.value })}
                      placeholder="ck_..."
                    />
                    {connectValidation.keyError && (
                      <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                        {connectValidation.keyError}
                      </p>
                    )}
                  </div>
                  <div className="field">
                    <label htmlFor="connect-consumer-secret">Consumer Secret</label>
                    <input
                      id="connect-consumer-secret"
                      type="password"
                      className="input mono"
                      value={wooForm.consumerSecret}
                      onChange={(e) => setWooForm({ ...wooForm, consumerSecret: e.target.value })}
                      placeholder="cs_..."
                    />
                    {connectValidation.secretError && (
                      <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                        {connectValidation.secretError}
                      </p>
                    )}
                  </div>
                  <TestResultBanner result={testResult} />
                  <div className="flex items-center justify-between gap-3">
                    <a
                      href="https://woocommerce.com/document/woocommerce-rest-api/"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[12px] text-accent-ink hover:underline inline-flex items-center gap-1"
                    >
                      <KeyRound size={12} />
                      Where do I get these keys?
                    </a>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleTestAndConnect}
                      disabled={
                        !connectValidation.canSubmit ||
                        testing ||
                        saveMutation.isPending
                      }
                    >
                      {testing
                        ? 'Testing…'
                        : saveMutation.isPending
                          ? 'Saving…'
                          : 'Test & Connect'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

          {/* Order status labels — read-only view of how WC statuses appear in
              chat, auto-discovered from the store. Only meaningful once connected. */}
          {connected && (
            <OrderStatusLabelsCard
              labels={wooStatusLabels}
              updatedAt={wooStatusLabelsUpdatedAt}
              canRefresh={canEditCredentials}
              refreshing={refreshStatusLabelsMutation.isPending}
              onRefresh={() => refreshStatusLabelsMutation.mutate()}
            />
          )}
        </div>

        {/* ── Group 2: More integrations ──────────────────────────────── */}
        <div className="space-y-4">
          <GroupHeading
            title="More integrations"
            caption="Additional platforms and lead destinations. These are on the roadmap."
          />

        {/* Available integrations */}
        <section>
          <div className="lbl mb-3">Available integrations</div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {AVAILABLE_INTEGRATIONS.map((it) => (
              <div key={it.name} className="cf-card p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between">
                  <div
                    className="w-10 h-10 rounded-md grid place-items-center text-[16px] text-white"
                    style={{ background: it.iconBg }}
                  >
                    {it.icon}
                  </div>
                  <span className="chip">{it.comingSoon ? 'planned' : 'available'}</span>
                </div>
                <div>
                  <div className="text-[13.5px] font-medium text-fg">{it.name}</div>
                  <div className="text-[12.5px] text-fg-muted mt-0.5 line-clamp-2">
                    {it.description}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost mt-auto self-start"
                  onClick={() => setConnectContext(it.name)}
                >
                  Connect →
                </button>
              </div>
            ))}
          </div>
        </section>

        </div>

        {/* ── Group 3: Lead delivery ──────────────────────────────────── */}
        <div className="space-y-4">
          <GroupHeading
            title="Lead delivery"
            caption="Where captured leads are sent, and how delivery is performing."
          />

        {/* Webhook URL — outbound lead webhook endpoint. Backend dispatch already
            works (BullMQ worker + SSRF guard + retries + dead-letter); this card
            is the tenant-facing surface for it. Full integration adapter with
            events-to-sync and signing secrets ships later in v1.1 via the
            ConnectIntegrationModal — this stays as the lightweight "paste a URL"
            affordance. */}
        <section className="cf-card p-5">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-6 md:gap-10">
            <div>
              <div className="lbl mb-1">Webhook URL</div>
              <div className="text-[13px] text-fg-muted">
                Captured leads (<span className="mono">lead_captured</span> event) are
                POSTed to this endpoint. Leave blank to disable webhook dispatch.
              </div>
            </div>
            <div>
              <label className="text-[12.5px] text-fg-muted">Endpoint</label>
              <input
                className="input mt-1 mono"
                type="url"
                value={webhookUrl}
                maxLength={WEBHOOK_URL_MAX}
                placeholder="https://hooks.example.com/chatforge"
                onChange={(e) => {
                  setWebhookUrl(e.target.value);
                  setWebhookUrlDirty(true);
                }}
              />
              {webhookUrlValidation ? (
                <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                  {webhookUrlValidation}
                </p>
              ) : (
                <p className="text-[11.5px] text-fg-subtle mt-1">
                  Must start with <span className="mono">https://</span>. Max{' '}
                  {WEBHOOK_URL_MAX.toLocaleString()} chars.
                </p>
              )}
            </div>
          </div>
          <div className="mt-5 pt-4 border-t border-line flex justify-end gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!webhookUrlDirty || saveWebhookUrlMutation.isPending}
              onClick={() => {
                setWebhookUrl(currentWebhookUrl);
                setWebhookUrlDirty(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                !canEditWebhookFields ||
                !webhookUrlDirty ||
                !!webhookUrlValidation ||
                saveWebhookUrlMutation.isPending
              }
              title={
                !canEditWebhookFields ? 'Viewers have read-only access' : undefined
              }
              onClick={() => saveWebhookUrlMutation.mutate(webhookUrl)}
            >
              {saveWebhookUrlMutation.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </section>

        {/* Webhook payload source name — tenant branding for outbound webhook `source` field. */}
        <section className="cf-card p-5">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-6 md:gap-10">
            {/* Left column — title + description */}
            <div>
              <div className="lbl mb-1">Webhook payload source</div>
              <div className="text-[13px] text-fg-muted">
                Stamps a <span className="mono">source</span> field onto every outbound
                lead webhook (<span className="mono">lead_captured</span> event). Pick a short
                identifier your receiver can switch on — e.g. your brand slug.
                Leave blank to send payloads without a <span className="mono">source</span> field
                (current behaviour for new tenants).
              </div>
            </div>

            {/* Right column — input + example payload preview */}
            <div>
              <label className="text-[12.5px] text-fg-muted">Source name</label>
              <input
                className="input mt-1"
                value={webhookSource}
                maxLength={WEBHOOK_SOURCE_MAX + 10}
                placeholder="acme"
                onChange={(e) => {
                  setWebhookSource(e.target.value);
                  setWebhookSourceDirty(true);
                }}
              />
              {webhookSourceValidation ? (
                <p className="text-[11.5px] mt-1" style={{ color: 'var(--danger)' }}>
                  {webhookSourceValidation}
                </p>
              ) : (
                <p className="text-[11.5px] text-fg-subtle mt-1">
                  Lowercase letters, digits, underscore, dash. Max {WEBHOOK_SOURCE_MAX} chars.
                </p>
              )}

              {/* Live preview of the resulting POST body so the tenant sees exactly what
                  their receiver will get. Keeps the right column visually weighted. */}
              <div className="mt-4">
                <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle mb-1">
                  Example payload
                </div>
                <pre
                  className="mono text-[11.5px] leading-snug rounded-md border border-line p-3 overflow-x-auto"
                  style={{ background: 'var(--bg-sunken)' }}
                >
{`{
  "event": "lead_captured",${webhookSource.trim() && !webhookSourceValidation ? `\n  "source": "${webhookSource.trim()}",` : ''}
  "lead": { "id": "...", "email": "...", ... }
}`}
                </pre>
              </div>
            </div>
          </div>

          {/* Footer action row — spans the full card width, right-aligned. */}
          <div className="mt-5 pt-4 border-t border-line flex justify-end gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!webhookSourceDirty || saveWebhookSourceMutation.isPending}
              onClick={() => {
                setWebhookSource(currentWebhookSource);
                setWebhookSourceDirty(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                !canEditWebhookFields ||
                !webhookSourceDirty ||
                !!webhookSourceValidation ||
                saveWebhookSourceMutation.isPending
              }
              title={
                !canEditWebhookFields ? 'Viewers have read-only access' : undefined
              }
              onClick={() => saveWebhookSourceMutation.mutate(webhookSource)}
            >
              {saveWebhookSourceMutation.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </section>

        {/* Webhook deliveries heatmap */}
        <WebhookHeatmapCard data={webhookHeatmap} />
        </div>
      </div>

      <ConnectIntegrationModal
        open={!!connectContext}
        onClose={() => setConnectContext(null)}
        integration={connectContext}
        onSubmit={(_payload) => {
          toast.warning(
            `${connectContext} integration is planned — credentials captured but not yet persisted.`,
          );
          setConnectContext(null);
        }}
        onTest={() => {
          toast.info(`Test mode for ${connectContext} is not implemented yet.`);
        }}
      />

      <DisconnectIntegrationModal
        open={showDisconnect}
        onClose={() => setShowDisconnect(false)}
        onConfirm={() => disconnectMutation.mutate()}
        integration="WooCommerce"
        loading={disconnectMutation.isPending}
        impact={[
          `Scheduled 6-hour product sync will stop`,
          `${(status?.productCount ?? 0).toLocaleString()} products stay in place`,
          'Re-indexing will fail until you reconnect',
        ]}
      />
    </div>
  );
}

/**
 * Section divider used to bifurcate the page into bounded groups
 * (Store & catalog / More integrations / Lead delivery). Matches the page's
 * existing type scale and uses the shared `--line` border token.
 */
function GroupHeading({ title, caption }: { title: string; caption: string }) {
  return (
    <div className="border-b border-line pb-2.5">
      <h2 className="text-[14px] font-semibold text-fg">{title}</h2>
      <p className="text-[12.5px] text-fg-muted mt-0.5">{caption}</p>
    </div>
  );
}

/**
 * Read-only view of the tenant's WooCommerce order-status display labels.
 * Labels are auto-discovered server-side from the merchant's store (including
 * custom statuses); this card surfaces them for transparency plus a manual
 * "Refresh from store" re-sync. Editing individual labels is intentionally not
 * offered here — a re-sync would overwrite manual edits; see the backend
 * follow-up TODO for merge-preserving overrides.
 */
function OrderStatusLabelsCard({
  labels,
  updatedAt,
  canRefresh,
  refreshing,
  onRefresh,
}: {
  labels: Record<string, string>;
  updatedAt: string | null;
  canRefresh: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));

  return (
    <section className="cf-card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[15px] font-semibold text-fg">Order status labels</h3>
            {entries.length > 0 && (
              <span className="chip">
                {entries.length} {entries.length === 1 ? 'status' : 'statuses'}
              </span>
            )}
          </div>
          <p className="text-[12.5px] text-fg-muted mt-1 max-w-xl">
            How your store's order statuses appear to customers in chat — synced
            automatically from WooCommerce, including custom statuses. A paid order
            still awaiting manual confirmation (e.g. UPI) is shown as “Payment
            Received — Awaiting Processing”, never “Payment Pending”.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost shrink-0"
          onClick={onRefresh}
          disabled={!canRefresh || refreshing}
          title={!canRefresh ? 'Only admins can refresh order status labels' : undefined}
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          {refreshing ? 'Refreshing…' : 'Refresh from store'}
        </button>
      </div>

      {entries.length > 0 ? (
        <div className="mt-4 rounded-lg border border-line overflow-hidden">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3 px-3 py-2 text-[11px] uppercase tracking-wider text-fg-subtle bg-bg-sunken">
            <span>WooCommerce status</span>
            <span>Shown to customer</span>
          </div>
          {entries.map(([slug, label]) => (
            <div
              key={slug}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3 px-3 py-2 text-[12.5px] items-center border-t border-line"
            >
              <span className="mono text-fg-muted truncate" title={slug}>
                {slug}
              </span>
              <span className="text-fg truncate" title={label}>
                {label}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-line bg-bg-sunken p-4 text-[12.5px] text-fg-muted">
          No statuses synced yet. They populate automatically the first time a
          customer asks about an order, or click <strong>Refresh from store</strong>{' '}
          to sync now.
        </div>
      )}

      <p className="text-[11.5px] text-fg-subtle mt-3">
        {updatedAt ? (
          <>Last synced {formatRelative(new Date(updatedAt))}.</>
        ) : (
          'Not synced yet.'
        )}{' '}
        Re-sync after adding or renaming a status in WooCommerce.
      </p>
    </section>
  );
}

function heatmapColor(kind: 'success' | 'partial' | 'fail' | 'none'): string {
  switch (kind) {
    case 'success':
      return 'var(--success)';
    case 'partial':
      return 'var(--warning)';
    case 'fail':
      return 'var(--danger)';
    case 'none':
    default:
      return 'var(--bg-sunken)';
  }
}

function WebhookHeatmapCard({ data }: { data: WebhookHeatmapData | undefined }) {
  const totals = data?.totals ?? { delivered: 0, failed: 0, dead: 0, queued: 0 };
  const attempts =
    totals.delivered + totals.failed + totals.dead + totals.queued;
  const successPct = attempts > 0
    ? Math.round((totals.delivered / attempts) * 1000) / 10
    : null;

  const columnCount = data?.buckets.length ?? 24;

  return (
    <section className="cf-card p-5">
      <div className="flex items-center justify-between mb-3">
        <div>
          <div className="lbl">Webhook deliveries · last 24h</div>
          <div className="text-[14px] font-medium mt-0.5">
            {attempts === 0
              ? 'no deliveries yet'
              : successPct !== null
                ? `${successPct.toFixed(1)}% delivered · ${attempts.toLocaleString()} attempt${attempts === 1 ? '' : 's'}`
                : 'no deliveries yet'}
          </div>
        </div>
        <span className="text-[11.5px] mono text-fg-subtle">
          {columnCount} windows · 1h each
        </span>
      </div>
      <div
        className="gap-1"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
        }}
      >
        {(data?.buckets ?? Array.from({ length: 24 }, () => null)).map(
          (bucket, i) => {
            if (!bucket) {
              return (
                <span
                  key={i}
                  className="h-5 rounded-sm w-full"
                  style={{ background: heatmapColor('none') }}
                />
              );
            }
            const kind = classifyBucket(bucket);
            const total =
              bucket.delivered + bucket.failed + bucket.dead + bucket.queued;
            const tooltipParts = [
              `${formatHourLabel(bucket.hourStart)} · ${total} attempt${total === 1 ? '' : 's'}`,
            ];
            if (bucket.delivered > 0) tooltipParts.push(`${bucket.delivered} delivered`);
            if (bucket.failed > 0) tooltipParts.push(`${bucket.failed} retrying`);
            if (bucket.dead > 0) tooltipParts.push(`${bucket.dead} dead`);
            if (bucket.queued > 0) tooltipParts.push(`${bucket.queued} queued`);
            return (
              <span
                key={bucket.hourStart}
                className="h-5 rounded-sm w-full"
                title={tooltipParts.join(' · ')}
                style={{ background: heatmapColor(kind) }}
              />
            );
          },
        )}
      </div>
      <div className="mt-3 flex items-center gap-4 text-[11.5px] text-fg-subtle">
        <LegendSwatch color={heatmapColor('success')} label="all delivered" />
        <LegendSwatch color={heatmapColor('partial')} label="retrying or mixed" />
        <LegendSwatch color={heatmapColor('fail')} label="dead" />
        <LegendSwatch color={heatmapColor('none')} label="no activity" />
      </div>
    </section>
  );
}

function LegendSwatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />
      <span>{label}</span>
    </span>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-fg-subtle">{label}</div>
      <div className="text-[14px] text-fg mt-0.5">{value}</div>
    </div>
  );
}

function LastSyncValue({ jobStatus }: { jobStatus: TenantJobStatus }) {
  if (jobStatus.status === 'running') {
    return (
      <span className="inline-flex items-center gap-1.5 text-accent-ink">
        <RefreshCw size={12} className="animate-spin" />
        Syncing…
      </span>
    );
  }
  if (jobStatus.status === 'failed') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-[color:var(--danger)]"
        title={jobStatus.lastError ?? undefined}
      >
        <AlertCircle size={12} />
        {formatRelative(jobStatus.lastFinishedAt)}
      </span>
    );
  }
  if (jobStatus.status === 'ok') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[color:var(--success)]">
        <CheckCircle2 size={12} />
        {formatRelative(jobStatus.lastFinishedAt)}
      </span>
    );
  }
  return <span className="text-fg-subtle">Never</span>;
}

function TestResultBanner({ result }: { result: TestResult | null }) {
  if (!result) return null;
  if (result.ok) {
    return (
      <div
        className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
        style={{ background: 'var(--success-weak)', color: 'var(--success)' }}
      >
        <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
        <div>
          Connected to <strong>{result.storeName}</strong> —{' '}
          {result.productCount.toLocaleString()} products found.
        </div>
      </div>
    );
  }
  return (
    <div
      className="flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
      style={{ background: 'var(--danger-weak)', color: 'var(--danger)' }}
    >
      <AlertCircle size={16} className="shrink-0 mt-0.5" />
      <div>
        <strong>{reasonLabel(result.reason)}.</strong> {result.message}
      </div>
    </div>
  );
}

function reasonLabel(
  reason: 'unreachable' | 'invalid_credentials' | 'not_woocommerce' | 'unknown',
) {
  switch (reason) {
    case 'unreachable':
      return 'Site unreachable';
    case 'invalid_credentials':
      return 'Invalid credentials';
    case 'not_woocommerce':
      return 'Not a WooCommerce store';
    default:
      return 'Test failed';
  }
}

function cleanHostname(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

