import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import pino from 'pino';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { getEmailProvider } from '../email/email.module.js';
import { resolveEmailConfig } from '../email/resolve-email-config.js';
import { passwordResetTemplate } from '../email/templates/index.js';

const logger = pino({ name: 'auth-service' });
import type {
  LoginInput,
  RegisterInput,
  RefreshTokenInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  ChangePasswordInput,
} from './auth.schema.js';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    tenantId: string;
  };
}

export interface JwtPayload {
  userId: string;
  tenantId: string;
  role: string;
}

const SALT_ROUNDS = 12;

export class AuthService {
  async login(input: LoginInput): Promise<AuthTokens> {
    const db = getDatabase();

    const tenant = await db.tenant.findUnique({
      where: { slug: input.tenantSlug },
    });

    if (!tenant) {
      throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    const user = await db.user.findUnique({
      where: { email_tenantId: { email: input.email, tenantId: tenant.id } },
    });

    if (!user) {
      throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    const validPassword = await bcrypt.compare(input.password, user.password);
    if (!validPassword) {
      throw new AppError('Invalid credentials', 401, 'INVALID_CREDENTIALS');
    }

    return this.generateTokens(user.id, tenant.id, user.role, {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: tenant.id,
    });
  }

  async register(input: RegisterInput): Promise<AuthTokens> {
    const db = getDatabase();

    const tenant = await db.tenant.findUnique({
      where: { slug: input.tenantSlug },
    });

    if (!tenant) {
      throw new AppError('Tenant not found', 404, 'TENANT_NOT_FOUND');
    }

    const existing = await db.user.findUnique({
      where: { email_tenantId: { email: input.email, tenantId: tenant.id } },
    });

    if (existing) {
      throw new AppError('Email already registered', 409, 'EMAIL_ALREADY_REGISTERED');
    }

    const hashedPassword = await bcrypt.hash(input.password, SALT_ROUNDS);

    const hasUsers = await db.user.count({ where: { tenantId: tenant.id } });
    const role = hasUsers === 0 ? 'owner' : 'member';

    const user = await db.user.create({
      data: {
        id: generateId(),
        email: input.email,
        name: input.name,
        password: hashedPassword,
        role: role as 'owner' | 'admin' | 'member' | 'viewer',
        tenantId: tenant.id,
      },
    });

    return this.generateTokens(user.id, tenant.id, user.role, {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: tenant.id,
    });
  }

  async refreshToken(input: RefreshTokenInput): Promise<AuthTokens> {
    const db = getDatabase();

    const tokenHash = crypto.createHash('sha256').update(input.refreshToken).digest('hex');

    // Look up by hash first (new tokens), fall back to plain token (legacy sessions)
    let storedToken = await db.refreshToken.findFirst({
      where: { tokenHash },
      include: { user: true },
    });

    if (!storedToken) {
      storedToken = await db.refreshToken.findUnique({
        where: { token: input.refreshToken },
        include: { user: true },
      });
    }

    if (!storedToken || storedToken.expiresAt < new Date()) {
      if (storedToken) {
        await db.refreshToken.delete({ where: { id: storedToken.id } });
      }
      throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
    }

    await db.refreshToken.delete({ where: { id: storedToken.id } });

    const { user } = storedToken;

    return this.generateTokens(user.id, user.tenantId, user.role, {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: user.tenantId,
    });
  }

  async requestPasswordReset(input: ForgotPasswordInput): Promise<void> {
    const db = getDatabase();
    const env = parseEnv();

    const tenant = await db.tenant.findUnique({
      where: { slug: input.tenantSlug },
    });

    if (!tenant) {
      // Return silently to avoid leaking whether tenant/email exist
      return;
    }

    const user = await db.user.findUnique({
      where: { email_tenantId: { email: input.email, tenantId: tenant.id } },
    });

    if (!user) {
      // Return silently to avoid leaking whether tenant/email exist
      return;
    }

    // Invalidate any existing reset tokens for this user
    await db.passwordReset.deleteMany({ where: { userId: user.id } });

    const token = crypto.randomUUID();
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await db.passwordReset.create({
      data: {
        id: generateId(),
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    const resetLink = `${env.API_BASE_URL}/reset-password?token=${token}`;

    const vars = { userName: user.name, resetLink };
    const sender = resolveEmailConfig(tenant, 'admin');

    try {
      await getEmailProvider().send({
        to: { email: user.email, name: user.name },
        from: sender.from,
        subject: passwordResetTemplate.subject(vars),
        text: passwordResetTemplate.text(vars),
        html: passwordResetTemplate.html(vars),
        tags: [passwordResetTemplate.id],
      });
    } catch (err) {
      // Password-reset deliverability failure MUST NOT surface a distinct
      // error to the caller — a "email couldn't be sent" response would let
      // an attacker probe which tenant+email combinations exist. The token
      // row is already persisted so the user can retry from the UI.
      logger.warn(
        { err, userId: user.id, tenantId: tenant.id },
        'auth.password_reset.email_failed',
      );
    }
  }

  async changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
    const db = getDatabase();

    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });

    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    const valid = await bcrypt.compare(input.currentPassword, user.password);
    if (!valid) {
      throw new AppError('Current password is incorrect', 401, 'INVALID_PASSWORD');
    }

    if (input.newPassword === input.currentPassword) {
      throw new AppError(
        'New password must be different from current password',
        400,
        'SAME_AS_CURRENT',
      );
    }

    const hashedPassword = await bcrypt.hash(input.newPassword, SALT_ROUNDS);

    await db.$transaction([
      db.user.update({
        where: { id: userId },
        data: { password: hashedPassword },
      }),
      // Revoke every refresh token for this user so other devices must re-auth.
      // The current session's JWT keeps working until its short-lived expiry.
      db.refreshToken.deleteMany({ where: { userId } }),
    ]);
  }

  /**
   * Mint access+refresh tokens for an already-persisted user. Exposed so the
   * invite-acceptance flow (creates the user, then logs them in) can reuse the
   * same bcrypt-free path without duplicating JWT/refresh-token plumbing.
   */
  async issueTokensForUser(user: {
    id: string;
    email: string;
    name: string;
    role: string;
    tenantId: string;
  }): Promise<AuthTokens> {
    return this.generateTokens(user.id, user.tenantId, user.role, user);
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const db = getDatabase();

    const tokenHash = crypto.createHash('sha256').update(input.token).digest('hex');

    const resetRecord = await db.passwordReset.findUnique({
      where: { tokenHash },
    });

    if (!resetRecord || resetRecord.usedAt) {
      throw new AppError('Invalid or expired reset token', 400, 'INVALID_RESET_TOKEN');
    }

    if (resetRecord.expiresAt < new Date()) {
      // Clean up expired token
      await db.passwordReset.delete({ where: { id: resetRecord.id } });
      throw new AppError('Invalid or expired reset token', 400, 'INVALID_RESET_TOKEN');
    }

    const hashedPassword = await bcrypt.hash(input.newPassword, SALT_ROUNDS);

    await db.$transaction([
      db.user.update({
        where: { id: resetRecord.userId },
        data: { password: hashedPassword },
      }),
      db.passwordReset.delete({ where: { id: resetRecord.id } }),
    ]);
  }

  private async generateTokens(
    userId: string,
    tenantId: string,
    role: string,
    user: AuthTokens['user'],
  ): Promise<AuthTokens> {
    const env = parseEnv();
    const db = getDatabase();

    const payload: JwtPayload = { userId, tenantId, role };

    const accessToken = jwt.sign(payload, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN as string,
    } as jwt.SignOptions);

    const refreshToken = crypto.randomBytes(32).toString('hex');
    const refreshTokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
    const refreshExpiresMs = parseDuration(env.REFRESH_TOKEN_EXPIRES_IN);

    await db.refreshToken.create({
      data: {
        id: generateId(),
        token: generateId(), // placeholder for backward compat (token column is still required/unique)
        tokenHash: refreshTokenHash,
        userId,
        expiresAt: new Date(Date.now() + refreshExpiresMs),
      },
    });

    return { accessToken, refreshToken, user };
  }
}

function parseDuration(duration: string): number {
  const match = duration.match(/^(\d+)([smhd])$/);
  if (!match) return 30 * 24 * 60 * 60 * 1000; // default 30 days
  const value = parseInt(match[1]!, 10);
  const unit = match[2];
  switch (unit) {
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    default: return 30 * 24 * 60 * 60 * 1000;
  }
}
