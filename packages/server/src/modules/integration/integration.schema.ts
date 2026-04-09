import { z } from 'zod';

export const TriggerSyncSchema = z.object({
  tenantId: z.string().uuid().optional(),
});
export type TriggerSyncInput = z.infer<typeof TriggerSyncSchema>;

export const GetJobSchema = z.object({
  jobId: z.string(),
});
export type GetJobInput = z.infer<typeof GetJobSchema>;
