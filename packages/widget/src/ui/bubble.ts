import { ICON_CHAT, ICON_CLOSE } from './icons';

export function createBubble(onClick: () => void): {
  element: HTMLButtonElement;
  setOpen: (open: boolean) => void;
  setBadge: (count: number) => void;
} {
  const btn = document.createElement('button');
  btn.className = 'cf-bubble';
  btn.setAttribute('aria-label', 'Open chat');
  btn.innerHTML = `${ICON_CHAT}<span class="cf-bubble-badge" data-count="0"></span>`;
  btn.addEventListener('click', onClick);

  const badge = btn.querySelector('.cf-bubble-badge') as HTMLSpanElement;

  return {
    element: btn,
    setOpen(open: boolean) {
      btn.classList.toggle('cf-open', open);
      btn.innerHTML = open
        ? `${ICON_CLOSE}<span class="cf-bubble-badge" data-count="0"></span>`
        : `${ICON_CHAT}<span class="cf-bubble-badge" data-count="${badge.dataset['count'] ?? '0'}"></span>`;
      btn.setAttribute('aria-label', open ? 'Close chat' : 'Open chat');
    },
    setBadge(count: number) {
      const currentBadge = btn.querySelector('.cf-bubble-badge') as HTMLSpanElement;
      if (currentBadge) {
        currentBadge.textContent = count > 0 ? String(count > 99 ? '99+' : count) : '';
        currentBadge.dataset['count'] = String(count);
      }
    },
  };
}
