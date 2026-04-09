import { ICON_SEND } from './icons';

export function createInputArea(onSend: (message: string) => void): {
  element: HTMLElement;
  disable: () => void;
  enable: () => void;
  focus: () => void;
} {
  const container = document.createElement('div');
  container.className = 'cf-input-area';

  const textarea = document.createElement('textarea');
  textarea.className = 'cf-input';
  textarea.placeholder = 'Type a message...';
  textarea.rows = 1;
  textarea.setAttribute('aria-label', 'Message input');

  const sendBtn = document.createElement('button');
  sendBtn.className = 'cf-send-btn';
  sendBtn.setAttribute('aria-label', 'Send message');
  sendBtn.innerHTML = ICON_SEND;

  container.appendChild(textarea);
  container.appendChild(sendBtn);

  function send() {
    const text = textarea.value.trim();
    if (!text) return;
    onSend(text);
    textarea.value = '';
    autoResize();
    textarea.focus();
  }

  function autoResize() {
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px';
  }

  textarea.addEventListener('input', autoResize);

  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  sendBtn.addEventListener('click', send);

  return {
    element: container,
    disable() {
      textarea.disabled = true;
      sendBtn.disabled = true;
    },
    enable() {
      textarea.disabled = false;
      sendBtn.disabled = false;
    },
    focus() {
      textarea.focus();
    },
  };
}
