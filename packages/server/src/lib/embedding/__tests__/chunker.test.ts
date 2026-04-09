import { describe, it, expect } from 'vitest';
import { chunkText } from '../chunker.js';

describe('chunkText', () => {
  it('returns the original text when it fits in one chunk', () => {
    const text = 'Hello world this is a short text';
    const chunks = chunkText(text, 500, 50);
    expect(chunks).toEqual([text]);
  });

  it('returns single-element array for empty string', () => {
    const chunks = chunkText('');
    expect(chunks).toEqual(['']);
  });

  it('splits long text into multiple chunks', () => {
    const words = Array.from({ length: 100 }, (_, i) => `word${i}`);
    const text = words.join(' ');
    const chunks = chunkText(text, 30, 5);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      const chunkWords = chunk.split(/\s+/);
      expect(chunkWords.length).toBeLessThanOrEqual(30);
    }
  });

  it('includes overlap between consecutive chunks', () => {
    const words = Array.from({ length: 50 }, (_, i) => `w${i}`);
    const text = words.join(' ');
    const chunks = chunkText(text, 20, 5);

    expect(chunks.length).toBe(3);

    const firstChunkWords = chunks[0]!.split(' ');
    const secondChunkWords = chunks[1]!.split(' ');

    const lastFiveOfFirst = firstChunkWords.slice(-5);
    const firstFiveOfSecond = secondChunkWords.slice(0, 5);
    expect(firstFiveOfSecond).toEqual(lastFiveOfFirst);
  });

  it('handles single-word input', () => {
    const chunks = chunkText('hello');
    expect(chunks).toEqual(['hello']);
  });

  it('uses default values of 500 max tokens and 50 overlap', () => {
    const words = Array.from({ length: 600 }, (_, i) => `word${i}`);
    const text = words.join(' ');
    const chunks = chunkText(text);

    expect(chunks.length).toBe(2);
    const firstChunkWords = chunks[0]!.split(' ');
    expect(firstChunkWords.length).toBe(500);
  });
});
