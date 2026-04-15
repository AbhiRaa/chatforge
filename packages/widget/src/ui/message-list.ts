import type { ChatMessage } from '../types';
import { renderMarkdown } from '../lib/markdown';
import { createProductCardGrid } from './product-card';
import { createTypingIndicator } from './typing-indicator';

export function createMessageList(): {
  element: HTMLElement;
  addMessage: (msg: ChatMessage) => void;
  updateStreamingMessage: (content: string) => void;
  finishStreaming: () => void;
  showTyping: () => void;
  hideTyping: () => void;
  showWelcome: (title: string, message: string) => void;
  clearWelcome: () => void;
  attachAfterWelcome: (el: HTMLElement) => void;
  showError: (message: string) => void;
  hideError: () => void;
  scrollToBottom: () => void;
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
    const el = createMessageElement(msg);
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

  function finishStreaming() {
    // Cancel any pending rAF — we'll do the final render synchronously
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    // Apply full markdown formatting once now that streaming is done
    if (streamingBubble) {
      const content = lastStreamedContent ?? '';
      streamingBubble.style.whiteSpace = '';
      streamingBubble.innerHTML = renderMarkdown(content);
      container.scrollTop = container.scrollHeight;

      const wrapper = streamingBubble.parentElement;
      if (wrapper) {
        const time = document.createElement('div');
        time.className = 'cf-message-time';
        time.textContent = formatTime(Date.now());
        wrapper.appendChild(time);
      }
    }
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
  };
}

function createMessageElement(msg: ChatMessage): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = `cf-message cf-message-${msg.role}`;

  const bubble = document.createElement('div');
  bubble.className = 'cf-message-bubble';

  if (msg.role === 'assistant') {
    bubble.innerHTML = renderMarkdown(msg.content);
  } else {
    bubble.textContent = msg.content;
  }

  wrapper.appendChild(bubble);

  if (msg.products && msg.products.length > 0) {
    const { element: grid } = createProductCardGrid(msg.products, 'var(--cf-primary)');
    wrapper.appendChild(grid);
  }

  const time = document.createElement('div');
  time.className = 'cf-message-time';
  time.textContent = formatTime(msg.timestamp);
  wrapper.appendChild(time);

  return wrapper;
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
