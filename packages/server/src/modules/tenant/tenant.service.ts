import type { CreateTenantInput, UpdateTenantInput } from './tenant.schema.js';

export class TenantService {
  async create(_input: CreateTenantInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async getById(_id: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async update(_id: string, _input: UpdateTenantInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async delete(_id: string): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }
}
