import { STOP_WORDS } from '../constants/stop-words.js';

/** Extract the most frequent keywords from an array of messages, excluding stop words. */
export function extractKeywords(messages: string[], limit: number = 20): Array<{ word: string; count: number }> {
  const wordCounts = new Map<string, number>();
  for (const content of messages) {
    const words = content.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
    for (const word of words) {
      if (word.length > 2 && !STOP_WORDS.has(word)) {
        wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1);
      }
    }
  }
  return Array.from(wordCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}
