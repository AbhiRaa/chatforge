import { generateId, type HumanReplyMetadata } from '@chatforge/core';
import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';
import { AnalyticsService } from '../analytics/analytics.service.js';
import { TenantService } from '../tenant/tenant.service.js';
import { buildWebhookPayload } from '../lead/lead.service.js';
import { computeScore, type LlmConfidence } from '../lead/lead-scorer.js';
import { enqueueWebhook } from '../lead/webhook.worker.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { WcStatusLabelsService } from '../integration/wc-status-labels.service.js';
import { streamBroker } from '../chat/stream-broker.js';
import type {
  IngestDocumentInput,
  UpdateDocumentInput,
} from '../knowledge/knowledge.schema.js';

export interface LeadReviewCorrections {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  organization?: string | null;
  tags?: string[];
  productInterests?: string[];
}

export type LeadReviewAction = 'approve' | 'edit' | 'reject';

export interface ConversationListItem {
  id: string;
  visitorId: string;
  startedAt: Date;
  endedAt: Date | null;
  durationMs: number | null;
  messageCount: number;
  lastMessage: string | null;
  needsHuman: boolean;
  hasLead: boolean;
  leadId: string | null;
  email: string | null;
}

export interface ConversationListCounts {
  total: number;
  active: number;
  ended: number;
  handoff: number;
  withLead: number;
}

export interface ConversationListResult {
  conversations: ConversationListItem[];
  total: number;
  counts: ConversationListCounts;
}

export interface ConversationDetailLead {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  organization: string | null;
  score: number;
  scoreBreakdown: Record<string, number> | null;
  priority: string;
  type: string;
  tags: string[];
  productInterests: string[];
  reviewed: boolean;
  createdAt: Date;
}

export interface LeadListCounts {
  total: number;
  actionable: number;
  reviewPending: number;
  deadWebhooks: number;
  byType: {
    warm: number;
    contact: number;
    customer: number;
    b2b: number;
    rejected: number;
  };
}

export interface ListLeadsOptions {
  page?: number;
  limit?: number;
  type?: 'warm' | 'contact' | 'customer' | 'b2b' | 'rejected';
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  minScore?: number;
  reviewed?: boolean;
  webhookStatus?: 'none' | 'queued' | 'delivered' | 'failed_retrying' | 'dead';
  search?: string;
  /**
   * Legacy shortcut. 'score' (default) maps to sortBy=score, sortOrder=desc;
   * 'recent' maps to sortBy=createdAt, sortOrder=desc. New callers should use
   * `sortBy` + `sortOrder` directly; this param stays backward-compat for
   * the Overview Recent Leads card which ships `sort=recent`.
   */
  sort?: 'score' | 'recent';
  /** Column to sort by. Precedence over `sort` when both present. */
  sortBy?: 'score' | 'createdAt' | 'name';
  sortOrder?: 'asc' | 'desc';
}

export interface ConversationDetail {
  id: string;
  visitorId: string;
  startedAt: Date;
  endedAt: Date | null;
  durationMs: number | null;
  handoff: boolean;
  uncertainCount: number;
  lead: ConversationDetailLead | null;
  metadata: unknown;
  messages: Array<{
    id: string;
    role: string;
    content: string;
    createdAt: Date;
    metadata: unknown;
  }>;
}

export interface ExportConversationsPayload {
  format: 'csv' | 'json' | 'jsonl';
  range: '7d' | '30d' | '90d' | 'all' | 'custom';
  customFrom?: string;
  customTo?: string;
  include: {
    messages: boolean;
    visitor: boolean;
    leadScores: boolean;
    feedback: boolean;
  };
  filters?: {
    search?: string;
    status?: 'active' | 'ended';
    handoff?: boolean;
    hasLead?: boolean;
  };
  /**
   * Explicit row selection. When non-empty, overrides `filters` and `range`
   * and exports exactly those ids (tenant-scoped). Used by the dashboard's
   * "Export selected" button.
   */
  ids?: string[];
}

export interface ExportConversationsResult {
  filename: string;
  contentType: string;
  body: string;
  rowCount: number;
}

/** Safety cap on export size. Sync path only — larger tenants get an async
 *  follow-up (TODO-246 scope doc). */
export const EXPORT_MAX_ROWS = 10_000;

export interface ExportLeadsPayload {
  format: 'csv' | 'json' | 'jsonl';
  range: '7d' | '30d' | '90d' | 'all' | 'custom';
  customFrom?: string;
  customTo?: string;
  include: {
    contact: boolean;
    interests: boolean;
    signals: boolean;
    scoreBreakdown: boolean;
  };
  filters?: {
    search?: string;
    type?: 'warm' | 'contact' | 'customer' | 'b2b' | 'rejected';
    priority?: 'low' | 'normal' | 'high' | 'urgent';
    minScore?: number;
    reviewed?: boolean;
    webhookStatus?: 'none' | 'queued' | 'delivered' | 'failed_retrying' | 'dead';
  };
  /**
   * Explicit row selection. When non-empty, overrides filters + range.
   * Mirror of ExportConversationsPayload.ids.
   */
  ids?: string[];
}

/**
 * Build Prisma `orderBy` for /admin/leads. New callers pass `sortBy` +
 * `sortOrder` directly; the legacy `sort` param (Overview's "Recent leads"
 * card) is still honored when sortBy is absent. Default is score desc then
 * createdAt desc — score-ranked triage.
 */
