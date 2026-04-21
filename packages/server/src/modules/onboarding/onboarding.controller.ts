import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { OnboardingService } from './onboarding.service.js';
import { OnboardTenantSchema } from './onboarding.schema.js';
import { ApiKeyService } from '../api-key/api-key.service.js';
import {
  CreateApiKeySchema,
  RevokeApiKeySchema,
  RotateApiKeySchema,
  UpdateApiKeySchema,
} from '../api-key/api-key.schema.js';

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
    const tenantId = getAuthUser(req).tenantId;
    const keys = await this.apiKeyService.listByTenant(tenantId);
    res.status(HTTP_STATUS.OK).json(keys);
  }

  async createApiKey(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const input = CreateApiKeySchema.parse({ ...req.body, tenantId });

    const result = await this.apiKeyService.create(input);

    res.status(HTTP_STATUS.CREATED).json({
      id: result.key.id,
      type: result.key.type,
      keyPrefix: result.key.keyPrefix,
      label: result.key.label,
      allowedOrigins: result.key.allowedOrigins,
      expiresAt: result.key.expiresAt,
      key: result.plaintext,
    });
  }

  async revokeApiKey(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const { keyId } = RevokeApiKeySchema.parse({ keyId: req.params['id'] });

    await this.apiKeyService.revoke(tenantId, keyId);
    res.status(HTTP_STATUS.OK).json({ message: 'API key revoked' });
  }

  async renameApiKey(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const { keyId } = RotateApiKeySchema.parse({ keyId: req.params['id'] });
    const input = UpdateApiKeySchema.parse(req.body);

    const updated = await this.apiKeyService.update(tenantId, keyId, input);
    res.status(HTTP_STATUS.OK).json(updated);
  }

  async rotateApiKey(req: Request, res: Response): Promise<void> {
    const tenantId = getAuthUser(req).tenantId;
    const { keyId } = RotateApiKeySchema.parse({ keyId: req.params['id'] });

    const result = await this.apiKeyService.rotate(tenantId, keyId);
    res.status(HTTP_STATUS.OK).json({
      id: result.key.id,
      type: result.key.type,
      keyPrefix: result.key.keyPrefix,
      label: result.key.label,
      allowedOrigins: result.key.allowedOrigins,
      expiresAt: result.key.expiresAt,
      key: result.plaintext,
    });
  }
}
