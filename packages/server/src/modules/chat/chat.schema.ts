import { z } from 'zod';

export const SendMessageSchema = z.object({
  message: z.string().min(1).max(4000),
  sessionId: z.string().uuid().optional(),
  visitorId: z.string().min(1),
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
