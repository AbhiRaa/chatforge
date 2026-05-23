import type {
  WidgetConfig,
  WidgetState,
  TenantWidgetConfig,
  ChatMessage,
  SSEChunk,
  ServerProductPayload,
  ProductCard,
  OrderTrackingCard,
  CustomerData,
  FeedbackRating,
  ContactFormValues,
  ContactFormPayload,
  ContactFormPromptMetadata,
} from './types';
import { ApiClient } from './api/client';
import {
  openPersistentStream,
  isHumanReplyMessage,
  isContactFormPromptMessage,
  type PersistentStreamHandle,
} from './api/persistent-stream';
import {
  getOrCreateVisitorId,
  getOrCreateSessionId,
  sessionStore,
  storage,
} from './lib/storage';
import { getStyles } from './styles';
import { createBubble } from './ui/bubble';
import { createChatWindow } from './ui/chat-window';
import { createProactiveTrigger } from './ui/proactive-trigger';

/**
 * Map a server-emitted product payload to the widget's `ProductCard`
 * render shape. Server allows nullable `price`/`image` and a freeform
 * `stockStatus` string; the renderer expects a non-null `price` and a
 * narrow union for `stockStatus`. Tenant-agnostic — the wire payload
 * carries no locale or currency assumptions.
 */
const KNOWN_STOCK_STATUSES = new Set(['in_stock', 'out_of_stock', 'on_backorder']);

export function normalizeServerProducts(payloads: ServerProductPayload[]): ProductCard[] {
  return payloads.map((p) => {
    const card: ProductCard = {
      id: p.id,
      name: p.name,
      // Empty string is the renderer's safe fallback when the upstream
      // catalog has no price — the card still renders, just without a
      // value. Locale-formatting is the server's job, not the widget's.
      price: p.price ?? '',
      url: p.url,
    };
    if (p.image) card.image = p.image;
    if (p.sourceUrl) card.sourceUrl = p.sourceUrl;
    if (p.stockStatus && KNOWN_STOCK_STATUSES.has(p.stockStatus)) {
      card.stockStatus = p.stockStatus as ProductCard['stockStatus'];
    }
    return card;
  });
}

export class ChatWidget {
  private readonly shadow: ShadowRoot;
  private readonly host: HTMLElement;
  private readonly api: ApiClient;
  private readonly config: WidgetConfig;
  private tenantConfig: TenantWidgetConfig | null = null;

  private state: WidgetState;

  private bubble: ReturnType<typeof createBubble> | null = null;
  private chatWindow: ReturnType<typeof createChatWindow> | null = null;
  private proactiveEl: HTMLElement | null = null;
  private proactiveTimer: ReturnType<typeof setTimeout> | null = null;
  private abortController: AbortController | null = null;
  private darkModeMq: MediaQueryList | null = null;
  private darkModeHandler: ((e: MediaQueryListEvent) => void) | null = null;
  // iOS Safari ignores the on-screen keyboard when computing 100dvh, so
  // mobile .cf-window has to read its height from a CSS variable that we
  // keep in sync with window.visualViewport. See styles.ts mobile rule
  // and TODO-IOS-KEYBOARD-OFFSCREEN.
  private visualViewportHandler: (() => void) | null = null;
  // Body scroll lock for mobile (TODO-IOS-BODY-SCROLL-LOCK). When the
  // widget is open on a phone, locking body scroll prevents iOS Safari's
  // focus-into-view routine from sliding the page (and our position:fixed
  // widget) up when the composer is tapped, and prevents touch gestures
  // on non-scrollable widget areas from leaking through to the underlying
  // site. Null when no lock active.
  private bodyLockState: {
    scrollY: number;
    prevPosition: string;
    prevTop: string;
    prevLeft: string;
    prevRight: string;
    prevWidth: string;
    prevOverflow: string;
  } | null = null;
  private persistentStream: PersistentStreamHandle | null = null;
  private persistentStreamConversationId: string | null = null;
  private lastSeenMessageIds: Set<string> = new Set();

