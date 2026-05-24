import type {
  ChatMessage,
  ContactFormPayload,
  FeedbackRating,
  HandoffConfig,
  OrderTrackingCard,
  ProductCard,
} from '../types';
import { renderMarkdown } from '../lib/markdown';
import { createProductCardGrid } from './product-card';
import { createOrderTrackingCard } from './order-tracking-card';
import { createTypingIndicator } from './typing-indicator';
import { createContactForm, type ContactFormSubmitFn } from './contact-form';

export type SubmitFeedbackFn = (
  messageId: string,
  rating: FeedbackRating,
) => void;

// Inline thumb icons — square, 16px, currentColor. SVG paths derived from
// Material "thumb_up"/"thumb_down" outlines, simplified to a single path so
// rendering inside the shadow tree stays cheap.
const ICON_THUMB_UP = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M1 21h4V9H1v12zm22-11a2 2 0 0 0-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10a2 2 0 0 0 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z"/></svg>`;
const ICON_THUMB_DOWN = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M15 3H6c-.83 0-1.54.5-1.84 1.22l-3.02 7.05C1.05 11.5 1 11.74 1 12v2a2 2 0 0 0 2 2h6.31l-.95 4.57-.03.32c0 .41.17.79.44 1.06L9.83 23l6.59-6.59c.36-.36.58-.86.58-1.41V5a2 2 0 0 0-2-2zm4 0v12h4V3h-4z"/></svg>`;

const ICON_WHATSAPP = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.966-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.247-.694.247-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>`;

function buildWaUrl(number: string, initialText?: string): string {
  // wa.me expects digits only — strip +, spaces, dashes, parens.
  const digits = number.replace(/[^\d]/g, '');
  const base = `https://wa.me/${digits}`;
  if (initialText && initialText.trim()) {
    return `${base}?text=${encodeURIComponent(initialText)}`;
  }
  return base;
}

