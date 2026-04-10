import type { Request, Response } from 'express';
import { HTTP_STATUS } from '@chatforge/core';
import { AuthService } from './auth.service.js';
import { LoginSchema, RegisterSchema, RefreshTokenSchema } from './auth.schema.js';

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
}
