import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { CheckCircle, Edit2, ExternalLink, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  Button,
  ConfirmModal,
  EmptyState,
  Input,
  LoadingSkeleton,
  PageHeader,
} from '../components/ui/index.js';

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

const TYPE_BADGE: Record<string, string> = {
  warm: 'bg-gray-100 text-gray-700',
  contact: 'bg-blue-100 text-blue-700',
  customer: 'bg-green-100 text-green-700',
  b2b: 'bg-amber-100 text-amber-700',
  rejected: 'bg-red-100 text-red-700',
};

const PRIORITY_BADGE: Record<string, string> = {
  low: 'bg-gray-100 text-gray-600',
  normal: 'bg-gray-100 text-gray-700',
  high: 'bg-yellow-100 text-yellow-700',
  urgent: 'bg-red-100 text-red-700',
};

function scoreColor(score: number): string {
  if (score >= 60) return 'bg-green-100 text-green-700';
  if (score >= 40) return 'bg-yellow-100 text-yellow-700';
  return 'bg-gray-100 text-gray-600';
}

function renderBreakdown(breakdown: ReviewLead['scoreBreakdown']): string {
  if (!breakdown) return '';
  return Object.entries(breakdown)
    .filter(([, v]) => typeof v === 'number')
    .map(([k, v]) => `${k}: ${v}`)
    .join(' | ');
}

interface EditState {
  name: string;
  email: string;
  phone: string;
  organization: string;
}

function LeadReviewCard({
  lead,
  onMutate,
  mutatingId,
}: {
  lead: ReviewLead;
  onMutate: (
    leadId: string,
    action: 'approve' | 'edit' | 'reject',
    corrections?: Record<string, string | null>,
  ) => void;
  mutatingId: string | null;
}) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [form, setForm] = useState<EditState>({
    name: lead.name ?? '',
    email: lead.email ?? '',
    phone: lead.phone ?? '',
    organization: lead.organization ?? '',
  });

  const isMutating = mutatingId === lead.id;

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            title={renderBreakdown(lead.scoreBreakdown)}
            className={`inline-block px-2.5 py-1 rounded-full text-sm font-semibold tabular-nums ${scoreColor(lead.score ?? 0)}`}
          >
            Score {lead.score ?? 0}
          </span>
          <span
            className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${TYPE_BADGE[lead.type] ?? 'bg-gray-100 text-gray-700'}`}
          >
            {lead.type}
          </span>
          <span
            className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${PRIORITY_BADGE[lead.priority] ?? 'bg-gray-100 text-gray-700'}`}
          >
            {lead.priority}
          </span>
        </div>
        {lead.conversationId ? (
          <button
            onClick={() => navigate(`/conversations/${lead.conversationId}`)}
            className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:text-indigo-800"
          >
            <ExternalLink size={14} />
            View conversation
          </button>
        ) : null}
      </div>

      {editing ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <Input
            label="Email"
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          <Input
            label="Phone"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
          <Input
            label="Organization"
            value={form.organization}
            onChange={(e) => setForm({ ...form, organization: e.target.value })}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-2 gap-x-6 text-sm">
          <div>
            <span className="text-gray-500">Name:</span>{' '}
            <span className="text-gray-900">{lead.name ?? '—'}</span>
          </div>
          <div>
            <span className="text-gray-500">Email:</span>{' '}
            <span className="text-gray-900">{lead.email ?? '—'}</span>
          </div>
          <div>
            <span className="text-gray-500">Phone:</span>{' '}
            <span className="text-gray-900">{lead.phone ?? '—'}</span>
          </div>
          <div>
            <span className="text-gray-500">Organization:</span>{' '}
            <span className="text-gray-900">{lead.organization ?? '—'}</span>
          </div>
        </div>
      )}

      {(lead.productInterests.length > 0 || lead.tags.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {lead.productInterests.map((p) => (
            <span
              key={`p-${p}`}
              className="inline-block px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs"
            >
              {p}
            </span>
          ))}
          {lead.tags.map((t) => (
            <span
              key={`t-${t}`}
              className="inline-block px-2 py-0.5 rounded bg-gray-50 border border-gray-200 text-gray-600 text-[11px]"
            >
              {t}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
        {editing ? (
          <>
            <Button
              variant="primary"
              size="sm"
              loading={isMutating}
              onClick={() => {
                onMutate(lead.id, 'edit', {
                  name: form.name || null,
                  email: form.email || null,
                  phone: form.phone || null,
                  organization: form.organization || null,
                });
                setEditing(false);
              }}
            >
              Save &amp; Approve
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              size="sm"
              icon={<CheckCircle size={14} />}
              loading={isMutating}
              onClick={() => onMutate(lead.id, 'approve')}
            >
              Approve
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<Edit2 size={14} />}
              onClick={() => setEditing(true)}
            >
              Edit
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon={<XCircle size={14} />}
              onClick={() => setRejectOpen(true)}
            >
              Reject
            </Button>
          </>
        )}
      </div>

      <ConfirmModal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        onConfirm={() => {
          setRejectOpen(false);
          onMutate(lead.id, 'reject');
        }}
        title="Reject lead?"
        description="This lead will be marked as rejected and removed from the review queue. This is a soft-delete convention."
        variant="danger"
        confirmLabel="Reject lead"
        loading={isMutating}
      />
    </div>
  );
}

export function LeadReviewPage() {
  const queryClient = useQueryClient();
  const [mutatingId, setMutatingId] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery<{
    leads: ReviewLead[];
    total: number;
  }>({
    queryKey: ['leads', 'review'],
    queryFn: () =>
      api.get('/admin/leads/review', { params: { limit: 50, offset: 0 } }).then((r) => r.data),
  });

  const reviewMutation = useMutation({
    mutationFn: async (params: {
      leadId: string;
      action: 'approve' | 'edit' | 'reject';
      corrections?: Record<string, string | null>;
    }) => {
      const body: Record<string, unknown> = { action: params.action };
      if (params.corrections) body['corrections'] = params.corrections;
      const res = await api.patch(`/admin/leads/${params.leadId}/review`, body);
      return res.data;
    },
    onMutate: ({ leadId }) => setMutatingId(leadId),
    onSettled: () => {
      setMutatingId(null);
      queryClient.invalidateQueries({ queryKey: ['leads'] });
    },
  });

  if (isLoading) {
    return (
      <div>
        <PageHeader title="Lead Review" subtitle="Triage low-confidence captures before they go out" />
        <LoadingSkeleton variant="card" />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        <PageHeader title="Lead Review" />
        <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
      </div>
    );
  }

  const leads = data?.leads ?? [];

  return (
    <div>
      <PageHeader
        title="Lead Review"
        subtitle={`${leads.length} lead${leads.length === 1 ? '' : 's'} awaiting human review`}
      />
      {leads.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 py-4">
          <EmptyState
            icon={ShieldAlert}
            title="No leads to review"
            description="Low-confidence or ambiguous captures appear here. Everything is clean for now."
          />
        </div>
      ) : (
        <div className="space-y-4">
          {leads.map((lead) => (
            <LeadReviewCard
              key={lead.id}
              lead={lead}
              mutatingId={mutatingId}
              onMutate={(leadId, action, corrections) =>
                reviewMutation.mutate({ leadId, action, ...(corrections ? { corrections } : {}) })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
