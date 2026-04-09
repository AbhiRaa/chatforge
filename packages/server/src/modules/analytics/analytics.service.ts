import type { TrackEventInput, GetAnalyticsInput } from './analytics.schema.js';

export class AnalyticsService {
  async track(_tenantId: string, _input: TrackEventInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }

  async query(_tenantId: string, _input: GetAnalyticsInput): Promise<void> {
    // TODO: implement
    throw new Error('Not implemented');
  }
}
