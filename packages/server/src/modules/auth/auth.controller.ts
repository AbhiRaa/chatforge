import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { LoginSchema, RegisterSchema, RefreshTokenSchema } from './auth.schema.js';

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  async login(req: Request, res: Response): Promise<void> {
    const input = LoginSchema.parse(req.body);
    const tenantId = String(req.params['tenantId']);
    await this.authService.login(tenantId, input);
    res.status(200).json({ ok: true });
  }

  async register(req: Request, res: Response): Promise<void> {
    const input = RegisterSchema.parse(req.body);
    const tenantId = String(req.params['tenantId']);
    await this.authService.register(tenantId, input);
    res.status(201).json({ ok: true });
  }

  async refreshToken(req: Request, res: Response): Promise<void> {
    const input = RefreshTokenSchema.parse(req.body);
    await this.authService.refreshToken(input);
    res.status(200).json({ ok: true });
  }
}
