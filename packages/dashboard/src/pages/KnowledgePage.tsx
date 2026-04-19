import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  Trash2,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  Search,
  HelpCircle,
  Info,
  Lightbulb,
  Package,
  ClipboardList,
  Sparkles,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  Card,
  Button,
  Badge,
  Modal,
  Table,
  useToast,
  LoadingSkeleton,
  EmptyState,
  Input,
  Select,
  Textarea,
  SearchInput,
  ImpactRow,
  StatTile,
  StatTileGrid,
} from '../components/ui/index.js';
import { formatDate, formatRelative } from '../lib/format.js';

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

const statusVariant: Record<string, 'success' | 'info' | 'error' | 'neutral'> = {
  indexed: 'success',
  processing: 'info',
  failed: 'error',
};

function extractApiError(err: unknown, fallback: string): string {
  const maybe = err as { response?: { data?: { error?: string } }; message?: string };
  return maybe?.response?.data?.error ?? maybe?.message ?? fallback;
}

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
  const [typeFilter, setTypeFilter] = useState<'all' | DocType>('all');
  const [showHelp, setShowHelp] = useState(false);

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
    onError: (err) => {
      toast.error(extractApiError(err, 'Failed to trigger sync'));
    },
  });

  const docs = documents ?? [];
  const stats = useMemo(() => {
    const counts = { total: docs.length, indexed: 0, processing: 0, failed: 0 };
    for (const d of docs) {
      if (d.status === 'indexed') counts.indexed += 1;
      else if (d.status === 'processing') counts.processing += 1;
      else if (d.status === 'failed') counts.failed += 1;
    }
    return counts;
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

  return (
    <div className="p-6">
      <PageHeader
        title="Knowledge Base"
        subtitle="Train your chatbot on FAQs, policies, and product information"
        titleAddon={
          <button
            type="button"
            onClick={() => setShowHelp(true)}
            className="text-gray-400 hover:text-indigo-600 transition-colors"
            aria-label="How the knowledge base works"
            title="How it works"
          >
            <HelpCircle size={18} />
          </button>
        }
        actions={
          <div className="flex items-center gap-2">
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
            <Button onClick={() => setShowAdd(true)} icon={<Plus size={14} />}>
              Add Document
            </Button>
          </div>
        }
      />

      {isError && (
        <div className="mb-4">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      )}

      {docs.length > 0 && (
        <StatTileGrid count={4}>
          <StatTile
            icon={<FileText size={18} className="text-gray-600" />}
            iconBg="bg-gray-100"
            label="Total"
            value={stats.total}
          />
          <StatTile
            icon={<CheckCircle2 size={18} className="text-emerald-600" />}
            iconBg="bg-emerald-100"
            label="Indexed"
            value={stats.indexed}
          />
          <StatTile
            icon={<RefreshCw size={18} className="text-blue-600" />}
            iconBg="bg-blue-100"
            label="Processing"
            value={stats.processing}
          />
          <StatTile
            icon={<AlertCircle size={18} className="text-red-600" />}
            iconBg="bg-red-100"
            label="Failed"
            value={stats.failed}
          />
        </StatTileGrid>
      )}

      <Card>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <CardHeader
            icon={<FileText size={20} className="text-indigo-600" />}
            iconBg="bg-indigo-100"
            title="Documents"
            subtitle={
              docs.length === 0
                ? 'No documents yet'
                : filtered.length === docs.length
                  ? `${docs.length} document${docs.length === 1 ? '' : 's'}`
                  : `${filtered.length} of ${docs.length} shown`
            }
          />
          {docs.length > 0 && (
            <div className="flex items-center gap-2">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search titles…"
                className="w-56"
              />
              <Select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | DocType)}
                className="w-36"
              >
                <option value="all">All types</option>
                {DOC_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>

        <div className="mt-4 rounded-lg border border-gray-200 overflow-hidden">
          {isLoading ? (
            <div className="p-5">
              <LoadingSkeleton variant="table" />
            </div>
          ) : docs.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No documents"
              description="Add FAQs, policies, or product info to train your chatbot."
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No documents match your filters"
              description="Try a different search term or type."
            />
          ) : (
            <Table>
              <Table.Head>
                <Table.Row>
                  <Table.HeaderCell>Title</Table.HeaderCell>
                  <Table.HeaderCell>Type</Table.HeaderCell>
                  <Table.HeaderCell>Status</Table.HeaderCell>
                  <Table.HeaderCell>Chunks</Table.HeaderCell>
                  <Table.HeaderCell>Updated</Table.HeaderCell>
                  <Table.HeaderCell className="text-right">Actions</Table.HeaderCell>
                </Table.Row>
              </Table.Head>
              <Table.Body>
                {filtered.map((doc) => (
                  <Table.Row key={doc.id}>
                    <Table.Cell>
                      <Link
                        to={`/knowledge/${doc.id}`}
                        className="font-medium text-gray-900 hover:text-indigo-600"
                      >
                        {doc.title}
                      </Link>
                    </Table.Cell>
                    <Table.Cell className="text-gray-500">{doc.type}</Table.Cell>
                    <Table.Cell>
                      <Badge variant={statusVariant[doc.status] ?? 'neutral'}>
                        {doc.status}
                      </Badge>
                    </Table.Cell>
                    <Table.Cell className="text-gray-500">{doc.chunkCount}</Table.Cell>
                    <Table.Cell className="text-gray-500">
                      {formatDate(doc.updatedAt)}
                    </Table.Cell>
                    <Table.Cell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget(doc.id);
                        }}
                        icon={<Trash2 size={16} />}
                        className="text-red-500 hover:text-red-700 hover:bg-red-50"
                      />
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          )}
        </div>
      </Card>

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
          {addError && <InlineError message={addError} />}
          <Input
            label="Title"
            value={newDoc.title}
            onChange={(e) => {
              setAddError(null);
              setNewDoc({ ...newDoc, title: e.target.value });
            }}
            placeholder="e.g. Shipping policy"
          />
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-sm font-medium text-gray-700">Type</label>
              <button
                type="button"
                onClick={() => setShowHelp(true)}
                className="text-xs text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1"
              >
                <HelpCircle size={12} />
                Not sure which type?
              </button>
            </div>
            <Select
              value={newDoc.type}
              onChange={(e) => setNewDoc({ ...newDoc, type: e.target.value as DocType })}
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
          {deleteError && <InlineError message={deleteError} />}
        </div>
      </Modal>

      <Modal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="How the Knowledge Base works"
        size="lg"
        footer={
          <div className="flex justify-end">
            <Button onClick={() => setShowHelp(false)}>Got it</Button>
          </div>
        }
      >
        <div className="space-y-5">
          <p className="text-sm text-gray-700 leading-relaxed">
            Every document you add here is split into small chunks, embedded, and stored so
            your chatbot can retrieve the most relevant pieces when a customer asks a question.
            Use this to teach the bot anything that isn&apos;t already in your product catalog.
          </p>

          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 flex items-start gap-2">
            <Info size={16} className="text-blue-600 shrink-0 mt-0.5" />
            <p className="text-sm text-blue-800">
              <strong>Products sync automatically</strong> from WooCommerce every 6 hours — you
              rarely need to add products manually here.
            </p>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-gray-900 mb-2">Four document types</h4>
            <div className="space-y-2">
              <TypeGuideRow
                type="FAQ"
                icon={<HelpCircle size={14} className="text-blue-600" />}
                iconBg="bg-blue-100"
                when="Common questions customers ask repeatedly."
                exampleTitle="Is COD available?"
                exampleContent="Yes, Cash on Delivery is available for orders under ₹10,000. Extra ₹50 COD fee applies in all serviceable pincodes."
              />
              <TypeGuideRow
                type="POLICY"
                icon={<ClipboardList size={14} className="text-purple-600" />}
                iconBg="bg-purple-100"
                when="Returns, shipping, warranty, refunds — long-form rules the bot should quote accurately."
                exampleTitle="Return & Refund Policy"
                exampleContent="Products can be returned within 7 days of delivery in unused condition with original packaging. Refunds are processed within 5–7 business days after inspection…"
              />
              <TypeGuideRow
                type="PRODUCT"
                icon={<Package size={14} className="text-amber-600" />}
                iconBg="bg-amber-100"
                when="Manual product info outside the WooCommerce sync. Rare — mainly spec sheets or items not yet in the store."
                exampleTitle="Pulse Oximeter PO-300 — Spec Sheet"
                exampleContent="SpO2 accuracy ±2%, pulse rate 30–250 bpm, auto shut-off after 8s, compatible with adult & pediatric fingers (8–25 mm)…"
              />
              <TypeGuideRow
                type="CUSTOM"
                icon={<Sparkles size={14} className="text-emerald-600" />}
                iconBg="bg-emerald-100"
                when="Everything else: company info, bulk ordering, EMI terms, contact hours, prescription rules."
                exampleTitle="Bulk Order Process for Hospitals"
                exampleContent="For orders above 10 units, contact sales@surgicalshoppe.co.in for institutional pricing, GST invoice, and NET-30 payment terms."
              />
            </div>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-gray-900 mb-2 flex items-center gap-2">
              <Lightbulb size={14} className="text-amber-500" />
              Writing tips
            </h4>
            <ul className="space-y-1.5 text-sm text-gray-700 list-disc pl-5">
              <li>
                <strong>One topic per document.</strong> Focused content chunks better than a
                single sprawling doc.
              </li>
              <li>
                <strong>Write full answers, not keywords.</strong> The bot reads this verbatim —
                &ldquo;COD fee is ₹50 for orders under ₹10,000&rdquo; beats &ldquo;COD: 50,
                &lt;10k&rdquo;.
              </li>
              <li>
                <strong>Keep each doc focused.</strong> Split anything over ~2,000 words into
                smaller, topic-specific documents.
              </li>
              <li>
                <strong>Re-index after bulk changes</strong> to refresh the vector store.
              </li>
              <li>
                <strong>Watch for handoffs.</strong> If the bot keeps saying &ldquo;let me
                connect you to a human&rdquo; for the same question, that&apos;s a missing FAQ —
                add it here.
              </li>
            </ul>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function TypeGuideRow({
  type,
  icon,
  iconBg,
  when,
  exampleTitle,
  exampleContent,
}: {
  type: string;
  icon: ReactNode;
  iconBg: string;
  when: string;
  exampleTitle: string;
  exampleContent: string;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex items-start gap-3">
        <div
          className={`w-8 h-8 rounded-lg ${iconBg} flex items-center justify-center shrink-0`}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-gray-900 tracking-wide">{type}</div>
          <p className="text-sm text-gray-600 mt-0.5 leading-relaxed">{when}</p>
          <div className="mt-3 rounded-md bg-gray-50 border border-gray-100 px-3 py-2.5">
            <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider mb-1">
              Example
            </div>
            <p className="text-xs font-medium text-gray-900 mb-1">{exampleTitle}</p>
            <p className="text-xs text-gray-600 leading-relaxed">{exampleContent}</p>
          </div>
        </div>
      </div>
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

function InlineError({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3 flex items-start gap-2">
      <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
      <p className="text-sm text-red-800">{message}</p>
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
