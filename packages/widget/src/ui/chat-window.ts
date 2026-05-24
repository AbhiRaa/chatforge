import type {
  ChatMessage,
  ContactFormPayload,
  HandoffConfig,
  OrderTrackingCard,
  ProductCard,
  TenantWidgetConfig,
} from '../types';
import { createHeader } from './header';
import { createMessageList, type SubmitFeedbackFn } from './message-list';
import type { ContactFormSubmitFn } from './contact-form';
import { createInputArea } from './input-area';
import { createQuickActions } from './quick-actions';

export function createChatWindow(
  tenantConfig: TenantWidgetConfig,
  onSend: (message: string) => void,
  onClose: () => void,
  onFeedback?: SubmitFeedbackFn,
  onSubmitContactForm?: ContactFormSubmitFn,
): {
  element: HTMLElement;
  show: () => void;
  hide: () => void;
  addMessage: (msg: ChatMessage) => void;
  clearWelcome: () => void;
  clearQuickActions: () => void;
  updateStreamingMessage: (content: string) => void;
  finishStreaming: (
    messageId?: string,
    products?: ProductCard[],
    orderTracking?: OrderTrackingCard,
  ) => void;
  showTyping: () => void;
  hideTyping: () => void;
  disableInput: () => void;
  enableInput: () => void;
  showError: (message: string) => void;
  hideError: () => void;
  focusInput: () => void;
  showHandoffButton: (handoff: HandoffConfig) => void;
  showContactForm: (payload: ContactFormPayload) => void;
  showHumanReplyMessage: (
    messageId: string,
    content: string,
    agentName: string,
    timestamp: number,
  ) => void;
  updateConfig: (cfg: TenantWidgetConfig) => void;
} {
  const container = document.createElement('div');
  container.className = 'cf-window';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-label', `Chat with ${tenantConfig.tenantName}`);

  const botLabel = tenantConfig.botName ?? tenantConfig.tenantName;
  const headerLabel = tenantConfig.headerTitle ?? botLabel;
  let header = createHeader(
    composeHeaderName(headerLabel, tenantConfig.tenantName),
    tenantConfig.avatar,
    onClose,
  );
  const messageList = createMessageList(onFeedback, onSubmitContactForm);
  const inputArea = createInputArea(onSend);

  container.appendChild(header);
  container.appendChild(messageList.element);
  container.appendChild(inputArea.element);

  let footer: HTMLElement | null = null;
  if (tenantConfig.showPoweredBy) {
    footer = createPoweredByFooter();
    container.appendChild(footer);
  }

  if (tenantConfig.welcomeMessage) {
    messageList.showWelcome(botLabel, tenantConfig.welcomeMessage);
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
    showHandoffButton: messageList.addHandoffButton,
    showContactForm: messageList.addContactForm,
    showHumanReplyMessage: messageList.addHumanReplyMessage,
    updateConfig(cfg: TenantWidgetConfig) {
      container.setAttribute('aria-label', `Chat with ${cfg.tenantName}`);

      const newHeaderLabel = cfg.headerTitle ?? cfg.botName ?? cfg.tenantName;
      const newHeader = createHeader(
        composeHeaderName(newHeaderLabel, cfg.tenantName),
        cfg.avatar,
        onClose,
      );
      container.replaceChild(newHeader, header);
      header = newHeader;

      if (cfg.showPoweredBy) {
        if (!footer) {
          footer = createPoweredByFooter();
          container.appendChild(footer);
        }
      } else if (footer) {
        footer.remove();
        footer = null;
      }

      renderQuickActions(cfg.quickActions);
    },
  };
}

/**
 * Mirror the dashboard preview (WidgetConfigPage) — `${headerLabel} · ${tenantName}`
 * — so the Brand Name (config.companyName) actually surfaces in the widget
 * header. Skip the suffix when tenantName is falsy or already the visible
 * label (avoids "Acme · Acme" when only Brand Name is set).
 */
function composeHeaderName(label: string, tenantName: string | undefined): string {
  const trimmedTenant = tenantName?.trim();
  if (!trimmedTenant || trimmedTenant === label.trim()) return label;
  return `${label} · ${trimmedTenant}`;
}

function createPoweredByFooter(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'cf-powered-by';
  // Small unobtrusive attribution. Only rendered when the tenant has
  // explicitly opted in via `showPoweredBy: true`. The flame glyph is
  // sized in em so it tracks the footer text exactly.
  el.innerHTML =
    '<span class="cf-flame" aria-hidden></span>Powered by <span class="cf-brand">ChatForge</span>';
  return el;
}
