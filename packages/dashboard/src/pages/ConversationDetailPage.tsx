import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  FlameMark,
  LoadingSkeleton,
  ProgressBar,
  useToast,
} from '../components/ui/index.js';
import { DashboardProductCardGrid } from '../components/ProductCardGrid.js';
import {
  DashboardOrderTrackingCard,
  type DashboardOrderTracking,
} from '../components/OrderTrackingCard.js';
import { formatDuration } from '../lib/format.js';
import { useAuth } from '../hooks/use-auth.js';
import { canWrite } from '../lib/role-helpers.js';
import { TagPill } from '../lib/lead-tags.js';
import {
  getVisibleScoreSignals,
  prettifyBreakdownKey,
} from '../lib/lead-score-breakdown.js';

export type ContactFormField = 'firstName' | 'lastName' | 'email' | 'phone';

export interface ContactFormPromptMeta {
  type: 'contact-form';
  state: 'pending' | 'submitted';
  fields: ContactFormField[];
  required: ContactFormField[];
  prefilled?: Partial<Record<ContactFormField, string>>;
}

export interface ContactFormResponseMeta {
  type: 'contact-form-response';
  parentMessageId: string;
  values: Partial<Record<ContactFormField, string>>;
}

interface MessageMetadata {
  sources?: Array<{ documentId?: string; chunkId?: string; score?: number }>;
  productRecommendations?: Array<{
    id?: string;
    productId?: string;
    name?: string;
    title?: string;
  }>;
  /**
   * TODO-DASHBOARD-CONVERSATION-CARDS — snapshot of the cards the
   * visitor saw (server writes this at chat.service.ts when the
   * router or embed-sort path returns products). Shape matches the
   * SSE wire produced by chat.controller.ts:143-152.
   */
  products?: Array<{
    id: string;
    name: string;
    price: string | null;
    description?: string;
    image: string | null;
    url: string;
    sourceUrl?: string;
    stockStatus: string | null;
  }>;
  /**
   * Snapshot of the rich order-tracking card the visitor saw (server writes
   * this on the verified order-tracking branch). Shape matches the widget's
   * OrderTrackingCard / server OrderTrackingCardPayload.
   */
  orderTracking?: DashboardOrderTracking;
  uncertain?: boolean;
  confidence?: number;
  tokenEstimate?: number;
  /** Contact-form discriminator — set on prompt + receipt rows only. */
  type?: 'contact-form' | 'contact-form-response';
  state?: 'pending' | 'submitted';
  fields?: ContactFormField[];
  required?: ContactFormField[];
  prefilled?: Partial<Record<ContactFormField, string>>;
  parentMessageId?: string;
  values?: Partial<Record<ContactFormField, string>>;
  /** Human-reply discriminator — set on agent-sent assistant messages. */
  source?: 'human_reply';
  agentUserId?: string;
  agentName?: string;
}

