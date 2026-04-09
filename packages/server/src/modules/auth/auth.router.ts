import { Router } from 'express';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

export function createAuthRouter(): Router {
  const router = Router();
  const service = new AuthService();
  const controller = new AuthController(service);

  router.post('/login', (req, res, next) => {
    controller.login(req, res).catch(next);
  });

  router.post('/register', (req, res, next) => {
    controller.register(req, res).catch(next);
  });

  router.post('/refresh', (req, res, next) => {
    controller.refreshToken(req, res).catch(next);
  });

  return router;
}
