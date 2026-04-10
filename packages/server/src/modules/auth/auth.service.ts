import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import type { LoginInput, RegisterInput, RefreshTokenInput } from './auth.schema.js';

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
      throw createAuthError('Invalid credentials');
    }

    const user = await db.user.findUnique({
      where: { email_tenantId: { email: input.email, tenantId: tenant.id } },
    });

    if (!user) {
      throw createAuthError('Invalid credentials');
    }

    const validPassword = await bcrypt.compare(input.password, user.password);
    if (!validPassword) {
      throw createAuthError('Invalid credentials');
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
      const error = new Error('Tenant not found');
      (error as Error & { statusCode?: number }).statusCode = 404;
      throw error;
    }

    const existing = await db.user.findUnique({
      where: { email_tenantId: { email: input.email, tenantId: tenant.id } },
    });

    if (existing) {
      const error = new Error('Email already registered');
      (error as Error & { statusCode?: number }).statusCode = 409;
      throw error;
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
        role: role as 'owner' | 'admin' | 'member',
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
      throw createAuthError('Invalid or expired refresh token');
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

function createAuthError(message: string): Error & { statusCode: number } {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = 401;
  return error;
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
