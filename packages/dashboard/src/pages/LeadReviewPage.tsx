import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  LoadingSkeleton,
  ProgressBar,
  SectionHeader,
} from '../components/ui/index.js';
import { RejectLeadModal } from '../components/modals/RejectLeadModal.js';
import { useAuth } from '../hooks/use-auth.js';
import { canWrite } from '../lib/role-helpers.js';
import {
  getVisibleScoreSignals,
  prettifyBreakdownKey,
} from '../lib/lead-score-breakdown.js';

interface ReviewLead {
  id: string;
  tenantId: string;
  conversationId?: string | null;
  name?: string | null;
  organization?: string | null;
  email?: string | null;
  phone?: string | null;
  interestedProduct?: string | null;
  type: string;
  priority: string;
  tags: string[];
  productInterests: string[];
  score?: number;
  scoreBreakdown?: Record<string, number | undefined> | null;
  reviewed?: boolean;
  createdAt: string;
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

function inferCategory(lead: ReviewLead): { label: string; confidence: number } {
  if (lead.type === 'b2b' || (lead.organization && lead.organization.length > 2)) {
    return { label: 'Likely B2B', confidence: 0.78 };
  }
  if (lead.type === 'customer') return { label: 'Customer', confidence: 0.9 };
  if ((lead.score ?? 0) >= 50) return { label: 'Likely Warm', confidence: 0.72 };
  return { label: 'Warm', confidence: 0.55 };
}

export function LeadReviewPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canReview = canWrite(user?.role);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);

  const { data, isLoading, isError, error, refetch } = useQuery<{
    leads: ReviewLead[];
    total: number;
  }>({
    queryKey: ['leads', 'review'],
    queryFn: () =>
      api.get('/admin/leads/review', { params: { limit: 200, offset: 0 } }).then((r) => r.data),
  });

  const reviewMutation = useMutation({
    mutationFn: async (params: {
      leadId: string;
      action: 'approve' | 'edit' | 'reject';
      corrections?: Record<string, string | null>;
    }) => {
      const body: Record<string, unknown> = { action: params.action };
      if (params.corrections) body['corrections'] = params.corrections;
      return api.patch(`/admin/leads/${params.leadId}/review`, body).then((r) => r.data);
    },
    onMutate: ({ leadId }) => setMutatingId(leadId),
    onSettled: () => {
      setMutatingId(null);
      queryClient.invalidateQueries({ queryKey: ['leads'] });
    },
  });

  const leads = useMemo(() => data?.leads ?? [], [data]);
  const selected = useMemo(() => {
    if (selectedId) return leads.find((l) => l.id === selectedId) ?? leads[0] ?? null;
    return leads[0] ?? null;
  }, [leads, selectedId]);

  const selectedIndex = selected
    ? leads.findIndex((l) => l.id === selected.id)
    : -1;

  if (isLoading) {
    return (
      <div className="cf-page">
        <SectionHeader
          kicker="Triage"
          title="Lead Review"
          subtitle="Loading…"
        />
        <div className="px-8 py-6">
          <LoadingSkeleton variant="page" />
        </div>
      </div>
    );
  }
  if (isError) {
    return (
      <div className="cf-page">
        <SectionHeader kicker="Triage" title="Lead Review" />
        <div className="px-8 py-6">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      </div>
    );
  }

  const subtitle =
    leads.length === 0
      ? 'No leads awaiting review'
      : `${leads.length} lead${leads.length === 1 ? '' : 's'} need a human decision before handoff`;

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Triage"
        title="Lead Review"
        subtitle={subtitle}
        actions={
          <button type="button" className="btn btn-ghost" onClick={() => refetch()}>
            ↻ Refresh
          </button>
        }
      />

      <div className="px-8 py-6 grid grid-cols-12 gap-6">
        {/* Left rail: queue */}
        <aside className="col-span-12 lg:col-span-3">
          <div className="cf-card overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <div className="lbl">Queue</div>
              <span className="chip">{leads.length}</span>
            </div>
            {leads.length === 0 ? (
              <div className="px-4 py-8 text-center text-[13px] text-fg-subtle">
                Nothing queued.
              </div>
            ) : (
              <ul className="divide-y divide-line max-h-[calc(100vh-280px)] overflow-y-auto">
                {leads.map((l) => {
                  const isSel = selected?.id === l.id;
                  const name = l.name ?? l.email ?? 'Anonymous visitor';
                  return (
                    <li
                      key={l.id}
                      onClick={() => setSelectedId(l.id)}
                      className={`px-4 py-3 cursor-pointer hover:bg-bg-sunken ${
                        isSel ? 'bg-bg-sunken rail-accent' : ''
                      }`}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedId(l.id);
                        }
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-medium text-fg truncate">{name}</span>
                        <span className="mono tnum text-[12px] text-accent-ink">
                          {l.score ?? 0}
                        </span>
                      </div>
                      <div className="text-[11.5px] mono text-fg-muted truncate mt-0.5">
                        {l.email ?? l.phone ?? '—'}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Main: review panel */}
        <div className="col-span-12 lg:col-span-9 space-y-4">
          {selected ? (
            <ReviewMain
              lead={selected}
              index={selectedIndex}
              total={leads.length}
              mutating={mutatingId === selected.id}
              canReview={canReview}
              onApprove={() => reviewMutation.mutate({ leadId: selected.id, action: 'approve' })}
              onRejectOpen={() => setRejectOpen(true)}
              onSkip={() => {
                const next = leads[selectedIndex + 1];
                if (next) setSelectedId(next.id);
              }}
              onOpenConversation={() => {
                if (selected.conversationId) navigate(`/conversations/${selected.conversationId}`);
              }}
            />
          ) : (
            <div className="cf-card p-10 text-center text-[13px] text-fg-subtle">
              Nothing to review right now. Low-confidence captures will appear here.
            </div>
          )}
        </div>
      </div>

      {selected && (
        <RejectLeadModal
          open={rejectOpen}
          onClose={() => setRejectOpen(false)}
          onConfirm={() => {
            setRejectOpen(false);
            reviewMutation.mutate({ leadId: selected.id, action: 'reject' });
          }}
          leadName={selected.name ?? selected.email ?? 'Anonymous visitor'}
          leadEmail={selected.email}
          loading={mutatingId === selected.id}
        />
      )}
    </div>
  );
}

interface ReviewMainProps {
  lead: ReviewLead;
  index: number;
  total: number;
  mutating: boolean;
  canReview: boolean;
  onApprove: () => void;
  onRejectOpen: () => void;
  onSkip: () => void;
  onOpenConversation: () => void;
}

function ReviewMain({
  lead,
  index,
  total,
  mutating,
  canReview,
  onApprove,
  onRejectOpen,
  onSkip,
  onOpenConversation,
}: ReviewMainProps) {
  const name = lead.name ?? lead.email ?? 'Anonymous visitor';
  const org = lead.organization ?? null;
  const score = lead.score ?? 0;
  const category = inferCategory(lead);
  // Shared helper — filters out scorer bookkeeping keys (subtotal / final /
  // multipliers), sorts by |value| desc. Matches ConversationDetailPage's
  // LeadScoreCard exactly. TODO-250.
  const signals = getVisibleScoreSignals(
    (lead.scoreBreakdown ?? {}) as Record<string, number | undefined>,
  );
  const signalCount = signals.length;

  const contextParts: string[] = [];
  if (lead.email) contextParts.push(lead.email);
  if (lead.interestedProduct) contextParts.push(`asked about ${lead.interestedProduct}`);
  contextParts.push(`captured ${relativeTime(lead.createdAt)}`);

  return (
    <>
      {/* Header card */}
      <div className="cf-card p-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="min-w-0">
            <div className="lbl mb-1">
              Reviewing · {index + 1} of {total}
            </div>
            <h2 className="text-[22px] font-semibold tracking-tight text-fg">
              {name}
              {org && <span className="text-fg-muted font-normal text-[16px]"> · {org}</span>}
            </h2>
            <p className="text-[13.5px] text-fg-muted mt-1">
              {contextParts.map((part, i) => (
                <span key={i}>
                  {i > 0 && ' · '}
                  {i === 0 && lead.email ? <span className="mono">{part}</span> : part}
                </span>
              ))}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onSkip}
              disabled={index + 1 >= total}
              className="btn btn-ghost"
            >
              ↶ Skip
            </button>
            <button
              type="button"
              onClick={onRejectOpen}
              disabled={!canReview || mutating}
              className="btn btn-ghost"
              style={{ borderColor: 'var(--danger)', color: 'var(--danger)' }}
              title={!canReview ? 'Viewers have read-only access' : undefined}
            >
              ✕ Reject
            </button>
            <button
              type="button"
              onClick={onApprove}
              disabled={!canReview || mutating}
              className="btn btn-accent"
              title={!canReview ? 'Viewers have read-only access' : undefined}
            >
              ✓ Approve
            </button>
          </div>
        </div>

        {/* Stats row */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="cf-card p-4">
            <div className="lbl">Score</div>
            <div className="mono tnum text-[28px] font-medium mt-1 text-accent-ink">
              {score}
            </div>
            <div className="text-[11.5px] text-fg-subtle">
              {score >= 50 ? 'actionable' : score >= 40 ? 'mid · review recommended' : 'low · verify before release'}
            </div>
          </div>
          <div className="cf-card p-4">
            <div className="lbl">Category guess</div>
            <div className="text-[15px] font-medium mt-1 text-fg">{category.label}</div>
            <div className="text-[11.5px] text-fg-subtle">
              confidence {category.confidence.toFixed(2)}
            </div>
          </div>
          <div className="cf-card p-4">
            <div className="lbl">Signals</div>
            <div className="text-[15px] font-medium mt-1 text-fg">
              {signalCount} captured
            </div>
            <div className="text-[11.5px] text-fg-subtle truncate">
              {signals.slice(0, 3).map(([k]) => prettifyBreakdownKey(k)).join(', ') || '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Score breakdown — same filter + sort + prettify as ConversationDetail's
          LeadScoreCard. Renders every contributing signal (no slice cap), so the
          visible bars sum to the Total score when no multipliers are active. */}
      <div className="cf-card p-6">
        <div className="lbl mb-3">Score breakdown</div>
        {signals.length === 0 ? (
          <div className="text-[13px] text-fg-subtle">No signals captured.</div>
        ) : (
          signals.map(([label, value]) => {
            const pct = Math.min(100, Math.abs(value) * 3);
            const display = value >= 0 ? `+${value}` : `${value}`;
            return (
              <div key={label} className="mb-3">
                <div className="flex justify-between text-[12.5px] text-fg">
                  <span>{prettifyBreakdownKey(label)}</span>
                  <span className="mono">{display}</span>
                </div>
                <ProgressBar value={pct} height={6} className="mt-1" />
              </div>
            );
          })
        )}
      </div>

      {/* Transcript excerpt */}
      <div className="cf-card p-6">
        <div className="lbl mb-3">Relevant exchange</div>
        {lead.conversationId ? (
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-fg">Full conversation available</div>
              <p className="text-[13px] text-fg-muted mt-1 max-w-[60ch]">
                Open the full conversation to see the exchange that led to this lead capture.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenConversation}
              className="btn btn-ghost inline-flex items-center gap-1.5"
            >
              Open conversation <ExternalLink size={12} />
            </button>
          </div>
        ) : (
          <div>
            <div className="text-[15px] font-medium text-fg">No conversation linked</div>
            <p className="text-[13px] text-fg-muted mt-1 max-w-[60ch]">
              This lead was captured manually or the conversation is no longer available.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
