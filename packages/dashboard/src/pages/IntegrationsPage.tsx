import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import {
  ShoppingCart,
  Mail,
  Phone,
  RefreshCw,
  ExternalLink,
  KeyRound,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  PauseCircle,
  Database,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { formatRelative } from '../lib/format.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  Card,
  Input,
  Button,
  Badge,
  LoadingSkeleton,
  useToast,
  Modal,
  ImpactRow,
} from '../components/ui/index.js';

interface IntegrationStatus {
  platform: string;
  siteUrl: string | null;
  productCount: number;
  woocommerce: {
    connected: boolean;
    siteUrl: string | null;
  };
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

export function IntegrationsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { toast } = useToast();

  const { data: status, isLoading, isError, error, refetch } = useQuery<IntegrationStatus>({
    queryKey: ['integrations'],
    queryFn: () => api.get('/admin/integrations').then((r) => r.data),
  });

  const jobStatus = useTenantJobStatus(user?.tenantId);

  const [wooForm, setWooForm] = useState<WooForm>(EMPTY_FORM);
  const [showDisconnect, setShowDisconnect] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateForm, setRotateForm] = useState<WooForm>(EMPTY_FORM);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [rotateTestResult, setRotateTestResult] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [rotateTesting, setRotateTesting] = useState(false);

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
    if (result?.ok) {
      saveMutation.mutate(wooForm);
    }
  }

  async function handleTestAndRotate() {
    const result = await runTest(rotateForm, 'rotate');
    if (result?.ok) {
      saveMutation.mutate(rotateForm);
    }
  }

  if (isLoading) {
    return <LoadingSkeleton variant="page" />;
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Integrations" />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const connected = !!status?.woocommerce.connected;
  const canSync = connected && jobStatus.status !== 'running';

  return (
    <div className="p-6">
      <PageHeader title="Integrations" />

      <div className="space-y-4 max-w-2xl">
        {/* WooCommerce */}
        <Card>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-purple-100 flex items-center justify-center">
                <ShoppingCart size={20} className="text-purple-600" />
              </div>
              <div>
                <h3 className="font-medium text-gray-900">WooCommerce</h3>
                <p className="text-sm text-gray-500">Sync products, orders, and tracking</p>
              </div>
            </div>
            {connected ? (
              <Badge variant="success">Connected</Badge>
            ) : (
              <Badge variant="neutral">Not connected</Badge>
            )}
          </div>

          {!connected && (
            <ConnectForm
              form={wooForm}
              setForm={setWooForm}
              testResult={testResult}
              testing={testing}
              saving={saveMutation.isPending}
              onTestAndConnect={handleTestAndConnect}
            />
          )}

          {connected && (
            <ConnectedPanel
              siteUrl={status?.siteUrl ?? null}
              platform={status?.platform ?? '—'}
              productCount={status?.productCount ?? 0}
              jobStatus={jobStatus}
              syncing={syncMutation.isPending}
              canSync={canSync}
              onSync={() => syncMutation.mutate()}
              rotating={rotating}
              onToggleRotate={() => {
                setRotating((v) => !v);
                setRotateForm(EMPTY_FORM);
                setRotateTestResult(null);
              }}
              rotateForm={rotateForm}
              setRotateForm={setRotateForm}
              rotateTestResult={rotateTestResult}
              rotateTesting={rotateTesting}
              rotateSaving={saveMutation.isPending}
              onTestAndRotate={handleTestAndRotate}
              onDisconnect={() => setShowDisconnect(true)}
              disconnecting={disconnectMutation.isPending}
            />
          )}
        </Card>

        {/* WhatsApp */}
        <PlannedCard
          icon={<Phone size={20} className="text-green-600" />}
          iconBg="bg-green-100"
          title="WhatsApp"
          description="Route incoming WhatsApp messages through the same assistant using WhatsApp Business Cloud API."
        />

        {/* Email */}
        <PlannedCard
          icon={<Mail size={20} className="text-blue-600" />}
          iconBg="bg-blue-100"
          title="Email"
          description="Ingest support emails, reply from the assistant, keep threads in sync."
        />
      </div>

      <DisconnectWooModal
        open={showDisconnect}
        onClose={() => setShowDisconnect(false)}
        onConfirm={() => disconnectMutation.mutate()}
        siteUrl={status?.siteUrl ?? null}
        productCount={status?.productCount ?? 0}
        loading={disconnectMutation.isPending}
      />
    </div>
  );
}

interface DisconnectWooModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  siteUrl: string | null;
  productCount: number;
  loading: boolean;
}