export function createMessageList(
  onFeedback?: SubmitFeedbackFn,
  onSubmitContactForm?: ContactFormSubmitFn,
): {
  element: HTMLElement;
  addMessage: (msg: ChatMessage) => void;
  updateStreamingMessage: (content: string) => void;
  finishStreaming: (
    messageId?: string,
    products?: ProductCard[],
    orderTracking?: OrderTrackingCard,
  ) => void;
  showTyping: () => void;
  hideTyping: () => void;
  showWelcome: (title: string, message: string) => void;
  clearWelcome: () => void;
  attachAfterWelcome: (el: HTMLElement) => void;
  showError: (message: string) => void;
  hideError: () => void;
  scrollToBottom: () => void;
  addHandoffButton: (handoff: HandoffConfig) => void;
  addContactForm: (payload: ContactFormPayload) => void;
  addHumanReplyMessage: (
    messageId: string,
    content: string,
    agentName: string,
    timestamp: number,
  ) => void;
} {
  const container = document.createElement('div');
  container.className = 'cf-messages';
  container.setAttribute('role', 'log');
  container.setAttribute('aria-live', 'polite');

  const typing = createTypingIndicator();
  container.appendChild(typing.element);

  let streamingBubble: HTMLElement | null = null;
  let errorBanner: HTMLElement | null = null;
  let welcomeEl: HTMLElement | null = null;

  // During streaming we only set textContent (near-zero cost). Markdown
  // formatting is applied once in finishStreaming(). This keeps the main thread
  // free — even 1000-token responses won't cause "Page Unresponsive".
  let lastStreamedContent: string | null = null;
  let rafId: number | null = null;

  function flushStreamingText() {
    rafId = null;
    if (lastStreamedContent !== null && streamingBubble) {
      // textContent is orders of magnitude cheaper than innerHTML — no HTML
      // parsing, no DOM tree rebuild, no style recalc. Markdown formatting
      // (bold, lists, links) appears when the stream ends.
      streamingBubble.textContent = lastStreamedContent;
      container.scrollTop = container.scrollHeight;
    }
  }

  function scrollToBottom() {
    requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
  }

  function addMessage(msg: ChatMessage) {
    const el = createMessageElement(msg, onFeedback);
    container.insertBefore(el, typing.element);
    scrollToBottom();
  }

  function updateStreamingMessage(content: string) {
    if (!streamingBubble) {
      const wrapper = document.createElement('div');
      wrapper.className = 'cf-message cf-message-assistant';
      const bubble = document.createElement('div');
      bubble.className = 'cf-message-bubble';
      bubble.style.whiteSpace = 'pre-wrap';
      wrapper.appendChild(bubble);
      container.insertBefore(wrapper, typing.element);
      streamingBubble = bubble;
    }
    lastStreamedContent = content;
    if (rafId === null) {
      rafId = requestAnimationFrame(flushStreamingText);
    }
  }

  function finishStreaming(
    messageId?: string,
    products?: ProductCard[],
    orderTracking?: OrderTrackingCard,
  ) {
    // Cancel any pending rAF — we'll do the final render synchronously
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    // Locate (or create) the message wrapper. When an order-tracking card is
    // present the text bubble was suppressed during streaming, so there may be
    // no streamingBubble — make a wrapper to host the card.
    let wrapper: HTMLElement | null = streamingBubble?.parentElement ?? null;

    if (orderTracking && streamingBubble) {
      // The card replaces the redundant text bubble entirely.
      streamingBubble.remove();
    } else if (streamingBubble) {
      // Apply full markdown formatting once now that streaming is done.
      streamingBubble.style.whiteSpace = '';
      streamingBubble.innerHTML = renderMarkdown(lastStreamedContent ?? '');
    }

    if (!wrapper && orderTracking) {
      wrapper = document.createElement('div');
      wrapper.className = 'cf-message cf-message-assistant';
      container.insertBefore(wrapper, typing.element);
    }

    if (wrapper) {
      // Order-tracking card first (it's the message), then product grid, then
      // the timestamp — mirroring `createMessageElement`'s history layout.
      if (orderTracking) {
        const { element } = createOrderTrackingCard(orderTracking, 'var(--cf-primary)');
        wrapper.appendChild(element);
      }
      if (products && products.length > 0) {
        const { element: grid } = createProductCardGrid(products, 'var(--cf-primary)');
        wrapper.appendChild(grid);
      }

      const time = document.createElement('div');
      time.className = 'cf-message-time';
      time.textContent = formatTime(Date.now());
      wrapper.appendChild(time);

      if (messageId && onFeedback) {
        wrapper.dataset.messageId = messageId;
        wrapper.appendChild(createFeedbackRow(messageId, onFeedback));
      }
    }

    container.scrollTop = container.scrollHeight;
    streamingBubble = null;
    lastStreamedContent = null;
  }

  function showWelcome(title: string, message: string) {
    const el = document.createElement('div');
    el.className = 'cf-welcome';
    el.innerHTML = `<div class="cf-welcome-title">${escapeText(title)}</div><div>${escapeText(message)}</div>`;
    container.insertBefore(el, typing.element);
    welcomeEl = el;
  }

  function clearWelcome() {
    if (welcomeEl) {
      welcomeEl.remove();
      welcomeEl = null;
    }
  }

  function attachAfterWelcome(el: HTMLElement) {
    if (welcomeEl && welcomeEl.nextSibling) {
      container.insertBefore(el, welcomeEl.nextSibling);
    } else if (welcomeEl) {
      container.insertBefore(el, typing.element);
    } else {
      container.insertBefore(el, typing.element);
    }
  }

  function showError(message: string) {
    hideError();
    errorBanner = document.createElement('div');
    errorBanner.className = 'cf-error';
    errorBanner.textContent = message;
    container.parentElement?.insertBefore(errorBanner, container);
  }

  function hideError() {
    if (errorBanner) {
      errorBanner.remove();
      errorBanner = null;
    }
  }

  let handoffEl: HTMLElement | null = null;
  function addHandoffButton(handoff: HandoffConfig) {
    if (!handoff.enabled || !handoff.whatsappNumber) return;
    // Replace any prior handoff button so re-triggers don't stack.
    if (handoffEl) {
      handoffEl.remove();
      handoffEl = null;
    }
    const label = handoff.buttonText?.trim() ?? '';
    const href = buildWaUrl(handoff.whatsappNumber);

    const row = document.createElement('div');
    row.className = 'cf-handoff-row';

    const link = document.createElement('a');
    // When the tenant leaves the button text blank we render an
    // icon-only pill (`is-icon-only` locks square dimensions in CSS).
    // `aria-label` still carries a human label for screen readers.
    link.className = label ? 'cf-handoff-button' : 'cf-handoff-button is-icon-only';
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', label || 'Chat on WhatsApp');
    link.innerHTML = label
      ? `${ICON_WHATSAPP}<span>${escapeText(label)}</span>`
      : ICON_WHATSAPP;

    row.appendChild(link);
    container.insertBefore(row, typing.element);
    handoffEl = row;
    scrollToBottom();
  }

  function addContactForm(payload: ContactFormPayload) {
    if (!onSubmitContactForm) return;
    // Dedupe: if a form bubble already exists for this messageId (e.g. the
    // same prompt was received via history replay and then the persistent
    // SSE in a future commit), replace the existing element in place so we
    // don't stack duplicates.
    const existing = container.querySelector<HTMLElement>(
      `.cf-contact-form-wrapper[data-message-id="${payload.messageId}"]`,
    );
    const el = createContactForm(payload, onSubmitContactForm);
    if (existing) {
      container.replaceChild(el, existing);
    } else {
      container.insertBefore(el, typing.element);
    }
    scrollToBottom();
  }

  function addHumanReplyMessage(
    messageId: string,
    content: string,
    agentName: string,
    timestamp: number,
  ): void {
    if (container.querySelector(`[data-message-id="${messageId}"]`)) {
      // Already rendered (e.g. via Last-Event-ID replay). Idempotent.
      return;
    }
    const wrapper = document.createElement('div');
    wrapper.className = 'cf-message cf-message-assistant cf-message-human-reply';
    wrapper.dataset.messageId = messageId;

    const byline = document.createElement('div');
    byline.className = 'cf-human-byline';
    byline.innerHTML = `${HUMAN_AVATAR_SVG}<span class="cf-human-name"></span>`;
    const nameSpan = byline.querySelector<HTMLElement>('.cf-human-name');
    if (nameSpan) nameSpan.textContent = agentName;

    const bubble = document.createElement('div');
    bubble.className = 'cf-message-bubble';
    bubble.innerHTML = renderMarkdown(content);

    const time = document.createElement('div');
    time.className = 'cf-message-time';
    time.textContent = formatTime(timestamp);

    wrapper.appendChild(byline);
    wrapper.appendChild(bubble);
    wrapper.appendChild(time);
    container.insertBefore(wrapper, typing.element);
    scrollToBottom();
  }

  return {
    element: container,
    addMessage,
    updateStreamingMessage,
    finishStreaming,
    showTyping: typing.show,
    hideTyping: typing.hide,
    showWelcome,
    clearWelcome,
    attachAfterWelcome,
    showError,
    hideError,
    scrollToBottom,
    addHandoffButton,
    addContactForm,
    addHumanReplyMessage,
  };
}

