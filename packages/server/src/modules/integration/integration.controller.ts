import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';

import { getTenantId } from '../../lib/request-context.js';
import { getDatabase } from '../../config/database.js';
import { getQueue, QUEUE_NAMES } from '../../lib/queue/index.js';
import { triggerProductSync } from './sync.worker.js';
import { triggerContentSync, type ContentSyncCadence } from './content-sync.worker.js';
import type { WooCommerceConfig } from './woocommerce.adapter.js';
import { testWooCommerceConnection } from './integration.test-connection.js';
import { WooCommerceConfigSchema } from '../tenant/tenant.schema.js';

export class IntegrationController {
  async triggerSync(_req: Request, res: Response): Promise<void> {
    const tenantId = getTenantId(res);

    const db = getDatabase();
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, platform: true, siteUrl: true, config: true },
    });

    if (!tenant) {
      res.status(HTTP_STATUS.NOT_FOUND).json({ error: 'Tenant not found' });
      return;
    }

    if (tenant.platform !== 'WOOCOMMERCE') {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'Tenant is not a WooCommerce store' });
      return;
    }

    const config = tenant.config as Record<string, unknown>;
    const wooConfig = config['woocommerce'] as WooCommerceConfig | undefined;

    if (!wooConfig?.consumerKey) {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'WooCommerce not configured for tenant' });
      return;
    }

    const jobId = await triggerProductSync(tenantId);

    res.status(HTTP_STATUS.OK).json({
      message: 'Product sync triggered',
      jobId,
      tenantId,
    });
  }

  async triggerContentSync(req: Request, res: Response): Promise<void> {
    const tenantId = getTenantId(res);

    const db = getDatabase();
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, platform: true, config: true },
    });

    if (!tenant) {
      res.status(HTTP_STATUS.NOT_FOUND).json({ error: 'Tenant not found' });
      return;
    }

    if (tenant.platform !== 'WOOCOMMERCE') {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'Tenant is not a WooCommerce store' });
      return;
    }

    const config = tenant.config as Record<string, unknown>;
    const wooConfig = config['woocommerce'] as WooCommerceConfig | undefined;

    if (!wooConfig?.consumerKey) {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'WooCommerce not configured for tenant' });
      return;
    }

    const requested = (req.body?.cadence ?? req.query.cadence) as string | undefined;
    const cadence: ContentSyncCadence = requested === 'weekly' ? 'weekly' : 'daily';

    const jobId = await triggerContentSync(tenantId, cadence);

    res.status(HTTP_STATUS.OK).json({
      message: `Content sync (${cadence}) triggered`,
      jobId,
      tenantId,
      cadence,
    });
  }

  async testConnection(req: Request, res: Response): Promise<void> {
    const parsed = WooCommerceConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: `Invalid WooCommerce config: ${message}` });
      return;
    }
    if (parsed.data === null) {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'WooCommerce config required' });
      return;
    }

    const result = await testWooCommerceConnection(parsed.data);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async getJobs(_req: Request, res: Response): Promise<void> {
    const queue = getQueue(QUEUE_NAMES.PRODUCT_SYNC);

    const [waiting, active, completed, failed] = await Promise.all([
      queue.getJobs(['waiting'], 0, 20),
      queue.getJobs(['active'], 0, 20),
      queue.getJobs(['completed'], 0, 20),
      queue.getJobs(['failed'], 0, 20),
    ]);

    const mapJob = (job: { id?: string | null; name: string; data: unknown; timestamp: number; finishedOn?: number; failedReason?: string }) => ({
      id: job.id,
      name: job.name,
      data: job.data,
      timestamp: job.timestamp,
      finishedOn: job.finishedOn,
      failedReason: job.failedReason,
    });

    res.status(HTTP_STATUS.OK).json({
      waiting: waiting.map(mapJob),
      active: active.map(mapJob),
      completed: completed.map(mapJob),
      failed: failed.map(mapJob),
    });
  }
}
