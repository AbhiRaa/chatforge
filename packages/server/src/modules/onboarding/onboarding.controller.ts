import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { OnboardingService } from './onboarding.service.js';
import { OnboardTenantSchema } from './onboarding.schema.js';
import { ApiKeyService } from '../api-key/api-key.service.js';

export class OnboardingController {
  constructor(
    private readonly onboardingService: OnboardingService,
    private readonly apiKeyService: ApiKeyService,
  ) {}

  async onboard(req: Request, res: Response): Promise<void> {
    const input = OnboardTenantSchema.parse(req.body);
    const result = await this.onboardingService.onboard(input);
    res.status(HTTP_STATUS.CREATED).json(result);
  }

  async listApiKeys(req: Request, res: Response): Promise<void> {
    const tenantId = req.user!.tenantId;
    const keys = await this.apiKeyService.listByTenant(tenantId);
    res.status(HTTP_STATUS.OK).json(keys);
  }

  async createApiKey(req: Request, res: Response): Promise<void> {
    const tenantId = req.user!.tenantId;
    const { type, label } = req.body as { type: string; label?: string };

    if (!type || !['publishable', 'secret'].includes(type)) {
      res.status(HTTP_STATUS.BAD_REQUEST).json({ error: 'type must be "publishable" or "secret"' });
      return;
    }

    const result = await this.apiKeyService.create({
      tenantId,
      type: type as 'publishable' | 'secret',
      label,
    });

    res.status(HTTP_STATUS.CREATED).json({
      id: result.key.id,
      type: result.key.type,
      keyPrefix: result.key.keyPrefix,
      label: result.key.label,
      key: result.plaintext,
    });
  }

  async revokeApiKey(req: Request, res: Response): Promise<void> {
    const tenantId = req.user!.tenantId;
    const keyId = String(req.params['id']);

    await this.apiKeyService.revoke(tenantId, keyId);
    res.status(HTTP_STATUS.OK).json({ message: 'API key revoked' });
  }

  async rotateApiKey(req: Request, res: Response): Promise<void> {
    const tenantId = req.user!.tenantId;
    const keyId = String(req.params['id']);

    const result = await this.apiKeyService.rotate(tenantId, keyId);
    res.status(HTTP_STATUS.OK).json({
      id: result.key.id,
      type: result.key.type,
      keyPrefix: result.key.keyPrefix,
      label: result.key.label,
      key: result.plaintext,
    });
  }
}
