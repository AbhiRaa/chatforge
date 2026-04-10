import { generateId } from '@chatforge/core';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { validateOutboundUrl } from '../../lib/url-guard.js';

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

      // Push to webhook if not already pushed
      if (!existing.webhookPushed && input.webhookUrl) {
        await this.pushToWebhook(input.webhookUrl, updated);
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

    // Push to webhook if configured
    if (input.webhookUrl) {
      await this.pushToWebhook(input.webhookUrl, lead);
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

  private async pushToWebhook(
    url: string,
    lead: { id: string; email: string; name: string | null; phone: string | null; interestedProduct: string | null },
  ): Promise<void> {
    const db = getDatabase();

    try {
      await validateOutboundUrl(url);

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'lead_captured',
          lead: {
            id: lead.id,
            email: lead.email,
            name: lead.name,
            phone: lead.phone,
            interestedProduct: lead.interestedProduct,
          },
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (response.ok) {
        await db.lead.update({
          where: { id: lead.id },
          data: { webhookPushed: true },
        });
      } else {
        logger.warn({ leadId: lead.id, status: response.status }, 'Webhook push failed');
      }
    } catch (error) {
      logger.error({ leadId: lead.id, error }, 'Webhook push error');
    }
  }
}
