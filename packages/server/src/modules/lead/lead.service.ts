import { generateId } from '@chatforge/core';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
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
  type?: 'warm' | 'contact' | 'customer' | 'b2b';
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  tags?: string[];
  source?: string;
  webhookUrl?: string;
  customerData?: {
    wcCustomerId?: number;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
  };
}

const TYPE_RANK: Record<string, number> = { warm: 0, contact: 1, customer: 2, b2b: 3 };
const PRIORITY_RANK: Record<string, number> = { low: 0, normal: 1, high: 2, urgent: 3 };

function promoteType(current: string, incoming: string): string {
  // b2b stays b2b regardless
  if (current === 'b2b' || incoming === 'b2b') return 'b2b';
  return (TYPE_RANK[incoming] ?? 0) > (TYPE_RANK[current] ?? 0) ? incoming : current;
}

function promotePriority(current: string, incoming: string): string {
  return (PRIORITY_RANK[incoming] ?? 0) > (PRIORITY_RANK[current] ?? 0) ? incoming : current;
}

function mergeArrays(existing: string[], incoming: string[]): string[] {
  const set = new Set([...existing, ...incoming]);
  return [...set];
}

export class LeadService {
  async capture(input: CaptureLeadInput) {
    const db = getDatabase();

    // 1. Determine lead type automatically
    let determinedType: string = input.type ?? 'warm';
    if (!input.type) {
      if (input.customerData?.email) {
        determinedType = 'customer';
      } else if (input.tags?.includes('bulk_inquiry')) {
        determinedType = 'b2b';
      } else if (input.email || input.phone) {
        determinedType = 'contact';
      } else {
        determinedType = 'warm';
      }
    }

    const determinedPriority = input.priority ?? 'normal';

    // 2. Performance short-circuit: find existing lead
    //    Look up by visitorId FIRST (this is the current visitor's lead),
    //    then fall back to email (returning user with a new browser/visitor ID).
    let existing: {
      id: string;
      email: string | null;
      phone: string | null;
      name: string | null;
      organization: string | null;
      type: string;
      priority: string;
      tags: string[];
      productInterests: string[];
      interestedProduct: string | null;
      webhookPushed: boolean;
      visitorId: string | null;
    } | null = null;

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

    // Short-circuit: if existing lead is "complete" (has actionable contact info),
    // skip full upsert logic but still merge new productInterests/tags/conversationId.
    // - contact/customer: email + phone are the signals
    // - b2b: organization + (phone OR email) is enough (org may be priority over name)
    const existingIsComplete =
      existing &&
      ((existing.type === 'contact' || existing.type === 'customer') &&
        existing.email &&
        existing.phone)
      || (existing &&
        existing.type === 'b2b' &&
        existing.organization &&
        (existing.email || existing.phone));

    if (existingIsComplete && existing) {
      const newProducts = input.productInterests ?? [];
      const newTags = input.tags ?? [];
      const hasNewData =
        newProducts.length > 0 ||
        newTags.length > 0 ||
        (input.conversationId && input.conversationId !== existing.id);

      if (!hasNewData) return existing;

      return db.lead.update({
        where: { id: existing.id },
        data: {
          ...(input.conversationId ? { conversationId: input.conversationId } : {}),
          ...(input.interestedProduct ? { interestedProduct: input.interestedProduct } : {}),
          productInterests: mergeArrays(existing.productInterests ?? [], newProducts),
          tags: mergeArrays(existing.tags ?? [], newTags),
          type: promoteType(existing.type, determinedType),
          priority: promotePriority(existing.priority, determinedPriority),
        },
      });
    }

    // 3. Upsert logic
    if (existing) {
      // Update/enrich existing lead
      const mergedProductInterests = mergeArrays(
        existing.productInterests ?? [],
        input.productInterests ?? [],
      );
      const mergedTags = mergeArrays(existing.tags ?? [], input.tags ?? []);
      const promotedType = promoteType(existing.type, determinedType);
      const promotedPriority = promotePriority(existing.priority, determinedPriority);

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
          type: promotedType,
          priority: promotedPriority,
          productInterests: mergedProductInterests,
          tags: mergedTags,
        },
      });

      // Enqueue webhook if not already pushed
      if (!existing.webhookPushed && input.webhookUrl) {
        await this.enqueueWebhookDelivery(input.webhookUrl, updated);
      }

      return updated;
    }

    // 4. Create new lead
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
        type: determinedType,
        priority: determinedPriority,
        tags: input.tags ?? [],
        productInterests: input.productInterests ?? [],
        source: input.source ?? 'chat',
      },
    });

    // Enqueue webhook if configured
    if (input.webhookUrl) {
      await this.enqueueWebhookDelivery(input.webhookUrl, lead);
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
    },
  ) {
    const db = getDatabase();

    const where: Record<string, unknown> = { tenantId };
    if (filters?.type) {
      where['type'] = filters.type;
    }
    if (filters?.priority) {
      where['priority'] = filters.priority;
    }
    if (filters?.tag) {
      where['tags'] = { has: filters.tag };
    }

    const [leads, total] = await Promise.all([
      db.lead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      db.lead.count({ where }),
    ]);

    return { leads, total };
  }

  private async enqueueWebhookDelivery(
    webhookUrl: string,
    lead: {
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
    },
  ): Promise<void> {
    try {
      await enqueueWebhook({
        leadId: lead.id,
        webhookUrl,
        lead: {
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
      });
      logger.info({ leadId: lead.id, webhookUrl }, 'Webhook delivery enqueued');
    } catch (error) {
      logger.error({ leadId: lead.id, webhookUrl, error }, 'Failed to enqueue webhook delivery');
    }
  }
}