function DisconnectWooModal({
  open,
  onClose,
  onConfirm,
  siteUrl,
  productCount,
  loading,
}: DisconnectWooModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Disconnect WooCommerce"
      footer={
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={loading}>
            Disconnect
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
            <AlertTriangle size={20} className="text-red-600" />
          </div>
          <div className="min-w-0">
            <p className="text-sm text-gray-700">
              You're about to clear the stored API credentials for this store.
            </p>
            {siteUrl && (
              <a
                href={siteUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:text-indigo-700 mt-1 break-all"
              >
                {siteUrl}
                <ExternalLink size={12} />
              </a>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
          <ImpactRow
            icon={<PauseCircle size={16} className="text-amber-600" />}
            iconBg="bg-amber-50"
            title="Scheduled syncs will stop"
            detail="The 6-hour product sync job will be cancelled."
          />
          <ImpactRow
            icon={<AlertCircle size={16} className="text-red-600" />}
            iconBg="bg-red-50"
            title="Re-index will fail until you reconnect"
            detail="The chatbot won't pick up new products, stock changes, or price updates."
          />
          <ImpactRow
            icon={<Database size={16} className="text-green-600" />}
            iconBg="bg-green-50"
            title={`${productCount.toLocaleString()} products stay in place`}
            detail="Existing knowledge documents and indexed products are kept — the chatbot will keep answering from them."
          />
        </div>
      </div>
    </Modal>
  );
}

interface ConnectFormProps {
  form: WooForm;
  setForm: (v: WooForm) => void;
  testResult: TestResult | null;
  testing: boolean;
  saving: boolean;
  onTestAndConnect: () => void;
}

function ConnectForm({
  form,
  setForm,
  testResult,
  testing,
  saving,
  onTestAndConnect,
}: ConnectFormProps) {
  const urlWarn =
    form.siteUrl.length > 0 && !form.siteUrl.startsWith('https://')
      ? 'URL should start with https://'
      : null;
  const keyWarn =
    form.consumerKey.length > 0 && !form.consumerKey.startsWith('ck_')
      ? 'WooCommerce consumer keys usually start with ck_'
      : null;
  const secretWarn =
    form.consumerSecret.length > 0 && !form.consumerSecret.startsWith('cs_')
      ? 'WooCommerce consumer secrets usually start with cs_'
      : null;

  const disabled =
    !form.siteUrl || !form.consumerKey || !form.consumerSecret || testing || saving;

  return (
    <div className="space-y-3 pt-3 border-t border-gray-100">
      <Input
        label="Site URL"
        type="url"
        value={form.siteUrl}
        onChange={(e) => setForm({ ...form, siteUrl: e.target.value })}
        placeholder="https://yourstore.com"
        hint={urlWarn ?? undefined}
      />
      <Input
        label="Consumer Key"
        type="text"
        value={form.consumerKey}
        onChange={(e) => setForm({ ...form, consumerKey: e.target.value })}
        placeholder="ck_..."
        hint={keyWarn ?? undefined}
      />
      <Input
        label="Consumer Secret"
        type="password"
        value={form.consumerSecret}
        onChange={(e) => setForm({ ...form, consumerSecret: e.target.value })}
        placeholder="cs_..."
        hint={secretWarn ?? undefined}
      />

      <TestResultBanner result={testResult} />

      <div className="flex items-center justify-between gap-3 pt-1">
        <a
          href="https://woocommerce.com/document/woocommerce-rest-api/"
          target="_blank"
          rel="noreferrer"
          className="text-xs text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1"
        >
          <KeyRound size={12} />
          Where do I get these keys?
        </a>
        <Button
          onClick={onTestAndConnect}
          disabled={disabled}
          loading={testing || saving}
        >
          {testing ? 'Testing…' : saving ? 'Saving…' : 'Test & Connect'}
        </Button>
      </div>
    </div>
  );
}

interface ConnectedPanelProps {
  siteUrl: string | null;
  platform: string;
  productCount: number;
  jobStatus: TenantJobStatus;
  syncing: boolean;
  canSync: boolean;
  onSync: () => void;
  rotating: boolean;
  onToggleRotate: () => void;
  rotateForm: WooForm;
  setRotateForm: (v: WooForm) => void;
  rotateTestResult: TestResult | null;
  rotateTesting: boolean;
  rotateSaving: boolean;
  onTestAndRotate: () => void;
  onDisconnect: () => void;
  disconnecting: boolean;
}

function ConnectedPanel({
  siteUrl,
  platform,
  productCount,
  jobStatus,
  syncing,
  canSync,
  onSync,
  rotating,
  onToggleRotate,
  rotateForm,
  setRotateForm,
  rotateTestResult,
  rotateTesting,
  rotateSaving,
  onTestAndRotate,
  onDisconnect,
  disconnecting,
}: ConnectedPanelProps) {
  return (
    <div className="space-y-4 pt-3 border-t border-gray-100">
      {siteUrl && (
        <a
          href={siteUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:text-indigo-700"
        >
          {siteUrl}
          <ExternalLink size={14} />
        </a>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Last sync" value={<LastSyncValue jobStatus={jobStatus} />} />
        <Stat label="Products synced" value={<span>{productCount.toLocaleString()}</span>} />
        <Stat label="Platform" value={<span className="uppercase text-xs">{platform}</span>} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={onSync}
          disabled={!canSync || syncing}
          loading={syncing}
          icon={<RefreshCw size={14} />}
          size="sm"
        >
          {jobStatus.status === 'running' ? 'Syncing…' : 'Sync now'}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={<KeyRound size={14} />}
          onClick={onToggleRotate}
        >
          {rotating ? 'Cancel' : 'Update credentials'}
        </Button>
        <div className="flex-1" />
        <Button
          variant="danger"
          size="sm"
          onClick={onDisconnect}
          disabled={disconnecting}
        >
          Disconnect
        </Button>
      </div>

      {rotating && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
          <p className="text-xs text-gray-600 mb-3">
            Save will only fire if the new keys pass a live Test & Save.
          </p>
          <div className="space-y-3">
            <Input
              label="New Site URL"
              type="url"
              value={rotateForm.siteUrl}
              onChange={(e) => setRotateForm({ ...rotateForm, siteUrl: e.target.value })}
              placeholder={siteUrl ?? 'https://yourstore.com'}
            />
            <Input
              label="New Consumer Key"
              type="text"
              value={rotateForm.consumerKey}
              onChange={(e) => setRotateForm({ ...rotateForm, consumerKey: e.target.value })}
              placeholder="ck_..."
            />
            <Input
              label="New Consumer Secret"
              type="password"
              value={rotateForm.consumerSecret}
              onChange={(e) =>
                setRotateForm({ ...rotateForm, consumerSecret: e.target.value })
              }
              placeholder="cs_..."
            />
            <TestResultBanner result={rotateTestResult} />
            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={onTestAndRotate}
                disabled={
                  !rotateForm.siteUrl ||
                  !rotateForm.consumerKey ||
                  !rotateForm.consumerSecret ||
                  rotateTesting ||
                  rotateSaving
                }
                loading={rotateTesting || rotateSaving}
              >
                {rotateTesting ? 'Testing…' : rotateSaving ? 'Saving…' : 'Test & Save'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LastSyncValue({ jobStatus }: { jobStatus: TenantJobStatus }) {
  if (jobStatus.status === 'running') {
    return (
      <span className="inline-flex items-center gap-1.5 text-indigo-600">
        <RefreshCw size={12} className="animate-spin" />
        Syncing…
      </span>
    );
  }
  if (jobStatus.status === 'failed') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-red-600"
        title={jobStatus.lastError ?? undefined}
      >
        <AlertCircle size={12} />
        {formatRelative(jobStatus.lastFinishedAt)}
      </span>
    );
  }
  if (jobStatus.status === 'ok') {
    return (
      <span className="inline-flex items-center gap-1.5 text-green-600">
        <CheckCircle2 size={12} />
        {formatRelative(jobStatus.lastFinishedAt)}
      </span>
    );
  }
  return <span className="text-gray-400">Never</span>;
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-gray-500">{label}</div>
      <div className="text-sm font-medium text-gray-900 mt-0.5">{value}</div>
    </div>
  );
}

function TestResultBanner({ result }: { result: TestResult | null }) {
  if (!result) return null;
  if (result.ok) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm">
        <CheckCircle2 size={16} className="text-green-600 shrink-0 mt-0.5" />
        <div className="text-green-800">
          Connected to <strong>{result.storeName}</strong> — {result.productCount.toLocaleString()}{' '}
          products found.
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
      <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
      <div className="text-red-800">
        <strong>{reasonLabel(result.reason)}.</strong> {result.message}
      </div>
    </div>
  );
}

function reasonLabel(reason: 'unreachable' | 'invalid_credentials' | 'not_woocommerce' | 'unknown') {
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

function PlannedCard({
  icon,
  iconBg,
  title,
  description,
}: {
  icon: ReactNode;
  iconBg: string;
  title: string;
  description: string;
}) {
  return (
    <Card className="opacity-60">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className={`w-10 h-10 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}>
            {icon}
          </div>
          <div>
            <h3 className="font-medium text-gray-900">{title}</h3>
            <p className="text-sm text-gray-500 mt-0.5">{description}</p>
          </div>
        </div>
        <Badge variant="neutral">Planned</Badge>
      </div>
    </Card>
  );
}
