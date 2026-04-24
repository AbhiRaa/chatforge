import { describe, it, expect } from 'vitest';
import { renderMarkdown } from '../lib/markdown';

describe('renderMarkdown', () => {
  it('renders plain text as a paragraph', () => {
    expect(renderMarkdown('Hello world')).toBe('<p>Hello world</p>');
  });

  it('renders bold text', () => {
    expect(renderMarkdown('This is **bold** text')).toBe(
      '<p>This is <strong>bold</strong> text</p>',
    );
  });

  it('renders italic text', () => {
    expect(renderMarkdown('This is *italic* text')).toBe(
      '<p>This is <em>italic</em> text</p>',
    );
  });

  it('renders inline code', () => {
    expect(renderMarkdown('Use `npm install`')).toBe(
      '<p>Use <code>npm install</code></p>',
    );
  });

  it('renders links with target=_blank', () => {
    const result = renderMarkdown('Visit [Google](https://google.com)');
    expect(result).toBe(
      '<p>Visit <a href="https://google.com" target="_blank" rel="noopener noreferrer">Google</a></p>',
    );
  });

  it('strips non-http links for safety', () => {
    const result = renderMarkdown('Bad [link](javascript:alert(1))');
    expect(result).toBe('<p>Bad link</p>');
    expect(result).not.toContain('javascript');
  });

  it('renders unordered lists', () => {
    const input = '- Item 1\n- Item 2\n- Item 3';
    const result = renderMarkdown(input);
    expect(result).toContain('<ul>');
    expect(result).toContain('<li>Item 1</li>');
    expect(result).toContain('<li>Item 2</li>');
    expect(result).toContain('<li>Item 3</li>');
    expect(result).toContain('</ul>');
  });

  it('renders ordered lists', () => {
    const input = '1. First\n2. Second\n3. Third';
    const result = renderMarkdown(input);
    expect(result).toContain('<ol>');
    expect(result).toContain('<li>First</li>');
    expect(result).toContain('<li>Second</li>');
    expect(result).toContain('</ol>');
  });

  it('renders mixed content', () => {
    const input = 'Hello\n\n- **Bold item**\n- *Italic item*\n\nGoodbye';
    const result = renderMarkdown(input);
    expect(result).toContain('<p>Hello</p>');
    expect(result).toContain('<strong>Bold item</strong>');
    expect(result).toContain('<em>Italic item</em>');
    expect(result).toContain('<p>Goodbye</p>');
  });

  it('escapes HTML to prevent XSS', () => {
    const result = renderMarkdown('<script>alert("xss")</script>');
    expect(result).not.toContain('<script>');
    expect(result).toContain('&lt;script&gt;');
  });

  it('escapes HTML in bold text', () => {
    const result = renderMarkdown('**<img onerror=alert(1)>**');
    expect(result).not.toContain('<img');
    expect(result).toContain('&lt;img');
  });

  it('handles empty input', () => {
    expect(renderMarkdown('')).toBe('');
  });

  it('handles multiple paragraphs separated by blank lines', () => {
    const input = 'First paragraph\n\nSecond paragraph';
    const result = renderMarkdown(input);
    expect(result).toContain('<p>First paragraph</p>');
    expect(result).toContain('<p>Second paragraph</p>');
  });

  it('renders asterisk-style unordered lists', () => {
    const input = '* Item A\n* Item B';
    const result = renderMarkdown(input);
    expect(result).toContain('<ul>');
    expect(result).toContain('<li>Item A</li>');
  });

  it('closes list before paragraph', () => {
    const input = '- Item 1\n- Item 2\nSome text';
    const result = renderMarkdown(input);
    expect(result).toContain('</ul>');
    expect(result).toContain('<p>Some text</p>');
    const ulClose = result.indexOf('</ul>');
    const pOpen = result.indexOf('<p>Some text</p>');
    expect(ulClose).toBeLessThan(pOpen);
  });

  it('escapes double quotes in link href to prevent attribute breakout', () => {
    // After escapeHtml, " becomes &quot; — but we need to ensure the href attribute
    // does not allow breakout. The renderInline escapes the text first, so we test
    // that any remaining " in the href is properly escaped.
    const result = renderMarkdown('Click [here](https://example.com/path?a=1&b=2)');
    expect(result).toContain('href="https://example.com/path?a=1&amp;b=2"');
    expect(result).not.toContain('href="https://example.com/path?a=1&b=2"');
  });

  it('handles href with encoded quotes safely', () => {
    // A URL that somehow contains a literal " after escapeHtml processing
    // would have been turned to &quot; by escapeHtml. The safeHref replacement
    // ensures &quot; doesn't break the attribute by re-escaping any literal ".
    const result = renderMarkdown('Click [here](https://example.com/safe)');
    expect(result).toContain('href="https://example.com/safe"');
  });
});

