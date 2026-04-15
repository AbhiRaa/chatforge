import { isValidNameOrOrg } from './chat.service.js';

/**
 * Pure, deterministic validators that run on LLM-extracted lead intel.
 * The LLM proposes raw values; these functions normalize or reject them.
 * Keeping this logic in regex-land (where regex shines: strict format checks)
 * catches LLM hallucinations like 11-digit phones or fabricated emails.
 */

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

/**
 * Default country code for phone normalization. India (+91) is the only tenant
 * market today; future multi-country tenants should override this per-tenant.
 */
export const DEFAULT_COUNTRY_CODE = '+91';

/**
 * Normalize an Indian mobile number into E.164 form (`+91XXXXXXXXXX`).
 *
 * Accepts 10 digits starting [6-9], optionally prefixed by +91 / 91 / 0, with
 * whitespace, dashes, or parentheses stripped. Returns the canonical E.164
 * string (e.g. `+919876543210`) or null.
 *
 * E.164 is the ITU-T standard required by Twilio, WhatsApp Business API, most
 * CRMs, and SMS gateways. Storing in E.164 avoids format drift when the same
 * lead is synced to external systems. Exported separately from `validatePhone`
 * so the fallback regex scanner can reuse the same normalizer.
 */
export function toE164IndianMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, '');

  // Match: optional +, optional 91 or 0, then 10 digits starting 6-9
  const match = digits.match(/^\+?(?:91|0)?([6-9]\d{9})$/);
  if (!match?.[1]) return null;

  return `${DEFAULT_COUNTRY_CODE}${match[1]}`;
}

export function validatePhone(raw: string | null | undefined): string | null {
  return toE164IndianMobile(raw);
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