  constructor(config: WidgetConfig) {
    this.config = config;
    this.api = new ApiClient(config.apiUrl, config.tenantKey);

    // Detect WooCommerce logged-in customer from a window-level hook the
    // host site sets before loading the widget. The `__chatforge_customer`
    // fallback keeps the already-deployed surgicalshoppe WP plugin working
    // until the next plugin push migrates it to `__cf_customer`.
    const w = window as unknown as Record<string, unknown>;
    const wcCustomer = (w.__cf_customer ?? w.__chatforge_customer) as CustomerData | undefined;

    this.state = {
      open: false,
      messages: [],
      conversationId: null,
      sessionId: config.persistSession !== false ? getOrCreateSessionId() : crypto.randomUUID(),
      visitorId: getOrCreateVisitorId(),
      isStreaming: false,
      unreadCount: 0,
      connectionError: false,
      customerData: wcCustomer ?? null,
    };

    // restore conversation id if persisting
    if (config.persistSession !== false) {
      this.state.conversationId = storage.get('conversation_id');
    }

    // create Shadow DOM host
    this.host = document.createElement('div');
    this.host.id = 'cf-widget-root';
    this.shadow = this.host.attachShadow({ mode: 'open' });

    // apply direction
    if (config.dir === 'rtl') {
      this.host.setAttribute('dir', 'rtl');
    }

    // apply position
    if (config.position === 'bottom-left') {
      this.host.classList.add('cf-left');
    }
  }

  async mount(): Promise<void> {
    document.body.appendChild(this.host);

    // inject styles
    const styleEl = document.createElement('style');
    styleEl.textContent = getStyles();
    this.shadow.appendChild(styleEl);

    // fetch tenant config
    let configOk = true;
    try {
      this.tenantConfig = await this.api.fetchConfig();
    } catch {
      configOk = false;
      // use defaults if config fetch fails
      this.tenantConfig = {
        tenantName: 'Support',
        theme: {
          primaryColor: '#009688',
          secondaryColor: '#f5f7fa',
          fontFamily: 'inherit',
          borderRadius: '14px',
        },
        welcomeMessage: 'Hi! How can I help you?',
        quickActions: [],
      };
    }

    // Fire visit beacon once per browser session. Only when config fetch
    // succeeded — a failed fetch likely means bad tenant key or network
    // out, neither of which should count as a genuine visit.
    if (configOk) {
      void this.recordVisit();
    }

    // Personalize welcome for logged-in customers
    if (this.state.customerData?.firstName && this.tenantConfig) {
      const name = this.state.customerData.firstName;
      this.tenantConfig.welcomeMessage = `Hi ${name}! Welcome back to ${this.tenantConfig.tenantName}. How can I help you today?`;
    }

    // apply theme
    this.applyTheme(this.tenantConfig.theme);

    // apply dark mode
    this.applyDarkMode();

    // create bubble
    this.bubble = createBubble(() => this.toggle());
    this.shadow.appendChild(this.bubble.element);

    // create chat window
    this.chatWindow = createChatWindow(
      this.tenantConfig,
      (msg) => this.sendMessage(msg),
      () => this.close(),
      (messageId, rating) => this.submitFeedback(messageId, rating),
      (messageId, values) => this.submitContactForm(messageId, values),
    );
    this.shadow.appendChild(this.chatWindow.element);

    // Track the visual viewport so mobile .cf-window stays anchored to
    // the visible slice on iOS Safari. Two signals:
    //
    // - `.height`  — keyboard-aware visible height. iOS does NOT update
    //   100dvh on keyboard open (documented WebKit behavior); only
    //   visualViewport.height reports it accurately.
    // - `.offsetTop` — vertical offset of the visual viewport within the
    //   layout viewport. iOS shifts this on input focus to bring the
    //   focused element into view, *without* scrolling the document.
    //   A position:fixed element anchored to layout viewport (top: 0)
    //   would visually slide off-screen as offsetTop grows; anchoring
    //   to top: var(--cf-vv-offset-top) keeps it glued to the visible
    //   slice.
    //
    // Both events matter:
    // - `resize` — keyboard open/close, URL bar collapse, rotation.
    // - `scroll` — iOS internal visual-viewport translation on focus.
    //   This is the event the prior listener missed.
    if (typeof window !== 'undefined' && 'visualViewport' in window && window.visualViewport) {
      const vv = window.visualViewport;
      const updateVv = (): void => {
        this.host.style.setProperty('--cf-vv-height', `${vv.height}px`);
        this.host.style.setProperty('--cf-vv-offset-top', `${vv.offsetTop}px`);
      };
      updateVv(); // initial value covers keyboard-already-open mounts
      vv.addEventListener('resize', updateVv);
      vv.addEventListener('scroll', updateVv);
      this.visualViewportHandler = updateVv;
    }

    // attempt session recovery before showing proactive trigger
    await this.recoverSession();

    // Open the persistent SSE channel if we already have a conversationId.
    // Fresh visitors (no prior conversation) open the stream only after
    // their first send lands a conversationId in `sendMessage`.
    this.ensurePersistentStream();

    // schedule proactive trigger only if no messages were recovered
    if (this.tenantConfig.proactiveTrigger && this.state.messages.length === 0) {
      this.scheduleProactiveTrigger(this.tenantConfig.proactiveTrigger);
    }
  }

