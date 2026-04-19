import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, type ReactNode } from 'react';
import {
  Save,
  Settings as SettingsIcon,
  Key,
  KeyRound,
  Building2,
  UserCircle,
  Copy,
  Check,
  AlertCircle,
  ShoppingCart,
  ShoppingBag,
  ExternalLink,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { ChangePasswordModal } from '../components/modals/ChangePasswordModal.js';
import {
  PageHeader,
  Card,
  Input,
  Button,
  Badge,
  LoadingSkeleton,
  useToast,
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

interface ApiKeyRecord {
  id: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string;
}

const NAME_MAX = 64;

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { toast } = useToast();

  const { data: tenant, isLoading, isError, error, refetch } = useQuery<TenantData>({
    queryKey: ['tenant', user?.tenantId],
    queryFn: () => api.get(`/tenants/${user?.tenantId}`).then((r) => r.data),
    enabled: !!user?.tenantId,
  });

  const { data: apiKeys } = useQuery<ApiKeyRecord[]>({
    queryKey: ['api-keys'],
    queryFn: () => api.get('/admin/api-keys').then((r) => r.data),
  });

  const publishableKey = apiKeys?.find((k) => k.type === 'publishable');

  const [form, setForm] = useState({ name: '', domain: '' });
  const [isDirty, setIsDirty] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  useEffect(() => {
    if (tenant && !isDirty) {
      setForm({ name: tenant.name, domain: tenant.domain ?? '' });
    }
  }, [tenant, isDirty]);

  const saveMutation = useMutation({
    mutationFn: (data: { name: string; domain: string }) =>
      api.patch(`/tenants/${user?.tenantId}`, {
        name: data.name.trim(),
        domain: data.domain.trim(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
      toast.success('Settings saved');
      setIsDirty(false);
    },
    onError: () => {
      toast.error('Failed to save settings');
    },
  });

  const nameError = nameValidationError(form.name);
  const domainError = domainValidationError(form.domain);
  const hasValidationErrors = Boolean(nameError) || Boolean(domainError);

  if (isLoading) {
    return <LoadingSkeleton variant="page" />;
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Settings" />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div className="p-6">
      <PageHeader
        title="Settings"
        subtitle="Manage your tenant, API access, and account info"
      />

      <div className="space-y-6 max-w-2xl">
        {/* General */}
        <Card>
          <CardHeader
            icon={<SettingsIcon size={20} className="text-indigo-600" />}
            iconBg="bg-indigo-100"
            title="General"
            subtitle="Public-facing tenant identity"
          />
          <div className="space-y-4 mt-4">
            <Input
              label="Tenant Name"
              type="text"
              value={form.name}
              maxLength={NAME_MAX}
              onChange={(e) => {
                setForm({ ...form, name: e.target.value });
                setIsDirty(true);
              }}
              error={nameError}
              hint={`${form.name.length}/${NAME_MAX}`}
            />
            <Input
              label="Custom Domain"
              type="text"
              value={form.domain}
              onChange={(e) => {
                setForm({ ...form, domain: e.target.value });
                setIsDirty(true);
              }}
              placeholder="chat.yourdomain.com"
              error={domainError}
              hint="Your widget's hostname — leave blank to skip"
            />
            <SaveErrorBanner error={saveMutation.error} />
            <div className="flex items-center justify-end pt-1">
              <Button
                icon={<Save size={14} />}
                loading={saveMutation.isPending}
                disabled={!isDirty || hasValidationErrors}
                onClick={() => saveMutation.mutate(form)}
              >
                Save Changes
              </Button>
            </div>
          </div>
        </Card>

        {/* API Key */}
        <Card>
          <CardHeader
            icon={<Key size={20} className="text-blue-600" />}
            iconBg="bg-blue-100"
            title="Publishable Key"
            subtitle="For embedding the widget in your site"
          />
          <div className="mt-4">
            {publishableKey ? (
              <>
                <div className="flex items-center gap-2">
                  <div className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm font-mono text-gray-700 truncate">
                    {publishableKey.keyPrefix}
                    <span className="text-gray-400">…</span>
                    {publishableKey.label && (
                      <span className="ml-2 text-xs text-gray-400 font-sans">
                        ({publishableKey.label})
                      </span>
                    )}
                  </div>
                  <CopyButton value={publishableKey.keyPrefix} label="Copy prefix" />
                </div>
                <p className="text-xs text-gray-500 mt-2">
                  Full keys are shown only once at creation. Rotate or create new keys in{' '}
                  <Link to="/api-keys" className="text-indigo-600 hover:text-indigo-500">
                    API Keys
                  </Link>
                  .
                </p>
              </>
            ) : (
              <div className="flex items-center justify-between">
                <Badge variant="neutral">No publishable key</Badge>
                <Link to="/api-keys" className="text-sm text-indigo-600 hover:text-indigo-500">
                  Create one →
                </Link>
              </div>
            )}
          </div>
        </Card>

        {/* Tenant Information */}
        <Card>
          <CardHeader
            icon={<Building2 size={20} className="text-purple-600" />}
            iconBg="bg-purple-100"
            title="Tenant Information"
            subtitle="Immutable identifiers and integration status"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            <InfoTile label="Slug" value={tenant?.slug ?? '—'} mono copyable />
            <InfoTile label="Tenant ID" value={tenant?.id ?? '—'} mono copyable />
            <InfoTile
              label="Platform"
              value={<PlatformValue platform={tenant?.platform} />}
            />
            <InfoTile
              label="Site URL"
              value={<SiteUrlValue url={tenant?.siteUrl ?? null} />}
            />
          </div>
        </Card>

        {/* Account */}
        <Card>
          <CardHeader
            icon={<UserCircle size={20} className="text-gray-600" />}
            iconBg="bg-gray-100"
            title="Account"
            subtitle="Signed in as this user"
          />
          <div className="space-y-3 mt-4">
            <InfoTile label="Name" value={user?.name ?? '—'} />
            <InfoTile label="Email" value={user?.email ?? '—'} copyable />
            <InfoTile
              label="Role"
              value={
                user?.role ? (
                  <Badge variant={roleBadgeVariant(user.role)}>{capitalize(user.role)}</Badge>
                ) : (
                  '—'
                )
              }
            />
          </div>
          <div className="mt-4 pt-4 border-t border-gray-200">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900">Password</p>
                <p className="text-xs text-gray-500">
                  Changing it signs you out on other devices.
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                icon={<KeyRound size={14} />}
                onClick={() => setChangePasswordOpen(true)}
              >
                Change password
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </div>
  );
}

function CardHeader({
  icon,
  iconBg,
  title,
  subtitle,
}: {
  icon: ReactNode;
  iconBg: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`w-10 h-10 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <h3 className="font-medium text-gray-900">{title}</h3>
        <p className="text-sm text-gray-500">{subtitle}</p>
      </div>
    </div>
  );
}

function InfoTile({
  label,
  value,
  mono,
  copyable,
}: {
  label: string;
  value: ReactNode;
  mono?: boolean;
  copyable?: boolean;
}) {
  const stringValue = typeof value === 'string' ? value : null;
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wide text-gray-500">{label}</span>
        {copyable && stringValue && stringValue !== '—' && (
          <CopyButton value={stringValue} label={`Copy ${label}`} compact />
        )}
      </div>
      <div
        className={`text-sm text-gray-900 mt-1 truncate ${mono ? 'font-mono' : ''}`}
        title={stringValue ?? undefined}
      >
        {value}
      </div>
    </div>
  );
}

function CopyButton({
  value,
  label,
  compact,
}: {
  value: string;
  label: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const size = compact ? 14 : 16;
  const padding = compact ? 'p-1' : 'p-2';

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={label}
      aria-label={label}
      className={`${padding} text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded transition-colors`}
    >
      {copied ? (
        <Check size={size} className="text-green-500" />
      ) : (
        <Copy size={size} />
      )}
    </button>
  );
}

function PlatformValue({ platform }: { platform: string | undefined }) {
  if (!platform) return <>—</>;
  const { icon, name } = platformLabel(platform);
  return (
    <span className="inline-flex items-center gap-1.5">
      {icon}
      <span>{name}</span>
    </span>
  );
}

function SiteUrlValue({ url }: { url: string | null }) {
  if (!url) return <span className="text-gray-400 italic">Not set</span>;
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    // keep raw
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-500"
      title={url}
    >
      {host}
      <ExternalLink size={12} />
    </a>
  );
}

function SaveErrorBanner({ error }: { error: unknown }) {
  if (!error) return null;
  const msg =
    (error as { response?: { data?: { error?: string } } }).response?.data?.error ??
    (error as Error).message ??
    'Failed to save settings';
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
      <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
      <div className="text-red-800">{msg}</div>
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
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(trimmed)) return 'Enter a valid domain like chat.example.com';
  return undefined;
}

function platformLabel(platform: string): { icon: ReactNode; name: string } {
  switch (platform.toUpperCase()) {
    case 'WOOCOMMERCE':
      return { icon: <ShoppingCart size={14} className="text-purple-600" />, name: 'WooCommerce' };
    case 'SHOPIFY':
      return { icon: <ShoppingBag size={14} className="text-green-600" />, name: 'Shopify' };
    case 'CUSTOM':
      return { icon: <SettingsIcon size={14} className="text-gray-600" />, name: 'Custom' };
    default:
      return { icon: <SettingsIcon size={14} className="text-gray-600" />, name: platform };
  }
}

function roleBadgeVariant(role: string): 'warning' | 'info' | 'neutral' {
  switch (role.toLowerCase()) {
    case 'owner':
      return 'warning';
    case 'admin':
      return 'info';
    default:
      return 'neutral';
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
