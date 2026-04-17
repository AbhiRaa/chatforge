import { generateId } from '@chatforge/core';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { computeScore, type LlmConfidence } from './lead-scorer.js';
import { enqueueWebhook } from './webhook.worker.js';

const logger = pino({ name: 'lead-service' });

export interface CaptureLeadInput {
  tenantId: string;
  conversationId?: string;
  visitorId?: string;
  email?: string;
  name?: string;
  organization?: string;
  phone?: string;
  interestedProduct?: string;
  productInterests?: string[];
  tags?: string[];
  source?: string;
  webhookUrl?: string;
  /** Signals consumed by the scorer — pass them through from chat.service. */
  bulkInquiry?: boolean;
  quantity?: number | null;
  oosWithContact?: boolean;
  handoffRequested?: boolean;
  exitIntentWithContact?: boolean;
  llmConfidence?: LlmConfidence;
  customerData?: {
    wcCustomerId?: number;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
  };
}

function mergeArrays(existing: string[], incoming: string[]): string[] {
  return [...new Set([...existing, ...incoming])];
}

export interface WebhookPayloadLead {
  id: string;
  email: string | null;
  name: string | null;
  organization?: string | null;
  phone: string | null;
  interestedProduct: string | null;
  type?: string;
  priority?: string;
  tags?: string[];
  productInterests?: string[];
  visitorId?: string | null;
}

/**
 * Build the canonical webhook payload for a lead delivery. Kept as a top-level
 * helper so the admin service (manual retries) and lead service (create path)
 * share a single source of truth for the outgoing shape.
 */
export function buildWebhookPayload(
  lead: WebhookPayloadLead,
  scoring?: { score: number; breakdown: unknown },
) {
  return {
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
    score: scoring?.score,
    scoreBreakdown: scoring?.breakdown,
  };
}

export class LeadService {
  async capture(input: CaptureLeadInput) {
    const db = getDatabase();

    // Find existing lead by visitorId first, then fallback to email.
    let existing = null as Awaited<ReturnType<typeof db.lead.findFirst>> | null;
    if (input.visitorId) {
      existing = await db.lead.findFirst({
        where: { visitorId: input.visitorId, tenantId: input.tenantId },
      });
    }
    if (!existing && input.email) {
      existing = await db.lead.findFirst({
        where: { email: input.email, tenantId: input.tenantId },
      });
    }

    // Merge identity fields: prefer existing non-null, else incoming.
    const mergedEmail = existing?.email ?? input.email ?? null;
    const mergedPhone = existing?.phone ?? input.phone ?? null;
    const mergedName = existing?.name ?? input.name ?? null;
    const mergedOrg = existing?.organization ?? input.organization ?? null;
    const mergedProducts = mergeArrays(
      existing?.productInterests ?? [],
      input.productInterests ?? [],
    );
    const mergedTags = mergeArrays(existing?.tags ?? [], input.tags ?? []);

    // Score using merged identity + per-turn signals.
    const scoring = computeScore({
      email: mergedEmail,
      phone: mergedPhone,
      name: mergedName,
      organization: mergedOrg,
      wcCustomer: !!input.customerData?.email,
      bulkInquiry: input.bulkInquiry ?? false,
      quantity: input.quantity ?? null,
      oosWithContact: input.oosWithContact ?? false,
      productInterestCount: mergedProducts.length,
      handoffRequested: input.handoffRequested ?? false,
      exitIntentWithContact: input.exitIntentWithContact ?? false,
      llmConfidence: input.llmConfidence ?? 'high',
      staleAgeDays: 0,
    });

    if (existing) {
      const updated = await db.lead.update({
        where: { id: existing.id },
        data: {
          ...(input.conversationId ? { conversationId: input.conversationId } : {}),
          ...(input.interestedProduct ? { interestedProduct: input.interestedProduct } : {}),
          ...(input.name && !existing.name ? { name: input.name } : {}),
          ...(input.organization && !existing.organization ? { organization: input.organization } : {}),
          ...(input.phone && !existing.phone ? { phone: input.phone } : {}),
          ...(input.email && !existing.email ? { email: input.email } : {}),
          ...(input.visitorId && !existing.visitorId ? { visitorId: input.visitorId } : {}),
          type: scoring.type as string,
          priority: scoring.priority as string,
          productInterests: mergedProducts,
          tags: mergedTags,
          score: scoring.score,
          scoreBreakdown: scoring.breakdown as unknown as object,
        },
      });

      if (existing.webhookStatus === 'none' && input.webhookUrl) {
        await this.enqueueWebhookDelivery(input.webhookUrl, updated, scoring);
      }
      return updated;
    }

    const lead = await db.lead.create({
      data: {
        id: generateId(),
        tenantId: input.tenantId,
        conversationId: input.conversationId ?? null,
        visitorId: input.visitorId ?? null,
        email: input.email ?? null,
        name: input.name ?? null,
        organization: input.organization ?? null,
        phone: input.phone ?? null,
        interestedProduct: input.interestedProduct ?? null,
        type: scoring.type as string,
        priority: scoring.priority as string,
        tags: input.tags ?? [],
        productInterests: input.productInterests ?? [],
        source: input.source ?? 'chat',
        score: scoring.score,
        scoreBreakdown: scoring.breakdown as unknown as object,
      },
    });

    if (input.webhookUrl) {
      await this.enqueueWebhookDelivery(input.webhookUrl, lead, scoring);
    }
    return lead;
  }

  async list(
    tenantId: string,
    limit: number = 50,
    offset: number = 0,
    filters?: {
      type?: string;
      priority?: string;
      tag?: string;
      minScore?: number;
    },
  ) {
    const db = getDatabase();

    const where: Record<string, unknown> = { tenantId };
    if (filters?.type) where['type'] = filters.type;
    if (filters?.priority) where['priority'] = filters.priority;
    if (filters?.tag) where['tags'] = { has: filters.tag };
    if (filters?.minScore != null) where['score'] = { gte: filters.minScore };

    const [leads, total] = await Promise.all([
      db.lead.findMany({
        where,
        orderBy: [{ score: 'desc' }, { createdAt: 'desc' }],
        take: limit,
        skip: offset,
      }),
      db.lead.count({ where }),
    ]);

    return { leads, total };
  }

  private async enqueueWebhookDelivery(
    webhookUrl: string,
    lead: WebhookPayloadLead,
    scoring?: { score: number; breakdown: unknown },
  ): Promise<void> {
    try {
      await enqueueWebhook({
        leadId: lead.id,
        webhookUrl,
        lead: buildWebhookPayload(lead, scoring),
      });
      logger.info({ leadId: lead.id, webhookUrl }, 'Webhook delivery enqueued');
    } catch (error) {
      logger.error({ leadId: lead.id, webhookUrl, error }, 'Failed to enqueue webhook delivery');
    }
  }
}

// Re-export types so callers pick up LeadType/LeadPriority without reaching into scorer.
export type { LeadType, LeadPriority } from './lead-scorer.js';
