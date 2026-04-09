import type { WidgetConfig } from '../types.js';

export class ChatWidget {
  private container: HTMLElement | null = null;

  constructor(private readonly config: WidgetConfig) {}

  mount(): void {
    const targetId = this.config.containerId ?? 'chatforge-widget';
    this.container = document.getElementById(targetId);
    // TODO: render chat UI
  }

  unmount(): void {
    if (this.container) {
      this.container.innerHTML = '';
      this.container = null;
    }
  }

  open(): void {
    // TODO: implement
  }

  close(): void {
    // TODO: implement
  }
}
