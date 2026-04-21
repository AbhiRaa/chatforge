import { Router } from 'express';
import { requireAuth, requireOwnerOrAbove, requireAdminOrAbove } from '../../middleware/index.js';
import { OnboardingController } from './onboarding.controller.js';
import { OnboardingService } from './onboarding.service.js';
import { ApiKeyService } from '../api-key/api-key.service.js';

export function createOnboardingRouter(): Router {
  const router = Router();
  const onboardingService = new OnboardingService();
  const apiKeyService = new ApiKeyService();
  const controller = new OnboardingController(onboardingService, apiKeyService);

  router.use(requireAuth);

  // Tenant onboarding — owner only
  router.post('/onboard', requireOwnerOrAbove, (req, res, next) => {
    controller.onboard(req, res).catch(next);
  });

  // API key management — admin+ per the 2026-04-22 role-model decision.
  // Matrix: owner + admin can create/revoke; member + viewer cannot.
  router.get('/api-keys', requireAdminOrAbove, (req, res, next) => {
    controller.listApiKeys(req, res).catch(next);
  });

  router.post('/api-keys', requireAdminOrAbove, (req, res, next) => {
    controller.createApiKey(req, res).catch(next);
  });

  router.delete('/api-keys/:id', requireAdminOrAbove, (req, res, next) => {
    controller.revokeApiKey(req, res).catch(next);
  });

  router.post('/api-keys/:id/rotate', requireAdminOrAbove, (req, res, next) => {
    controller.rotateApiKey(req, res).catch(next);
  });

  router.patch('/api-keys/:id', requireAdminOrAbove, (req, res, next) => {
    controller.renameApiKey(req, res).catch(next);
  });

  return router;
}
