import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, Trash2, Key, Copy, Check } from 'lucide-react';
import { api } from '../api/client.js';
import {
  PageHeader,
  Button,
  Table,
  Badge,
  Modal,
  ConfirmModal,
  Select,
  Input,
  LoadingSkeleton,
  EmptyState,
  useToast,
} from '../components/ui/index.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { formatDate } from '../lib/format.js';

interface ApiKeyRecord {
  id: string;
  tenantId: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string;
  lastUsedAt: string | null;
  createdAt: string;
}

interface CreateKeyResponse {
  id: string;
  type: 'publishable' | 'secret';
  keyPrefix: string;
  label: string;
  key: string;
}

export function ApiKeysPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showKeyDisplay, setShowKeyDisplay] = useState(false);
  const [showRotateConfirm, setShowRotateConfirm] = useState(false);
  const [showRevokeConfirm, setShowRevokeConfirm] = useState(false);
  const [selectedKeyId, setSelectedKeyId] = useState<string | null>(null);
  const [displayedPlaintext, setDisplayedPlaintext] = useState('');
  const [keyDisplayTitle, setKeyDisplayTitle] = useState('');
  const [copied, setCopied] = useState(false);

  const [createType, setCreateType] = useState<'publishable' | 'secret'>('publishable');
  const [createLabel, setCreateLabel] = useState('');

  const {
    data: apiKeys,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<ApiKeyRecord[]>({
    queryKey: ['api-keys'],
    queryFn: () => api.get('/admin/api-keys').then((r) => r.data),
  });

  const createMutation = useMutation<CreateKeyResponse, Error, { type: string; label?: string }>({
    mutationFn: (body) => api.post('/admin/api-keys', body).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setShowCreateModal(false);
      setDisplayedPlaintext(data.key);
      setKeyDisplayTitle('Key Created Successfully');
      setShowKeyDisplay(true);
      setCreateType('publishable');
      setCreateLabel('');
    },
  });

  const rotateMutation = useMutation<CreateKeyResponse, Error, string>({
    mutationFn: (id) => api.post(`/admin/api-keys/${id}/rotate`).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setShowRotateConfirm(false);
      setSelectedKeyId(null);
      setDisplayedPlaintext(data.key);
      setKeyDisplayTitle('Key Rotated Successfully');
      setShowKeyDisplay(true);
    },
  });

  const revokeMutation = useMutation<unknown, Error, string>({
    mutationFn: (id) => api.delete(`/admin/api-keys/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['api-keys'] });
      setShowRevokeConfirm(false);
      setSelectedKeyId(null);
      toast.success('API key revoked successfully');
    },
  });

  const handleCopy = async () => {
    await navigator.clipboard.writeText(displayedPlaintext);
    setCopied(true);
    toast.success('Key copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRotateClick = (id: string) => {
    setSelectedKeyId(id);
    setShowRotateConfirm(true);
  };

  const handleRevokeClick = (id: string) => {
    setSelectedKeyId(id);
    setShowRevokeConfirm(true);
  };

  const handleCreateSubmit = () => {
    createMutation.mutate({
      type: createType,
      ...(createLabel.trim() ? { label: createLabel.trim() } : {}),
    });
  };

  return (
    <div>
      <PageHeader
        title="API Keys"
        actions={
          <Button icon={<Plus size={16} />} onClick={() => setShowCreateModal(true)}>
            Create Key
          </Button>
        }
      />

      <div className="mb-6 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">
        <strong>Publishable keys</strong> (pk_) are used in the widget embed code.{' '}
        <strong>Secret keys</strong> (sk_) are used for server-to-server API calls. Keep secret keys
        confidential.
      </div>

      {isLoading && <LoadingSkeleton variant="table" />}

      {isError && (
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      )}

      {!isLoading && !isError && apiKeys && apiKeys.length === 0 && (
        <EmptyState
          icon={Key}
          title="No API keys"
          description="Create your first API key to get started."
        />
      )}

      {!isLoading && !isError && apiKeys && apiKeys.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200">
          <Table>
            <Table.Head>
              <Table.Row>
                <Table.HeaderCell>Label</Table.HeaderCell>
                <Table.HeaderCell>Type</Table.HeaderCell>
                <Table.HeaderCell>Key Prefix</Table.HeaderCell>
                <Table.HeaderCell>Last Used</Table.HeaderCell>
                <Table.HeaderCell>Created</Table.HeaderCell>
                <Table.HeaderCell>Actions</Table.HeaderCell>
              </Table.Row>
            </Table.Head>
            <Table.Body>
              {apiKeys.map((apiKey) => (
                <Table.Row key={apiKey.id}>
                  <Table.Cell>
                    <span className="font-medium text-gray-900">
                      {apiKey.label || 'Untitled'}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    {apiKey.type === 'publishable' ? (
                      <Badge variant="info">publishable</Badge>
                    ) : (
                      <Badge className="bg-purple-100 text-purple-700">secret</Badge>
                    )}
                  </Table.Cell>
                  <Table.Cell>
                    <code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">
                      {apiKey.keyPrefix}...
                    </code>
                  </Table.Cell>
                  <Table.Cell>
                    {apiKey.lastUsedAt ? formatDate(apiKey.lastUsedAt) : 'Never'}
                  </Table.Cell>
                  <Table.Cell>{formatDate(apiKey.createdAt)}</Table.Cell>
                  <Table.Cell>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleRotateClick(apiKey.id)}
                        className="p-1.5 text-gray-400 hover:text-indigo-600 rounded-lg hover:bg-gray-100 transition-colors"
                        title="Rotate key"
                      >
                        <RefreshCw size={16} />
                      </button>
                      <button
                        onClick={() => handleRevokeClick(apiKey.id)}
                        className="p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-gray-100 transition-colors"
                        title="Revoke key"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        </div>
      )}

      {/* Create Key Modal */}
      <Modal
        open={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          setCreateType('publishable');
          setCreateLabel('');
          createMutation.reset();
        }}
        title="Create API Key"
        footer={
          <div className="flex items-center justify-end gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setShowCreateModal(false);
                setCreateType('publishable');
                setCreateLabel('');
                createMutation.reset();
              }}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button onClick={handleCreateSubmit} loading={createMutation.isPending}>
              Create
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label="Key Type"
            value={createType}
            onChange={(e) => setCreateType(e.target.value as 'publishable' | 'secret')}
          >
            <option value="publishable">Publishable (pk_)</option>
            <option value="secret">Secret (sk_)</option>
          </Select>
          <Input
            label="Label (optional)"
            placeholder="e.g. Production Widget"
            value={createLabel}
            onChange={(e) => setCreateLabel(e.target.value)}
          />
          {createMutation.isError && (
            <p className="text-sm text-red-600">
              {(createMutation.error as Error)?.message ?? 'Failed to create key'}
            </p>
          )}
        </div>
      </Modal>

      {/* Key Display Modal */}
      <Modal
        open={showKeyDisplay}
        onClose={() => {
          setShowKeyDisplay(false);
          setDisplayedPlaintext('');
          setCopied(false);
        }}
        title={keyDisplayTitle}
        footer={
          <div className="flex items-center justify-end">
            <Button
              onClick={() => {
                setShowKeyDisplay(false);
                setDisplayedPlaintext('');
                setCopied(false);
              }}
            >
              Done
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Copy this key now. It will not be shown again.
          </p>
          <div className="flex items-center gap-2">
            <div className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-sm font-mono text-gray-700 truncate">
              {displayedPlaintext}
            </div>
            <button
              onClick={handleCopy}
              className="p-2 text-gray-400 hover:text-gray-600 border border-gray-300 rounded-lg"
            >
              {copied ? <Check size={16} className="text-green-500" /> : <Copy size={16} />}
            </button>
          </div>
        </div>
      </Modal>

      {/* Rotate Confirm Modal */}
      <ConfirmModal
        open={showRotateConfirm}
        onClose={() => {
          setShowRotateConfirm(false);
          setSelectedKeyId(null);
          rotateMutation.reset();
        }}
        onConfirm={() => {
          if (selectedKeyId) {
            rotateMutation.mutate(selectedKeyId);
          }
        }}
        title="Rotate Key"
        description="This will revoke the current key and generate a new one. The old key will immediately stop working."
        confirmLabel="Rotate"
        variant="primary"
        loading={rotateMutation.isPending}
      />

      {/* Revoke Confirm Modal */}
      <ConfirmModal
        open={showRevokeConfirm}
        onClose={() => {
          setShowRevokeConfirm(false);
          setSelectedKeyId(null);
          revokeMutation.reset();
        }}
        onConfirm={() => {
          if (selectedKeyId) {
            revokeMutation.mutate(selectedKeyId);
          }
        }}
        title="Revoke Key"
        description="This key will be permanently revoked and cannot be recovered."
        confirmLabel="Revoke"
        variant="danger"
        loading={revokeMutation.isPending}
      />
    </div>
  );
}