  toggle(): void {
    if (this.state.open) {
      this.close();
    } else {
      this.open();
    }
  }

  open(): void {
    this.state.open = true;
    this.state.unreadCount = 0;
    this.bubble?.setOpen(true);
    this.bubble?.setBadge(0);
    this.chatWindow?.show();
    this.lockBodyScroll();
    this.dismissProactive();
    this.chatWindow?.focusInput();
  }

  close(): void {
    this.state.open = false;
    this.bubble?.setOpen(false);
    this.chatWindow?.hide();
    this.unlockBodyScroll();
  }

  /**
   * On phones, freeze the host page's scroll while the widget is open. iOS
   * Safari's focus-into-view runs against the document scrolling element,
   * not against the widget's internal scroll containers, so without this
   * lock a tap on the composer can slide the entire page (and our
   * `position: fixed` widget along with it). Locking via
   * `body { position: fixed; top: -scrollY }` removes the page's
   * scrollable area entirely, which makes iOS's auto-scroll a no-op and
   * also stops gestures on non-scrollable widget regions (header, input
   * area, gaps) from leaking through to the underlying site.
   *
   * Desktop is left alone — the chat window is a small bottom-right card
   * and users want the page behind it to scroll normally.
   */
  private lockBodyScroll(): void {
    if (this.bodyLockState) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (!window.matchMedia('(max-width: 767px)').matches) return;

    const scrollY = window.scrollY || window.pageYOffset || 0;
    const bodyStyle = document.body.style;
    this.bodyLockState = {
      scrollY,
      prevPosition: bodyStyle.position,
      prevTop: bodyStyle.top,
      prevLeft: bodyStyle.left,
      prevRight: bodyStyle.right,
      prevWidth: bodyStyle.width,
      prevOverflow: bodyStyle.overflow,
    };
    bodyStyle.position = 'fixed';
    bodyStyle.top = `-${scrollY}px`;
    bodyStyle.left = '0';
    bodyStyle.right = '0';
    bodyStyle.width = '100%';
    bodyStyle.overflow = 'hidden';
  }

  private unlockBodyScroll(): void {
    if (!this.bodyLockState) return;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const { scrollY, prevPosition, prevTop, prevLeft, prevRight, prevWidth, prevOverflow } =
      this.bodyLockState;
    const bodyStyle = document.body.style;
    bodyStyle.position = prevPosition;
    bodyStyle.top = prevTop;
    bodyStyle.left = prevLeft;
    bodyStyle.right = prevRight;
    bodyStyle.width = prevWidth;
    bodyStyle.overflow = prevOverflow;
    this.bodyLockState = null;
    // Restore exactly the offset we captured. Setting body.position back
    // to its original value would otherwise snap the page back to scrollY=0.
    window.scrollTo(0, scrollY);
  }

  async refreshConfig(): Promise<void> {
    let next: TenantWidgetConfig;
    try {
      next = await this.api.fetchConfig();
    } catch {
      return;
    }

    if (this.state.customerData?.firstName) {
      const name = this.state.customerData.firstName;
      next.welcomeMessage = `Hi ${name}! Welcome back to ${next.tenantName}. How can I help you today?`;
    }

    this.tenantConfig = next;
    this.applyTheme(next.theme);
    this.applyDarkMode();
    this.chatWindow?.updateConfig(next);
  }

