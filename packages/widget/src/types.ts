export interface WidgetConfig {
  tenantKey: string;
  apiUrl: string;
  position?: 'bottom-right' | 'bottom-left';
  persistSession?: boolean;
  darkMode?: boolean | 'auto' | 'light' | 'dark';
  locale?: string;
  dir?: 'ltr' | 'rtl';
}

export interface TenantWidgetConfig {
  tenantName: string;
  botName?: string;
  /** Display name for human-reply bubbles. Defaults to `${tenantName} team`. */
  supportTeamName?: string;
  headerTitle?: string;
  theme: WidgetTheme;
  avatar?: string;
  welcomeMessage: string;
  quickActions: string[];
  proactiveTrigger?: ProactiveTriggerConfig;
  darkMode?: 'auto' | 'light' | 'dark';
  showPoweredBy?: boolean;
  handoff?: HandoffConfig;
}

/**
 * Human-reply metadata shape. Mirrors server's HumanReplyMetadata. Widget
 * re-declares locally to stay zero-dependency.
 */
export interface HumanReplyMetadata {
  source: 'human_reply';
  agentUserId: string;
  agentName: string;
}

export interface HandoffConfig {
  enabled: boolean;
  whatsappNumber?: string;
  message?: string;
  buttonText?: string;
}

export interface WidgetTheme {
  primaryColor: string;
  secondaryColor: string;
  fontFamily: string;
  borderRadius: string;
}

export interface ProactiveTriggerConfig {
  message: string;
  delayMs: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  products?: ProductCard[];
  orderTracking?: OrderTrackingCard;
}

/**
 * Display-ready order-tracking payload for the rich order card + package
 * journey timeline. All money/dates are pre-formatted server-side (see
 * order-tracking.service `OrderTrackingCardPayload`); the widget only lays it
 * out. Re-declared locally — the widget is a zero-dependency IIFE.
 */
export interface OrderTrackingCard {
  orderNumber: string;
  statusLabel: string;
  orderedDate: string;
  items: Array<{
    name: string;
    quantity: number;
    total: string;
    options?: Array<{ label: string; value: string }>;
  }>;
  totals: {
    itemsSubtotal: string;
    shipping: string;
    discount?: string;
    taxLines: Array<{ label: string; amount: string }>;
    orderTotal: string;
  };
  payment: { paid: boolean; label: string };
  shipment?: {
    carrier: string;
    trackingNumber?: string;
    status: string;
    estimatedDelivery?: string;
    events: Array<{ message: string; location?: string; timestamp?: string }>;
  };
}

export interface ProductCard {
  id: string;
  name: string;
  price: string;
  salePrice?: string;
  regularPrice?: string;
  image?: string;
  url: string;
  sourceUrl?: string;
  stockStatus?: 'in_stock' | 'out_of_stock' | 'on_backorder';
}

export interface CustomerData {
  id?: number;
  email?: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
}

export interface WidgetState {
  open: boolean;
  messages: ChatMessage[];
  conversationId: string | null;
  sessionId: string;
  visitorId: string;
  isStreaming: boolean;
  unreadCount: number;
  connectionError: boolean;
  customerData: CustomerData | null;
}

export type ContactFormField = 'firstName' | 'lastName' | 'email' | 'phone';

export interface ContactFormPromptMetadata {
  type: 'contact-form';
  state: 'pending' | 'submitted';
  fields: ContactFormField[];
  required: ContactFormField[];
  prefilled?: Partial<Record<ContactFormField, string>>;
}

export interface ContactFormResponseMetadata {
  type: 'contact-form-response';
  parentMessageId: string;
  values: Partial<Record<ContactFormField, string>>;
}

/**
 * Wire shape delivered on the `contactForm` SSE chunk. Matches the server's
 * `ContactFormStreamPayload` but re-declared locally — the widget is a
 * zero-dependency IIFE and can't import from @chatforge/core at build time.
 */
export interface ContactFormPayload {
  messageId: string;
  content: string;
  metadata: ContactFormPromptMetadata;
}

/**
 * Wire shape of a single product on the products SSE chunk. Mirrors the
 * server's chat.controller.ts mapping; tenant-agnostic (price as plain
 * string, no locale formatting). Distinct from the renderer's `ProductCard`
 * because the wire allows nullable fields and stockStatus is a plain
 * string from upstream WooCommerce — the widget normalizes when it
 * attaches the grid.
 */
export interface ServerProductPayload {
  id: string;
  name: string;
  price: string | null;
  description?: string;
  image: string | null;
  url: string;
  sourceUrl?: string;
  stockStatus: string | null;
}

export interface SSEChunk {
  token?: string;
  done?: boolean;
  conversationId?: string;
  /** Server-side ChatMessage id for the assistant response. Present on the done chunk. */
  messageId?: string;
  needsHandoff?: boolean;
  /** Inline contact-form prompt emitted at handoff sites; widget renders a form bubble. */
  contactForm?: ContactFormPayload;
  /**
   * Product cards emitted before the token stream by both the deterministic
   * structured-query router (TODO-262 Phase 2) and the embed-sort RAG path.
   * Widget captures these and attaches them to the assistant bubble in
   * finishStreaming. See chat.controller.ts:140-155 for the server
   * emission.
   */
  products?: ServerProductPayload[];
  /**
   * Structured order-tracking card emitted before the token stream on the
   * verified order-tracking branch. Widget renders the rich card + journey
   * timeline and suppresses the redundant text bubble. See chat.controller.ts.
   */
  orderTracking?: OrderTrackingCard;
  error?: string;
}

export type FeedbackRating = 1 | -1;

export interface ContactFormValues {
  firstName: string;
  lastName?: string;
  email: string;
  phone: string;
}

export interface ContactFormSubmitResult {
  ok: true;
  messageId?: string;
  alreadySubmitted?: boolean;
}

export interface ContactFormSubmitError {
  ok: false;
  fieldErrors?: Partial<Record<ContactFormField, string>>;
  message?: string;
}

export interface HistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  /** Structured metadata — carries contact-form prompts/receipts on replay. */
  metadata?: Record<string, unknown>;
}

export interface HistoryResponse {
  messages: HistoryMessage[];
  conversationId: string | null;
}
