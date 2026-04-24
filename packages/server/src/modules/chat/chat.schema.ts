import { z } from 'zod';

export const SendMessageSchema = z.object({
  message: z.string().min(1).max(4000),
  sessionId: z.string().uuid().optional(),
  visitorId: z.string().min(1).max(128),
  customerData: z.object({
    id: z.number().optional(),
    email: z.string().email().optional(),
    firstName: z.string().max(100).optional(),
    lastName: z.string().max(100).optional(),
    phone: z.string().max(20).optional(),
  }).optional(),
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

export const MessageFeedbackSchema = z.object({
  rating: z.union([z.literal(1), z.literal(-1)]),
});

export const RecordVisitSchema = z.object({
  sessionId: z.string().min(1).max(128).optional(),
});

export type RecordVisitInput = z.infer<typeof RecordVisitSchema>;

export type MessageFeedbackInput = z.infer<typeof MessageFeedbackSchema>;

export const MessageFeedbackParamsSchema = z.object({
  messageId: z.string().uuid(),
});

export const CaptureLeadSchema = z.object({
  email: z.string().email().optional(),
  name: z.string().optional(),
  phone: z.string().optional(),
  conversationId: z.string().uuid().optional(),
  interestedProduct: z.string().optional(),
  visitorId: z.string().optional(),
  type: z.enum(['warm', 'contact', 'customer', 'b2b']).optional(),
  productInterests: z.array(z.string()).optional(),
});

export type CaptureLeadInput = z.infer<typeof CaptureLeadSchema>;

export const FormResponseParamsSchema = z.object({
  messageId: z.string().uuid(),
});

/**
 * Shape of the body POSTed by the widget when a visitor submits the inline
 * contact-form. Client-side validation is a UX nicety; this schema is the
 * trust boundary. Per-field constraints intentionally leave detailed format
 * checks (phone E.164, email regex) to `lead-intel.validators` so the
 * widget-path scanner and this endpoint stay in lockstep.
 *
 * `visitorId` is required so the server-side Lead upsert dedupes across
 * browsers/sessions via the same path LeadService.capture already uses.
 */
export const FormResponseBodySchema = z.object({
  visitorId: z.string().min(1).max(128),
  values: z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().max(100).optional(),
    email: z.string().trim().max(254),
    phone: z.string().trim().max(30),
  }),
});

export type FormResponseInput = z.infer<typeof FormResponseBodySchema>;