  destroy(): void {
    this.abortController?.abort();
    if (this.proactiveTimer) clearTimeout(this.proactiveTimer);
    if (this.darkModeMq && this.darkModeHandler) {
      this.darkModeMq.removeEventListener('change', this.darkModeHandler);
    }
    if (this.visualViewportHandler && typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this.visualViewportHandler);
      window.visualViewport.removeEventListener('scroll', this.visualViewportHandler);
      this.visualViewportHandler = null;
    }
    // Restore page scroll if widget is being torn down while open.
    this.unlockBodyScroll();
    this.persistentStream?.close();
    this.persistentStream = null;
    this.host.remove();
  }

  /**
   * Opens (or re-opens) the persistent SSE channel for the current
   * conversationId. No-op when no conversationId is known yet or when a
   * stream for the same id is already open. Called after `recoverSession`
   * and after the first `sendMessage` done chunk delivers a conversationId.
   *
   * Delivery contract:
   * - `message` events with `metadata.source === 'human_reply'` render via
   *   `showHumanReplyMessage` (agent byline + bubble).
   * - `message` events with `metadata.type === 'contact-form'` render via
   *   `showContactForm` (dedupes against in-turn SSE delivery by messageId).
   * - `agent-takeover` is informational in v1 — we keep accepting input
   *   from the visitor; the server's bot-suppression handles the
   *   "don't respond" side.
   * - `closed` drops the stream — nothing useful to deliver on a closed
   *   conversation, and the next visitor message will recreate it.
   * - `ping` is kept-alive noise; no UI surface.
   */
  private ensurePersistentStream(): void {
    const conversationId = this.state.conversationId;
    if (!conversationId) return;
    if (
      this.persistentStream &&
      this.persistentStreamConversationId === conversationId
    ) {
      return;
    }
    // Different conversation id → tear down and re-open.
    if (this.persistentStream) {
      this.persistentStream.close();
      this.persistentStream = null;
    }

    this.persistentStreamConversationId = conversationId;
    this.persistentStream = openPersistentStream(
      this.config.apiUrl,
      this.config.tenantKey,
      conversationId,
      (event) => this.handlePersistentStreamEvent(event),
    );
  }

  private handlePersistentStreamEvent(
    event: Parameters<Parameters<typeof openPersistentStream>[3]>[0],
  ): void {
    if (event.type === 'ping') return;

    if (event.type === 'closed') {
      this.persistentStream?.close();
      this.persistentStream = null;
      this.persistentStreamConversationId = null;
      return;
    }

    if (event.type === 'agent-takeover') {
      // v1: informational only. Commit 10's dashboard-side optimistic
      // append handles the admin-side UI; the visitor's widget keeps
      // input enabled so they can continue messaging.
      return;
    }

    // type === 'message'
    if (!event.id || this.lastSeenMessageIds.has(event.id)) return;
    this.lastSeenMessageIds.add(event.id);

    if (isHumanReplyMessage(event.metadata)) {
      const agentName = String(event.metadata.agentName ?? this.supportTeamNameFallback());
      this.chatWindow?.showHumanReplyMessage(
        event.id,
        event.content,
        agentName,
        new Date(event.createdAt).getTime(),
      );
      if (!this.state.open) {
        this.state.unreadCount++;
        this.bubble?.setBadge(this.state.unreadCount);
      }
      return;
    }

    if (isContactFormPromptMessage(event.metadata)) {
      this.chatWindow?.showContactForm({
        messageId: event.id,
        content: event.content,
        metadata: event.metadata,
      });
    }
    // Other server-originated message variants are dropped — the normal
    // chat-messages SSE path already delivered any bot tokens the visitor
    // needed to see.
  }

  /**
   * Falls back to `"{tenantName} team"` when the tenant hasn't configured
   * `supportTeamName`. Keeps Rule 2 clean — zero `ChatForge` leak.
   */
  private supportTeamNameFallback(): string {
    if (this.tenantConfig?.supportTeamName) return this.tenantConfig.supportTeamName;
    const name = this.tenantConfig?.tenantName ?? 'Support';
    return `${name} team`;
  }

  /**
   * Session-idempotent visit beacon. Fired once per browser session (per
   * tenant) from `mount()`. The `cf_visited_<tenantKey>` key in
   * sessionStorage deduplicates reloads and in-site navigation; the key
   * naturally clears on tab close so a new session counts again.
   *
   * If sessionStorage is unavailable (disabled / quota exceeded / private
   * mode in some browsers), the beacon fires on every mount — that's an
   * acceptable over-count, and `sessionStore` swallows the access error
   * silently. Network failures inside `api.recordVisit` are also silent
   * by design; visit tracking must never crash the widget.
   */
  private async recordVisit(): Promise<void> {
    const key = `visited_${this.config.tenantKey}`;
    if (sessionStore.get(key)) return;
    sessionStore.set(key, '1');
    await this.api.recordVisit(this.state.sessionId);
  }

  private async recoverSession(): Promise<void> {
    if (this.config.persistSession === false) return;

    try {
      const history = await this.api.fetchHistory(
        this.state.visitorId,
        this.state.conversationId ?? undefined,
      );

      if (history.messages.length > 0 && history.conversationId) {
        // Remove welcome message since we have prior conversation
        this.chatWindow?.clearWelcome();
        this.chatWindow?.clearQuickActions();

        // Restore conversation state
        this.state.conversationId = history.conversationId;
        storage.set('conversation_id', history.conversationId);

        // Render recovered messages. Contact-form prompt/receipt rows get
        // routed through `addContactForm` so the pending-state inputs (or
        // the submitted-state confirmation) render from the stored metadata
        // — otherwise an empty `role: user` receipt row would show as a
        // blank visitor bubble.
        for (const msg of history.messages) {
          // Mark each id as seen so the persistent SSE channel's replay
          // doesn't render these rows again on reconnect.
          this.lastSeenMessageIds.add(msg.id);
          const meta = (msg.metadata ?? {}) as { type?: string; source?: string };

          if (meta.source === 'human_reply') {
            const m = msg.metadata as unknown as { agentName?: string };
            const agentName = m?.agentName ?? this.supportTeamNameFallback();
            this.chatWindow?.showHumanReplyMessage(
              msg.id,
              msg.content,
              agentName,
              new Date(msg.createdAt).getTime(),
            );
            continue;
          }

          if (meta.type === 'contact-form') {
            const payload: ContactFormPayload = {
              messageId: msg.id,
              content: msg.content,
              metadata: msg.metadata as unknown as ContactFormPromptMetadata,
            };
            this.chatWindow?.showContactForm(payload);
            continue;
          }

          if (meta.type === 'contact-form-response') {
            // Receipt row — the paired prompt row carries the submitted-state
            // confirmation, so the receipt itself doesn't need a bubble.
            continue;
          }

          const chatMsg: ChatMessage = {
            id: msg.id,
            role: msg.role as 'user' | 'assistant',
            content: msg.content,
            timestamp: new Date(msg.createdAt).getTime(),
          };
          this.state.messages.push(chatMsg);
          this.chatWindow?.addMessage(chatMsg);
        }
      } else {
        // Server returned no active conversation (expired or none) — clear stale reference
        storage.remove('conversation_id');
        this.state.conversationId = null;
      }
    } catch {
      // History fetch failed — silently start fresh with welcome message
    }
  }

  private async sendMessage(text: string): Promise<void> {
    if (this.state.isStreaming) return;

    // add user message
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: text,
      timestamp: Date.now(),
    };
    this.state.messages.push(userMsg);
    this.chatWindow?.clearQuickActions();
    this.chatWindow?.addMessage(userMsg);

    // start streaming
    this.state.isStreaming = true;
    this.chatWindow?.disableInput();
    this.chatWindow?.showTyping();
    this.chatWindow?.hideError();

    this.abortController = new AbortController();
    let fullContent = '';
    let assistantMessageId: string | undefined;
    // TODO-262-WIDGET-RENDER — capture the products SSE chunk emitted
    // by chat.controller.ts:140-155. Both the structured-query router
    // (TODO-262 Phase 2) and the embed-sort RAG path emit this same
    // chunk before the token stream; one capture point fixes both.
    let streamingProducts: ProductCard[] | undefined;
    // Verified order-tracking branch emits a structured card before tokens
    // (SSE is ordered, so it's captured before the first token arrives). When
    // present we suppress the live text bubble and render the rich card on
    // finish — no flicker, no duplication.
    let streamingOrderTracking: OrderTrackingCard | undefined;

    try {
      await this.api.sendMessage(
        text,
        this.state.visitorId,
        this.state.sessionId,
        (chunk: SSEChunk) => {
          if (chunk.error) {
            this.chatWindow?.showError(chunk.error);
            return;
          }

          if (chunk.products && chunk.products.length > 0) {
            streamingProducts = normalizeServerProducts(chunk.products);
          }

          if (chunk.orderTracking) {
            streamingOrderTracking = chunk.orderTracking;
            this.chatWindow?.hideTyping();
          }

          if (chunk.token) {
            fullContent += chunk.token;
            this.chatWindow?.hideTyping();
            // Suppress the streamed markdown text when a rich card will render.
            if (!streamingOrderTracking) {
              this.chatWindow?.updateStreamingMessage(fullContent);
            }
          }

          if (chunk.contactForm) {
            // Structured form bubble emitted by a handoff site. Render it
            // as a separate bubble; the bot's main answer (if any) stays in
            // its own bubble above. Hiding the typing indicator here covers
            // the Sites 3/4/top-level case where no tokens preceded the
            // form chunk.
            this.chatWindow?.hideTyping();
            this.chatWindow?.showContactForm(chunk.contactForm);
          }

          if (chunk.done && chunk.conversationId) {
            this.state.conversationId = chunk.conversationId;
            if (this.config.persistSession !== false) {
              storage.set('conversation_id', chunk.conversationId);
            }
            // First successful send: open the persistent SSE channel so
            // any future agent replies arrive live without a page reload.
            this.ensurePersistentStream();
            if (chunk.messageId) {
              assistantMessageId = chunk.messageId;
            }
            // Render the tenant's configured WhatsApp button after the
            // final bot token. Server sets `needsHandoff: true` on the
            // done event when the chat's canned handoff branch fires.
            // Suppressed when the done event accompanies a contact-form
            // payload — the form is the handoff UI this turn.
            if (chunk.needsHandoff && !chunk.contactForm) {
              const handoff = this.tenantConfig?.handoff;
              if (handoff?.enabled && handoff.whatsappNumber) {
                this.chatWindow?.showHandoffButton(handoff);
              }
            }
          }
        },
        this.abortController.signal,
        this.state.customerData ?? undefined,
      );

      // finalize the streamed message
      if (fullContent || streamingOrderTracking) {
        const botMsg: ChatMessage = {
          id: assistantMessageId ?? crypto.randomUUID(),
          role: 'assistant',
          content: fullContent,
          timestamp: Date.now(),
          ...(streamingProducts ? { products: streamingProducts } : {}),
          ...(streamingOrderTracking ? { orderTracking: streamingOrderTracking } : {}),
        };
        this.state.messages.push(botMsg);
        this.chatWindow?.finishStreaming(assistantMessageId, streamingProducts, streamingOrderTracking);

        // increment unread if window is closed
        if (!this.state.open) {
          this.state.unreadCount++;
          this.bubble?.setBadge(this.state.unreadCount);
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        this.chatWindow?.showError('Connection lost. Please try again.');
        this.state.connectionError = true;
      }
    } finally {
      this.state.isStreaming = false;
      this.chatWindow?.hideTyping();
      this.chatWindow?.enableInput();
      this.abortController = null;
    }
  }

  /**
   * Best-effort thumbs-feedback submission. Errors are swallowed so a broken
   * feedback call never shows the end user a toast — the rating is a
   * quality-signal nice-to-have, not load-bearing.
   */
  private submitFeedback(messageId: string, rating: FeedbackRating): void {
    this.api.submitFeedback(messageId, rating).catch(() => {
      // silent
    });
  }

  /**
   * Submits a contact-form response. Pipes the result through to the form UI
   * so per-field server errors can render inline; the form module handles
   * the visual state transition (loading → submitted / error).
   */
  private submitContactForm(messageId: string, values: ContactFormValues) {
    return this.api.submitFormResponse(messageId, this.state.visitorId, values);
  }

  private applyTheme(theme: TenantWidgetConfig['theme']): void {
    const root = this.host;
    root.style.setProperty('--cf-primary', theme.primaryColor);
    root.style.setProperty('--cf-radius', theme.borderRadius);
    if (theme.fontFamily !== 'inherit') {
      root.style.setProperty('--cf-font', theme.fontFamily);
    }
    // derive hover color (darken primary slightly)
    root.style.setProperty('--cf-primary-hover', darkenColor(theme.primaryColor, 15));
    root.style.setProperty('--cf-primary-light', lightenColor(theme.primaryColor, 90));
    // Bot-bubble bg is tenant-customizable via `secondaryColor` but must
    // NOT stomp on dark-mode's built-in bubble value. `applyBubbleBg`
    // reads the current host class to decide whether to inline-set
    // `--cf-bubble-bot` (light) or remove any prior inline value so the
    // dark-mode token wins (dark).
    this.applyBubbleBg();
  }

  private applyDarkMode(): void {
    if (this.darkModeMq && this.darkModeHandler) {
      this.darkModeMq.removeEventListener('change', this.darkModeHandler);
      this.darkModeMq = null;
      this.darkModeHandler = null;
    }

    const dark = this.tenantConfig?.darkMode ?? this.config.darkMode;
    if (dark === true || dark === 'dark') {
      this.host.classList.add('cf-dark');
    } else if (dark === 'auto') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      this.host.classList.toggle('cf-dark', mq.matches);
      this.darkModeMq = mq;
      this.darkModeHandler = (e) => {
        this.host.classList.toggle('cf-dark', e.matches);
        this.applyBubbleBg();
      };
      mq.addEventListener('change', this.darkModeHandler);
    } else {
      this.host.classList.remove('cf-dark');
    }
    this.applyBubbleBg();
  }

  /**
   * Paint `--cf-bubble-bot` with the tenant's `secondaryColor` in light
   * mode; remove any inline override in dark mode so the dark token wins.
   * Called from both `applyTheme` (theme change) and `applyDarkMode`
   * (mode change, including auto-follow-system transitions).
   */
  private applyBubbleBg(): void {
    const isDark = this.host.classList.contains('cf-dark');
    const secondary = this.tenantConfig?.theme.secondaryColor;
    if (!isDark && secondary) {
      this.host.style.setProperty('--cf-bubble-bot', secondary);
    } else {
      this.host.style.removeProperty('--cf-bubble-bot');
    }
  }

  private scheduleProactiveTrigger(trigger: { message: string; delayMs: number }): void {
    this.proactiveTimer = setTimeout(() => {
      if (this.state.open || this.state.messages.length > 0) return;

      this.proactiveEl = createProactiveTrigger(
        trigger.message,
        () => this.open(),
        () => this.dismissProactive(),
      );
      this.shadow.appendChild(this.proactiveEl);
    }, trigger.delayMs);
  }

  private dismissProactive(): void {
    if (this.proactiveTimer) {
      clearTimeout(this.proactiveTimer);
      this.proactiveTimer = null;
    }
    if (this.proactiveEl) {
      this.proactiveEl.remove();
      this.proactiveEl = null;
    }
  }
}

function darkenColor(hex: string, percent: number): string {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.max(0, ((num >> 16) & 0xff) - Math.round(255 * (percent / 100)));
  const g = Math.max(0, ((num >> 8) & 0xff) - Math.round(255 * (percent / 100)));
  const b = Math.max(0, (num & 0xff) - Math.round(255 * (percent / 100)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function lightenColor(hex: string, percent: number): string {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.min(255, ((num >> 16) & 0xff) + Math.round(255 * (percent / 100)));
  const g = Math.min(255, ((num >> 8) & 0xff) + Math.round(255 * (percent / 100)));
  const b = Math.min(255, (num & 0xff) + Math.round(255 * (percent / 100)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}
