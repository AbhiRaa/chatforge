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
  agentTakenOverAt: z.date().nullable().optional(),
});

export type Conversation = z.infer<typeof ConversationSchema>;

// Structured ChatMessage.metadata variants. The DB column is untyped JSON,
// but these shapes are the wire contract between server, widget, and
// dashboard. A consumer switches on `type` (for contact-form rows) or
// `source` (for agent replies); absence of both means a bot message.

export type ContactFormField = 'firstName' | 'lastName' | 'email' | 'phone';

export interface ContactFormPromptMetadata {
  type: 'contact-form';
  state: 'pending' | 'submitted';
  fields: ContactFormField[];
  required: ContactFormField[];
  /** Values we already know from the Lead row — widget pre-fills these. */
  prefilled?: Partial<Record<ContactFormField, string>>;
}

export interface ContactFormResponseMetadata {
  type: 'contact-form-response';
  /** ChatMessage.id of the prompt this receipt answers. */
  parentMessageId: string;
  values: Partial<Record<ContactFormField, string>>;
}

export interface HumanReplyMetadata {
  source: 'human_reply';
  agentUserId: string;
  /** Agent display name snapshot at send time; survives agent rename. */
  agentName: string;
}
