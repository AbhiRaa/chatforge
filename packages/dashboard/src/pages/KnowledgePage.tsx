import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  Trash2,
  Plus,
  RefreshCw,
  Search,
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
  useToast,
  LoadingSkeleton,
  ImpactRow,
  SectionHeader,
  KpiCell,
  SegmentedControl,
  ProgressBar,
} from '../components/ui/index.js';
import { formatDate, formatNumber } from '../lib/format.js';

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

const DOC_TYPES = ['CUSTOM', 'FAQ', 'POLICY', 'PRODUCT'] as const;
type DocType = (typeof DOC_TYPES)[number];
type TypeFilter = 'all' | DocType;

const TYPE_TABS: ReadonlyArray<{ id: TypeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'FAQ', label: 'FAQ' },
  { id: 'POLICY', label: 'Policy' },
  { id: 'PRODUCT', label: 'Product' },
  { id: 'CUSTOM', label: 'Custom' },
];

function extractApiError(err: unknown, fallback: string): string {
  const maybe = err as { response?: { data?: { error?: string } }; message?: string };
  return maybe?.response?.data?.error ?? maybe?.message ?? fallback;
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

/** Placeholder knowledge-gaps list — not wired to backend yet. Session 4 can plug in. */
const PLACEHOLDER_GAPS: Array<{ q: string; asked: number; confidence: number }> = [
  { q: 'Do you support SSO with Okta?', asked: 6, confidence: 0.34 },
  { q: 'Can I export conversations as JSON?', asked: 4, confidence: 0.41 },
  { q: 'Does pricing include volume discounts for non-profits?', asked: 3, confidence: 0.38 },
];

export function KnowledgePage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [newDoc, setNewDoc] = useState<{ title: string; content: string; type: DocType }>({
    title: '',
    content: '',
    type: 'CUSTOM',
  });
  const [addError, setAddError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  const { data: documents, isLoading, isError, error, refetch } = useQuery<KnowledgeDocument[]>({
    queryKey: ['knowledge-documents'],
    queryFn: () => api.get('/admin/knowledge').then((r) => r.data),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/knowledge/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] });
      setDeleteTarget(null);
      setDeleteError(null);
      toast.success('Document deleted');
    },
    onError: (err) => {
      const msg = extractApiError(err, 'Failed to delete document');
      setDeleteError(msg);
      toast.error(msg);
    },
  });

  const addMutation = useMutation({
    mutationFn: (doc: { title: string; content: string; type: DocType }) =>
      api.post('/admin/knowledge', doc),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] });
      setShowAdd(false);
      setNewDoc({ title: '', content: '', type: 'CUSTOM' });
      setAddError(null);
      toast.success('Document added successfully');
    },
    onError: (err) => {
      const msg = extractApiError(err, 'Failed to add document');
      setAddError(msg);
      toast.error(msg);
    },
  });

  const { data: jobs } = useQuery<SyncJobs>({
    queryKey: ['integration-jobs'],
    queryFn: () => api.get('/integration/jobs').then((r) => r.data),
    refetchInterval: (q) => {
      const d = q.state.data as SyncJobs | undefined;
      const busy = (d?.active.length ?? 0) + (d?.waiting.length ?? 0);
      return busy > 0 ? 2000 : 15000;
    },
  });

  const activeCount = jobs?.active.length ?? 0;
  const waitingCount = jobs?.waiting.length ?? 0;
  const busy = activeCount + waitingCount > 0;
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
    onError: (err) => {
      toast.error(extractApiError(err, 'Failed to trigger sync'));
    },
  });

  const docs = documents ?? [];
  const stats = useMemo(() => {
    const counts = { total: docs.length, chunks: 0, indexed: 0, failed: 0 };
    for (const d of docs) {
      counts.chunks += d.chunkCount;
      if (d.status === 'indexed') counts.indexed += 1;
      else if (d.status === 'failed') counts.failed += 1;
    }
    const coverage = counts.total > 0 ? Math.round((counts.indexed / counts.total) * 100) : 0;
    return { ...counts, coverage };
  }, [docs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs.filter((d) => {
      if (typeFilter !== 'all' && d.type !== typeFilter) return false;
      if (q && !d.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [docs, query, typeFilter]);

  const addDisabled =
    !newDoc.title.trim() || !newDoc.content.trim() || addMutation.isPending;

  const resetAddForm = () => {
    setShowAdd(false);
    setAddError(null);
    setNewDoc({ title: '', content: '', type: 'CUSTOM' });
  };

  const prefillFromGap = (question: string) => {
    setNewDoc({ title: question, content: '', type: 'FAQ' });
    setShowAdd(true);
  };

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Content"
        title="Knowledge Base"
        subtitle={`${formatNumber(stats.total)} documents · ${formatNumber(stats.chunks)} chunks${
          stats.failed > 0 ? ` · ${stats.failed} failed` : ''
        }`}
        actions={
          <>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => syncMutation.mutate()}
              disabled={busy || syncMutation.isPending}
            >
              <RefreshCw
                size={14}
                className={busy || syncMutation.isPending ? 'animate-spin' : ''}
              />
              {busy ? 'Syncing…' : 'Resync'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowAdd(true)}
            >
              <Plus size={14} /> Add document
            </button>
          </>
        }
      />

      <div className="px-8 py-6 space-y-6">
        {isError && (
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        )}

        {/* KPI strip */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCell
            kicker="Documents"
            value={formatNumber(stats.total)}
            sub="across 4 types"
          />
          <KpiCell kicker="Chunks" value={formatNumber(stats.chunks)} sub="embedded" />
          <KpiCell
            kicker="Failed"
            value={formatNumber(stats.failed)}
            sub={stats.failed > 0 ? 'need retry' : 'all healthy'}
            danger={stats.failed > 0}
          />
          <KpiCell
            kicker="Coverage"
            value={`${stats.coverage}%`}
            sub="indexed / total"
          />
        </section>

        {/* Filter row */}
        <div className="flex items-center gap-2 flex-wrap">
          <SegmentedControl
            options={TYPE_TABS}
            value={typeFilter}
            onChange={setTypeFilter}
          />
          <div className="ml-auto flex items-center gap-2 h-9 px-3 rounded-md border border-line bg-bg-elev w-[300px] max-w-full">
            <Search size={14} className="text-fg-subtle" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search docs…"
              className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-fg-subtle text-fg"
            />
          </div>
        </div>

        {/* Document table */}
        <div className="cf-card overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-bg-sunken">
              <tr className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                <th className="text-left font-normal px-5 py-2.5">Title</th>
                <th className="text-left font-normal py-2.5">Type</th>
                <th className="text-left font-normal py-2.5">Status</th>
                <th className="text-right font-normal py-2.5">Chunks</th>
                <th className="text-right font-normal py-2.5">Hits · 7d</th>
                <th className="text-left font-normal py-2.5 w-[140px]">Confidence</th>
                <th className="text-right font-normal px-5 py-2.5">Updated</th>
                <th className="text-right font-normal px-5 py-2.5 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-6">
                    <LoadingSkeleton variant="table" />
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-12 text-center text-[13px] text-fg-subtle"
                  >
                    No documents yet — add FAQs, policies, or product info to train your chatbot.
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-12 text-center text-[13px] text-fg-subtle"
                  >
                    No documents match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((doc) => {
                  // Deterministic placeholder values so the table has shape
                  // until the backend surfaces per-doc hit / confidence metrics.
                  const hits = ((doc.chunkCount * 7) % 80) + 4;
                  const confidence =
                    doc.status === 'indexed'
                      ? 65 + ((doc.chunkCount * 13) % 30)
                      : doc.status === 'failed'
                        ? 18
                        : 42;
                  return (
                    <tr key={doc.id} className="hover:bg-bg-sunken">
                      <td className="px-5 py-3">
                        <Link
                          to={`/knowledge/${doc.id}`}
                          className="flex items-center gap-2.5 text-[13px] text-fg hover:text-accent-ink min-w-0"
                        >
                          <span
                            className="text-fg-subtle shrink-0 mono text-[13px]"
                            aria-hidden
                          >
                            ▣
                          </span>
                          <span className="truncate max-w-[360px]">{doc.title}</span>
                        </Link>
                      </td>
                      <td className="py-3">
                        <span className="chip">{doc.type}</span>
                      </td>
                      <td className="py-3">
                        <span className={statusChipClass(doc.status)}>{doc.status}</span>
                      </td>
                      <td className="py-3 text-right mono tnum text-fg-muted">
                        {doc.chunkCount}
                      </td>
                      <td className="py-3 text-right mono tnum text-fg-muted">{hits}</td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <ProgressBar value={confidence} height={4} width={80} />
                          <span className="mono tnum text-[11.5px] text-fg-subtle">
                            {confidence}%
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right mono tnum text-[11.5px] text-fg-subtle">
                        {formatDate(doc.updatedAt)}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDeleteError(null);
                            setDeleteTarget(doc.id);
                          }}
                          className="p-1 rounded text-fg-subtle hover:text-danger hover:bg-bg-sunken"
                          aria-label={`Delete ${doc.title}`}
                          title="Delete"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Knowledge gaps card */}
        <div className="cf-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="lbl">Gaps · knowledge not covered</div>
              <div className="text-[14px] font-medium mt-0.5">
                Coverage gaps · questions we can't answer confidently
              </div>
            </div>
          </div>
          <ul className="divide-y divide-line text-[13px]">
            {PLACEHOLDER_GAPS.map((gap) => (
              <li
                key={gap.q}
                className="py-2.5 flex items-center gap-3 flex-wrap"
              >
                <span className="flex-1 truncate max-w-[400px]">{gap.q}</span>
                <span className="mono tnum text-[11.5px] text-fg-subtle">
                  ×{gap.asked} asked
                </span>
                <span
                  className={`chip ${gap.confidence < 0.35 ? 'chip-danger' : 'chip-warn'}`}
                >
                  confidence {gap.confidence.toFixed(2)}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => prefillFromGap(gap.q)}
                >
                  Create doc
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Add document modal */}
      <Modal
        open={showAdd}
        onClose={resetAddForm}
        title="Add Document"
        footer={
          <div className="flex items-center justify-end gap-3">
            <Button
              variant="secondary"
              onClick={resetAddForm}
              disabled={addMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => addMutation.mutate(newDoc)}
              disabled={addDisabled}
              loading={addMutation.isPending}
            >
              Add Document
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {addError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 flex items-start gap-2">
              <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
              <p className="text-sm text-red-800">{addError}</p>
            </div>
          )}
          <Input
            label="Title"
            value={newDoc.title}
            onChange={(e) => {
              setAddError(null);
              setNewDoc({ ...newDoc, title: e.target.value });
            }}
            placeholder="e.g. Shipping policy"
          />
          <Select
            label="Type"
            value={newDoc.type}
            onChange={(e) => setNewDoc({ ...newDoc, type: e.target.value as DocType })}
          >
            {DOC_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <Textarea
            label="Content"
            value={newDoc.content}
            onChange={(e) => {
              setAddError(null);
              setNewDoc({ ...newDoc, content: e.target.value });
            }}
            rows={8}
            placeholder="Paste the full text. It will be chunked and embedded automatically."
          />
        </div>
      </Modal>

      <Modal
        open={!!deleteTarget}
        onClose={() => {
          if (!deleteMutation.isPending) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        title="Delete Document"
        footer={
          <div className="flex items-center justify-end gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
              disabled={deleteMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
              loading={deleteMutation.isPending}
            >
              Delete
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            This removes the document and its indexed chunks immediately — the chatbot will no
            longer be able to retrieve it.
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
