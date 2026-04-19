import { useState, useMemo, useRef, type ReactNode } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Pencil,
  Trash2,
  Copy,
  Check,
  FileText,
  Layers,
  ExternalLink,
  Sparkles,
  AlertCircle,
  X as XIcon,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  Card,
  Button,
  Badge,
  Modal,
  Input,
  Select,
  Textarea,
  LoadingSkeleton,
  ImpactRow,
  useToast,
} from '../components/ui/index.js';
import {
  KnowledgeChunkVisualizer,
  type VisualizerChunk,
} from '../components/KnowledgeChunkVisualizer.js';
import { chunkColor, chunkColorSolid } from '../lib/chunk-color.js';
import { formatDate } from '../lib/format.js';

const DOC_TYPES = ['CUSTOM', 'FAQ', 'POLICY', 'PRODUCT'] as const;
type DocType = (typeof DOC_TYPES)[number];

interface KnowledgeDocument {
  id: string;
  type: DocType;
  title: string;
  content: string;
  sourceId: string | null;
  sourceUrl: string | null;
  status: string;
  chunkCount: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

interface ApiChunk {
  id: string;
  chunkIndex: number;
  content: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  startOffset: number | null;
  endOffset: number | null;
}

interface DetailResponse {
  document: KnowledgeDocument;
  chunks: ApiChunk[];
}

const statusVariant: Record<string, 'success' | 'info' | 'error' | 'neutral'> = {
  indexed: 'success',
  processing: 'info',
  failed: 'error',
};

function extractApiError(err: unknown, fallback: string): string {
  const maybe = err as { response?: { data?: { error?: string } }; message?: string };
  return maybe?.response?.data?.error ?? maybe?.message ?? fallback;
}

export function KnowledgeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [showDelete, setShowDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    content: string;
    type: DocType;
  } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [highlightedChunkId, setHighlightedChunkId] = useState<string | null>(null);
  const chunkRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<DetailResponse>({
    queryKey: ['knowledge-document', id],
    queryFn: () => api.get(`/admin/knowledge/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  const updateMutation = useMutation({
    mutationFn: (body: { title?: string; content?: string; type?: DocType }) =>
      api.put(`/admin/knowledge/${id}`, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-document', id] });
      queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] });
      setMode('view');
      setEditDraft(null);
      setEditError(null);
      toast.success('Document updated — re-indexed');
    },
    onError: (err) => {
      const msg = extractApiError(err, 'Failed to update document');
      setEditError(msg);
      toast.error(msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/admin/knowledge/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] });
      toast.success('Document deleted');
      navigate('/knowledge');
    },
    onError: (err) => {
      const msg = extractApiError(err, 'Failed to delete document');
      setDeleteError(msg);
      toast.error(msg);
    },
  });

  const sortedChunks = useMemo<VisualizerChunk[]>(() => {
    if (!data?.chunks) return [];
    return [...data.chunks]
      .sort((a, b) => a.chunkIndex - b.chunkIndex)
      .map((c) => ({
        id: c.id,
        chunkIndex: c.chunkIndex,
        content: c.content,
        startOffset: c.startOffset,
        endOffset: c.endOffset,
      }));
  }, [data?.chunks]);

  const onChunkHoverFromViz = (chunkId: string | null) => {
    setHighlightedChunkId(chunkId);
  };

  const onChunkClickFromViz = (chunkId: string) => {
    setHighlightedChunkId(chunkId);
    const el = chunkRowRefs.current.get(chunkId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const onChunkHoverFromRow = (chunkId: string | null) => {
    setHighlightedChunkId(chunkId);
  };

  const startEdit = () => {
    if (!data) return;
    setEditDraft({
      title: data.document.title,
      content: data.document.content,
      type: data.document.type,
    });
    setEditError(null);
    setMode('edit');
  };

  const cancelEdit = () => {
    setMode('view');
    setEditDraft(null);
    setEditError(null);
  };

  const saveEdit = () => {
    if (!editDraft || !data) return;
    const body: { title?: string; content?: string; type?: DocType } = {};
    if (editDraft.title !== data.document.title) body.title = editDraft.title;
    if (editDraft.content !== data.document.content) body.content = editDraft.content;
    if (editDraft.type !== data.document.type) body.type = editDraft.type;
    if (Object.keys(body).length === 0) {
      cancelEdit();
      return;
    }
    updateMutation.mutate(body);
  };

  if (isLoading) return <LoadingSkeleton variant="page" />;
  if (isError) {
    return <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />;
  }
  if (!data) {
    return (
      <div className="text-center py-12 text-gray-500">
        Document not found.{' '}
        <Link to="/knowledge" className="text-indigo-600 hover:text-indigo-700">
          Back to Knowledge Base
        </Link>
      </div>
    );
  }

  const { document, chunks } = data;

  return (
    <div className="p-6">
      <PageHeader
        title={document.title}
        subtitle={`${document.type} · ${document.status} · Updated ${formatDate(document.updatedAt)}`}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={() => navigate('/knowledge')}
              icon={<ArrowLeft size={16} />}
            >
              Back
            </Button>
            {mode === 'view' ? (
              <>
                <Button
                  variant="secondary"
                  onClick={startEdit}
                  icon={<Pencil size={14} />}
                >
                  Edit
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    setDeleteError(null);
                    setShowDelete(true);
                  }}
                  icon={<Trash2 size={14} />}
                >
                  Delete
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <Card className="lg:col-span-1">
          <CardHeader
            icon={<FileText size={20} className="text-indigo-600" />}
            iconBg="bg-indigo-100"
            title="Details"
            subtitle="Document metadata"
          />
          <div className="mt-4 space-y-2.5 text-sm">
            <MetaRow label="Type" value={<Badge>{document.type}</Badge>} />
            <MetaRow
              label="Status"
              value={
                <Badge variant={statusVariant[document.status] ?? 'neutral'}>
                  {document.status}
                </Badge>
              }
            />
            <MetaRow label="Chunks" value={String(document.chunkCount)} />
            <MetaRow label="Characters" value={document.content.length.toLocaleString()} />
            <MetaRow label="Created" value={formatDate(document.createdAt)} />
            <MetaRow label="Updated" value={formatDate(document.updatedAt)} />
            {document.sourceUrl && (
              <MetaRow
                label="Source URL"
                value={
                  <a
                    href={document.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1"
                  >
                    Open
                    <ExternalLink size={12} />
                  </a>
                }
              />
            )}
            {document.sourceId && (
              <MetaRow label="Source ID" value={document.sourceId} />
            )}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            icon={<Sparkles size={20} className="text-purple-600" />}
            iconBg="bg-purple-100"
            title={
              mode === 'edit'
                ? 'Edit document'
                : `How this was split into ${chunks.length} chunk${chunks.length === 1 ? '' : 's'}`
            }
            subtitle={
              mode === 'edit'
                ? 'Saving will re-chunk and re-embed the content'
                : `${document.content.length.toLocaleString()} characters · hover to preview, click to jump to chunk`
            }
          />

          {mode === 'view' ? (
            <div className="mt-4">
              {chunks.length === 0 ? (
                <div className="text-sm text-gray-500 py-6 text-center">
                  No chunks yet.{' '}
                  {document.status === 'processing'
                    ? 'This document is still being indexed.'
                    : 'Re-index the document to regenerate chunks.'}
                </div>
              ) : (
                <KnowledgeChunkVisualizer
                  content={document.content}
                  chunks={sortedChunks}
                  onChunkHover={onChunkHoverFromViz}
                  onChunkClick={onChunkClickFromViz}
                  highlightedChunkId={highlightedChunkId}
                />
              )}
            </div>
          ) : (
            <EditForm
              draft={editDraft}
              setDraft={setEditDraft}
              error={editError}
              onSave={saveEdit}
              onCancel={cancelEdit}
              saving={updateMutation.isPending}
            />
          )}
        </Card>
      </div>

      {mode === 'view' && chunks.length > 0 && (
        <Card>
          <CardHeader
            icon={<Layers size={20} className="text-emerald-600" />}
            iconBg="bg-emerald-100"
            title={`Chunks (${chunks.length})`}
            subtitle="The exact text blocks the chatbot retrieves"
          />
          <div className="mt-4 space-y-3">
            {sortedChunks.map((chunk) => (
              <ChunkRow
                key={chunk.id}
                chunk={chunk}
                isHighlighted={chunk.id === highlightedChunkId}
                onHover={onChunkHoverFromRow}
                registerRef={(el) => {
                  if (el) chunkRowRefs.current.set(chunk.id, el);
                  else chunkRowRefs.current.delete(chunk.id);
                }}
              />
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={showDelete}
        onClose={() => {
          if (!deleteMutation.isPending) {
            setShowDelete(false);
            setDeleteError(null);
          }
        }}
        title="Delete Document"
        footer={
          <div className="flex items-center justify-end gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setShowDelete(false);
                setDeleteError(null);
              }}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => deleteMutation.mutate()}
              loading={deleteMutation.isPending}
            >
              Delete
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            This removes the document and its indexed chunks immediately — the chatbot will
            no longer be able to retrieve it.
          </p>
          <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
            <ImpactRow
              icon={<FileText size={14} className="text-gray-600" />}
              iconBg="bg-gray-100"
              title="Removes the document"
              detail="The document row disappears from your knowledge base."
            />
            <ImpactRow
              icon={<Trash2 size={14} className="text-red-600" />}
              iconBg="bg-red-100"
              title="Deletes indexed chunks"
              detail="Search and retrieval stop using this content right away."
            />
          </div>
          {deleteError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 flex items-start gap-2">
              <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
              <p className="text-sm text-red-800">{deleteError}</p>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

function EditForm({
  draft,
  setDraft,
  error,
  onSave,
  onCancel,
  saving,
}: {
  draft: { title: string; content: string; type: DocType } | null;
  setDraft: (d: { title: string; content: string; type: DocType } | null) => void;
  error: string | null;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  if (!draft) return null;
  return (
    <div className="mt-4 space-y-3">
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
        Editing content re-splits and re-embeds this document. Existing chunks are replaced;
        search uses the new version immediately.
      </div>
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 flex items-start gap-2">
          <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
          <p className="text-sm text-red-800">{error}</p>
        </div>
      )}
      <Input
        label="Title"
        value={draft.title}
        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
      />
      <Select
        value={draft.type}
        onChange={(e) => setDraft({ ...draft, type: e.target.value as DocType })}
      >
        {DOC_TYPES.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </Select>
      <Textarea
        label="Content"
        value={draft.content}
        onChange={(e) => setDraft({ ...draft, content: e.target.value })}
        rows={18}
      />
      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          variant="secondary"
          onClick={onCancel}
          disabled={saving}
          icon={<XIcon size={14} />}
        >
          Cancel
        </Button>
        <Button
          onClick={onSave}
          loading={saving}
          disabled={!draft.title.trim() || !draft.content.trim()}
          icon={<Check size={14} />}
        >
          Save & re-index
        </Button>
      </div>
    </div>
  );
}

function ChunkRow({
  chunk,
  isHighlighted,
  onHover,
  registerRef,
}: {
  chunk: VisualizerChunk;
  isHighlighted: boolean;
  onHover: (id: string | null) => void;
  registerRef: (el: HTMLDivElement | null) => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(chunk.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  const solid = chunkColorSolid(chunk.chunkIndex);
  return (
    <div
      ref={registerRef}
      onMouseEnter={() => onHover(chunk.id)}
      onMouseLeave={() => onHover(null)}
      className={`rounded-lg border p-3 transition-all ${
        isHighlighted ? 'shadow-md' : 'border-gray-200 bg-white'
      }`}
      style={
        isHighlighted
          ? {
              borderColor: solid,
              backgroundColor: chunkColor(chunk.chunkIndex, 0.15),
              boxShadow: `0 0 0 1px ${solid}`,
            }
          : undefined
      }
    >
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span
            className="w-3 h-3 rounded-sm border border-gray-300"
            style={{ background: chunkColorSolid(chunk.chunkIndex) }}
          />
          <span className="text-sm font-medium text-gray-900">
            Chunk #{chunk.chunkIndex}
          </span>
          <span className="text-xs text-gray-500">
            {chunk.content.length.toLocaleString()} chars
          </span>
          {chunk.startOffset != null && chunk.endOffset != null && (
            <span className="text-xs text-gray-400">
              [{chunk.startOffset}–{chunk.endOffset}]
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={copy}
          className="p-1.5 rounded hover:bg-gray-100 text-gray-500 hover:text-gray-700"
          title={copied ? 'Copied' : 'Copy chunk'}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
      <pre className="text-xs text-gray-700 whitespace-pre-wrap font-mono bg-gray-50 border border-gray-100 rounded px-3 py-2 leading-relaxed">
        {chunk.content}
      </pre>
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-gray-500">{label}</span>
      <span className="text-gray-900 font-medium text-right min-w-0 truncate">{value}</span>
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
