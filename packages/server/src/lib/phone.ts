/**
 * Phone-number normalization helpers shared across modules.
 *
 * Lives in `lib/` (not in any feature module) so cross-module callers
 * — chat lead-intel, integration order-tracking — can import without
 * pulling each other's eval-time deps.
 */

/**
 * Default country code applied when a tenant has no explicit override.
 * India (+91) is the first tenant market.
 */
export const DEFAULT_COUNTRY_CODE = '+91';

/**
 * Per-country validation patterns applied AFTER the country prefix is stripped.
 * Each value matches only the national significant digits.
 * - `+91`: 10-digit Indian mobile starting 6-9.
 * - `+1`:  10-digit NANP, area code starts 2-9.
 * - `+44`: 9-10 digit UK national number starting 1-9.
 * Unknown prefixes fall back to a generic E.164 rule (7-15 national digits,
 * first digit not 0).
 */
const NATIONAL_PATTERNS: Record<string, RegExp> = {
  '+91': /^[6-9]\d{9}$/,
  '+1': /^[2-9]\d{9}$/,
  '+44': /^[1-9]\d{8,9}$/,
};

const FALLBACK_NATIONAL = /^[1-9]\d{6,14}$/;

/**
 * Normalize a raw phone string into E.164 form using the provided country code.
 *
 * Strips whitespace/dashes/parens and at most one leading `+`; optionally
 * consumes the country-code digits (minus the `+`) or a leading `0` trunk
 * prefix. The remaining national digits are validated against the per-country
 * pattern (falling back to a generic E.164 rule for unknown prefixes) and
 * reconcatenated with `countryCode`.
 */
export function toE164(
  raw: string | null | undefined,
  countryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  if (!raw) return null;
  if (!/^\+\d{1,3}$/.test(countryCode)) return null;

  let digits = raw.replace(/[^\d+]/g, '');
  digits = digits.replace(/(?!^)\+/g, '');

  const ccDigits = countryCode.slice(1);
  const prefixRegex = new RegExp(`^\\+?(?:${ccDigits}|0)?(\\d+)$`);
  const match = digits.match(prefixRegex);
  if (!match?.[1]) return null;

  const national = match[1];
  const pattern = NATIONAL_PATTERNS[countryCode] ?? FALLBACK_NATIONAL;
  if (!pattern.test(national)) return null;

  return `${countryCode}${national}`;
}

/**
 * Resolve the default country code for a tenant's outbound flows
 * (lead capture, order verification, etc).
 *
 * Reads `tenantConfig.defaultCountryCode` (stored in the tenant's untyped
 * `config Json` column). Returns it iff it's a non-empty string matching
 * `/^\+\d{1,3}$/`; otherwise falls back to the global default.
 */
export function DEFAULT_COUNTRY_CODE_BY_TENANT(tenantConfig: unknown): string {
  if (tenantConfig && typeof tenantConfig === 'object') {
    const cfg = tenantConfig as { defaultCountryCode?: unknown };
    if (typeof cfg.defaultCountryCode === 'string' && /^\+\d{1,3}$/.test(cfg.defaultCountryCode)) {
      return cfg.defaultCountryCode;
    }
  }
  return DEFAULT_COUNTRY_CODE;
}
