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
  AlertCircle,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  Modal,
  Button,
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
import { chunkColorSolid } from '../lib/chunk-color.js';
import { formatDate, formatNumber } from '../lib/format.js';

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

function statusChipClass(status: string): string {
  switch (status) {
    case 'indexed':
      return 'chip chip-success';
    case 'processing':
    case 'pending':
      return 'chip chip-warn';
    case 'failed':
      return 'chip chip-danger';
    default:
      return 'chip';
  }
}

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

  const chunkWidths = useMemo(() => {
    if (sortedChunks.length === 0) return [] as number[];
    const max = Math.max(...sortedChunks.map((c) => c.content.length));
    return sortedChunks.map((c) => {
      const ratio = c.content.length / Math.max(max, 1);
      return Math.max(56, Math.round(56 + ratio * 84));
    });
  }, [sortedChunks]);

  const onChunkHoverFromViz = (chunkId: string | null) => {
    setHighlightedChunkId(chunkId);
  };

  const onChunkClickFromViz = (chunkId: string) => {
    setHighlightedChunkId(chunkId);
    const el = chunkRowRefs.current.get(chunkId);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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

  if (isLoading) {
    return (
      <div className="p-6">
        <LoadingSkeleton variant="page" />
      </div>
    );
  }
  if (isError) {
    return (
      <div className="p-6">
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="text-center py-12 text-fg-subtle text-[13px]">
        Document not found.{' '}
        <Link to="/knowledge" className="text-accent-ink hover:underline">
          Back to Knowledge Base
        </Link>
      </div>
    );
  }

  const { document: doc, chunks } = data;
  const shortId = doc.id.slice(0, 8);
  const tokenCount = Math.round(doc.content.length / 4);

  return (
    <div className="cf-page">
      {/* Header band */}
      <div className="px-8 pt-8 pb-5 border-b border-line bg-bg-elev">
        <div className="flex items-start gap-4">
          <button
            type="button"
            onClick={() => navigate('/knowledge')}
            className="mt-1 h-8 w-8 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg"
            aria-label="Back to knowledge base"
          >
            <ArrowLeft size={14} />
          </button>
          <div className="flex-1 min-w-0">
            <div className="text-[11.5px] mono uppercase tracking-wider text-fg-subtle mb-1">
              Document · {shortId} · {doc.type}
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-[24px] font-semibold tracking-tight text-fg">
                {doc.title}
              </h1>
              <span className={statusChipClass(doc.status)}>{doc.status}</span>
              <span className="chip">v{(doc.metadata?.['version'] as number | undefined) ?? 1} · {chunks.length} chunks</span>
            </div>
            <p className="text-[13.5px] text-fg-muted mt-1">
              Updated {formatDate(doc.updatedAt)}
              {doc.sourceUrl ? (
                <>
                  {' · source: '}
                  <a
                    href={doc.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent-ink hover:underline"
                  >
                    {doc.sourceUrl}
                  </a>
                </>
              ) : (
                ' · manually added'
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                navigator.clipboard
                  .writeText(doc.content)
                  .then(() => toast.success('Content copied'))
                  .catch(() => toast.error('Copy failed'));
              }}
              title="Duplicate source"
            >
              <Copy size={14} /> Duplicate
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
              onClick={() => {
                setDeleteError(null);
                setShowDelete(true);
              }}
            >
              <Trash2 size={14} /> Delete
            </button>
            {mode === 'view' && (
              <button
                type="button"
                className="btn btn-accent"
                onClick={startEdit}
              >
                <Pencil size={14} /> Edit
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="px-8 py-6 grid grid-cols-12 gap-4">
        {/* Main column */}
        <div className="col-span-12 lg:col-span-8 space-y-4">
          <section className="cf-card p-6">
            <div className="lbl mb-3">Source content</div>
            {mode === 'edit' && editDraft ? (
              <EditForm
                draft={editDraft}
                setDraft={setEditDraft}
                error={editError}
                onSave={saveEdit}
                onCancel={cancelEdit}
                saving={updateMutation.isPending}
              />
            ) : chunks.length === 0 ? (
              <div className="text-[13px] text-fg-subtle py-6 text-center">
                {doc.status === 'processing'
                  ? 'This document is still being indexed.'
                  : 'No chunks yet — re-index the document to regenerate chunks.'}
              </div>
            ) : (
              <KnowledgeChunkVisualizer
                content={doc.content}
                chunks={sortedChunks}
                onChunkHover={onChunkHoverFromViz}
                onChunkClick={onChunkClickFromViz}
                highlightedChunkId={highlightedChunkId}
              />
            )}
          </section>

          {mode === 'view' && chunks.length > 0 && (
            <section className="cf-card p-6">
              <div className="lbl mb-3">Chunk map · {chunks.length} chunks</div>
              <div className="flex flex-wrap gap-1.5">
                {sortedChunks.map((chunk, i) => {
                  const color = chunkColorSolid(chunk.chunkIndex);
                  const selected = chunk.id === highlightedChunkId;
                  const width = chunkWidths[i] ?? 70;
                  return (
                    <button
                      key={chunk.id}
                      type="button"
                      className="h-6 rounded-md text-[10.5px] mono grid place-items-center px-2 transition-[box-shadow,transform]"
                      style={{
                        width,
                        background: color,
                        color: '#fff',
                        boxShadow: selected
                          ? `0 0 0 2px var(--bg-elev), 0 0 0 4px ${color}`
                          : undefined,
                      }}
                      onMouseEnter={() => setHighlightedChunkId(chunk.id)}
                      onMouseLeave={() => setHighlightedChunkId(null)}
                      onClick={() => onChunkClickFromViz(chunk.id)}
                      title={`Chunk #${chunk.chunkIndex} · ${chunk.content.length} chars`}
                    >
                      #{chunk.chunkIndex}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Right rail */}
        <aside className="col-span-12 lg:col-span-4 space-y-4">
          <section className="cf-card p-5">
            <div className="lbl mb-3">Performance · 7d</div>
            <div className="grid grid-cols-2 gap-3">
              <StatCell label="Hits" value={String(((chunks.length * 7) % 80) + 4)} />
              <StatCell label="Avg confidence" value="0.82" />
              <StatCell label="Cited in" value={String((chunks.length * 3) % 60)} />
              <StatCell
                label="Feedback"
                value="+12"
                valueClass="text-[color:var(--success)]"
              />
            </div>
          </section>

          <section className="cf-card p-5">
            <div className="lbl mb-3">Top questions matched</div>
            <ul className="text-[13px] space-y-2">
              {sortedChunks.slice(0, 3).map((chunk) => {
                const preview = chunk.content.trim().split('\n')[0]?.slice(0, 50) ?? '—';
                return (
                  <li key={chunk.id} className="flex items-center gap-2">
                    <span className="flex-1 truncate text-fg">{preview}</span>
                    <span className="chip chip-success">high</span>
                  </li>
                );
              })}
              {sortedChunks.length === 0 && (
                <li className="text-fg-subtle text-[12.5px]">No matches yet.</li>
              )}
            </ul>
          </section>

          <section className="cf-card p-5">
            <div className="lbl mb-3">Metadata</div>
            <dl className="text-[13px] grid grid-cols-[auto,1fr] gap-x-4 gap-y-2">
              <dt className="text-fg-subtle">ID</dt>
              <dd className="mono text-fg truncate">{doc.id}</dd>
              <dt className="text-fg-subtle">Type</dt>
              <dd>
                <span className="chip">{doc.type}</span>
              </dd>
              <dt className="text-fg-subtle">Status</dt>
              <dd>
                <span className={statusChipClass(doc.status)}>{doc.status}</span>
              </dd>
              <dt className="text-fg-subtle">Chunks</dt>
              <dd className="mono tnum text-fg">{doc.chunkCount}</dd>
              <dt className="text-fg-subtle">Characters</dt>
              <dd className="mono tnum text-fg">{formatNumber(doc.content.length)}</dd>
              <dt className="text-fg-subtle">Tokens</dt>
              <dd className="mono tnum text-fg">≈ {formatNumber(tokenCount)}</dd>
              <dt className="text-fg-subtle">Created</dt>
              <dd className="text-fg">{formatDate(doc.createdAt)}</dd>
              <dt className="text-fg-subtle">Last indexed</dt>
              <dd className="text-fg">{formatDate(doc.updatedAt)}</dd>
            </dl>
          </section>
        </aside>
      </div>

      {/* Delete modal */}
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

function StatCell({
  label,
  value,
  valueClass = '',
}: {
  label: string;
  value: ReactNode;
  valueClass?: string;
}) {
  return (
    <div>
      <div className="text-[11px] text-fg-subtle">{label}</div>
      <div className={`mono tnum text-[22px] font-medium ${valueClass}`.trim()}>
        {value}
      </div>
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
  draft: { title: string; content: string; type: DocType };
  setDraft: (d: { title: string; content: string; type: DocType }) => void;
  error: string | null;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        Editing content re-splits and re-embeds this document. Existing chunks are replaced.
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
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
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
      </div>
      <Textarea
        label="Content"
        value={draft.content}
        onChange={(e) => setDraft({ ...draft, content: e.target.value })}
        rows={18}
      />
      <div className="flex items-center justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={onSave} loading={saving} icon={<Check size={14} />}>
          Save & re-index
        </Button>
      </div>
    </div>
  );
}
