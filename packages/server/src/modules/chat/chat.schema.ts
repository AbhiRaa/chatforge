import { z } from 'zod';

export const SendMessageSchema = z.object({
  conversationId: z.string().uuid().optional(),
  sessionId: z.string().min(1),
  message: z.string().min(1).max(4000),
});

export type SendMessageInput = z.infer<typeof SendMessageSchema>;

export const GetConversationSchema = z.object({
  conversationId: z.string().uuid(),
});

export type GetConversationInput = z.infer<typeof GetConversationSchema>;