// Neutral human-support icon used for human_reply byline. Square, 14px,
// currentColor. Simplified outline — no brand attribution, matches Rule 2.
const HUMAN_AVATAR_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0 2c-3.3 0-8 1.7-8 5v1h16v-1c0-3.3-4.7-5-8-5z"/></svg>`;

function createMessageElement(
  msg: ChatMessage,
  onFeedback?: SubmitFeedbackFn,
): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = `cf-message cf-message-${msg.role}`;

  const bubble = document.createElement('div');
  bubble.className = 'cf-message-bubble';

  // An order-tracking card replaces the text bubble (the card IS the message);
  // otherwise render the message content normally.
  if (msg.role === 'assistant' && msg.orderTracking) {
    const { element } = createOrderTrackingCard(msg.orderTracking, 'var(--cf-primary)');
    wrapper.appendChild(element);
  } else {
    if (msg.role === 'assistant') {
      bubble.innerHTML = renderMarkdown(msg.content);
    } else {
      bubble.textContent = msg.content;
    }
    wrapper.appendChild(bubble);
  }

  if (msg.products && msg.products.length > 0) {
    const { element: grid } = createProductCardGrid(msg.products, 'var(--cf-primary)');
    wrapper.appendChild(grid);
  }

  const time = document.createElement('div');
  time.className = 'cf-message-time';
  time.textContent = formatTime(msg.timestamp);
  wrapper.appendChild(time);

  // Feedback thumbs only attach to assistant messages that have a stable
  // server-side id (recovered-from-history rows carry it; streaming rows
  // receive it via finishStreaming). The host widget supplies the handler.
  if (msg.role === 'assistant' && msg.id && onFeedback) {
    wrapper.dataset.messageId = msg.id;
    wrapper.appendChild(createFeedbackRow(msg.id, onFeedback));
  }

  return wrapper;
}

function createFeedbackRow(
  messageId: string,
  onFeedback: SubmitFeedbackFn,
): HTMLElement {
  const row = document.createElement('div');
  row.className = 'cf-feedback-row';

  const up = document.createElement('button');
  up.type = 'button';
  up.className = 'cf-feedback-btn';
  up.dataset.rating = 'up';
  up.setAttribute('aria-label', 'Rate this response as helpful');
  up.innerHTML = ICON_THUMB_UP;

  const down = document.createElement('button');
  down.type = 'button';
  down.className = 'cf-feedback-btn';
  down.dataset.rating = 'down';
  down.setAttribute('aria-label', 'Rate this response as not helpful');
  down.innerHTML = ICON_THUMB_DOWN;

  function selectThumb(rating: FeedbackRating) {
    const next = rating === 1 ? up : down;
    const other = rating === 1 ? down : up;
    if (next.classList.contains('is-active')) return; // same thumb twice — no-op
    next.classList.add('is-active');
    other.classList.remove('is-active');
    onFeedback(messageId, rating);
  }

  up.addEventListener('click', () => selectThumb(1));
  down.addEventListener('click', () => selectThumb(-1));

  row.appendChild(up);
  row.appendChild(down);
  return row;
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function escapeText(text: string): string {
  const el = document.createElement('span');
  el.textContent = text;
  return el.innerHTML;
}
