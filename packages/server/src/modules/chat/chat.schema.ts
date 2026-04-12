import { z } from 'zod';

export const SendMessageSchema = z.object({
  message: z.string().min(1).max(4000),
  sessionId: z.string().uuid().optional(),
  visitorId: z.string().min(1).max(128),
});

export type SendMessageInput = z.infer<typeof SendMessageSchema>;

export const GetConversationSchema = z.object({
  conversationId: z.string().uuid(),
});

export type GetConversationInput = z.infer<typeof GetConversationSchema>;

export const ProductSearchSchema = z.object({
  query: z.string().min(1).max(500),
  limit: z.number().int().min(1).max(20).optional().default(5),
});

export type ProductSearchInput = z.infer<typeof ProductSearchSchema>;

export const GetHistorySchema = z.object({
  visitorId: z.string().min(1).max(128),
  sessionId: z.string().uuid().optional(),
});

export type GetHistoryInput = z.infer<typeof GetHistorySchema>;

export const CaptureLeadSchema = z.object({
  email: z.string().email(),
  name: z.string().optional(),
  phone: z.string().optional(),
  conversationId: z.string().uuid().optional(),
  interestedProduct: z.string().optional(),
});

export type CaptureLeadInput = z.infer<typeof CaptureLeadSchema>;
