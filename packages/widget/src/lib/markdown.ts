const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

export function renderMarkdown(text: string): string {
  const lines = text.split('\n');
  const output: string[] = [];
  let inList: 'ul' | 'ol' | null = null;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;

    // close list if current line isn't a list item
    const isUl = /^\s*[-*]\s+/.test(line);
    const isOl = /^\s*\d+\.\s+/.test(line);

    if (inList && !isUl && !isOl) {
      output.push(`</${inList}>`);
      inList = null;
    }

    // unordered list
    if (isUl) {
      if (inList !== 'ul') {
        if (inList) output.push(`</${inList}>`);
        output.push('<ul>');
        inList = 'ul';
      }
      const content = line.replace(/^\s*[-*]\s+/, '');
      output.push(`<li>${renderInline(content)}</li>`);
      continue;
    }

    // ordered list
    if (isOl) {
      if (inList !== 'ol') {
        if (inList) output.push(`</${inList}>`);
        output.push('<ol>');
        inList = 'ol';
      }
      const content = line.replace(/^\s*\d+\.\s+/, '');
      output.push(`<li>${renderInline(content)}</li>`);
      continue;
    }

    // empty line
    if (!line.trim()) {
      output.push('');
      continue;
    }

    // paragraph
    output.push(`<p>${renderInline(line)}</p>`);
  }

  if (inList) output.push(`</${inList}>`);

  return output.join('\n');
}

function renderInline(text: string): string {
  let result = escapeHtml(text);

  // code (backticks) — process before other inline styles
  result = result.replace(/`([^`]+)`/g, '<code>$1</code>');

  // bold
  result = result.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // italic
  result = result.replace(/\*(.+?)\*/g, '<em>$1</em>');

  // links [text](url) — sanitize href, allow balanced parens in URL
  result = result.replace(
    /\[([^\]]+)\]\(((?:[^()]*|\([^()]*\))*)\)/g,
    (_match, text: string, href: string) => {
      if (!/^https?:\/\//i.test(href)) return text;
      const safeHref = href.replace(/"/g, '&quot;');
      return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    },
  );

  return result;
}
