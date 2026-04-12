import { generateId } from '@chatforge/core';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { enqueueWebhook } from './webhook.worker.js';

const logger = pino({ name: 'lead-service' });

export interface CaptureLeadInput {
  tenantId: string;
  conversationId?: string;
  email: string;
  name?: string;
  phone?: string;
  interestedProduct?: string;
  webhookUrl?: string;
}

export class LeadService {
  async capture(input: CaptureLeadInput) {
    const db = getDatabase();

    // Check for existing lead with same email+tenant
    const existing = await db.lead.findFirst({
      where: { email: input.email, tenantId: input.tenantId },
    });

    if (existing) {
      // Update with new conversation/product info if provided
      const updated = await db.lead.update({
        where: { id: existing.id },
        data: {
          ...(input.conversationId ? { conversationId: input.conversationId } : {}),
          ...(input.interestedProduct ? { interestedProduct: input.interestedProduct } : {}),
          ...(input.name ? { name: input.name } : {}),
          ...(input.phone ? { phone: input.phone } : {}),
        },
      });

      // Enqueue webhook if not already pushed
      if (!existing.webhookPushed && input.webhookUrl) {
        await this.enqueueWebhookDelivery(input.webhookUrl, updated);
      }

      return updated;
    }

    const lead = await db.lead.create({
      data: {
        id: generateId(),
        tenantId: input.tenantId,
        conversationId: input.conversationId ?? null,
        email: input.email,
        name: input.name ?? null,
        phone: input.phone ?? null,
        interestedProduct: input.interestedProduct ?? null,
        source: 'chat',
      },
    });

    // Enqueue webhook if configured
    if (input.webhookUrl) {
      await this.enqueueWebhookDelivery(input.webhookUrl, lead);
    }

    return lead;
  }

  async list(tenantId: string, limit: number = 50, offset: number = 0) {
    const db = getDatabase();

    const [leads, total] = await Promise.all([
      db.lead.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      db.lead.count({ where: { tenantId } }),
    ]);

    return { leads, total };
  }

  private async enqueueWebhookDelivery(
    webhookUrl: string,
    lead: { id: string; email: string; name: string | null; phone: string | null; interestedProduct: string | null },
  ): Promise<void> {
    try {
      await enqueueWebhook({
        leadId: lead.id,
        webhookUrl,
        lead: {
          id: lead.id,
          email: lead.email,
          name: lead.name,
          phone: lead.phone,
          interestedProduct: lead.interestedProduct,
        },
      });
      logger.info({ leadId: lead.id, webhookUrl }, 'Webhook delivery enqueued');
    } catch (error) {
      logger.error({ leadId: lead.id, webhookUrl, error }, 'Failed to enqueue webhook delivery');
    }
  }
}
