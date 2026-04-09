import { ICON_MINIMIZE } from './icons';

export function createHeader(
  name: string,
  avatar: string | undefined,
  onClose: () => void,
): HTMLElement {
  const header = document.createElement('div');
  header.className = 'cf-header';

  const avatarEl = avatar
    ? `<img class="cf-header-avatar" src="${encodeURI(avatar)}" alt="${name}" />`
    : `<div class="cf-header-avatar"></div>`;

  header.innerHTML = `
    ${avatarEl}
    <div class="cf-header-info">
      <div class="cf-header-name">${escapeText(name)}</div>
      <div class="cf-header-status">Online</div>
    </div>
    <button class="cf-header-close" aria-label="Minimize chat">${ICON_MINIMIZE}</button>
  `;

  const closeBtn = header.querySelector('.cf-header-close') as HTMLButtonElement;
  closeBtn.addEventListener('click', onClose);

  return header;
}

function escapeText(text: string): string {
  const el = document.createElement('span');
  el.textContent = text;
  return el.innerHTML;
}
