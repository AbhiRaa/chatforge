export function createTypingIndicator(): {
  element: HTMLElement;
  show: () => void;
  hide: () => void;
} {
  const el = document.createElement('div');
  el.className = 'cf-typing';
  el.setAttribute('aria-label', 'Assistant is typing');
  el.innerHTML = `
    <span class="cf-typing-dot"></span>
    <span class="cf-typing-dot"></span>
    <span class="cf-typing-dot"></span>
  `;
  el.style.display = 'none';

  return {
    element: el,
    show() { el.style.display = 'flex'; },
    hide() { el.style.display = 'none'; },
  };
}
