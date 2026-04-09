import type { Job } from 'bullmq';

export interface IndexingJobData {
  tenantId: string;
  documentId: string;
}

export async function processIndexingJob(_job: Job<IndexingJobData>): Promise<void> {
  // TODO: implement document chunking + embedding pipeline
  throw new Error('Not implemented');
}
