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
      wrapper.appendChild(bubble);
      container.insertBefore(wrapper, typing.element);
      streamingBubble = bubble;
    }
    streamingBubble.innerHTML = renderMarkdown(content);
    scrollToBottom();
  }

  function finishStreaming() {
    if (streamingBubble) {
      const wrapper = streamingBubble.parentElement;
      if (wrapper) {
        const time = document.createElement('div');
        time.className = 'cf-message-time';
        time.textContent = formatTime(Date.now());
        wrapper.appendChild(time);
      }
    }
    streamingBubble = null;
  }

  function showWelcome(title: string, message: string) {
    const el = document.createElement('div');
    el.className = 'cf-welcome';
    el.innerHTML = `<div class="cf-welcome-title">${escapeText(title)}</div><div>${escapeText(message)}</div>`;
    container.insertBefore(el, typing.element);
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
