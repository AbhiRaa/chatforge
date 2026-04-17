import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  MessageSquare,
  ChevronRight,
  HelpCircle,
  Filter,
  X,
  Target,
  HandMetal,
  CheckCircle2,
  Clock as ClockIcon,
  List,
} from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import {
  PageHeader,
  SearchInput,
  LoadingSkeleton,
  EmptyState,
  Pagination,
  Card,
  Badge,
  Select,
  Button,
  Modal,
  StatTile,
  StatTileGrid,
} from '../components/ui/index.js';
import { formatDate, formatDuration, formatNumber } from '../lib/format.js';

interface ConversationListItem {
  id: string;
  visitorId: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  messageCount: number;
  lastMessage: string | null;
  needsHuman: boolean;
  hasLead: boolean;
  leadId: string | null;
}

interface ConversationListCounts {
  total: number;
  active: number;
  ended: number;
  handoff: number;
  withLead: number;
}

interface ConversationsResponse {
  conversations: ConversationListItem[];
  total: number;
  counts: ConversationListCounts;
}

type StatusFilter = 'all' | 'active' | 'ended';
type FlagFilter = 'any' | 'handoff' | 'hasLead';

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

export function ConversationsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [flag, setFlag] = useState<FlagFilter>('any');
  const [showHelp, setShowHelp] = useState(false);

  const params: Record<string, string | number> = {
    page,
    limit: 20,
  };
  if (search.trim()) params['search'] = search.trim();
  if (status !== 'all') params['status'] = status;
  if (flag === 'handoff') params['handoff'] = 'true';
  if (flag === 'hasLead') params['hasLead'] = 'true';

  const { data, isLoading, isError, error, refetch } = useQuery<ConversationsResponse>({
    queryKey: ['conversations', page, search, status, flag],
    queryFn: () =>
      api.get('/admin/conversations', { params }).then((r) => r.data),
  });

  const totalPages = Math.ceil((data?.total ?? 0) / 20);
  const counts = data?.counts ?? { total: 0, active: 0, ended: 0, handoff: 0, withLead: 0 };
  const hasFilters = search.trim() !== '' || status !== 'all' || flag !== 'any';

  const helpIcon = (
    <button
      type="button"
      onClick={() => setShowHelp(true)}
      className="text-gray-400 hover:text-gray-600 transition-colors"
      aria-label="About filters and badges"
    >
      <HelpCircle size={18} />
    </button>
  );

  const filterSubtitle = hasFilters
    ? `${formatNumber(data?.total ?? 0)} matching`
    : `${formatNumber(counts.total)} total`;

  function clearFilters() {
    setSearch('');
    setStatus('all');
    setFlag('any');
    setPage(1);
  }

  return (
    <div>
      <PageHeader
        title="Conversations"
        subtitle={`${formatNumber(counts.total)} total`}
        titleAddon={helpIcon}
      />

      <StatTileGrid count={5}>
        <StatTile
          icon={<List size={18} className="text-gray-600" />}
          iconBg="bg-gray-100"
          label="Total"
          value={formatNumber(counts.total)}
        />
        <StatTile
          icon={<CheckCircle2 size={18} className="text-green-600" />}
          iconBg="bg-green-100"
          label="Active"
          value={formatNumber(counts.active)}
        />
        <StatTile
          icon={<ClockIcon size={18} className="text-gray-500" />}
          iconBg="bg-gray-100"
          label="Ended"
          value={formatNumber(counts.ended)}
        />
        <StatTile
          icon={<HandMetal size={18} className="text-amber-600" />}
          iconBg="bg-amber-100"
          label="Handoffs"
          value={formatNumber(counts.handoff)}
        />
        <StatTile
          icon={<Target size={18} className="text-indigo-600" />}
          iconBg="bg-indigo-100"
          label="With Lead"
          value={formatNumber(counts.withLead)}
        />
      </StatTileGrid>

      <Card className="mb-4">
        <div className="flex items-center gap-2 flex-wrap">
          <Filter size={16} className="text-gray-400" />
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search visitor ID or message content…"
            className="flex-1 min-w-[20rem]"
          />
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as StatusFilter);
              setPage(1);
            }}
            className="w-36"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="ended">Ended</option>
          </Select>
          <Select
            value={flag}
            onChange={(e) => {
              setFlag(e.target.value as FlagFilter);
              setPage(1);
            }}
            className="w-40"
          >
            <option value="any">Any flag</option>
            <option value="handoff">Needs handoff</option>
            <option value="hasLead">Has lead</option>
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X size={14} /> Clear
            </Button>
          )}
        </div>
      </Card>

      {isError && (
        <div className="mb-4">
          <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
        </div>
      )}

      <Card>
        <CardHeader
          icon={<MessageSquare size={20} className="text-blue-600" />}
          iconBg="bg-blue-100"
          title="Conversations"
          subtitle={filterSubtitle}
        />
        <div className="mt-4">
          {isLoading ? (
            <LoadingSkeleton variant="table" />
          ) : !data || data.conversations.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title={hasFilters ? 'No conversations match' : 'No conversations'}
              description={
                hasFilters
                  ? 'Try a different search term or clear filters.'
                  : 'Conversations will appear here when visitors start chatting.'
              }
            />
          ) : (
            <div className="rounded-lg border border-gray-200 divide-y divide-gray-100 -mx-1">
              {data.conversations.map((conv) => (
                <button
                  key={conv.id}
                  onClick={() => navigate(`/conversations/${conv.id}`)}
                  className="w-full flex items-start gap-4 px-4 py-3 hover:bg-gray-50 transition-colors text-left group"
                >
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      conv.endedAt ? 'bg-gray-100 text-gray-500' : 'bg-blue-100 text-blue-600'
                    }`}
                  >
                    <MessageSquare size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-sm font-medium text-gray-900 truncate">
                        Visitor {conv.visitorId.slice(0, 8)}
                      </span>
                      <Badge variant={conv.endedAt ? 'neutral' : 'success'}>
                        {conv.endedAt ? 'ended' : 'active'}
                      </Badge>
                      {conv.needsHuman && <Badge variant="warning">handoff</Badge>}
                      {conv.hasLead && <Badge variant="info">lead</Badge>}
                      <span className="ml-auto text-xs text-gray-500 shrink-0">
                        {formatDate(conv.startedAt)}
                      </span>
                    </div>
                    <p className="text-sm text-gray-500 truncate">
                      {conv.lastMessage ?? 'No messages'}
                    </p>
                    <div className="flex items-center gap-3 mt-1 text-xs text-gray-400">
                      <span>{conv.messageCount} messages</span>
                      {conv.durationMs != null && <span>· {formatDuration(conv.durationMs)}</span>}
                    </div>
                  </div>
                  <ChevronRight
                    size={16}
                    className="text-gray-300 group-hover:text-gray-500 transition-colors shrink-0 mt-1"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </Card>

      {totalPages > 1 && (
        <div className="mt-4">
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}

      <Modal
        open={showHelp}
        onClose={() => setShowHelp(false)}
        title="Conversations filters & badges"
        size="lg"
      >
        <dl className="space-y-4 text-sm">
          <div>
            <dt className="font-medium text-gray-900">Search</dt>
            <dd className="text-gray-600">
              Matches visitor IDs and any substring of message content (case-insensitive).
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Active vs Ended</dt>
            <dd className="text-gray-600">
              Active = no <code>endedAt</code> timestamp. Ended = the chat was closed (either by a
              user action or an idle timeout in the chat service).
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Handoff</dt>
            <dd className="text-gray-600">
              The conversation metadata <code>needsHuman</code> was set to <code>true</code> —
              either because the user asked for a human or the bot flagged itself as uncertain
              twice in a row.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-gray-900">Lead</dt>
            <dd className="text-gray-600">
              A lead was captured during this conversation. Click through to the detail view to see
              score and details.
            </dd>
          </div>
        </dl>
      </Modal>
    </div>
  );
}
