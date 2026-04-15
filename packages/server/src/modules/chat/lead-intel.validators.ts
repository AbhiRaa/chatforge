import { isValidNameOrOrg } from './chat.service.js';

/**
 * Pure, deterministic validators that run on LLM-extracted lead intel.
 * The LLM proposes raw values; these functions normalize or reject them.
 * Keeping this logic in regex-land (where regex shines: strict format checks)
 * catches LLM hallucinations like 11-digit phones or fabricated emails.
 */

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

/**
 * Default country code for phone normalization when a tenant doesn't declare
 * one. India (+91) is the first tenant market; `DEFAULT_COUNTRY_CODE_BY_TENANT`
 * resolves per-tenant overrides.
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

  // Strip to digits + at-most-one leading +.
  let digits = raw.replace(/[^\d+]/g, '');
  // Collapse all but the first leading `+`.
  digits = digits.replace(/(?!^)\+/g, '');

  const ccDigits = countryCode.slice(1); // "91", "1", "44", ...
  // Accept optional `+` or country prefix or leading `0`.
  const prefixRegex = new RegExp(`^\\+?(?:${ccDigits}|0)?(\\d+)$`);
  const match = digits.match(prefixRegex);
  if (!match?.[1]) return null;

  const national = match[1];
  const pattern = NATIONAL_PATTERNS[countryCode] ?? FALLBACK_NATIONAL;
  if (!pattern.test(national)) return null;

  return `${countryCode}${national}`;
}

/**
 * Resolve the default country code for a tenant's lead capture pipeline.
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

export function validatePhone(
  raw: string | null | undefined,
  countryCode: string = DEFAULT_COUNTRY_CODE,
): string | null {
  return toE164(raw, countryCode);
}

export function validateEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254) return null;
  if (!EMAIL_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function validateName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!isValidNameOrOrg(trimmed)) return null;
  // Must have at least one letter token; reject pure-digit or symbol strings
  const letterCount = (trimmed.match(/[a-zA-Z]/g) ?? []).length;
  if (letterCount < 2) return null;
  return trimmed;
}

/**
 * Phrase markers that indicate the LLM captured a prose fragment rather than
 * a proper organization name. "I need 50 X for our hospital" should NOT yield
 * `organization: "our hospital"`.
 */
const ORG_PHRASE_REJECTS = [
  'our ', 'your ', 'their ', 'my ', 'the ',
  'i need', 'we need', 'i want', 'we want',
  'for our', 'for my', 'for the',
  'any ', 'some ', 'a lot', 'please',
];

export function validateOrganization(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!isValidNameOrOrg(trimmed)) return null;
  const lower = trimmed.toLowerCase();

  // Reject if it starts with a phrase marker — these are prose, not org names
  if (ORG_PHRASE_REJECTS.some((p) => lower.startsWith(p))) return null;

  // Reject if the whole string is lowercased (proper org names have at least one capital)
  if (trimmed === trimmed.toLowerCase() && /[a-z]/.test(trimmed)) return null;

  return trimmed;
}
