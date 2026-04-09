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
});
