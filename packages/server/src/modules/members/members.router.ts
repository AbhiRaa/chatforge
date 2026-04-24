import { Router } from 'express';
import { requireAdminOrAbove } from '../../middleware/index.js';
import { MembersController } from './members.controller.js';
import { MembersService } from './members.service.js';

/**
 * Mounted under /api/admin/members by the admin router. The admin router
 * already enforces requireAuth + requireViewerOrAbove + requireActiveTenant,
 * so each route here only adds the per-operation gate (admin+ for every
 * write). Role-hierarchy rules (admin can't invite admin, etc.) live in the
 * service layer so they apply identically no matter which endpoint hits them.
 */
export function createMembersRouter(): Router {
  const router = Router();
  const controller = new MembersController(new MembersService());

  // GET — active members + pending invites. Viewer-readable via the parent
  // gate; no further restriction.
  router.get('/', (req, res, next) => {
    controller.list(req, res).catch(next);
  });

  router.post('/invite', requireAdminOrAbove, (req, res, next) => {
    controller.invite(req, res).catch(next);
  });

  router.post('/invites/:id/resend', requireAdminOrAbove, (req, res, next) => {
    controller.resendInvite(req, res).catch(next);
  });

  router.post('/invites/:id/revoke', requireAdminOrAbove, (req, res, next) => {
    controller.revokeInvite(req, res).catch(next);
  });

  router.patch('/invites/:id', requireAdminOrAbove, (req, res, next) => {
    controller.updateInvite(req, res).catch(next);
  });

  router.delete('/:userId', requireAdminOrAbove, (req, res, next) => {
    controller.removeMember(req, res).catch(next);
  });

  router.patch('/:userId', requireAdminOrAbove, (req, res, next) => {
    controller.updateMember(req, res).catch(next);
  });

  return router;
}
