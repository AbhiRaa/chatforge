export function createProactiveTrigger(
  message: string,
  onOpen: () => void,
  onDismiss: () => void,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'cf-proactive';
  el.setAttribute('role', 'alert');

  const closeBtn = document.createElement('button');
  closeBtn.className = 'cf-proactive-close';
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.textContent = '\u00d7';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onDismiss();
  });

  const text = document.createElement('span');
  text.textContent = message;

  el.appendChild(text);
  el.appendChild(closeBtn);
  el.addEventListener('click', onOpen);

  return el;
}
