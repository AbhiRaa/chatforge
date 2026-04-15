import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { FileText, Trash2, Plus, RefreshCw, X, CheckCircle2, AlertCircle, Clock } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  Button,
  Badge,
  ConfirmModal,
  useToast,
  LoadingSkeleton,
  EmptyState,
  Input,
  Select,
  Textarea,
} from '../components/ui/index.js';

interface KnowledgeDocument {
  id: string;
  type: string;
  title: string;
  status: string;
  chunkCount: number;
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SyncJob {
  id: string;
  name: string;
  timestamp: number;
  finishedOn?: number;
  failedReason?: string;
}

interface SyncJobs {
  waiting: SyncJob[];
  active: SyncJob[];
  completed: SyncJob[];
  failed: SyncJob[];
}

function formatRelative(ms: number): string {
  const diff = Date.now() - ms;
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const statusVariant: Record<string, 'success' | 'warning' | 'info' | 'error' | 'neutral'> = {
  indexed: 'success',
  pending: 'warning',
  processing: 'info',
  failed: 'error',
};

export function KnowledgePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [newDoc, setNewDoc] = useState({ title: '', content: '', type: 'CUSTOM' as string });
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const { data: documents, isLoading, isError, error, refetch } = useQuery<KnowledgeDocument[]>({
    queryKey: ['knowledge-documents'],
    queryFn: () => api.get('/admin/knowledge').then((r) => r.data),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/knowledge/documents/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] });
      toast.success('Document deleted');
    },
    onError: () => {
      toast.error('Failed to delete document');
    },
  });

  const addMutation = useMutation({
    mutationFn: (doc: { title: string; content: string; type: string }) =>
      api.post('/knowledge/documents', doc),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] });
      setShowAdd(false);
      setNewDoc({ title: '', content: '', type: 'CUSTOM' });
      toast.success('Document added successfully');
    },
    onError: () => {
      toast.error('Failed to add document');
    },
  });

  const { data: jobs } = useQuery<SyncJobs>({
    queryKey: ['integration-jobs'],
    queryFn: () => api.get('/integration/jobs').then((r) => r.data),
    refetchInterval: (query) => {
      const d = query.state.data as SyncJobs | undefined;
      const busy = (d?.active.length ?? 0) + (d?.waiting.length ?? 0);
      return busy > 0 ? 2000 : 15000;
    },
  });

  const activeCount = jobs?.active.length ?? 0;
  const waitingCount = jobs?.waiting.length ?? 0;
  const busy = activeCount + waitingCount > 0;
  const lastCompleted = jobs?.completed[0];
  const lastFailed = jobs?.failed[0];

  const prevBusyRef = useRef(false);
  useEffect(() => {
    if (prevBusyRef.current && !busy) {
      queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] });
      if (lastFailed && lastFailed.failedReason) {
        toast.error(`Sync failed: ${lastFailed.failedReason}`);
      } else {
        toast.success('Sync complete');
      }
    }
    prevBusyRef.current = busy;
  }, [busy, lastFailed, queryClient, toast]);

  const syncMutation = useMutation({
    mutationFn: () => api.post('/integration/sync'),
    onSuccess: () => {
      toast.success('Sync queued');
      queryClient.invalidateQueries({ queryKey: ['integration-jobs'] });
    },
    onError: (err: unknown) => {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ??
        'Failed to trigger sync';
      toast.error(msg);
    },
  });

  return (
    <div>
      <PageHeader
        title="Knowledge Base"
        actions={
          <>
            <SyncStatusPill
              busy={busy}
              activeCount={activeCount}
              waitingCount={waitingCount}
              lastCompletedAt={lastCompleted?.finishedOn ?? lastCompleted?.timestamp}
              lastFailed={lastFailed}
            />
            <Button
              variant="secondary"
              onClick={() => syncMutation.mutate()}
              loading={syncMutation.isPending || busy}
              disabled={busy}
              icon={
                <RefreshCw
                  size={14}
                  className={syncMutation.isPending || busy ? 'animate-spin' : ''}
                />
              }
            >
              {busy ? 'Syncing…' : 'Re-index'}
            </Button>
            <Button
              onClick={() => setShowAdd(true)}
              icon={<Plus size={14} />}
            >
              Add Document
            </Button>
          </>
        }
      />

      {showAdd && (
        <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-medium text-gray-900">Add Document</h3>
            <button onClick={() => setShowAdd(false)} className="text-gray-400 hover:text-gray-600">
              <X size={18} />
            </button>
          </div>
          <div className="space-y-3">
            <Input
              label="Title"
              value={newDoc.title}
              onChange={(e) => setNewDoc({ ...newDoc, title: e.target.value })}
            />
            <Select
              label="Type"
              value={newDoc.type}
              onChange={(e) => setNewDoc({ ...newDoc, type: e.target.value })}
            >
              <option value="CUSTOM">Custom</option>
              <option value="FAQ">FAQ</option>
              <option value="POLICY">Policy</option>
            </Select>
            <Textarea
              label="Content"
              value={newDoc.content}
              onChange={(e) => setNewDoc({ ...newDoc, content: e.target.value })}
              rows={5}
            />
            <Button
              onClick={() => addMutation.mutate(newDoc)}
              disabled={!newDoc.title || !newDoc.content}
              loading={addMutation.isPending}
            >
              {addMutation.isPending ? 'Adding...' : 'Add Document'}
            </Button>
          </div>
        </div>
      )}

      {isError && (
        <div className="mb-4">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200">
        {isLoading ? (
          <div className="p-5">
            <LoadingSkeleton variant="table" />
          </div>
        ) : documents?.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No documents"
            description="Add FAQs, policies, or product info to train your chatbot."
          />
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200">
                <th className="text-left px-5 py-3 font-medium text-gray-500">Title</th>
                <th className="text-left px-5 py-3 font-medium text-gray-500">Type</th>
                <th className="text-left px-5 py-3 font-medium text-gray-500">Status</th>
                <th className="text-left px-5 py-3 font-medium text-gray-500">Chunks</th>
                <th className="text-left px-5 py-3 font-medium text-gray-500">Updated</th>
                <th className="text-right px-5 py-3 font-medium text-gray-500">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {documents?.map((doc) => (
                <tr key={doc.id} className="hover:bg-gray-50">
                  <td className="px-5 py-3 font-medium text-gray-900">{doc.title}</td>
                  <td className="px-5 py-3 text-gray-500">{doc.type}</td>
                  <td className="px-5 py-3">
                    <Badge variant={statusVariant[doc.status] ?? 'neutral'}>
                      {doc.status}
                    </Badge>
                  </td>
                  <td className="px-5 py-3 text-gray-500">{doc.chunkCount}</td>
                  <td className="px-5 py-3 text-gray-500">
                    {new Date(doc.updatedAt).toLocaleDateString()}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(doc.id)}
                      icon={<Trash2 size={16} />}
                      className="text-red-500 hover:text-red-700 hover:bg-red-50"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          deleteMutation.mutate(deleteTarget!);
          setDeleteTarget(null);
        }}
        title="Delete Document"
        description="This will permanently delete the document and its indexed chunks."
        variant="danger"
        confirmLabel="Delete"
      />
    </div>
  );
}

interface SyncStatusPillProps {
  busy: boolean;
  activeCount: number;
  waitingCount: number;
  lastCompletedAt?: number;
  lastFailed?: SyncJob;
}

function SyncStatusPill({
  busy,
  activeCount,
  waitingCount,
  lastCompletedAt,
  lastFailed,
}: SyncStatusPillProps) {
  if (busy) {
    const label =
      activeCount > 0
        ? `Syncing${waitingCount > 0 ? ` (+${waitingCount} queued)` : ''}`
        : `Queued (${waitingCount})`;
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-full bg-blue-50 text-blue-700 border border-blue-200">
        <RefreshCw size={12} className="animate-spin" />
        {label}
      </span>
    );
  }

  if (lastFailed && (!lastCompletedAt || (lastFailed.timestamp ?? 0) > lastCompletedAt)) {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-full bg-red-50 text-red-700 border border-red-200"
        title={lastFailed.failedReason}
      >
        <AlertCircle size={12} />
        Last sync failed
      </span>
    );
  }

  if (lastCompletedAt) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-full bg-green-50 text-green-700 border border-green-200">
        <CheckCircle2 size={12} />
        Synced {formatRelative(lastCompletedAt)}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-full bg-gray-50 text-gray-600 border border-gray-200">
      <Clock size={12} />
      No syncs yet
    </span>
  );
}
