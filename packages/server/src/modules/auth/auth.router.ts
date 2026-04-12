import { Router } from 'express';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { createRateLimiter } from '../../middleware/rate-limit.js';

export function createAuthRouter(): Router {
  const router = Router();
  const service = new AuthService();
  const controller = new AuthController(service);

  // Strict rate limits on auth endpoints to prevent brute-force attacks
  const authLimiter = createRateLimiter(60_000, 5);     // 5 req/min for login/register
  const refreshLimiter = createRateLimiter(60_000, 10);  // 10 req/min for refresh
  const forgotPasswordLimiter = createRateLimiter(3_600_000, 3); // 3 req/hour for forgot-password

  router.post('/login', authLimiter, (req, res, next) => {
    controller.login(req, res).catch(next);
  });

  router.post('/register', authLimiter, (req, res, next) => {
    controller.register(req, res).catch(next);
  });

  router.post('/refresh', refreshLimiter, (req, res, next) => {
    controller.refreshToken(req, res).catch(next);
  });

  router.post('/forgot-password', forgotPasswordLimiter, (req, res, next) => {
    controller.forgotPassword(req, res).catch(next);
  });

  router.post('/reset-password', (req, res, next) => {
    controller.resetPassword(req, res).catch(next);
  });

  return router;
}
