import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Search, SlidersHorizontal } from 'lucide-react';
import { api } from '../api/client.js';
import { ErrorBanner } from '../components/ErrorBanner.js';
import { LoadingSkeleton, SectionHeader } from '../components/ui/index.js';
import { ExportConversationsModal } from '../components/modals/ExportConversationsModal.js';
import { formatDuration, formatNumber } from '../lib/format.js';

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
  email?: string | null;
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

type TabId = 'all' | 'active' | 'handoff' | 'withLead' | 'ended';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'handoff', label: 'Handoff' },
  { id: 'withLead', label: 'With lead' },
  { id: 'ended', label: 'Ended' },
];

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

export function ConversationsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<TabId>('all');
  // Seed the search input from ?search= so that deep-links from other
  // pages (e.g. DashboardPage Top Questions rows) pre-fill the filter.
  const [search, setSearch] = useState(() => searchParams.get('search') ?? '');
  const [page, setPage] = useState(1);
  const [exportOpen, setExportOpen] = useState(false);
  // Bulk-selection state. Persists across pages by id; select-all only
  // affects current-page rows — matches typical admin-UI UX.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const searchRef = useRef<HTMLInputElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const params: Record<string, string | number> = { page, limit: 20 };
  if (search.trim()) params['search'] = search.trim();
  if (tab === 'active') params['status'] = 'active';
  if (tab === 'ended') params['status'] = 'ended';
  if (tab === 'handoff') params['handoff'] = 'true';
  if (tab === 'withLead') params['hasLead'] = 'true';

  const { data, isLoading, isError, error, refetch } = useQuery<ConversationsResponse>({
    queryKey: ['conversations', page, search, tab],
    queryFn: () => api.get('/admin/conversations', { params }).then((r) => r.data),
  });

  const counts = data?.counts ?? { total: 0, active: 0, ended: 0, handoff: 0, withLead: 0 };
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 20));
  const pageStart = data && data.conversations.length > 0 ? (page - 1) * 20 + 1 : 0;
  const pageEnd = (page - 1) * 20 + (data?.conversations.length ?? 0);

  const subtitle = `${formatNumber(counts.total)} total · ${formatNumber(counts.active)} active · ${formatNumber(counts.handoff)} need a human`;

  // Tri-state select-all for the current page: unchecked / indeterminate / checked.
  const currentPageIds = data?.conversations.map((c) => c.id) ?? [];
  const pageSelectedCount = currentPageIds.filter((id) => selectedIds.has(id)).length;
  const allPageSelected = currentPageIds.length > 0 && pageSelectedCount === currentPageIds.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;

  // `indeterminate` is only settable via DOM, not via a React prop.
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllCurrentPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const id of currentPageIds) next.delete(id);
      } else {
        for (const id of currentPageIds) next.add(id);
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  return (
    <div className="cf-page">
      <SectionHeader
        kicker="Inbox"
        title="Conversations"
        subtitle={subtitle}
        actions={
          <>
            <div className="seg flex h-8 p-0.5 text-[12px]">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTab(t.id);
                    setPage(1);
                  }}
                  className={`${tab === t.id ? 'is-active' : ''} px-3 rounded-[5px]`.trim()}
                >
                  {t.label}
                  {t.id === 'active' && counts.active > 0 && (
                    <span className="mono text-fg-subtle ml-1">{counts.active}</span>
                  )}
                  {t.id === 'handoff' && counts.handoff > 0 && (
                    <span className="text-accent ml-1">{counts.handoff}</span>
                  )}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-ghost">
              <SlidersHorizontal size={14} /> Filter
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setExportOpen(true)}
            >
              <Download size={14} /> Export CSV
            </button>
          </>
        }
      />

      <div className="px-8 py-6">
        {/* Search */}
        <div className="mb-5 flex items-center gap-2 h-9 px-3 rounded-md border border-line bg-bg-elev">
          <Search size={14} className="text-fg-subtle" />
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by visitor, email, or message content…"
            className="flex-1 bg-transparent text-[13px] outline-none placeholder:text-fg-subtle text-fg"
          />
          <span className="kbd">/</span>
        </div>

        {isError && (
          <div className="mb-4">
            <ErrorBanner message={(error as Error)?.message} onRetry={() => refetch()} />
          </div>
        )}

        {selectedIds.size > 0 && (
          <div className="mb-4 flex items-center gap-3 px-4 h-10 rounded-md border border-line bg-bg-elev">
            <span className="text-[13px] text-fg">
              <span className="mono tnum">{selectedIds.size}</span> selected
            </span>
            <div className="flex-1" />
            <button
              type="button"
              className="btn btn-ghost text-[12px]"
              onClick={clearSelection}
            >
              Clear
            </button>
            <button
              type="button"
              className="btn btn-primary text-[12px]"
              onClick={() => setExportOpen(true)}
            >
              <Download size={14} /> Export selected
            </button>
          </div>
        )}

        <div className="cf-card overflow-hidden">
          <table className="w-full text-[13px]">
            <thead className="bg-bg-sunken">
              <tr className="text-[10.5px] mono uppercase tracking-wider text-fg-subtle">
                <th className="text-left font-normal px-5 py-2.5 w-8">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label="Select all conversations on this page"
                    checked={allPageSelected}
                    onChange={toggleAllCurrentPage}
                    disabled={currentPageIds.length === 0}
                  />
                </th>
                <th className="text-left font-normal py-2.5">Visitor</th>
                <th className="text-left font-normal py-2.5">Last message</th>
                <th className="text-left font-normal py-2.5">Flags</th>
                <th className="text-right font-normal py-2.5">Duration</th>
                <th className="text-right font-normal py-2.5">Msgs</th>
                <th className="text-right font-normal px-5 py-2.5">Started</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="p-6">
                    <LoadingSkeleton variant="table" />
                  </td>
                </tr>
              ) : !data || data.conversations.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-[13px] text-fg-subtle">
                    No conversations match this view.
                  </td>
                </tr>
              ) : (
                data.conversations.map((c) => {
                  const shortId = c.visitorId.slice(0, 8);
                  const initials = shortId.slice(0, 2).toUpperCase();
                  return (
                    <tr
                      key={c.id}
                      onClick={() => navigate(`/conversations/${c.id}`)}
                      className="hover:bg-bg-sunken cursor-pointer"
                    >
                      <td className="px-5 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select conversation ${shortId}`}
                          checked={selectedIds.has(c.id)}
                          onChange={() => toggleOne(c.id)}
                        />
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-bg-sunken border border-line grid place-items-center text-[10px] mono text-fg-muted">
                            {initials}
                          </span>
                          <div className="leading-tight">
                            <div className="mono text-[12.5px] text-fg">{shortId}</div>
                            {c.email && (
                              <div className="text-[11px] text-fg-subtle truncate max-w-[160px]">
                                {c.email}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-fg-muted truncate max-w-[360px]">
                        {c.lastMessage ?? <span className="text-fg-subtle">No messages</span>}
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1">
                          {c.hasLead && <span className="chip chip-accent">lead</span>}
                          {c.needsHuman && <span className="chip chip-danger">handoff</span>}
                          {c.endedAt && <span className="chip">ended</span>}
                          {!c.hasLead && !c.needsHuman && !c.endedAt && (
                            <span className="chip chip-success">active</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 text-right mono tnum text-[12.5px] text-fg">
                        {c.durationMs != null ? formatDuration(c.durationMs) : '—'}
                      </td>
                      <td className="py-3 text-right mono tnum text-[12.5px] text-fg-muted">
                        {c.messageCount}
                      </td>
                      <td className="px-5 py-3 text-right mono tnum text-[12.5px] text-fg-subtle">
                        {relativeTime(c.startedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {data && data.conversations.length > 0 && (
            <div className="px-5 py-3 border-t border-line flex items-center justify-between text-[11.5px] text-fg-subtle">
              <span>
                Showing{' '}
                <span className="mono tnum text-fg">
                  {pageStart}–{pageEnd}
                </span>{' '}
                of <span className="mono tnum text-fg">{formatNumber(data.total)}</span>
              </span>
              <Pager page={page} totalPages={totalPages} onChange={setPage} />
            </div>
          )}
        </div>
      </div>

      <ExportConversationsModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        estimatedCount={data?.total ?? 0}
        featurePreview
        onSubmit={() => {
          setExportOpen(false);
        }}
      />
    </div>
  );
}

function Pager({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (n: number) => void;
}) {
  const visible = pagerWindow(page, totalPages);
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => onChange(Math.max(1, page - 1))}
        disabled={page === 1}
        className="h-7 w-7 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg disabled:opacity-40"
        aria-label="Previous page"
      >
        ‹
      </button>
      {visible.map((v, i) =>
        v === '…' ? (
          <span key={`ellipsis-${i}`} className="text-fg-subtle px-1">
            …
          </span>
        ) : (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            className={`h-7 px-2.5 rounded-md mono tnum ${
              v === page
                ? 'border border-line text-fg bg-bg-elev'
                : 'hover:bg-bg-sunken text-fg-muted'
            }`}
          >
            {v}
          </button>
        ),
      )}
      <button
        type="button"
        onClick={() => onChange(Math.min(totalPages, page + 1))}
        disabled={page === totalPages}
        className="h-7 w-7 grid place-items-center rounded-md border border-line text-fg-muted hover:text-fg disabled:opacity-40"
        aria-label="Next page"
      >
        ›
      </button>
    </div>
  );
}

function pagerWindow(page: number, total: number): Array<number | '…'> {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  const out: Array<number | '…'> = [];
  out.push(1);
  if (page > 3) out.push('…');
  for (let p = Math.max(2, page - 1); p <= Math.min(total - 1, page + 1); p += 1) out.push(p);
  if (page < total - 2) out.push('…');
  out.push(total);
  return out;
}
