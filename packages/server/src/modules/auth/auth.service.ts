import type { LoginInput, RegisterInput, RefreshTokenInput } from './auth.schema.js';

export class AuthService {
  async login(_tenantId: string, _input: LoginInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async register(_tenantId: string, _input: RegisterInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async refreshToken(_input: RefreshTokenInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }
}
