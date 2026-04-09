import { ChatWidget } from './ui/chat-window.js';
import type { WidgetConfig } from './types.js';

export function initChatForge(config: WidgetConfig): ChatWidget {
  const widget = new ChatWidget(config);
  widget.mount();
  return widget;
}

export type { WidgetConfig } from './types.js';
export { ChatWidget } from './ui/chat-window.js';
