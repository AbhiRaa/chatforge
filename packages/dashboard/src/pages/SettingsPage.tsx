import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { Save, Copy, Eye, EyeOff, Check } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { ErrorBanner } from '../components/ErrorBanner.js';

interface TenantData {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  platform: string;
  siteUrl: string | null;
  apiKey: string;
  config: Record<string, unknown>;
  settings: Record<string, unknown>;
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [showApiKey, setShowApiKey] = useState(false);
  const [copied, setCopied] = useState(false);

  const { data: tenant, isLoading, isError, error, refetch } = useQuery<TenantData>({
    queryKey: ['tenant', user?.tenantId],
    queryFn: () => api.get(`/tenants/${user?.tenantId}`).then((r) => r.data),
    enabled: !!user?.tenantId,
  });

  const [form, setForm] = useState({ name: '', domain: '' });

  useEffect(() => {
    if (tenant) {
      setForm({ name: tenant.name, domain: tenant.domain ?? '' });
    }
  }, [tenant]);

  const saveMutation = useMutation({
    mutationFn: (data: { name: string; domain: string }) =>
      api.patch(`/tenants/${user?.tenantId}`, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['tenant'] }),
  });

  const copyApiKey = async () => {
    if (tenant?.apiKey) {
      await navigator.clipboard.writeText(tenant.apiKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  if (isLoading) {
    return <div className="animate-pulse h-96 bg-gray-200 rounded-xl" />;
  }

  if (isError) {
    return (
      <div>
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Settings</h2>
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-900 mb-6">Settings</h2>

      <div className="space-y-6 max-w-2xl">
        {/* General */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-medium text-gray-900 mb-4">General</h3>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Tenant Name</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Custom Domain</label>
              <input
                type="text"
                value={form.domain}
                onChange={(e) => setForm({ ...form, domain: e.target.value })}
                placeholder="chat.yourdomain.com"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
            <button
              onClick={() => saveMutation.mutate(form)}
              disabled={saveMutation.isPending}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save size={14} />
              {saveMutation.isPending ? 'Saving...' : 'Save Changes'}
            </button>
            {saveMutation.isSuccess && (
              <p className="text-sm text-green-600">Settings saved successfully.</p>
            )}
            {saveMutation.isError && (
              <p className="text-sm text-red-600">
                Failed to save: {(saveMutation.error as Error)?.message ?? 'Unknown error'}
              </p>
            )}
          </div>
        </div>

        {/* API Key */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-medium text-gray-900 mb-4">API Key</h3>
          <p className="text-sm text-gray-500 mb-3">
            Use this key in your widget&apos;s <code className="bg-gray-100 px-1 rounded">data-tenant</code> attribute.
          </p>
          <div className="flex items-center gap-2">
            <div className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm font-mono text-gray-700 truncate">
              {showApiKey ? tenant?.apiKey : '•'.repeat(40)}
            </div>
            <button
              onClick={() => setShowApiKey(!showApiKey)}
              className="p-2 text-gray-400 hover:text-gray-600 border border-gray-300 rounded-lg"
            >
              {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button
              onClick={copyApiKey}
              className="p-2 text-gray-400 hover:text-gray-600 border border-gray-300 rounded-lg"
            >
              {copied ? <Check size={16} className="text-green-500" /> : <Copy size={16} />}
            </button>
          </div>
        </div>

        {/* Tenant Info */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <h3 className="font-medium text-gray-900 mb-4">Tenant Information</h3>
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
        </div>
      </div>
    </div>
  );
}
