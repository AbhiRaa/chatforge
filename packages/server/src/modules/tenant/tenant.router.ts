import { Router } from 'express';
import {
  requireAuth,
  requireOwnerOrAbove,
  requireAdminOrAbove,
  requireViewerOrAbove,
  requireActiveTenant,
} from '../../middleware/index.js';
import { TenantController } from './tenant.controller.js';
import { TenantService } from './tenant.service.js';

export function createTenantRouter(): Router {
  const router = Router();
  const service = new TenantService();
  const controller = new TenantController(service);

  router.use(requireAuth);

  // Routes that MUST be reachable during the 7-day grace period — the owner
  // needs to read the deletion status (banner) and call restore to undo a
  // delete. Declared BEFORE requireActiveTenant so they bypass the guard.
  // Viewer can read deletion status — the banner renders for every user on a
  // soft-deleted tenant, not just owner/admin (the owner's access token is
  // still valid for up to 15 min after the refresh-token wipe, and viewers
  // embedded in that session deserve the same notice).
  router.get('/:id/deletion-status', requireViewerOrAbove, (req, res, next) => {
    controller.deletionStatus(req, res).catch(next);
  });

  router.post('/:id/restore', requireOwnerOrAbove, (req, res, next) => {
    controller.restore(req, res).catch(next);
  });

  // From here on, every tenant route requires an active (not soft-deleted)
  // tenant. A soft-deleted tenant returns 404 at this layer — exposed as
  // "not found" so the existence isn't leaked.
  router.use(requireActiveTenant);

  router.get('/', requireAdminOrAbove, (req, res, next) => {
    controller.list(req, res).catch(next);
  });

  router.post('/', requireOwnerOrAbove, (req, res, next) => {
    controller.create(req, res).catch(next);
  });

  // Viewer-readable so Settings / Integrations / Members pages can hydrate
  // tenant config. Writes below stay owner-only.
  router.get('/:id', requireViewerOrAbove, (req, res, next) => {
    controller.getById(req, res).catch(next);
  });

  router.patch('/:id', requireOwnerOrAbove, (req, res, next) => {
    controller.update(req, res).catch(next);
  });

  router.delete('/:id', requireOwnerOrAbove, (req, res, next) => {
    controller.delete(req, res).catch(next);
  });

  return router;
}