export interface Message {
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
  tags: string[];
  productInterests: string[];
  reviewed: boolean;
  createdAt: string;
  scoreBreakdown?: Record<string, number | undefined> | null;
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

function formatClock(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatStartTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

const EXPORT_DISABLED_TITLE = 'Conversation export ships in TODO-204';
const ASSIGN_DISABLED_TITLE = 'Agent assignment ships in TODO-223';
const COMPOSER_READONLY_TITLE = 'Viewer role cannot reply. Ask an admin or member to respond.';

export function ConversationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [reply, setReply] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  // Sticky-bottom scroll: when the user is reading at the bottom, new messages
  // pin them there; if they've scrolled up to read history, leave them put.
  // 80px slack absorbs sub-pixel rounding + the bottom padding inside the list.
  const isAtBottomRef = useRef(true);
  const hasInitialScrolledRef = useRef(false);
  const lastConversationIdRef = useRef<string | undefined>(undefined);

  const canReply = canWrite(user?.role);

  const { data, isLoading, isError, error, refetch } = useQuery<ConversationDetail>({
    queryKey: ['conversation', id],
    queryFn: () => api.get(`/admin/conversations/${id}`).then((r) => r.data),
    enabled: !!id,
    // Poll every 10s so visitor replies picked up by the widget arrive in
    // the admin's transcript without a manual refresh. Background-false
    // keeps idle tabs from driving load — agents on inactive tabs don't
    // need real-time updates (TODO-220 Adjustment E).
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
  });

  const sendReply = useMutation({
    mutationFn: async (content: string) => {
      const res = await api.post<{ messageId: string; agentTakenOverAt: string }>(
        `/admin/conversations/${id}/reply`,
        { content },
      );
      return res.data;
    },
    onSuccess: (result, content) => {
      setReply('');
      setSendError(null);
      // Admin just acted — they expect to see their reply, even if they
      // had scrolled up. Force the next layout effect to scroll.
      isAtBottomRef.current = true;
      // Optimistic append: insert the new assistant message into the
      // cached conversation so the admin sees it immediately, without
      // waiting for the next 10s poll.
      queryClient.setQueryData<ConversationDetail>(['conversation', id], (prev) => {
        if (!prev) return prev;
        const optimistic: Message = {
          id: result.messageId,
          role: 'assistant',
          content,
          createdAt: new Date().toISOString(),
          metadata: {
            source: 'human_reply',
            agentName: user?.name ?? 'Support',
            agentUserId: user?.id ?? '',
          } as unknown as MessageMetadata,
        };
        return { ...prev, messages: [...prev.messages, optimistic] };
      });
    },
    onError: (err) => {
      const message = (err as Error)?.message ?? 'Could not send reply';
      setSendError(message);
      toast.error(message);
    },
  });

  // useLayoutEffect (not useEffect) so the scroll happens before paint —
  // otherwise the user sees a flash of the transcript at the top before it
  // jumps to the bottom on first render.
  const messageCount = data?.messages.length ?? 0;
  useLayoutEffect(() => {
    if (lastConversationIdRef.current !== id) {
      hasInitialScrolledRef.current = false;
      isAtBottomRef.current = true;
      lastConversationIdRef.current = id;
    }
    const el = transcriptRef.current;
    if (!el) return;
    if (!hasInitialScrolledRef.current || isAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      hasInitialScrolledRef.current = true;
    }
  }, [id, messageCount]);

  function handleTranscriptScroll() {
    const el = transcriptRef.current;
    if (!el) return;
    isAtBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  function handleSend() {
    const content = reply.trim();
    if (!content || !canReply || sendReply.isPending) return;
    sendReply.mutate(content);
  }

  function focusComposer() {
    textareaRef.current?.focus();
  }

  if (isLoading) return <LoadingSkeleton variant="page" />;
  if (isError) {
    return <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />;
  }
  if (!data) {
    return (
      <div className="text-center py-12 text-fg-subtle text-[13px]">
        Conversation not found.{' '}
        <Link to="/conversations" className="text-accent-ink hover:underline">
          Back to Conversations
        </Link>
      </div>
    );
  }

  const visible = data.messages.filter((m) => m.role !== 'system');
  const shortId = data.visitorId.slice(0, 8);
  const leadName = data.lead?.name ?? null;
  const leadOrg = data.lead?.organization ?? null;
  const titleName =
    leadName ?? data.lead?.email ?? `Visitor ${shortId}`;
  const titleOrg = leadOrg ? ` · ${leadOrg}` : '';

  return (
    // Viewport-bounded layout: the page fills #app-scroll exactly and
    // never overflows — scrolling happens inside the transcript message
    // region and (if needed) the right aside. See TODO-236 in the
    // redesign tracker for why the earlier sticky-on-aside fix was
    // insufficient.
    <div className="cf-page flex flex-col h-full min-h-0">
      {/* Header */}
      <div className="px-8 pt-8 pb-5 border-b border-line bg-bg-elev flex-shrink-0">
        <div className="flex items-start gap-4 flex-wrap">
          <button
            type="button"
            onClick={() => navigate('/conversations')}
            className="mt-1 h-8 w-8 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg hover:border-line-strong"
            aria-label="Back to conversations"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="flex-1 min-w-0">
            <div className="text-[11.5px] mono uppercase tracking-wider text-fg-subtle mb-1">
              Conversation · <span className="text-fg-muted">{shortId}</span>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-[24px] font-semibold tracking-tight text-fg">
                {titleName}
                {titleOrg && <span className="text-fg-muted font-normal">{titleOrg}</span>}
              </h1>
              {data.lead && (
                <span className="chip chip-accent">lead · {data.lead.score}</span>
              )}
              <span className={`chip ${data.endedAt ? '' : 'chip-success'}`}>
                {data.endedAt ? 'ended' : 'active'}
              </span>
              <span className="chip">
                {data.messages.length} message{data.messages.length === 1 ? '' : 's'}
              </span>
              {data.durationMs != null && (
                <span className="chip">{formatDuration(data.durationMs)}</span>
              )}
            </div>
            <p className="text-[13.5px] text-fg-muted mt-1">
              {data.lead?.email ? (
                <>
                  <span className="mono">{data.lead.email}</span> ·{' '}
                </>
              ) : null}
              started {formatStartTime(data.startedAt)}
              {data.uncertainCount > 0 && (
                <>
                  {' · '}
                  <span className="text-warning">
                    {data.uncertainCount} low-confidence repl
                    {data.uncertainCount === 1 ? 'y' : 'ies'}
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost disabled:cursor-not-allowed disabled:opacity-60"
              disabled
              title={EXPORT_DISABLED_TITLE}
              aria-label="Export conversation"
            >
              Export
            </button>
            <button
              type="button"
              className="btn btn-ghost disabled:cursor-not-allowed disabled:opacity-60"
              disabled
              title={ASSIGN_DISABLED_TITLE}
              aria-label="Assign conversation"
            >
              Assign
            </button>
            <button
              type="button"
              className="btn btn-accent"
              onClick={focusComposer}
              title="Focus the reply composer"
              aria-label="Focus reply composer"
            >
              Reply in chat
            </button>
          </div>
        </div>
      </div>

      <div className="px-8 py-6 grid grid-cols-12 gap-4 flex-1 min-h-0">
        {/* Transcript */}
        <div className="col-span-12 lg:col-span-8 cf-card overflow-hidden flex flex-col min-h-0">
          <div className="px-5 py-3.5 border-b border-line flex items-center justify-between flex-shrink-0">
            <div>
              <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">
                Transcript
              </div>
              <div className="text-[14.5px] font-medium mt-0.5 text-fg">
                {data.messages.length} message{data.messages.length === 1 ? '' : 's'}
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11.5px] text-fg-subtle">
              {!data.endedAt && <span className="live-dot" aria-hidden />}
              {data.endedAt ? 'ended' : 'active now'}
            </div>
          </div>

          <div
            ref={transcriptRef}
            onScroll={handleTranscriptScroll}
            className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0"
          >
            {visible.length === 0 ? (
              <div className="text-center text-[13px] text-fg-subtle py-8">
                No messages yet.
              </div>
            ) : (
              visible.map((msg) => <TranscriptBubble key={msg.id} msg={msg} />)
            )}
          </div>

          <div className="border-t border-line bg-bg-sunken rounded-b-[10px] flex-shrink-0">
            <div className="px-3 pt-2.5 flex items-center justify-between">
              <div className="text-[11px] mono uppercase tracking-wider text-fg-subtle">
                Reply composer
              </div>
              {sendError && (
                <span className="text-[11px] mono text-warning" role="alert">
                  {sendError}
                </span>
              )}
            </div>
            <div className="p-3 pt-2 flex items-end gap-2">
              <textarea
                ref={textareaRef}
                rows={2}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder={
                  canReply
                    ? 'Type a reply and press ⌘↵ to send…'
                    : 'Viewer role cannot reply'
                }
                readOnly={!canReply}
                aria-disabled={!canReply}
                title={canReply ? undefined : COMPOSER_READONLY_TITLE}
                className={`flex-1 bg-transparent text-[13.5px] outline-none resize-none placeholder:text-fg-subtle text-fg ${
                  canReply ? '' : 'opacity-60 cursor-not-allowed'
                }`}
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={!canReply || reply.trim().length === 0 || sendReply.isPending}
                title={
                  canReply
                    ? 'Send reply (⌘↵)'
                    : COMPOSER_READONLY_TITLE
                }
                className="btn btn-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sendReply.isPending ? 'Sending…' : 'Send ⌘↵'}
              </button>
            </div>
          </div>
        </div>

        {/* Right rail — viewport-bounded by the grid row (which is
            `flex-1 min-h-0`), so the rail scrolls internally if its
            content (LeadScore + Enrichment + Activity) exceeds the
            available height. The earlier sticky approach was replaced
            with internal scrolling because the page itself no longer
            scrolls. */}
        <aside className="col-span-12 lg:col-span-4 space-y-4 overflow-y-auto min-h-0">
          {data.lead ? (
            <LeadScoreCard lead={data.lead} />
          ) : (
            <NoLeadCard />
          )}
          <EnrichmentCard lead={data.lead} visitorId={data.visitorId} />
          <ActivityCard conversation={data} />
        </aside>
      </div>
    </div>
  );
}

const FIELD_LABELS: Record<ContactFormField, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
};

export function TranscriptBubble({ msg }: { msg: Message }) {
  const meta = msg.metadata ?? {};
  // Structured contact-form rows get dedicated treatment: the prompt row
  // renders as a "Contact form sent" card (with state chip) and the
  // receipt row renders as a "Visitor submitted" card with the captured
  // values. Regular bot/visitor bubbles fall through to the default path.
  if (meta.type === 'contact-form') {
    return <ContactFormPromptBubble msg={msg} meta={meta as ContactFormPromptMeta} />;
  }
  if (meta.type === 'contact-form-response') {
    return <ContactFormReceiptBubble msg={msg} meta={meta as ContactFormResponseMeta} />;
  }
  if (meta.source === 'human_reply') {
    return <HumanReplyBubble msg={msg} agentName={meta.agentName ?? 'Support'} />;
  }

  const isAssistant = msg.role === 'assistant';
  const sources = meta.sources ?? [];
  const uncertain = meta.uncertain === true;
  const confidence = typeof meta.confidence === 'number' ? meta.confidence.toFixed(2) : null;
  const avatarInitial = isAssistant ? null : 'V';

  const timeLabel = (() => {
    const t = formatClock(msg.createdAt);
    if (confidence) return `${t} · confidence ${confidence}`;
    return t;
  })();

  return (
    <div className="flex gap-3">
      {isAssistant ? (
        <FlameMark size={28} />
      ) : (
        <div className="w-7 h-7 shrink-0 rounded-full bg-bg-sunken border border-line grid place-items-center text-[11px] font-medium text-fg-muted">
          {avatarInitial}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="text-[11.5px] text-fg-subtle mono mb-1">
          {isAssistant ? 'Assistant' : 'Visitor'} · {timeLabel}
        </div>
        {/* A snapshotted order-tracking card replaces the raw text bubble (the
            card IS the message, same as the visitor's widget); otherwise the
            normal content bubble renders. */}
        {isAssistant && meta.orderTracking ? (
          <DashboardOrderTrackingCard data={meta.orderTracking} />
        ) : (
          <div
            className={`${isAssistant ? 'bubble-bot' : 'bubble-user'} rounded-lg rounded-tl-sm px-3.5 py-2.5 text-[13.5px] max-w-[70%] whitespace-pre-wrap ${
              uncertain ? 'border-dashed' : ''
            }`}
          >
            {msg.content}
          </div>
        )}
        {/*
          TODO-DASHBOARD-CONVERSATION-CARDS — render the snapshotted
          cards the visitor saw. Read-only: no View Details / Add to
          Cart links in admin context. Component handles empty array
          internally.
        */}
        {isAssistant && Array.isArray(meta.products) && meta.products.length > 0 && (
          <DashboardProductCardGrid products={meta.products} />
        )}
        {sources.length > 0 && (
          <div className="text-[11px] mono text-fg-subtle mt-1.5 flex gap-2 flex-wrap">
            {sources.slice(0, 3).map((s, i) => {
              const docId = s.documentId ?? '';
              const label = `cited: ${(docId || 'unknown').slice(0, 10)}`;
              const title =
                docId +
                (typeof s.score === 'number' ? ` · score ${s.score.toFixed(3)}` : '');
              return docId ? (
                <Link
                  key={`${docId}-${i}`}
                  to={`/knowledge/${docId}`}
                  title={title || undefined}
                  className="px-1.5 py-0.5 rounded bg-bg-sunken hover:bg-bg-elev hover:text-fg transition-colors"
                >
                  {label}
                </Link>
              ) : (
                <span
                  key={`unknown-${i}`}
                  className="px-1.5 py-0.5 rounded bg-bg-sunken"
                >
                  {label}
                </span>
              );
            })}
          </div>
        )}
        {uncertain && (
          <div
            className="text-[11px] mono mt-1.5 flex items-center gap-2"
            style={{ color: 'var(--warning)' }}
          >
            ⚠ low confidence · knowledge gap detected
          </div>
        )}
      </div>
    </div>
  );
}

export function ContactFormPromptBubble({
  msg,
  meta,
}: {
  msg: Message;
  meta: ContactFormPromptMeta;
}) {
  // The prompt bubble represents the *request* for contact details, so its
  // label is fixed at "requested" regardless of whether the same row's
  // metadata.state has since been flipped to 'submitted' by the filled
  // response. The receipt bubble's presence in the transcript is the
  // submission signal — a state-dependent chip here made the prompt bubble
  // look like it was "submitted" once the visitor filled the form (TODO-231).
  return (
    <div className="flex gap-3">
      <FlameMark size={28} />
      <div className="flex-1 min-w-0">
        <div className="text-[11.5px] text-fg-subtle mono mb-1">
          Assistant · {formatClock(msg.createdAt)}
        </div>
        <div className="bubble-bot rounded-lg rounded-tl-sm px-3.5 py-2.5 text-[13.5px] max-w-[70%]">
          <div className="mb-2 text-[11px] mono uppercase tracking-wider text-fg-subtle">
            Contact form · requested
          </div>
          <div className="whitespace-pre-wrap">{msg.content}</div>
          <div className="mt-2 text-[11.5px] text-fg-muted mono">
            Requested:{' '}
            {meta.fields
              .map((f) => (meta.required.includes(f) ? `${FIELD_LABELS[f]}*` : FIELD_LABELS[f]))
              .join(' · ')}
          </div>
        </div>
      </div>
    </div>
  );
}

function HumanReplyBubble({ msg, agentName }: { msg: Message; agentName: string }) {
  return (
    <div className="flex gap-3">
      <div className="w-7 h-7 shrink-0 rounded-full bg-accent/10 border border-accent/40 grid place-items-center text-[11px] font-medium text-accent-ink">
        {agentName.charAt(0).toUpperCase()}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[11.5px] text-fg-subtle mono mb-1 flex items-center gap-2">
          <span>{agentName}</span>
          <span className="chip chip-accent">agent</span>
          <span className="text-fg-subtle">· {formatClock(msg.createdAt)}</span>
        </div>
        <div className="bubble-bot rounded-lg rounded-tl-sm px-3.5 py-2.5 text-[13.5px] max-w-[70%] whitespace-pre-wrap border-l-2 border-accent">
          {msg.content}
        </div>
      </div>
    </div>
  );
}

export function ContactFormReceiptBubble({
  msg,
  meta,
}: {
  msg: Message;
  meta: ContactFormResponseMeta;
}) {
  const entries = (Object.keys(FIELD_LABELS) as ContactFormField[])
    .map((f) => [f, meta.values?.[f]] as const)
    .filter(([, v]) => v && String(v).trim().length > 0) as Array<[ContactFormField, string]>;

  return (
    <div className="flex gap-3">
      <div className="w-7 h-7 shrink-0 rounded-full bg-bg-sunken border border-line grid place-items-center text-[11px] font-medium text-fg-muted">
        V
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[11.5px] text-fg-subtle mono mb-1">
          Visitor · {formatClock(msg.createdAt)}
        </div>
        <div className="bubble-user rounded-lg rounded-tl-sm px-3.5 py-2.5 text-[13.5px] max-w-[70%]">
          <div className="mb-2 text-[11px] mono uppercase tracking-wider text-fg-subtle">
            Contact form · submitted
          </div>
          {entries.length === 0 ? (
            <div className="text-fg-subtle">No values captured.</div>
          ) : (
            <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-[12.5px]">
              {entries.map(([f, v]) => (
                <>
                  <dt key={`${f}-label`} className="text-fg-subtle">
                    {FIELD_LABELS[f]}
                  </dt>
                  <dd key={`${f}-value`} className="text-fg mono break-all">
                    {v}
                  </dd>
                </>
              ))}
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}

function LeadScoreCard({ lead }: { lead: LeadSummary }) {
  const breakdown = (lead.scoreBreakdown ?? {}) as Record<string, number | undefined>;
  // Shared helper — same filter + sort logic as LeadReviewPage so the two
  // breakdowns always stay in sync. See lib/lead-score-breakdown.ts.
  const entries = getVisibleScoreSignals(breakdown);

  return (
    <div className="cf-card p-5">
      <div className="lbl mb-3">Lead score</div>
      {entries.length === 0 ? (
        <div className="text-[13px] text-fg-subtle">No signals captured.</div>
      ) : (
        entries.map(([label, value]) => {
          const pct = Math.min(100, Math.max(0, Math.abs(value) * 3));
          return (
            <div key={label} className="mb-2.5">
              <div className="flex justify-between text-[12px] text-fg">
                <span className="truncate">{prettifyBreakdownKey(label)}</span>
                <span className="mono">
                  {value >= 0 ? `+${value}` : value}
                </span>
              </div>
              <ProgressBar value={pct} height={6} className="mt-1" />
            </div>
          );
        })
      )}
      <div className="mt-3 pt-3 border-t border-line flex items-baseline justify-between">
        <span className="text-[12px] text-fg-muted">Total score</span>
        <span className="mono tnum text-[32px] font-medium text-accent-ink leading-none">
          {lead.score}
          <span className="text-[12px] text-fg-subtle ml-1">/ 100</span>
        </span>
      </div>
    </div>
  );
}

function NoLeadCard() {
  return (
    <div className="cf-card p-5">
      <div className="lbl mb-3">Lead score</div>
      <p className="text-[13px] text-fg-subtle">
        No lead captured for this conversation yet.
      </p>
    </div>
  );
}

function EnrichmentCard({
  lead,
  visitorId,
}: {
  lead: LeadSummary | null;
  visitorId: string;
}) {
  return (
    <div className="cf-card p-5">
      <div className="lbl mb-3">Enrichment</div>
      <dl className="text-[13px] grid grid-cols-[auto,1fr] gap-x-4 gap-y-2">
        <Dt label="Visitor" />
        <Dd>
          <span className="mono text-[12px]">{visitorId.slice(0, 12)}</span>
        </Dd>
        <Dt label="Company" />
        <Dd>{lead?.organization ?? <span className="text-fg-subtle">—</span>}</Dd>
        <Dt label="Email" />
        <Dd>
          {lead?.email ? (
            <span className="mono text-[12px]">{lead.email}</span>
          ) : (
            <span className="text-fg-subtle">—</span>
          )}
        </Dd>
        <Dt label="Phone" />
        <Dd>
          {lead?.phone ? (
            <span className="mono text-[12px]">{lead.phone}</span>
          ) : (
            <span className="text-fg-subtle">—</span>
          )}
        </Dd>
        <Dt label="Interests" />
        <Dd>
          {lead && lead.productInterests.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {lead.productInterests.map((p) => (
                <span key={p} className="chip chip-accent" title={p}>
                  {p}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-fg-subtle">—</span>
          )}
        </Dd>
        <Dt label="Signals" />
        <Dd>
          {lead && lead.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {lead.tags.map((tag) => (
                <TagPill key={tag} tag={tag} size="xs" />
              ))}
            </div>
          ) : (
            <span className="text-fg-subtle">—</span>
          )}
        </Dd>
        <Dt label="Type" />
        <Dd>
          {lead ? <span className="chip">{lead.type}</span> : <span className="text-fg-subtle">—</span>}
        </Dd>
      </dl>
    </div>
  );
}

function Dt({ label }: { label: string }) {
  return <dt className="text-fg-subtle">{label}</dt>;
}

function Dd({ children }: { children: ReactNode }) {
  return <dd className="text-fg min-w-0">{children}</dd>;
}

function ActivityCard({ conversation }: { conversation: ConversationDetail }) {
  const events: Array<{ label: string; time: string; active?: boolean }> = [];

  if (conversation.handoff) {
    events.push({
      label: 'Handoff requested',
      time: relativeTime(conversation.startedAt),
      active: true,
    });
  }
  if (conversation.lead) {
    events.push({
      label: 'Lead captured',
      time: relativeTime(conversation.lead.createdAt),
    });
  }
  if (conversation.uncertainCount > 0) {
    events.push({
      label: `${conversation.uncertainCount} low-confidence repl${conversation.uncertainCount === 1 ? 'y' : 'ies'}`,
      time: relativeTime(conversation.startedAt),
    });
  }
  events.push({
    label: 'Conversation started',
    time: relativeTime(conversation.startedAt),
  });
  if (conversation.endedAt) {
    events.push({
      label: 'Conversation ended',
      time: relativeTime(conversation.endedAt),
    });
  }

  return (
    <div className="cf-card p-5">
      <div className="lbl mb-3">Activity</div>
      <ol className="relative border-l border-line ml-1 space-y-3 text-[12.5px] text-fg">
        {events.map((e, idx) => (
          <li key={`${idx}-${e.label}`} className="pl-3.5 relative">
            <span
              className={`absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-full ${
                e.active ? 'bg-accent' : 'bg-bg-sunken border border-line'
              }`}
              aria-hidden
            />
            <div>
              {e.label} · <span className="text-fg-subtle mono">{e.time}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
