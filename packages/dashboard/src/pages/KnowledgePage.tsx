import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FileText, Trash2, Plus, RefreshCw, X } from 'lucide-react';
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

  const syncMutation = useMutation({
    mutationFn: () => api.post('/integration/sync'),
  });

  return (
    <div>
      <PageHeader
        title="Knowledge Base"
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => syncMutation.mutate()}
              loading={syncMutation.isPending}
              icon={<RefreshCw size={14} className={syncMutation.isPending ? 'animate-spin' : ''} />}
            >
              Re-index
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