function buildLeadsOrderBy(
  options: ListLeadsOptions,
): Array<Record<string, 'asc' | 'desc'>> {
  if (options.sortBy) {
    const order = options.sortOrder ?? 'desc';
    return [{ [options.sortBy]: order }];
  }
  if (options.sort === 'recent') {
    return [{ createdAt: 'desc' }];
  }
  return [{ score: 'desc' }, { createdAt: 'desc' }];
}

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export class AdminService {
  private readonly analyticsService = new AnalyticsService();
  private readonly tenantService = new TenantService();
  private knowledgeServiceInstance: KnowledgeService | null = null;

  private get knowledgeService(): KnowledgeService {
    this.knowledgeServiceInstance ??= new KnowledgeService();
    return this.knowledgeServiceInstance;
  }

  async getDashboardMetrics(tenantId: string) {
    return this.analyticsService.getDashboardMetrics(tenantId);
  }

  async listConversations(
    tenantId: string,
    options: {
      page?: number;
      limit?: number;
      search?: string;
      status?: 'active' | 'ended';
      handoff?: boolean;
      hasLead?: boolean;
    },
  ): Promise<ConversationListResult> {
    const db = getDatabase();
    const page = options.page ?? 1;
    const limit = options.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = { tenantId };

    if (options.search) {
      where['OR'] = [
        { visitorId: { contains: options.search, mode: 'insensitive' } },
        { messages: { some: { content: { contains: options.search, mode: 'insensitive' } } } },
      ];
    }

    if (options.status === 'active') {
      where['endedAt'] = null;
    } else if (options.status === 'ended') {
      where['endedAt'] = { not: null };
    }

    if (options.handoff === true) {
      where['metadata'] = { path: ['needsHuman'], equals: true };
    }

    if (options.hasLead === true) {
      where['leads'] = { some: {} };
    }

    const baseCountsWhere = { tenantId };

    const [conversations, total, activeCount, endedCount, handoffCount, withLeadCount] =
      await Promise.all([
        db.conversation.findMany({
          where,
          orderBy: { startedAt: 'desc' as const },
          skip,
          take: limit,
          include: {
            messages: {
              orderBy: { createdAt: 'desc' as const },
              take: 1,
              select: { content: true },
            },
            leads: {
              orderBy: { createdAt: 'desc' as const },
              take: 1,
              select: { id: true, score: true, email: true },
            },
            _count: { select: { messages: true } },
          },
        }),
        db.conversation.count({ where }),
        db.conversation.count({ where: { ...baseCountsWhere, endedAt: null } }),
        db.conversation.count({ where: { ...baseCountsWhere, endedAt: { not: null } } }),
        db.conversation.count({
          where: {
            ...baseCountsWhere,
            metadata: { path: ['needsHuman'], equals: true },
          },
        }),
        db.conversation.count({
          where: { ...baseCountsWhere, leads: { some: {} } },
        }),
      ]);

    return {
      conversations: conversations.map((c: typeof conversations[number]) => {
        const metadata = (c.metadata ?? {}) as Record<string, unknown>;
        const lastMessage = c.messages[0]?.content ?? null;
        const firstLead = c.leads[0] ?? null;
        return {
          id: c.id,
          visitorId: c.visitorId,
          startedAt: c.startedAt,
          endedAt: c.endedAt,
          durationMs: c.endedAt ? c.endedAt.getTime() - c.startedAt.getTime() : null,
          messageCount: c._count.messages,
          lastMessage: lastMessage ? lastMessage.slice(0, 200) : null,
          needsHuman: metadata['needsHuman'] === true,
          hasLead: !!firstLead,
          leadId: firstLead?.id ?? null,
          // Lead email (if captured) so the dashboard can render it under the
          // visitor shortId. `firstLead` is already selected by the include
          // clause — no extra query cost.
          email: firstLead?.email ?? null,
        };
      }),
      total,
      counts: {
        total: activeCount + endedCount,
        active: activeCount,
        ended: endedCount,
        handoff: handoffCount,
        withLead: withLeadCount,
      },
    };
  }

  async getConversation(tenantId: string, conversationId: string): Promise<ConversationDetail> {
    const db = getDatabase();

    const conversation = await db.conversation.findFirst({
      where: { id: conversationId, tenantId },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
        leads: { orderBy: { createdAt: 'desc' as const }, take: 1 },
      },
    });

    if (!conversation) {
      throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
    }

    const metadata = (conversation.metadata ?? {}) as Record<string, unknown>;
    const handoff = metadata['needsHuman'] === true;
    const uncertainCount = conversation.messages.reduce(
      (count: number, m: typeof conversation.messages[number]) => {
        const meta = (m.metadata ?? {}) as Record<string, unknown>;
        return meta['uncertain'] === true ? count + 1 : count;
      },
      0,
    );

    const leadRow = conversation.leads[0] ?? null;
    const lead: ConversationDetailLead | null = leadRow
      ? {
          id: leadRow.id,
          name: leadRow.name,
          email: leadRow.email,
          phone: leadRow.phone,
          organization: leadRow.organization,
          score: leadRow.score,
          scoreBreakdown: (leadRow.scoreBreakdown ?? null) as Record<string, number> | null,
          priority: leadRow.priority,
          type: leadRow.type,
          tags: leadRow.tags,
          productInterests: leadRow.productInterests,
          reviewed: leadRow.reviewed,
          createdAt: leadRow.createdAt,
        }
      : null;

    return {
      id: conversation.id,
      visitorId: conversation.visitorId,
      startedAt: conversation.startedAt,
      endedAt: conversation.endedAt,
      durationMs: conversation.endedAt
        ? conversation.endedAt.getTime() - conversation.startedAt.getTime()
        : null,
      handoff,
      uncertainCount,
      lead,
      metadata: conversation.metadata,
      messages: conversation.messages.map((m: typeof conversation.messages[number]) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt,
        metadata: m.metadata,
      })),
    };
  }

  /**
   * Build and return a serialized conversation export for the tenant.
   * Sync-only path: fetches all matching rows (up to EXPORT_MAX_ROWS) in one
   * query, serializes to CSV/JSON/JSONL per `payload.format`, and returns
   * `{ filename, contentType, body }`.
   *
   * Scope rules:
   * - Tenant-scoped on every row (`tenantId` is always in the where clause).
   * - `payload.ids` overrides filters + range when non-empty — "Export selected"
   *   from the dashboard ships exactly those ids.
   * - Otherwise `payload.filters` + `payload.range` build the same where as
   *   listConversations plus a date-range constraint on `startedAt`.
   *
   * Include toggles: `visitor` is always included (visitorId is the
   * lowest-value identifier). `messages` / `leadScores` / `feedback` each
   * extend the query's `include` clause and the row's exported columns.
   */
  async exportConversations(
    tenantId: string,
    payload: ExportConversationsPayload,
  ): Promise<ExportConversationsResult> {
    const db = getDatabase();

    const where: Record<string, unknown> = { tenantId };

    if (payload.ids && payload.ids.length > 0) {
      where['id'] = { in: payload.ids };
    } else {
      if (payload.filters?.search) {
        where['OR'] = [
          { visitorId: { contains: payload.filters.search, mode: 'insensitive' } },
          {
            messages: {
              some: { content: { contains: payload.filters.search, mode: 'insensitive' } },
            },
          },
        ];
      }
      if (payload.filters?.status === 'active') where['endedAt'] = null;
      else if (payload.filters?.status === 'ended') where['endedAt'] = { not: null };
      if (payload.filters?.handoff === true) {
        where['metadata'] = { path: ['needsHuman'], equals: true };
      }
      if (payload.filters?.hasLead === true) where['leads'] = { some: {} };

      const now = Date.now();
      const DAY_MS = 86_400_000;
      let startedAtFilter: { gte?: Date; lte?: Date } | null = null;
      if (payload.range === '7d') startedAtFilter = { gte: new Date(now - 7 * DAY_MS) };
      else if (payload.range === '30d') startedAtFilter = { gte: new Date(now - 30 * DAY_MS) };
      else if (payload.range === '90d') startedAtFilter = { gte: new Date(now - 90 * DAY_MS) };
      else if (payload.range === 'custom') {
        const f: { gte?: Date; lte?: Date } = {};
        if (payload.customFrom) f.gte = new Date(payload.customFrom);
        if (payload.customTo) f.lte = new Date(payload.customTo);
        if (f.gte || f.lte) startedAtFilter = f;
      }
      if (startedAtFilter) where['startedAt'] = startedAtFilter;
    }

    const includeMessages = payload.include.messages;
    const includeLeads = payload.include.leadScores;
    const includeFeedback = payload.include.feedback;

    const conversations = await db.conversation.findMany({
      where,
      orderBy: { startedAt: 'desc' as const },
      take: EXPORT_MAX_ROWS,
      include: {
        ...(includeMessages
          ? {
              messages: {
                orderBy: { createdAt: 'asc' as const },
                select: {
                  id: true,
                  role: true,
                  content: true,
                  createdAt: true,
                  ...(includeFeedback
                    ? { feedback: { select: { rating: true } } }
                    : {}),
                },
              },
            }
          : {}),
        ...(includeLeads
          ? {
              leads: {
                orderBy: { createdAt: 'desc' as const },
                take: 1,
                select: { id: true, email: true, score: true, type: true, priority: true },
              },
            }
          : {}),
        _count: { select: { messages: true } },
      },
    });

    const rows = conversations.map((c: typeof conversations[number]) => {
      const metadata = (c.metadata ?? {}) as Record<string, unknown>;
      const row: Record<string, unknown> = {
        id: c.id,
        visitorId: c.visitorId,
        startedAt: c.startedAt.toISOString(),
        endedAt: c.endedAt ? c.endedAt.toISOString() : null,
        durationMs: c.endedAt ? c.endedAt.getTime() - c.startedAt.getTime() : null,
        messageCount: (c as typeof c & { _count: { messages: number } })._count.messages,
        needsHuman: metadata['needsHuman'] === true,
      };
      if (includeLeads) {
        const leads = (c as typeof c & { leads?: Array<Record<string, unknown>> }).leads;
        const firstLead = leads?.[0] ?? null;
        row['leadId'] = firstLead?.['id'] ?? null;
        row['leadEmail'] = firstLead?.['email'] ?? null;
        row['leadScore'] = firstLead?.['score'] ?? null;
        row['leadType'] = firstLead?.['type'] ?? null;
        row['leadPriority'] = firstLead?.['priority'] ?? null;
      }
      if (includeMessages) {
        type ExportedMessage = {
          role: string;
          content: string;
          createdAt: Date;
          feedback?: { rating: number } | null;
        };
        const raw = (c as unknown as { messages?: ExportedMessage[] }).messages ?? [];
        row['messages'] = raw.map((m: ExportedMessage) => {
          const fb = includeFeedback ? m.feedback ?? null : null;
          return {
            role: m.role,
            content: m.content,
            createdAt: m.createdAt.toISOString(),
            ...(fb ? { feedback: { rating: fb.rating } } : {}),
          };
        });
      }
      return row;
    });

    const timestamp = new Date().toISOString().split('T')[0];
    const baseName = `conversations-${timestamp}`;

    if (payload.format === 'json') {
      return {
        filename: `${baseName}.json`,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(rows, null, 2),
        rowCount: rows.length,
      };
    }

    if (payload.format === 'jsonl') {
      return {
        filename: `${baseName}.jsonl`,
        contentType: 'application/x-ndjson; charset=utf-8',
        body: rows.map((r) => JSON.stringify(r)).join('\n'),
        rowCount: rows.length,
      };
    }

    // CSV — flatten `messages` array into a single JSON-encoded cell so the
    // row count stays 1:1 with conversations. Spreadsheet-friendly columns
    // are the scalar fields (id, visitorId, startedAt, …).
    const columns: string[] = [
      'id',
      'visitorId',
      'startedAt',
      'endedAt',
      'durationMs',
      'messageCount',
      'needsHuman',
    ];
    if (includeLeads) columns.push('leadId', 'leadEmail', 'leadScore', 'leadType', 'leadPriority');
    if (includeMessages) columns.push('messages');

    const header = columns.join(',');
    const lines = rows.map((r) => columns.map((col) => csvEscape(r[col])).join(','));

    return {
      filename: `${baseName}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: [header, ...lines].join('\n'),
      rowCount: rows.length,
    };
  }

  /**
   * Persists an agent reply to a conversation, sets `agentTakenOverAt` on
   * first send (idempotent — last-write-wins per tracker decision 11), and
   * fans out to any live widget subscribers via the persistent SSE broker.
   *
   * Cross-tenant safety: conversation must belong to the caller's tenant;
   * mismatch throws 404 so the response code itself doesn't leak existence.
   *
   * Returns the new message id so the dashboard can optimistically append
   * to the transcript without waiting for a polling refetch.
   */
  async replyToConversation(params: {
    tenantId: string;
    conversationId: string;
    userId: string;
    content: string;
  }): Promise<{ messageId: string; agentTakenOverAt: Date }> {
    const db = getDatabase();

    // Verify conversation belongs to this tenant. Same 404-not-403 pattern
    // admin.getConversation uses.
    const conversation = await db.conversation.findFirst({
      where: { id: params.conversationId, tenantId: params.tenantId },
      select: { id: true, agentTakenOverAt: true },
    });
    if (!conversation) {
      throw new AppError('Conversation not found', 404, 'CONVERSATION_NOT_FOUND');
    }

    // Snapshot the agent's display name at send time so the visitor's
    // bubble byline survives future renames (tracker decision 6).
    //
    // TODO-232 L2: use `||` + trim instead of `??` so an empty-string
    // `user.name = ''` falls back to 'Support' — `??` only catches
    // null/undefined, leaving a blank byline on the widget.
    const user = await db.user.findUnique({
      where: { id: params.userId },
      select: { name: true },
    });
    const agentName = user?.name?.trim() || 'Support';

    const metadata: HumanReplyMetadata = {
      source: 'human_reply',
      agentUserId: params.userId,
      agentName,
    };

    const messageId = generateId();
    const createdAt = new Date();

    await db.chatMessage.create({
      data: {
        id: messageId,
        conversationId: conversation.id,
        role: 'assistant',
        content: params.content,
        createdAt,
        metadata: metadata as unknown as Record<string, string | number | boolean>,
      },
    });

    // Atomic set-once on agentTakenOverAt (TODO-232 H1).
    //
    // Earlier pattern was a check-then-update against the local
    // `conversation.agentTakenOverAt` snapshot — two concurrent admin
    // replies both read null, both updated, both published
    // `agent-takeover`. `updateMany` with `where: { agentTakenOverAt: null }`
    // is atomic: exactly one writer gets `count === 1`, the other gets
    // `count === 0` and stays silent. Message creation still runs
    // unconditionally below so every reply persists.
    let agentTakenOverAt: Date = conversation.agentTakenOverAt ?? createdAt;
    if (!conversation.agentTakenOverAt) {
      const claim = await db.conversation.updateMany({
        where: { id: conversation.id, agentTakenOverAt: null },
        data: { agentTakenOverAt: createdAt },
      });
      if (claim.count === 1) {
        // We won the race. Only this writer publishes the takeover event.
        streamBroker.publish(conversation.id, {
          event: 'agent-takeover',
          data: { agentTakenOverAt: agentTakenOverAt.toISOString(), agentName },
        });
      } else {
        // A concurrent reply won the race. Re-fetch the authoritative
        // timestamp so the response body carries the real first-takeover
        // moment, not this request's `createdAt`.
        const latest = await db.conversation.findUnique({
          where: { id: conversation.id },
          select: { agentTakenOverAt: true },
        });
        agentTakenOverAt = latest?.agentTakenOverAt ?? createdAt;
      }
    }

    // Live fan-out of the reply itself. Carries `id:` for Last-Event-ID
    // replay on widget reconnect.
    streamBroker.publish(conversation.id, {
      event: 'message',
      id: messageId,
      data: {
        id: messageId,
        role: 'assistant',
        content: params.content,
        metadata,
        createdAt: createdAt.toISOString(),
      },
    });

    return { messageId, agentTakenOverAt };
  }

  async getAnalyticsData(tenantId: string, days: number = 30) {
    const [
      chatsOverTime,
      leadsOverTime,
      handoffsOverTime,
      popularQuestions,
      busiestHours,
      dailyAggregates,
    ] = await Promise.all([
      this.analyticsService.getChatsOverTime(tenantId, days),
      this.analyticsService.getLeadsOverTime(tenantId, days),
      this.analyticsService.getHandoffsOverTime(tenantId, days),
      this.analyticsService.getPopularQuestions(tenantId),
      this.analyticsService.getBusiestHours(tenantId, days),
      this.analyticsService.getDailyAggregates(tenantId, days),
    ]);

    return {
      chatsOverTime,
      leadsOverTime,
      handoffsOverTime,
      popularQuestions,
      busiestHours,
      dailyAggregates,
    };
  }

  async getAnalyticsDeltas(tenantId: string, days: number = 7) {
    return this.analyticsService.getDeltas(tenantId, new Date(), days);
  }

  async getLeads(tenantId: string, options: ListLeadsOptions = {}) {
    const db = getDatabase();
    const page = options.page ?? 1;
    const limit = options.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = { tenantId };

    if (options.type) where['type'] = options.type;
    if (options.priority) where['priority'] = options.priority;
    if (options.minScore !== undefined) where['score'] = { gte: options.minScore };
    if (options.reviewed !== undefined) where['reviewed'] = options.reviewed;
    if (options.webhookStatus) where['webhookStatus'] = options.webhookStatus;
    if (options.search) {
      const q = options.search;
      where['OR'] = [
        { email: { contains: q, mode: 'insensitive' } },
        { name: { contains: q, mode: 'insensitive' } },
        { organization: { contains: q, mode: 'insensitive' } },
        { phone: { contains: q } },
      ];
    }

    const baseWhere = { tenantId };

    const [
      leads,
      total,
      totalAll,
      actionable,
      reviewPending,
      deadWebhooks,
      warmCount,
      contactCount,
      customerCount,
      b2bCount,
      rejectedCount,
    ] = await Promise.all([
      db.lead.findMany({
        where,
        orderBy: buildLeadsOrderBy(options),
        skip,
        take: limit,
      }),
      db.lead.count({ where }),
      db.lead.count({ where: baseWhere }),
      db.lead.count({ where: { ...baseWhere, score: { gte: 50 } } }), // actionable = high+ (ladder recalibrated 2026-05-24)
      db.lead.count({ where: { ...baseWhere, reviewed: false, score: { lt: 40 } } }),
      db.lead.count({ where: { ...baseWhere, webhookStatus: 'dead' } }),
      db.lead.count({ where: { ...baseWhere, type: 'warm' } }),
      db.lead.count({ where: { ...baseWhere, type: 'contact' } }),
      db.lead.count({ where: { ...baseWhere, type: 'customer' } }),
      db.lead.count({ where: { ...baseWhere, type: 'b2b' } }),
      db.lead.count({ where: { ...baseWhere, type: 'rejected' } }),
    ]);

    const counts: LeadListCounts = {
      total: totalAll,
      actionable,
      reviewPending,
      deadWebhooks,
      byType: {
        warm: warmCount,
        contact: contactCount,
        customer: customerCount,
        b2b: b2bCount,
        rejected: rejectedCount,
      },
    };

    return { leads, total, counts };
  }

  /**
   * Build and return a serialized lead export. Tenant-scoped sync-only stream
   * — same contract as exportConversations. Selection (ids) overrides filters
   * + range; otherwise range applies to Lead.createdAt and filters map 1:1 to
   * the getLeads where clause.
   */
  async exportLeads(
    tenantId: string,
    payload: ExportLeadsPayload,
  ): Promise<ExportConversationsResult> {
    const db = getDatabase();

    const where: Record<string, unknown> = { tenantId };

    if (payload.ids && payload.ids.length > 0) {
      where['id'] = { in: payload.ids };
    } else {
      const f = payload.filters ?? {};
      if (f.search) {
        where['OR'] = [
          { email: { contains: f.search, mode: 'insensitive' } },
          { name: { contains: f.search, mode: 'insensitive' } },
          { organization: { contains: f.search, mode: 'insensitive' } },
          { phone: { contains: f.search } },
        ];
      }
      if (f.type) where['type'] = f.type;
      if (f.priority) where['priority'] = f.priority;
      if (typeof f.minScore === 'number') where['score'] = { gte: f.minScore };
      if (typeof f.reviewed === 'boolean') where['reviewed'] = f.reviewed;
      if (f.webhookStatus) where['webhookStatus'] = f.webhookStatus;

      const now = Date.now();
      const DAY_MS = 86_400_000;
      let createdAtFilter: { gte?: Date; lte?: Date } | null = null;
      if (payload.range === '7d') createdAtFilter = { gte: new Date(now - 7 * DAY_MS) };
      else if (payload.range === '30d') createdAtFilter = { gte: new Date(now - 30 * DAY_MS) };
      else if (payload.range === '90d') createdAtFilter = { gte: new Date(now - 90 * DAY_MS) };
      else if (payload.range === 'custom') {
        const c: { gte?: Date; lte?: Date } = {};
        if (payload.customFrom) c.gte = new Date(payload.customFrom);
        if (payload.customTo) c.lte = new Date(payload.customTo);
        if (c.gte || c.lte) createdAtFilter = c;
      }
      if (createdAtFilter) where['createdAt'] = createdAtFilter;
    }

    const leads = await db.lead.findMany({
      where,
      orderBy: [{ score: 'desc' as const }, { createdAt: 'desc' as const }],
      take: EXPORT_MAX_ROWS,
    });

    const includeContact = payload.include.contact;
    const includeInterests = payload.include.interests;
    const includeSignals = payload.include.signals;
    const includeScoreBreakdown = payload.include.scoreBreakdown;

    const rows = leads.map((lead) => {
      const row: Record<string, unknown> = {
        id: lead.id,
        conversationId: lead.conversationId,
        type: lead.type,
        priority: lead.priority,
        score: lead.score,
        webhookStatus: lead.webhookStatus,
        webhookRetryCount: lead.webhookRetryCount,
        reviewed: lead.reviewed,
        createdAt: lead.createdAt.toISOString(),
      };
      if (includeContact) {
        row['name'] = lead.name;
        row['email'] = lead.email;
        row['phone'] = lead.phone;
        row['organization'] = lead.organization;
      }
      if (includeInterests) {
        row['interestedProduct'] = lead.interestedProduct;
        row['productInterests'] = lead.productInterests;
      }
      if (includeSignals) {
        row['tags'] = lead.tags;
      }
      if (includeScoreBreakdown) {
        row['scoreBreakdown'] = lead.scoreBreakdown;
      }
      return row;
    });

    const timestamp = new Date().toISOString().split('T')[0];
    const baseName = `leads-${timestamp}`;

    if (payload.format === 'json') {
      return {
        filename: `${baseName}.json`,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(rows, null, 2),
        rowCount: rows.length,
      };
    }

    if (payload.format === 'jsonl') {
      return {
        filename: `${baseName}.jsonl`,
        contentType: 'application/x-ndjson; charset=utf-8',
        body: rows.map((r) => JSON.stringify(r)).join('\n'),
        rowCount: rows.length,
      };
    }

    // CSV — flat columns per lead. Array/JSON fields serialize to JSON strings
    // so the cell stays single-line and spreadsheet-friendly.
    const columns: string[] = [
      'id',
      'conversationId',
      'type',
      'priority',
      'score',
      'webhookStatus',
      'webhookRetryCount',
      'reviewed',
      'createdAt',
    ];
    if (includeContact) columns.push('name', 'email', 'phone', 'organization');
    if (includeInterests) columns.push('interestedProduct', 'productInterests');
    if (includeSignals) columns.push('tags');
    if (includeScoreBreakdown) columns.push('scoreBreakdown');

    const header = columns.join(',');
    const lines = rows.map((r) => columns.map((col) => csvEscape(r[col])).join(','));

    return {
      filename: `${baseName}.csv`,
      contentType: 'text/csv; charset=utf-8',
      body: [header, ...lines].join('\n'),
      rowCount: rows.length,
    };
  }

  async retryLeadWebhook(tenantId: string, leadId: string, userId: string) {
    const db = getDatabase();
    const lead = await db.lead.findFirst({ where: { id: leadId, tenantId } });
    if (!lead) {
      throw new AppError('Lead not found', 404, 'LEAD_NOT_FOUND');
    }

    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
    const config = (tenant?.config ?? {}) as Record<string, unknown>;
    const webhookUrl = typeof config['webhookUrl'] === 'string' ? (config['webhookUrl'] as string) : null;
    if (!webhookUrl) {
      throw new AppError(
        'Webhook URL is not configured for this tenant',
        400,
        'WEBHOOK_NOT_CONFIGURED',
      );
    }

    const previousStatus = lead.webhookStatus;
    const previousRetryCount = lead.webhookRetryCount;

    await enqueueWebhook({
      leadId: lead.id,
      webhookUrl,
      lead: buildWebhookPayload(
        {
          id: lead.id,
          email: lead.email,
          name: lead.name,
          organization: lead.organization,
          phone: lead.phone,
          interestedProduct: lead.interestedProduct,
          type: lead.type,
          priority: lead.priority,
          tags: lead.tags,
          productInterests: lead.productInterests,
          visitorId: lead.visitorId,
        },
        { score: lead.score, breakdown: lead.scoreBreakdown },
      ),
    });

    if (lead.conversationId) {
      try {
        await db.leadAuditLog.create({
          data: {
            tenantId,
            conversationId: lead.conversationId,
            action: 'webhook_retry',
            payload: {
              userId,
              previousStatus,
              previousRetryCount,
            } as unknown as object,
          },
        });
      } catch {
        // Audit log failure must not break the retry.
      }
    }

    // Refetch so caller gets the post-enqueue status ('queued').
    const refreshed = await db.lead.findUnique({ where: { id: leadId } });
    return refreshed ?? lead;
  }

  async listLeadsForReview(
    tenantId: string,
    limit: number = 50,
    offset: number = 0,
  ) {
    const db = getDatabase();
    const cappedLimit = Math.min(Math.max(limit, 1), 200);

    const where = {
      tenantId,
      reviewed: false,
      score: { lt: 40 },
    } as const;

    const [leads, total] = await Promise.all([
      db.lead.findMany({
        where,
        orderBy: { createdAt: 'desc' as const },
        take: cappedLimit,
        skip: offset,
      }),
      db.lead.count({ where }),
    ]);

    return { leads, total };
  }

  async reviewLead(
    tenantId: string,
    leadId: string,
    action: LeadReviewAction,
    userId: string,
    corrections?: LeadReviewCorrections,
  ) {
    const db = getDatabase();
    const existing = await db.lead.findFirst({ where: { id: leadId, tenantId } });
    if (!existing) {
      throw new AppError('Lead not found', 404, 'LEAD_NOT_FOUND');
    }

    const before = {
      name: existing.name,
      email: existing.email,
      phone: existing.phone,
      organization: existing.organization,
      tags: existing.tags,
      productInterests: existing.productInterests,
      type: existing.type,
      priority: existing.priority,
      score: existing.score,
      reviewed: existing.reviewed,
    };

    let updated;
    if (action === 'approve') {
      updated = await db.lead.update({
        where: { id: leadId },
        data: { reviewed: true },
      });
    } else if (action === 'reject') {
      updated = await db.lead.update({
        where: { id: leadId },
        data: { type: 'rejected', reviewed: true },
      });
    } else {
      // 'edit' — apply corrections then recompute score.
      const merged = {
        name: corrections?.name ?? existing.name,
        email: corrections?.email ?? existing.email,
        phone: corrections?.phone ?? existing.phone,
        organization: corrections?.organization ?? existing.organization,
        tags: corrections?.tags ?? existing.tags,
        productInterests: corrections?.productInterests ?? existing.productInterests,
      };

      const breakdown = (existing.scoreBreakdown ?? {}) as Record<string, unknown>;
      const llmConfidence: LlmConfidence =
        breakdown['lowConfidenceMultiplier'] != null ? 'low' : 'high';

      const scoring = computeScore({
        email: merged.email,
        phone: merged.phone,
        name: merged.name,
        organization: merged.organization,
        wcCustomer: existing.type === 'customer',
        bulkInquiry: existing.tags.includes('bulk_inquiry'),
        quantity: null,
        oosWithContact: existing.tags.includes('out_of_stock'),
        productInterestCount: merged.productInterests.length,
        handoffRequested: existing.tags.includes('handoff_requested'),
        exitIntentWithContact: existing.tags.includes('exit_intent'),
        llmConfidence,
        staleAgeDays: 0,
      });

      updated = await db.lead.update({
        where: { id: leadId },
        data: {
          name: merged.name,
          email: merged.email,
          phone: merged.phone,
          organization: merged.organization,
          tags: merged.tags,
          productInterests: merged.productInterests,
          type: scoring.type as string,
          priority: scoring.priority as string,
          score: scoring.score,
          scoreBreakdown: scoring.breakdown as unknown as object,
          reviewed: true,
        },
      });
    }

    const after = {
      name: updated.name,
      email: updated.email,
      phone: updated.phone,
      organization: updated.organization,
      tags: updated.tags,
      productInterests: updated.productInterests,
      type: updated.type,
      priority: updated.priority,
      score: updated.score,
      reviewed: updated.reviewed,
    };

    // Audit log. LeadAuditLog is keyed by conversationId — skip if the lead has
    // no conversation (defensive; most captured leads do).
    if (existing.conversationId) {
      try {
        await db.leadAuditLog.create({
          data: {
            tenantId,
            conversationId: existing.conversationId,
            action: `review_${action}`,
            payload: { before, after, userId, corrections: corrections ?? null } as unknown as object,
          },
        });
      } catch {
        // Audit log failure must not break the review action.
      }
    }

    return updated;
  }

  async listLeadMismatches(params: {
    tenantId: string;
    limit: number;
    offset: number;
    field?: 'email' | 'phone' | 'name';
    since?: Date;
  }) {
    const db = getDatabase();
    const where: {
      tenantId: string;
      field?: string;
      createdAt?: { gte: Date };
    } = { tenantId: params.tenantId };
    if (params.field) where.field = params.field;
    if (params.since) where.createdAt = { gte: params.since };

    const [mismatches, total] = await Promise.all([
      db.leadSignalMismatch.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: params.offset,
        take: params.limit,
      }),
      db.leadSignalMismatch.count({ where }),
    ]);

    return { mismatches, total };
  }

  async getWidgetConfig(tenantId: string) {
    return this.tenantService.getWidgetConfig(tenantId);
  }

  async updateWidgetConfig(tenantId: string, config: Record<string, unknown>) {
    return this.tenantService.updateWidgetConfig(tenantId, config);
  }

  async getKnowledgeDocuments(tenantId: string): Promise<
    Array<{
      id: string;
      type: string;
      title: string;
      status: string;
      chunkCount: number;
      sourceUrl: string | null;
      createdAt: Date;
      updatedAt: Date;
      hits7d: number;
      avgConfidence7d: number | null;
    }>
  > {
    const db = getDatabase();
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Parallel: full document list + per-doc 7-day rollup. The groupBy uses
    // the (tenant_id, retrieved_at) + (tenant_id, document_id, retrieved_at)
    // indexes on knowledge_hits for an index-only scan. Merging in JS
    // preserves the "zero hits → hits7d=0, avgConfidence7d=null" semantics
    // without needing a LEFT JOIN; list scale is <500 docs per tenant.
    const [documents, hitAggregates] = await Promise.all([
      db.knowledgeDocument.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          title: true,
          status: true,
          chunkCount: true,
          sourceUrl: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      db.knowledgeHit.groupBy({
        by: ['documentId'],
        where: {
          tenantId,
          retrievedAt: { gte: sevenDaysAgo },
        },
        _count: { _all: true },
        _avg: { similarityScore: true },
      }),
    ]);

    const metricsByDoc = new Map<string, { hits: number; avgConfidence: number | null }>();
    for (const row of hitAggregates) {
      metricsByDoc.set(row.documentId, {
        hits: row._count._all,
        avgConfidence: row._avg.similarityScore,
      });
    }

    return documents.map((doc) => {
      const m = metricsByDoc.get(doc.id);
      return {
        ...doc,
        hits7d: m?.hits ?? 0,
        avgConfidence7d: m?.avgConfidence ?? null,
      };
    });
  }

  /**
   * Summary roll-up for the KnowledgePage KPI strip. Single groupBy gives us
   * total docs + byStatus; chunkCount sum and the 24h "recentlyIndexed" count
   * come from two small aggregate queries. `updatedAt` is the stand-in for
   * "last indexed" — `KnowledgeDocument` has no dedicated indexed-at column
   * and `updatedAt` auto-bumps on the status→indexed transition, which is
   * close enough in practice.
   */
  async getKnowledgeSummary(tenantId: string): Promise<{
    totalDocuments: number;
    byStatus: { pending: number; processing: number; indexed: number; failed: number };
    totalChunks: number;
    recentlyIndexed: number;
    lastIndexedAt: string | null;
  }> {
    const db = getDatabase();
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [grouped, chunkAgg, recentlyIndexed, latestIndexed] = await Promise.all([
      db.knowledgeDocument.groupBy({
        by: ['status'],
        where: { tenantId },
        _count: { _all: true },
      }),
      db.knowledgeDocument.aggregate({
        where: { tenantId },
        _sum: { chunkCount: true },
      }),
      db.knowledgeDocument.count({
        where: {
          tenantId,
          status: 'indexed',
          updatedAt: { gte: twentyFourHoursAgo },
        },
      }),
      db.knowledgeDocument.findFirst({
        where: { tenantId, status: 'indexed' },
        orderBy: { updatedAt: 'desc' },
        select: { updatedAt: true },
      }),
    ]);

    const byStatus = { pending: 0, processing: 0, indexed: 0, failed: 0 };
    let totalDocuments = 0;
    for (const row of grouped) {
      const count = row._count._all;
      totalDocuments += count;
      if (row.status in byStatus) {
        byStatus[row.status as keyof typeof byStatus] = count;
      }
    }

    return {
      totalDocuments,
      byStatus,
      totalChunks: chunkAgg._sum.chunkCount ?? 0,
      recentlyIndexed,
      lastIndexedAt: latestIndexed?.updatedAt.toISOString() ?? null,
    };
  }

  async addKnowledgeDocument(tenantId: string, input: IngestDocumentInput) {
    return this.knowledgeService.ingest(tenantId, input);
  }

  async deleteKnowledgeDocument(tenantId: string, documentId: string): Promise<void> {
    const db = getDatabase();
    const existing = await db.knowledgeDocument.findFirst({
      where: { id: documentId, tenantId },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }
    await this.knowledgeService.deleteDocument(tenantId, documentId);
  }

  async getKnowledgeDocumentWithChunks(tenantId: string, documentId: string) {
    const db = getDatabase();

    const document = await db.knowledgeDocument.findFirst({
      where: { id: documentId, tenantId },
      select: {
        id: true,
        type: true,
        title: true,
        content: true,
        sourceId: true,
        sourceUrl: true,
        status: true,
        chunkCount: true,
        metadata: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!document) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    const rawChunks = await db.knowledgeChunk.findMany({
      where: { documentId, tenantId },
      select: {
        id: true,
        content: true,
        metadata: true,
        createdAt: true,
      },
    });

    const sorted = [...rawChunks].sort((a, b) => {
      const aIdx = Number((a.metadata as Record<string, unknown>)?.['chunkIndex'] ?? 0);
      const bIdx = Number((b.metadata as Record<string, unknown>)?.['chunkIndex'] ?? 0);
      return aIdx - bIdx;
    });

    // Compute char offsets by aligning whitespace-normalized chunk words
    // against the document's non-whitespace tokens. The chunker collapses
    // runs of whitespace into single spaces (see chunker.ts), so chunks are
    // not exact substrings of document.content for multi-chunk docs —
    // indexOf fails and we'd lose the visualizer. Token alignment handles
    // that by walking `\S+` runs and their original positions.
    const docTokens: Array<{ start: number; end: number; word: string }> = [];
    const tokenRegex = /\S+/g;
    let tokenMatch: RegExpExecArray | null;
    while ((tokenMatch = tokenRegex.exec(document.content)) !== null) {
      docTokens.push({
        start: tokenMatch.index,
        end: tokenMatch.index + tokenMatch[0].length,
        word: tokenMatch[0],
      });
    }

    let tokenCursor = 0;
    const chunks = sorted.map((chunk) => {
      const metadata = chunk.metadata as Record<string, unknown>;
      const chunkIndex = Number(metadata?.['chunkIndex'] ?? 0);
      const chunkWords = chunk.content.split(/\s+/).filter((w) => w.length > 0);

      let startOffset: number | null = null;
      let endOffset: number | null = null;

      if (chunkWords.length > 0) {
        const firstWord = chunkWords[0]!;
        outer: for (
          let i = tokenCursor;
          i <= docTokens.length - chunkWords.length;
          i += 1
        ) {
          if (docTokens[i]!.word !== firstWord) continue;
          for (let j = 1; j < chunkWords.length; j += 1) {
            if (docTokens[i + j]!.word !== chunkWords[j]) continue outer;
          }
          startOffset = docTokens[i]!.start;
          endOffset = docTokens[i + chunkWords.length - 1]!.end;
          tokenCursor = i + 1;
          break;
        }
      }

      return {
        id: chunk.id,
        chunkIndex,
        content: chunk.content,
        metadata,
        createdAt: chunk.createdAt,
        startOffset,
        endOffset,
      };
    });

    return { document, chunks };
  }

  async updateKnowledgeDocument(
    tenantId: string,
    documentId: string,
    input: UpdateDocumentInput,
  ) {
    const db = getDatabase();

    const existing = await db.knowledgeDocument.findFirst({
      where: { id: documentId, tenantId },
    });

    if (!existing) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    const contentChanged =
      input.content !== undefined && input.content !== existing.content;

    if (contentChanged) {
      const existingMeta =
        (existing.metadata as Record<string, unknown> | null) ?? {};
      const mergedMetadata = input.metadata
        ? { ...existingMeta, ...input.metadata }
        : existingMeta;

      return this.knowledgeService.reingest(tenantId, documentId, {
        title: input.title ?? existing.title,
        content: input.content as string,
        type: (input.type ?? existing.type) as IngestDocumentInput['type'],
        ...(input.sourceUrl !== undefined
          ? { sourceUrl: input.sourceUrl }
          : existing.sourceUrl != null
            ? { sourceUrl: existing.sourceUrl }
            : {}),
        metadata: mergedMetadata,
      });
    }

    return this.knowledgeService.updateDocumentMetadata(tenantId, documentId, {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    });
  }

  /**
   * Webhook delivery heatmap — 24 one-hour buckets over the last 24h, each
   * split by webhook lifecycle status. Reads from the Lead table (the lead
   * webhook pipeline is the only outbound webhook we ship today). The query
   * is served by the (tenantId, webhookLastAttemptAt) composite index
   * introduced in the 20260422_add_lead_webhook_last_attempt_idx migration.
   *
   * The dashboard renders hourly cells (not 30-minute buckets as the
   * original heatmap placeholder implied) — a 24-cell grid is easier to
   * read, and half-hour precision is noise at the delivery volumes we ship
   * at today.
   */
  async getWebhookDeliveries(
    tenantId: string,
    hours: number = 24,
    now: Date = new Date(),
  ): Promise<{
    bucketSize: 'hour';
    windowHours: number;
    generatedAt: string;
    buckets: Array<{
      hourStart: string;
      delivered: number;
      failed: number;
      dead: number;
      queued: number;
    }>;
    totals: { delivered: number; failed: number; dead: number; queued: number };
  }> {
    const db = getDatabase();
    const cappedHours = Math.min(Math.max(hours, 1), 168); // 1h..7d
    const HOUR_MS = 60 * 60 * 1000;

    // Anchor the newest bucket at the current hour floor (e.g. 15:42 → 15:00)
    // and tile `cappedHours` buckets backwards. Aligning the DB cutoff with
    // the oldest bucket's hourStart (rather than "now - cappedHours h") keeps
    // the returned rows in a 1:1 mapping with our bucket grid — no row
    // survives the filter only to be dropped for lack of a matching bucket.
    const anchorMs = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
    const oldestBucketMs = anchorMs - (cappedHours - 1) * HOUR_MS;
    const cutoff = new Date(oldestBucketMs);

    const rows = await db.lead.findMany({
      where: {
        tenantId,
        webhookLastAttemptAt: { gte: cutoff },
      },
      select: {
        webhookStatus: true,
        webhookLastAttemptAt: true,
      },
    });

    // Pre-seed the bucket array so cells without activity render as zeros
    // rather than being omitted (the dashboard needs a contiguous timeline).
    const buckets: Array<{
      hourStart: string;
      delivered: number;
      failed: number;
      dead: number;
      queued: number;
    }> = [];
    for (let i = cappedHours - 1; i >= 0; i -= 1) {
      buckets.push({
        hourStart: new Date(anchorMs - i * HOUR_MS).toISOString(),
        delivered: 0,
        failed: 0,
        dead: 0,
        queued: 0,
      });
    }
    const indexByHour = new Map<number, number>();
    buckets.forEach((b, idx) => {
      indexByHour.set(new Date(b.hourStart).getTime(), idx);
    });

    const totals = { delivered: 0, failed: 0, dead: 0, queued: 0 };

    for (const row of rows) {
      if (!row.webhookLastAttemptAt) continue;
      const hourMs =
        Math.floor(row.webhookLastAttemptAt.getTime() / (60 * 60 * 1000)) *
        60 *
        60 *
        1000;
      const idx = indexByHour.get(hourMs);
      if (idx === undefined) continue;

      const bucket = buckets[idx]!;
      switch (row.webhookStatus) {
        case 'delivered':
          bucket.delivered += 1;
          totals.delivered += 1;
          break;
        case 'failed_retrying':
          bucket.failed += 1;
          totals.failed += 1;
          break;
        case 'dead':
          bucket.dead += 1;
          totals.dead += 1;
          break;
        case 'queued':
          bucket.queued += 1;
          totals.queued += 1;
          break;
        default:
          // 'none' or unrecognized statuses don't contribute to any bucket.
          break;
      }
    }

    return {
      bucketSize: 'hour',
      windowHours: cappedHours,
      generatedAt: now.toISOString(),
      buckets,
      totals,
    };
  }

  async getIntegrationStatus(tenantId: string) {
    const db = getDatabase();
    const [tenant, productCount] = await Promise.all([
      db.tenant.findUnique({ where: { id: tenantId } }),
      db.product.count({ where: { tenantId } }),
    ]);

    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    const config = (tenant.config ?? {}) as Record<string, unknown>;
    const wooConfig = (config['woocommerce'] ?? {}) as {
      url?: string;
      consumerKey?: string;
      consumerSecret?: string;
    };
    const wooSiteUrl = wooConfig.url ?? tenant.siteUrl ?? null;

    return {
      platform: tenant.platform,
      siteUrl: wooSiteUrl,
      productCount,
      woocommerce: {
        connected: !!(wooConfig.consumerKey && wooConfig.consumerSecret),
        siteUrl: wooSiteUrl,
      },
    };
  }

  /**
   * Re-discover the tenant's WooCommerce order-status display labels from
   * their live store and persist them. Used by the dashboard "Refresh from
   * store" action. Surfaces store-unreachable / auth failures to the caller
   * (unlike the fire-and-forget background path). Admin-gated at the route.
   */
  async refreshWooStatusLabels(
    tenantId: string,
  ): Promise<{ statusLabels: Record<string, string>; updatedAt: string | null }> {
    const db = getDatabase();
    const tenant = await db.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    const config = (tenant.config ?? {}) as Record<string, unknown>;
    const woo = config['woocommerce'] as
      | { url?: string; consumerKey?: string; consumerSecret?: string }
      | undefined;
    if (!woo?.consumerKey || !woo?.consumerSecret) {
      throw new AppError(
        'WooCommerce is not connected',
        400,
        'WOOCOMMERCE_NOT_CONNECTED',
      );
    }

    try {
      const statusLabels = await new WcStatusLabelsService().discoverOrThrow(tenantId, {
        url: woo.url ?? tenant.siteUrl ?? '',
        consumerKey: woo.consumerKey,
        consumerSecret: woo.consumerSecret,
      });
      return { statusLabels, updatedAt: new Date().toISOString() };
    } catch {
      // Don't leak adapter internals (URLs, auth) to the dashboard.
      throw new AppError(
        'Could not reach your WooCommerce store. Check the site is up and the API credentials are valid.',
        502,
        'WOOCOMMERCE_DISCOVERY_FAILED',
      );
    }
  }
}
