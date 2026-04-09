import { z } from 'zod';

export const MessageRoleSchema = z.enum(['user', 'assistant', 'system']);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

export const ChatMessageSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  role: MessageRoleSchema,
  content: z.string(),
  metadata: z.record(z.unknown()).default({}),
  createdAt: z.date(),
});

export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ConversationSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  visitorId: z.string(),
  metadata: z.record(z.unknown()).default({}),
  startedAt: z.date(),
  endedAt: z.date().nullable().optional(),
});

export type Conversation = z.infer<typeof ConversationSchema>;
