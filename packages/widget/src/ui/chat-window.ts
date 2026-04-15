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
  clearQuickActions: () => void;
  updateStreamingMessage: (content: string) => void;
  finishStreaming: () => void;
  showTyping: () => void;
  hideTyping: () => void;
  disableInput: () => void;
  enableInput: () => void;
  showError: (message: string) => void;
  hideError: () => void;
  focusInput: () => void;
  updateConfig: (cfg: TenantWidgetConfig) => void;
} {
  const container = document.createElement('div');
  container.className = 'cf-window';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-label', `Chat with ${tenantConfig.tenantName}`);

  let header = createHeader(tenantConfig.botName ?? tenantConfig.tenantName, tenantConfig.avatar, onClose);
  const messageList = createMessageList();
  const inputArea = createInputArea(onSend);

  container.appendChild(header);
  container.appendChild(messageList.element);
  container.appendChild(inputArea.element);

  if (tenantConfig.welcomeMessage) {
    messageList.showWelcome(tenantConfig.tenantName, tenantConfig.welcomeMessage);
  }

  let quickActionsEl: HTMLElement | null = null;
  let quickActionsCleared = false;

  function renderQuickActions(actions: string[]) {
    if (quickActionsEl) {
      quickActionsEl.remove();
      quickActionsEl = null;
    }
    if (quickActionsCleared || actions.length === 0) return;
    quickActionsEl = createQuickActions(actions, onSend);
    messageList.attachAfterWelcome(quickActionsEl);
  }

  renderQuickActions(tenantConfig.quickActions);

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
    clearQuickActions() {
      quickActionsCleared = true;
      if (quickActionsEl) {
        quickActionsEl.remove();
        quickActionsEl = null;
      }
    },
    updateStreamingMessage: messageList.updateStreamingMessage,
    finishStreaming: messageList.finishStreaming,
    showTyping: messageList.showTyping,
    hideTyping: messageList.hideTyping,
    disableInput: inputArea.disable,
    enableInput: inputArea.enable,
    showError: messageList.showError,
    hideError: messageList.hideError,
    focusInput: inputArea.focus,
    updateConfig(cfg: TenantWidgetConfig) {
      container.setAttribute('aria-label', `Chat with ${cfg.tenantName}`);

      const newHeader = createHeader(cfg.botName ?? cfg.tenantName, cfg.avatar, onClose);
      container.replaceChild(newHeader, header);
      header = newHeader;

      renderQuickActions(cfg.quickActions);
    },
  };
}
