import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ShoppingCart, Mail, Phone } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../hooks/use-auth.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  Card,
  Input,
  Button,
  Badge,
  LoadingSkeleton,
  useToast,
  ConfirmModal,
} from '../components/ui/index.js';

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
  const { toast } = useToast();

  const { data: status, isLoading, isError, error, refetch } = useQuery<IntegrationStatus>({
    queryKey: ['integrations'],
    queryFn: () => api.get('/admin/integrations').then((r) => r.data),
  });

  const [wooForm, setWooForm] = useState({
    siteUrl: '',
    consumerKey: '',
    consumerSecret: '',
  });

  const [showDisconnect, setShowDisconnect] = useState(false);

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
      setWooForm({ siteUrl: '', consumerKey: '', consumerSecret: '' });
      toast.success('WooCommerce connected successfully');
    },
    onError: () => {
      toast.error('Failed to connect WooCommerce');
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: () =>
      api.patch(`/tenants/${user?.tenantId}`, {
        config: { woocommerce: null },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['integrations'] });
      setShowDisconnect(false);
      toast.success('WooCommerce disconnected');
    },
    onError: () => {
      toast.error('Failed to disconnect WooCommerce');
    },
  });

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

  return (
    <div>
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
                <p className="text-sm text-gray-500">Sync products and orders</p>
              </div>
            </div>
            {status?.woocommerce.connected ? (
              <Badge variant="success">Connected</Badge>
            ) : (
              <Badge variant="neutral">Not connected</Badge>
            )}
          </div>

          {!status?.woocommerce.connected && (
            <div className="space-y-3 pt-3 border-t border-gray-100">
              <Input
                label="Site URL"
                type="url"
                value={wooForm.siteUrl}
                onChange={(e) => setWooForm({ ...wooForm, siteUrl: e.target.value })}
                placeholder="https://yourstore.com"
              />
              <Input
                label="Consumer Key"
                type="text"
                value={wooForm.consumerKey}
                onChange={(e) => setWooForm({ ...wooForm, consumerKey: e.target.value })}
                placeholder="ck_..."
              />
              <Input
                label="Consumer Secret"
                type="password"
                value={wooForm.consumerSecret}
                onChange={(e) => setWooForm({ ...wooForm, consumerSecret: e.target.value })}
                placeholder="cs_..."
              />
              <Button
                onClick={() => connectMutation.mutate(wooForm)}
                disabled={
                  !wooForm.siteUrl ||
                  !wooForm.consumerKey ||
                  !wooForm.consumerSecret
                }
                loading={connectMutation.isPending}
              >
                Connect WooCommerce
              </Button>
            </div>
          )}

          {status?.woocommerce.connected && (
            <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-3">
              <p className="text-sm text-gray-500">
                Connected to: <strong>{status.siteUrl}</strong>
              </p>
              <Button
                variant="danger"
                onClick={() => setShowDisconnect(true)}
                disabled={disconnectMutation.isPending}
              >
                Disconnect
              </Button>
            </div>
          )}
        </Card>

        {/* WhatsApp (future) */}
        <Card className="opacity-60">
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
            <Badge variant="warning">Coming Soon</Badge>
          </div>
        </Card>

        {/* Email (future) */}
        <Card className="opacity-60">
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
            <Badge variant="warning">Coming Soon</Badge>
          </div>
        </Card>
      </div>

      <ConfirmModal
        open={showDisconnect}
        onClose={() => setShowDisconnect(false)}
        onConfirm={() => disconnectMutation.mutate()}
        title="Disconnect WooCommerce"
        description="Stored API credentials will be cleared. Scheduled syncs will stop and Re-index will fail until you reconnect. Existing knowledge documents and products stay in place."
        variant="danger"
        confirmLabel="Disconnect"
      />
    </div>
  );
}
