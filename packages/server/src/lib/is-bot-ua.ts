/**
 * Curated User-Agent regex list used by the widget visit beacon
 * (`POST /api/chat/visit`) to silently drop non-human traffic before it lands
 * in `AnalyticsEvent` and inflates the funnel's top stage.
 *
 * First line of defense, not the only line. False *negatives* (missed bots)
 * are acceptable for v1 — they slightly inflate Visited counts. False
 * *positives* (legitimate users mistaken for bots) silently undercount the
 * funnel, so patterns here lean narrow rather than aggressive.
 *
 * Sources: Googlebot / Bingbot / Yandex / DuckDuckBot / Baidu / AhrefsBot /
 * SemrushBot / DotBot / MJ12 / Rogerbot are the common search/SEO crawlers.
 * facebookexternalhit / Twitterbot / LinkedInBot / WhatsApp / Slackbot /
 * TelegramBot cover OpenGraph preview fetchers that hit every linked URL.
 * HeadlessChrome / Puppeteer / PhantomJS / Playwright / Cypress cover
 * common automation frameworks. Catchalls for `bot\b`, `crawler`, `spider`,
 * `scraper` are broad but the word-boundary on `bot` avoids matching
 * legitimate browser tokens that happen to contain "bot" as a substring.
 */
export const BOT_UA_PATTERNS: readonly RegExp[] = [
  /googlebot/i,
  /bingbot/i,
  /yandex/i,
  /duckduckbot/i,
  /baiduspider/i,
  /ahrefsbot/i,
  /semrushbot/i,
  /dotbot/i,
  /mj12bot/i,
  /rogerbot/i,
  /facebookexternalhit/i,
  /twitterbot/i,
  /linkedinbot/i,
  /whatsapp/i,
  /slackbot/i,
  /telegrambot/i,
  /headlesschrome/i,
  /puppeteer/i,
  /phantomjs/i,
  /playwright/i,
  /cypress/i,
  /\bbot\b/i,
  /crawler/i,
  /spider/i,
  /scraper/i,
];

/**
 * Returns true when the request looks bot-originated and should be silently
 * dropped from visit tracking. Legitimate browsers always send a UA; a
 * missing UA (undefined / empty) is treated as a bot.
 */
export function isBotUserAgent(ua: string | undefined | null): boolean {
  if (!ua) return true;
  return BOT_UA_PATTERNS.some((p) => p.test(ua));
}
