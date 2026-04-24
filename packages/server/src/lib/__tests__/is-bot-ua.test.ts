import { describe, it, expect } from 'vitest';
import { isBotUserAgent } from '../is-bot-ua.js';

describe('isBotUserAgent', () => {
  it.each([
    ['Googlebot/2.1 (+http://www.google.com/bot.html)', 'search crawler'],
    ['Mozilla/5.0 (compatible; bingbot/2.0)', 'search crawler'],
    ['facebookexternalhit/1.1', 'OG preview'],
    ['Mozilla/5.0 AppleWebKit/537.36 HeadlessChrome/120.0.0.0', 'automation'],
    ['Mozilla/5.0 (compatible; SemrushBot/7~bl)', 'SEO crawler'],
    ['Twitterbot/1.0', 'OG preview'],
    ['Mozilla/5.0 (compatible; AhrefsBot/7.0)', 'SEO crawler'],
    ['Slackbot-LinkExpanding 1.0', 'OG preview'],
    ['WhatsApp/2.21.4.18 A', 'OG preview'],
  ])('flags %s (%s) as a bot', (ua) => {
    expect(isBotUserAgent(ua)).toBe(true);
  });

  it.each([
    [
      'Chrome desktop',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ],
    [
      'Firefox',
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:121.0) Gecko/20100101 Firefox/121.0',
    ],
    [
      'Safari mobile',
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
    ],
    [
      'Edge',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0',
    ],
    [
      'Chrome Android',
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    ],
  ])('passes %s (legit browser) through', (_label, ua) => {
    expect(isBotUserAgent(ua)).toBe(false);
  });

  it('treats undefined UA as a bot', () => {
    expect(isBotUserAgent(undefined)).toBe(true);
  });

  it('treats empty string UA as a bot', () => {
    expect(isBotUserAgent('')).toBe(true);
  });

  it('treats null UA as a bot', () => {
    expect(isBotUserAgent(null)).toBe(true);
  });

  it('uses word-boundary on /bot/ so "abbot" substrings do not trigger the catchall', () => {
    // `\bbot\b` requires word boundaries on both sides. The "compatible; bot"
    // form that generic crawlers use hits the pattern; an embedded substring
    // like "abbot" in an otherwise-legitimate token does not.
    expect(isBotUserAgent('Mozilla abbott compatible')).toBe(false);
    expect(isBotUserAgent('Mozilla (compatible; bot/1.0)')).toBe(true);
  });
});
