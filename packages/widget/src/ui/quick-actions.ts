export function createQuickActions(
  actions: string[],
  onAction: (action: string) => void,
): HTMLElement {
  const container = document.createElement('div');
  container.className = 'cf-quick-actions';

  for (const action of actions) {
    const btn = document.createElement('button');
    btn.className = 'cf-quick-action';
    btn.textContent = action;
    btn.addEventListener('click', () => onAction(action));
    container.appendChild(btn);
  }

  return container;
}