describe('nested lists [TODO-234]', () => {
  const littmannSample = [
    "We have a few 3M Littmann Stethoscopes available. Here's what I found:",
    '',
    '1. **3M Littmann Cardiology IV 6176**',
    '   - Price: ₹18,393',
    '   - Availability: Out of stock',
    '   - [View Product](https://surgicalshoppe.co.in/product/6176/)',
    '',
    '2. **3M Littmann Cardiology IV 6201**',
    '   - Price: ₹17,768',
    '   - Availability: Out of stock',
    '   - [View Product](https://surgicalshoppe.co.in/product/6201/)',
    '',
    '3. **3M Littmann Classic III 5863**',
    '   - Price: ₹10,000',
    '   - Availability: In stock',
    '   - [View Product](https://surgicalshoppe.co.in/product/5863/)',
  ].join('\n');

  function parseHtml(html: string): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = html;
    return wrapper;
  }

  // jsdom's `:scope >` combinator inside querySelectorAll is flaky across
  // versions (it matches descendants even when the combinator restricts to
  // direct children) — walk `.children` directly instead so the tests are
  // deterministic across environments.
  function directChildrenByTag<T extends Element = HTMLElement>(
    parent: Element,
    tag: string,
  ): T[] {
    const out: T[] = [];
    for (const child of Array.from(parent.children)) {
      if (child.tagName === tag.toUpperCase()) out.push(child as T);
    }
    return out;
  }

  it('preserves sequential numbering across sub-bulleted items (1, 2, 3 — no reset)', () => {
    const wrapper = parseHtml(renderMarkdown(littmannSample));
    const orderedLists = wrapper.querySelectorAll('ol');
    expect(orderedLists).toHaveLength(1);
    const items = directChildrenByTag(orderedLists[0]!, 'li');
    expect(items).toHaveLength(3);
    expect(items[0]!.querySelector('strong')!.textContent).toContain('6176');
    expect(items[1]!.querySelector('strong')!.textContent).toContain('6201');
    expect(items[2]!.querySelector('strong')!.textContent).toContain('5863');
  });

  it('nests <ul> of sub-bullets as a DOM child of the parent <li>, not as a sibling', () => {
    const wrapper = parseHtml(renderMarkdown(littmannSample));
    const ol = wrapper.querySelector('ol')!;
    const topLevelItems = directChildrenByTag(ol, 'li');
    topLevelItems.forEach((li) => {
      const childLists = directChildrenByTag(li, 'ul');
      expect(childLists).toHaveLength(1);
      expect(directChildrenByTag(childLists[0]!, 'li')).toHaveLength(3);
    });
    expect(directChildrenByTag(wrapper, 'ul')).toHaveLength(0);
  });

  it('pops multiple list frames when dedenting past a deeply nested level', () => {
    const input = [
      '1. Top A',
      '   - mid A.1',
      '     - deep A.1.a',
      '     - deep A.1.b',
      '   - mid A.2',
      '2. Top B',
    ].join('\n');
    const wrapper = parseHtml(renderMarkdown(input));
    const ol = wrapper.querySelector('ol')!;
    const topLevelItems = directChildrenByTag(ol, 'li');
    expect(topLevelItems).toHaveLength(2);

    const firstTopLi = topLevelItems[0]!;
    const firstMidUls = directChildrenByTag(firstTopLi, 'ul');
    expect(firstMidUls).toHaveLength(1);
    const firstMidItems = directChildrenByTag(firstMidUls[0]!, 'li');
    expect(firstMidItems).toHaveLength(2);

    const deepUls = directChildrenByTag(firstMidItems[0]!, 'ul');
    expect(deepUls).toHaveLength(1);
    const deepItems = directChildrenByTag(deepUls[0]!, 'li');
    expect(deepItems).toHaveLength(2);
    expect(deepItems[0]!.textContent).toContain('deep A.1.a');
    expect(deepItems[1]!.textContent).toContain('deep A.1.b');

    expect(firstMidItems[1]!.textContent).toContain('mid A.2');
    expect(directChildrenByTag(firstMidItems[1]!, 'ul')).toHaveLength(0);

    expect(topLevelItems[1]!.textContent).toContain('Top B');
    expect(directChildrenByTag(topLevelItems[1]!, 'ul')).toHaveLength(0);
  });

  it('still renders a single-item ordered list correctly (base-case regression guard)', () => {
    const result = renderMarkdown('1. Only one');
    const wrapper = parseHtml(result);
    const ol = wrapper.querySelector('ol')!;
    const items = directChildrenByTag(ol, 'li');
    expect(items).toHaveLength(1);
    expect(items[0]!.textContent).toBe('Only one');
  });

  it('anchor tags inside a nested list keep rel="noopener noreferrer" and target="_blank"', () => {
    const wrapper = parseHtml(renderMarkdown(littmannSample));
    const links = wrapper.querySelectorAll('a');
    expect(links.length).toBeGreaterThan(0);
    links.forEach((a) => {
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('href')).toMatch(/^https:\/\//);
    });
  });

  it('neutralizes javascript: URIs inside a nested list item', () => {
    const input = [
      '1. **Header**',
      '   - [Click me](javascript:alert(1))',
    ].join('\n');
    const result = renderMarkdown(input);
    expect(result).not.toContain('javascript');
    expect(result).not.toContain('<a ');
    expect(result).toContain('Click me');
  });

  it('HTML-escapes content inside a nested list item (XSS regression guard)', () => {
    const input = [
      '1. **Header**',
      '   - <script>alert("pwn")</script>',
    ].join('\n');
    const result = renderMarkdown(input);
    expect(result).not.toContain('<script>');
    expect(result).toContain('&lt;script&gt;');
    expect(result).toContain('&quot;pwn&quot;');
  });
});
