import type { Job } from 'bullmq';

export interface AnalyticsJobData {
  tenantId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

export async function processAnalyticsJob(_job: Job<AnalyticsJobData>): Promise<void> {
  // TODO: implement analytics aggregation
  throw new Error('Not implemented');
}
