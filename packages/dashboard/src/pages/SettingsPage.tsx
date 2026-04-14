import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { Save } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  Card,
  Input,
  Button,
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

  useEffect(() => {
    if (tenant) {
      setForm({ name: tenant.name, domain: tenant.domain ?? '' });
    }
  }, [tenant]);

  const saveMutation = useMutation({
    mutationFn: (data: { name: string; domain: string }) =>
      api.patch(`/tenants/${user?.tenantId}`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tenant'] });
      toast.success('Settings saved successfully');
    },
    onError: () => {
      toast.error('Failed to save settings');
    },
  });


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
    <div>
      <PageHeader title="Settings" />

      <div className="space-y-6 max-w-2xl">
        {/* General */}
        <Card title="General">
          <div className="space-y-3">
            <Input
              label="Tenant Name"
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <Input
              label="Custom Domain"
              type="text"
              value={form.domain}
              onChange={(e) => setForm({ ...form, domain: e.target.value })}
              placeholder="chat.yourdomain.com"
            />
            <Button
              icon={<Save size={14} />}
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate(form)}
            >
              Save Changes
            </Button>
          </div>
        </Card>

        {/* API Key */}
        <Card title="API Key">
          <p className="text-sm text-gray-500 mb-3">
            Use a publishable key in your widget&apos;s <code className="bg-gray-100 px-1 rounded">data-tenant</code> attribute.
          </p>
          {publishableKey ? (
            <div className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm font-mono text-gray-700 mb-3">
              {publishableKey.keyPrefix}•••••••
              {publishableKey.label && (
                <span className="ml-2 text-xs text-gray-400 font-sans">({publishableKey.label})</span>
              )}
            </div>
          ) : (
            <p className="text-sm text-gray-400 italic mb-3">No publishable key found.</p>
          )}
          <p className="text-xs text-gray-400 mb-3">
            Full keys are only shown once at creation. To get a new key, visit the API Keys page.
          </p>
          <Link to="/api-keys" className="text-sm text-indigo-600 hover:text-indigo-500 inline-block">
            Manage API keys &rarr;
          </Link>
        </Card>

        {/* Tenant Info */}
        <Card title="Tenant Information">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-gray-500">Slug</dt>
              <dd className="text-gray-900 font-medium">{tenant?.slug}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Platform</dt>
              <dd className="text-gray-900 font-medium">{tenant?.platform}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Site URL</dt>
              <dd className="text-gray-900 font-medium">{tenant?.siteUrl ?? 'Not set'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-gray-500">Your Role</dt>
              <dd className="text-gray-900 font-medium capitalize">{user?.role}</dd>
            </div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
