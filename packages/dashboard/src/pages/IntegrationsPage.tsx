import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ShoppingCart, Mail, Phone, Check, AlertCircle } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { ErrorBanner } from '../components/ErrorBanner.js';

interface IntegrationStatus {
  platform: string;
  siteUrl: string | null;
  woocommerce: {
    connected: boolean;
    siteUrl: string | null;
  };
}

export function IntegrationsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const { data: status, isLoading, isError, error, refetch } = useQuery<IntegrationStatus>({
    queryKey: ['integrations'],
    queryFn: () => api.get('/admin/integrations').then((r) => r.data),
  });

  const [wooForm, setWooForm] = useState({
    siteUrl: '',
    consumerKey: '',
    consumerSecret: '',
  });

  const connectMutation = useMutation({
    mutationFn: (data: typeof wooForm) =>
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
    },
  });

  if (isLoading) {
    return <div className="animate-pulse h-96 bg-gray-200 rounded-xl" />;
  }

  if (isError) {
    return (
      <div>
        <h2 className="text-2xl font-bold text-gray-900 mb-6">Integrations</h2>
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-900 mb-6">Integrations</h2>

      <div className="space-y-4 max-w-2xl">
        {/* WooCommerce */}
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-purple-100 flex items-center justify-center">
                <ShoppingCart size={20} className="text-purple-600" />
              </div>
              <div>
                <h3 className="font-medium text-gray-900">WooCommerce</h3>
                <p className="text-sm text-gray-500">Sync products and orders</p>
              </div>
            </div>
            {status?.woocommerce.connected ? (
              <span className="flex items-center gap-1 text-sm text-green-600">
                <Check size={14} /> Connected
              </span>
            ) : (
              <span className="flex items-center gap-1 text-sm text-gray-400">
                <AlertCircle size={14} /> Not connected
              </span>
            )}
          </div>

          {!status?.woocommerce.connected && (
            <div className="space-y-3 pt-3 border-t border-gray-100">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Site URL</label>
                <input
                  type="url"
                  value={wooForm.siteUrl}
                  onChange={(e) => setWooForm({ ...wooForm, siteUrl: e.target.value })}
                  placeholder="https://yourstore.com"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Consumer Key
                </label>
                <input
                  type="text"
                  value={wooForm.consumerKey}
                  onChange={(e) => setWooForm({ ...wooForm, consumerKey: e.target.value })}
                  placeholder="ck_..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Consumer Secret
                </label>
                <input
                  type="password"
                  value={wooForm.consumerSecret}
                  onChange={(e) => setWooForm({ ...wooForm, consumerSecret: e.target.value })}
                  placeholder="cs_..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <button
                onClick={() => connectMutation.mutate(wooForm)}
                disabled={
                  !wooForm.siteUrl ||
                  !wooForm.consumerKey ||
                  !wooForm.consumerSecret ||
                  connectMutation.isPending
                }
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm hover:bg-indigo-700 disabled:opacity-50"
              >
                {connectMutation.isPending ? 'Connecting...' : 'Connect WooCommerce'}
              </button>
              {connectMutation.isSuccess && (
                <p className="text-sm text-green-600">WooCommerce connected successfully.</p>
              )}
              {connectMutation.isError && (
                <p className="text-sm text-red-600">
                  Failed to connect: {(connectMutation.error as Error)?.message ?? 'Unknown error'}
                </p>
              )}
            </div>
          )}

          {status?.woocommerce.connected && (
            <div className="pt-3 border-t border-gray-100">
              <p className="text-sm text-gray-500">
                Connected to: <strong>{status.siteUrl}</strong>
              </p>
            </div>
          )}
        </div>

        {/* WhatsApp (future) */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 opacity-60">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-green-100 flex items-center justify-center">
                <Phone size={20} className="text-green-600" />
              </div>
              <div>
                <h3 className="font-medium text-gray-900">WhatsApp</h3>
                <p className="text-sm text-gray-500">Chat via WhatsApp Business API</p>
              </div>
            </div>
            <span className="text-xs font-medium text-gray-400 bg-gray-100 px-2 py-1 rounded-full">
              Coming Soon
            </span>
          </div>
        </div>

        {/* Email (future) */}
        <div className="bg-white rounded-xl border border-gray-200 p-5 opacity-60">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center">
                <Mail size={20} className="text-blue-600" />
              </div>
              <div>
                <h3 className="font-medium text-gray-900">Email</h3>
                <p className="text-sm text-gray-500">Support email integration</p>
              </div>
            </div>
            <span className="text-xs font-medium text-gray-400 bg-gray-100 px-2 py-1 rounded-full">
              Coming Soon
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
