import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { TenantService } from './tenant.service.js';
import { CreateTenantSchema, UpdateTenantSchema } from './tenant.schema.js';

export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  async create(req: Request, res: Response): Promise<void> {
    const input = CreateTenantSchema.parse(req.body);
    const tenant = await this.tenantService.create(input);
    res.status(HTTP_STATUS.CREATED).json(tenant);
  }

  async getById(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    if (id !== getAuthUser(req).tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    const tenant = await this.tenantService.getById(id);
    res.status(HTTP_STATUS.OK).json(tenant);
  }

  async list(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const tenant = await this.tenantService.getById(tenantId);
    res.status(HTTP_STATUS.OK).json(tenant ? [tenant] : []);
  }

  async update(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    const auth = getAuthUser(req);
    if (id !== auth.tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    const input = UpdateTenantSchema.parse(req.body);

    // Field-level gating for members (2026-04-22 role-model decision).
    // Member can only save integrations-page fields: config.webhookUrl and
    // config.integrations.*. Workspace identity (name/domain/settings) and
    // other config subsections (woocommerce credentials, timezone, etc.)
    // require admin+. Owner/admin pass through unchanged.
    if (auth.role === 'member') {
      const allowed = assertMemberUpdate(input);
      if (!allowed.ok) {
        res.status(HTTP_STATUS.FORBIDDEN).json({ error: allowed.error });
        return;
      }
    }

    const tenant = await this.tenantService.update(id, input);
    res.status(HTTP_STATUS.OK).json(tenant);
  }

  /**
   * Soft-delete. Sets deletedAt, starts the 7-day grace period, invalidates
   * non-owner sessions, emails owners. Owner role is enforced at the route
   * layer (requireOwnerOrAbove). Tenant-match is enforced here so a route
   * owner can't scope-escalate into another tenant's URL.
   */
  async delete(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    const auth = getAuthUser(req);
    if (id !== auth.tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    if (auth.role !== 'owner') {
      res
        .status(HTTP_STATUS.FORBIDDEN)
        .json({ error: 'Only the tenant owner can delete the workspace' });
      return;
    }
    const result = await this.tenantService.softDelete(id, auth.userId);
    res.status(HTTP_STATUS.OK).json({
      id: result.id,
      deletedAt: result.deletedAt.toISOString(),
      purgeAt: result.purgeAt.toISOString(),
    });
  }

  async restore(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    const auth = getAuthUser(req);
    if (id !== auth.tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    if (auth.role !== 'owner') {
      res
        .status(HTTP_STATUS.FORBIDDEN)
        .json({ error: 'Only the tenant owner can restore the workspace' });
      return;
    }
    await this.tenantService.restore(id);
    res.status(HTTP_STATUS.OK).json({ id, deletedAt: null });
  }

  async deletionStatus(req: Request, res: Response): Promise<void> {
    const id = String(req.params['id']);
    if (id !== getAuthUser(req).tenantId) {
      res.status(HTTP_STATUS.FORBIDDEN).json({ error: 'Access denied' });
      return;
    }
    const status = await this.tenantService.getDeletionStatus(id);
    res.status(HTTP_STATUS.OK).json(
      status
        ? {
            deletedAt: status.deletedAt.toISOString(),
            purgeAt: status.purgeAt.toISOString(),
          }
        : { deletedAt: null, purgeAt: null },
    );
  }
}

/**
 * Member-role allowlist for PATCH /tenants/:id.
 *
 * The Integrations page is the only member-accessible surface that uses this
 * endpoint — it sets `config.webhookUrl` and `config.integrations.*`.
 * Everything else (workspace name/domain, settings, other config subsections
 * like woocommerce credentials or timezone) is admin+ territory.
 */
const ALLOWED_MEMBER_CONFIG_KEYS = new Set(['webhookUrl', 'integrations']);

function assertMemberUpdate(
  input: { name?: unknown; domain?: unknown; settings?: unknown; config?: Record<string, unknown> },
): { ok: true } | { ok: false; error: string } {
  if (input.name !== undefined || input.domain !== undefined || input.settings !== undefined) {
    return {
      ok: false,
      error: 'Only admins can change workspace name, domain, or settings',
    };
  }
  const config = input.config;
  if (!config) {
    // No-op PATCH is allowed; nothing member-sensitive to check.
    return { ok: true };
  }
  for (const key of Object.keys(config)) {
    if (!ALLOWED_MEMBER_CONFIG_KEYS.has(key)) {
      return {
        ok: false,
        error: `Only admins can change tenant.config.${key}`,
      };
    }
  }
  return { ok: true };
}
