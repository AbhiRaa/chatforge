import { ChatForgeWidget } from './widget';
import type { WidgetConfig } from './types';

export type { WidgetConfig, TenantWidgetConfig, ChatMessage, ProductCard, HistoryResponse, HistoryMessage } from './types';
export { ChatForgeWidget } from './widget';

function autoInit(): void {
  const script = document.currentScript as HTMLScriptElement | null;
  if (!script) return;

  const tenantKey = script.dataset['tenant'];
  if (!tenantKey) return;

  const apiUrl = script.dataset['apiUrl'] ?? deriveApiUrl(script.src);
  const position = script.dataset['position'] === 'bottom-left' ? 'bottom-left' : 'bottom-right';
  const darkMode = parseDarkMode(script.dataset['darkMode']);
  const dir = script.dataset['dir'] === 'rtl' ? 'rtl' : 'ltr';
  const persistSession = script.dataset['persist'] !== 'false';

  const config: WidgetConfig = {
    tenantKey,
    apiUrl,
    position,
    darkMode,
    dir,
    persistSession,
  };

  const widget = new ChatForgeWidget(config);
  widget.mount().catch((err) => {
    console.error('[ChatForge] Failed to initialize widget:', err);
  });

  // expose on window for programmatic control
  (window as unknown as Record<string, unknown>)['ChatForge'] = widget;
}

function deriveApiUrl(scriptSrc: string): string {
  try {
    const url = new URL(scriptSrc);
    return `${url.protocol}//${url.host}`;
  } catch {
    return window.location.origin;
  }
}

function parseDarkMode(value: string | undefined): boolean | 'auto' {
  if (value === 'true') return true;
  if (value === 'auto') return 'auto';
  return false;
}

// auto-init when script loads
autoInit();
