import type { ChatMessage, TenantWidgetConfig } from '../types';
import { createHeader } from './header';
import { createMessageList } from './message-list';
import { createInputArea } from './input-area';
import { createQuickActions } from './quick-actions';

export function createChatWindow(
  tenantConfig: TenantWidgetConfig,
  onSend: (message: string) => void,
  onClose: () => void,
): {
  element: HTMLElement;
  show: () => void;
  hide: () => void;
  addMessage: (msg: ChatMessage) => void;
  clearWelcome: () => void;
  updateStreamingMessage: (content: string) => void;
  finishStreaming: () => void;
  showTyping: () => void;
  hideTyping: () => void;
  disableInput: () => void;
  enableInput: () => void;
  showError: (message: string) => void;
  hideError: () => void;
  focusInput: () => void;
} {
  const container = document.createElement('div');
  container.className = 'cf-window';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-label', `Chat with ${tenantConfig.tenantName}`);

  const header = createHeader(tenantConfig.botName ?? tenantConfig.tenantName, tenantConfig.avatar, onClose);
  const messageList = createMessageList();
  const inputArea = createInputArea(onSend);

  container.appendChild(header);
  container.appendChild(messageList.element);

  if (tenantConfig.quickActions.length > 0) {
    const quickActions = createQuickActions(tenantConfig.quickActions, onSend);
    container.appendChild(quickActions);
  }

  container.appendChild(inputArea.element);

  // show welcome message
  if (tenantConfig.welcomeMessage) {
    messageList.showWelcome(tenantConfig.tenantName, tenantConfig.welcomeMessage);
  }

  return {
    element: container,
    show() {
      container.classList.add('cf-visible');
      inputArea.focus();
    },
    hide() {
      container.classList.remove('cf-visible');
    },
    addMessage: messageList.addMessage,
    clearWelcome: messageList.clearWelcome,
    updateStreamingMessage: messageList.updateStreamingMessage,
    finishStreaming: messageList.finishStreaming,
    showTyping: messageList.showTyping,
    hideTyping: messageList.hideTyping,
    disableInput: inputArea.disable,
    enableInput: inputArea.enable,
    showError: messageList.showError,
    hideError: messageList.hideError,
    focusInput: inputArea.focus,
  };
}
