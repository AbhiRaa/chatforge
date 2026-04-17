import { useState, type ReactNode } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  User,
  Bot,
  Info,
  Target,
  MessageSquare,
  Clock as ClockIcon,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Copy,
  Check,
  Package,
  BookOpen,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  LoadingSkeleton,
  PageHeader,
  Card,
  Badge,
  Button,
} from '../components/ui/index.js';
import { formatDate, formatDuration } from '../lib/format.js';

interface MessageMetadata {
  sources?: Array<{ documentId?: string; chunkId?: string; score?: number }>;
  productRecommendations?: Array<{
    id?: string;
    productId?: string;
    name?: string;
    title?: string;
  }>;
  uncertain?: boolean;
  tokenEstimate?: number;
}

interface Message {
  id: string;
  role: string;
  content: string;
  createdAt: string;
  metadata?: MessageMetadata | null;
}

interface LeadSummary {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  organization: string | null;
  score: number;
  priority: string;
  type: string;
  productInterests: string[];
  reviewed: boolean;
  createdAt: string;
}

interface ConversationDetail {
  id: string;
  visitorId: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  handoff: boolean;
  uncertainCount: number;
  lead: LeadSummary | null;
  messages: Message[];
  metadata?: Record<string, unknown>;
}

function MetaRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-gray-500 text-sm">{label}</span>
      <span className="text-gray-900 font-medium text-sm text-right min-w-0 truncate">
        {value}
      </span>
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

function leadScoreVariant(score: number): 'success' | 'info' | 'warning' | 'neutral' {
  if (score >= 80) return 'success';
  if (score >= 60) return 'info';
  if (score >= 40) return 'warning';
  return 'neutral';
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
      aria-label="Copy"
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
}

