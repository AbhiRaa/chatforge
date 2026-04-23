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

export interface SSEChunk {
  token?: string;
  done?: boolean;
  conversationId?: string;
  /** Server-side ChatMessage id for the assistant response. Present on the done chunk. */
  messageId?: string;
  needsHandoff?: boolean;
  error?: string;
}

export type FeedbackRating = 1 | -1;

export interface HistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface HistoryResponse {
  messages: HistoryMessage[];
  conversationId: string | null;
}
