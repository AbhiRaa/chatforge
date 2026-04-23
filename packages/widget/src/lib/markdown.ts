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

type ListFrame = {
  type: 'ul' | 'ol';
  indent: number;
  // Index in `output` of the `<li>foo` slot whose `</li>` has not been
  // emitted yet. When closing the li with no nested content between
  // open and close, we mutate that slot to `<li>foo</li>` so the
  // flat-list HTML stays on a single line (matches legacy output and
  // avoids stray whitespace rendering under `white-space: pre-wrap`).
  liOpenIndex: number | null;
};

export function renderMarkdown(text: string): string {
  const lines = text.split('\n');
  const output: string[] = [];
  const stack: ListFrame[] = [];

  function closePendingLi(frame: ListFrame): void {
    if (frame.liOpenIndex === null) return;
    const last = output.length - 1;
    if (frame.liOpenIndex === last) {
      output[last] = `${output[last]!}</li>`;
    } else {
      output.push('</li>');
    }
    frame.liOpenIndex = null;
  }

  function closeTopFrame(): void {
    const frame = stack.pop();
    if (!frame) return;
    closePendingLi(frame);
    output.push(`</${frame.type}>`);
  }

  function closeAllLists(): void {
    while (stack.length > 0) closeTopFrame();
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const ulMatch = /^(\s*)[-*]\s+/.exec(line);
    const olMatch = /^(\s*)\d+\.\s+/.exec(line);

    if (!ulMatch && !olMatch) {
      if (!line.trim()) {
        // Blank lines are dropped while any list is open — otherwise
        // they end up as whitespace inside the currently-open <li> and
        // render as empty rows under `white-space: pre-wrap`. Blank
        // lines outside lists pass through to preserve paragraph
        // separation.
        if (stack.length === 0) output.push('');
        continue;
      }
      closeAllLists();
      output.push(`<p>${renderInline(line)}</p>`);
      continue;
    }

    const match = (olMatch ?? ulMatch)!;
    const type: 'ul' | 'ol' = olMatch ? 'ol' : 'ul';
    const indent = match[1]!.length;
    const stripRe = olMatch ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/;
    const content = line.replace(stripRe, '');

    while (stack.length > 0 && stack[stack.length - 1]!.indent > indent) {
      closeTopFrame();
    }

    const top = stack[stack.length - 1];

    if (!top || top.indent < indent) {
      // Deeper indent than any open list (or no open list): open a
      // nested list. The parent frame's <li> intentionally stays open
      // so the nested list renders as a DOM child of that <li>.
      output.push(`<${type}>`);
      stack.push({ type, indent, liOpenIndex: null });
    } else if (top.indent === indent && top.type !== type) {
      closeTopFrame();
      output.push(`<${type}>`);
      stack.push({ type, indent, liOpenIndex: null });
    }

    const currentTop = stack[stack.length - 1]!;
    closePendingLi(currentTop);

    output.push(`<li>${renderInline(content)}`);
    currentTop.liOpenIndex = output.length - 1;
  }

  closeAllLists();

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
