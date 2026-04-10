import { Router } from 'express';
import { requireAuth, requireOwnerOrAbove, requireAdminOrAbove } from '../../middleware/index.js';
import { TenantController } from './tenant.controller.js';
import { TenantService } from './tenant.service.js';

export function createTenantRouter(): Router {
  const router = Router();
  const service = new TenantService();
  const controller = new TenantController(service);

  router.use(requireAuth);

  router.get('/', requireAdminOrAbove, (req, res, next) => {
    controller.list(req, res).catch(next);
  });

  router.post('/', requireOwnerOrAbove, (req, res, next) => {
    controller.create(req, res).catch(next);
  });

  router.get('/:id', requireAdminOrAbove, (req, res, next) => {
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
