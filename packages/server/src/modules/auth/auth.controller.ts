import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { getAuthUser } from '../../lib/request-context.js';
import { AuthService } from './auth.service.js';
import {
  LoginSchema,
  RegisterSchema,
  RefreshTokenSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  ChangePasswordSchema,
} from './auth.schema.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  async login(req: Request, res: Response): Promise<void> {
    const input = LoginSchema.parse(req.body);
    const result = await this.authService.login(input);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async register(req: Request, res: Response): Promise<void> {
    const input = RegisterSchema.parse(req.body);
    const result = await this.authService.register(input);
    res.status(HTTP_STATUS.CREATED).json(result);
  }

  async refreshToken(req: Request, res: Response): Promise<void> {
    const input = RefreshTokenSchema.parse(req.body);
    const result = await this.authService.refreshToken(input);
    res.status(HTTP_STATUS.OK).json(result);
  }

  async forgotPassword(req: Request, res: Response): Promise<void> {
    const input = ForgotPasswordSchema.parse(req.body);
    await this.authService.requestPasswordReset(input);
    // Always return success to avoid leaking whether user/tenant exists
    res.status(HTTP_STATUS.OK).json({ message: 'If the email is registered, a reset link has been sent.' });
  }

  async resetPassword(req: Request, res: Response): Promise<void> {
    const input = ResetPasswordSchema.parse(req.body);
    await this.authService.resetPassword(input);
    res.status(HTTP_STATUS.OK).json({ message: 'Password has been reset successfully.' });
  }

  async changePassword(req: Request, res: Response): Promise<void> {
    const user = getAuthUser(req);
    const input = ChangePasswordSchema.parse(req.body);
    await this.authService.changePassword(user.userId, input);
    res.status(HTTP_STATUS.OK).json({ message: 'Password updated.' });
  }
}