function MessageRow({
  msg,
  prevUserTs,
}: {
  msg: Message;
  prevUserTs: number | null;
}) {
  const [open, setOpen] = useState(false);
  const isAssistant = msg.role === 'assistant';
  const meta = msg.metadata ?? {};
  const sources = meta.sources ?? [];
  const products = meta.productRecommendations ?? [];
  const uncertain = meta.uncertain === true;
  const hasDetails = sources.length > 0 || products.length > 0 || typeof meta.tokenEstimate === 'number';

  const responseMs =
    isAssistant && prevUserTs != null
      ? new Date(msg.createdAt).getTime() - prevUserTs
      : null;

  return (
    <div className="flex gap-3 px-5 py-4">
      <div
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
          isAssistant ? 'bg-indigo-100 text-indigo-600' : 'bg-gray-100 text-gray-600'
        }`}
      >
        {isAssistant ? <Bot size={16} /> : <User size={16} />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap mb-1">
          <span className="text-sm font-medium text-gray-900">
            {isAssistant ? 'Assistant' : 'Visitor'}
          </span>
          <span className="text-xs text-gray-400">
            {new Date(msg.createdAt).toLocaleTimeString()}
          </span>
          {responseMs != null && responseMs > 0 && (
            <span className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
              <ClockIcon size={10} />
              {formatDuration(responseMs)}
            </span>
          )}
          {uncertain && <Badge variant="warning">uncertain</Badge>}
        </div>
        <p className="text-sm text-gray-700 whitespace-pre-wrap">{msg.content}</p>
        {isAssistant && hasDetails && (
          <div className="mt-2">
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700"
            >
              {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Details
              <span className="text-gray-400">
                ({sources.length} source{sources.length === 1 ? '' : 's'}
                {products.length > 0 ? `, ${products.length} product${products.length === 1 ? '' : 's'}` : ''}
                )
              </span>
            </button>
            {open && (
              <div className="mt-2 rounded-lg bg-gray-50 border border-gray-200 p-3 space-y-3">
                {sources.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-gray-700 mb-1.5 flex items-center gap-1.5">
                      <BookOpen size={12} /> Knowledge sources
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {sources.map((s, i) => {
                        const docId = s.documentId ?? '';
                        const label = docId ? docId.slice(0, 8) : 'unknown';
                        const title =
                          typeof s.score === 'number' ? `score: ${s.score.toFixed(3)}` : undefined;
                        return docId ? (
                          <Link
                            key={`${docId}-${i}`}
                            to={`/knowledge/${docId}`}
                            title={title}
                            className="text-xs px-2 py-0.5 rounded bg-white border border-gray-200 text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50 transition-colors"
                          >
                            {label}
                          </Link>
                        ) : (
                          <span
                            key={i}
                            className="text-xs px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-500"
                          >
                            {label}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
                {products.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-gray-700 mb-1.5 flex items-center gap-1.5">
                      <Package size={12} /> Products recommended
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {products.map((p, i) => {
                        const label = p.name ?? p.title ?? p.productId ?? p.id ?? 'product';
                        return (
                          <span
                            key={i}
                            className="text-xs px-2 py-0.5 rounded bg-white border border-gray-200 text-gray-700"
                          >
                            {label}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
                {typeof meta.tokenEstimate === 'number' && (
                  <p className="text-xs text-gray-500">
                    Token estimate: {meta.tokenEstimate.toLocaleString()}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ConversationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [showSystem, setShowSystem] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<ConversationDetail>({
    queryKey: ['conversation', id],
    queryFn: () => api.get(`/admin/conversations/${id}`).then((r) => r.data),
    enabled: !!id,
  });

  if (isLoading) return <LoadingSkeleton variant="page" />;
  if (isError) {
    return <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />;
  }
  if (!data) {
    return (
      <div className="text-center py-12 text-gray-500">
        Conversation not found.{' '}
        <Link to="/conversations" className="text-indigo-600 hover:text-indigo-700">
          Back to Conversations
        </Link>
      </div>
    );
  }

  const systemMessages = data.messages.filter((m) => m.role === 'system');
  const visibleMessages = data.messages.filter((m) =>
    m.role === 'system' ? showSystem : true,
  );

  // Pair assistant responses to their preceding user message for latency chips.
  // Walk the raw (filtered-for-display) list and track last user timestamp per turn.
  const messagesWithPrev = visibleMessages.map((msg, idx, arr) => {
    if (msg.role !== 'assistant') return { msg, prevUserTs: null as number | null };
    for (let j = idx - 1; j >= 0; j -= 1) {
      const prev = arr[j]!;
      if (prev.role === 'user') {
        return { msg, prevUserTs: new Date(prev.createdAt).getTime() };
      }
      if (prev.role === 'assistant') break;
    }
    return { msg, prevUserTs: null };
  });

  return (
    <div>
      <PageHeader
        title="Conversation"
        subtitle={`${data.visitorId.slice(0, 8)} \u00b7 ${data.messages.length} messages`}
        actions={
          <Button
            variant="ghost"
            onClick={() => navigate('/conversations')}
            icon={<ArrowLeft size={16} />}
          >
            Back
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-1 space-y-4">
          <Card>
            <CardHeader
              icon={<Info size={20} className="text-gray-600" />}
              iconBg="bg-gray-100"
              title="Details"
              subtitle="Conversation metadata"
            />
            <div className="mt-4 space-y-2.5">
              <MetaRow
                label="Visitor"
                value={
                  <span className="inline-flex items-center gap-1">
                    <span className="font-mono text-xs">{data.visitorId.slice(0, 12)}…</span>
                    <CopyButton value={data.visitorId} />
                  </span>
                }
              />
              <MetaRow
                label="Status"
                value={
                  <Badge variant={data.endedAt ? 'neutral' : 'success'}>
                    {data.endedAt ? 'ended' : 'active'}
                  </Badge>
                }
              />
              <MetaRow label="Started" value={formatDate(data.startedAt)} />
              <MetaRow
                label="Ended"
                value={data.endedAt ? formatDate(data.endedAt) : '—'}
              />
              <MetaRow
                label="Duration"
                value={data.durationMs != null ? formatDuration(data.durationMs) : 'Active'}
              />
              <MetaRow label="Messages" value={String(data.messages.length)} />
              <MetaRow
                label="Uncertain"
                value={
                  data.uncertainCount > 0 ? (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <AlertTriangle size={12} />
                      {data.uncertainCount}
                    </span>
                  ) : (
                    '0'
                  )
                }
              />
              <MetaRow
                label="Handoff"
                value={
                  data.handoff ? (
                    <Badge variant="warning">needs human</Badge>
                  ) : (
                    <span className="text-gray-400">—</span>
                  )
                }
              />
            </div>
          </Card>

          {data.lead && (
            <Card>
              <CardHeader
                icon={<Target size={20} className="text-emerald-600" />}
                iconBg="bg-emerald-100"
                title="Captured Lead"
                subtitle={data.lead.reviewed ? 'Reviewed' : 'Pending review'}
              />
              <div className="mt-4 space-y-2.5">
                <MetaRow
                  label="Name"
                  value={data.lead.name ?? <span className="text-gray-400">—</span>}
                />
                <MetaRow
                  label="Email"
                  value={data.lead.email ?? <span className="text-gray-400">—</span>}
                />
                <MetaRow
                  label="Phone"
                  value={data.lead.phone ?? <span className="text-gray-400">—</span>}
                />
                {data.lead.organization && (
                  <MetaRow label="Organization" value={data.lead.organization} />
                )}
                <MetaRow
                  label="Score"
                  value={
                    <Badge variant={leadScoreVariant(data.lead.score)}>
                      {data.lead.score} · {data.lead.priority}
                    </Badge>
                  }
                />
                <MetaRow label="Type" value={<Badge>{data.lead.type}</Badge>} />
                {data.lead.productInterests.length > 0 && (
                  <div>
                    <p className="text-sm text-gray-500 mb-1">Product interests</p>
                    <div className="flex flex-wrap gap-1">
                      {data.lead.productInterests.map((p) => (
                        <span
                          key={p}
                          className="text-xs px-2 py-0.5 rounded bg-indigo-50 text-indigo-700"
                        >
                          {p}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="mt-4 pt-3 border-t border-gray-100 flex gap-2">
                {!data.lead.reviewed && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate('/leads/review')}
                  >
                    Review queue
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => navigate('/leads')}>
                  All leads
                </Button>
              </div>
            </Card>
          )}
        </div>

        <div className="lg:col-span-2">
          <Card>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <CardHeader
                icon={<MessageSquare size={20} className="text-indigo-600" />}
                iconBg="bg-indigo-100"
                title="Transcript"
                subtitle={`${data.messages.length} message${data.messages.length === 1 ? '' : 's'}`}
              />
              {systemMessages.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowSystem((v) => !v)}
                >
                  {showSystem
                    ? `Hide system (${systemMessages.length})`
                    : `Show system (${systemMessages.length})`}
                </Button>
              )}
            </div>
            <div className="mt-4 -mx-5 -mb-5 divide-y divide-gray-100 max-h-[70vh] overflow-y-auto">
              {messagesWithPrev.length === 0 ? (
                <div className="p-8 text-center text-sm text-gray-500">No messages</div>
              ) : (
                messagesWithPrev.map(({ msg, prevUserTs }) => (
                  <MessageRow key={msg.id} msg={msg} prevUserTs={prevUserTs} />
                ))
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
