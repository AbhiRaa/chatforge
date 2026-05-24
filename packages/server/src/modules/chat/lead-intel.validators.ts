import { isValidNameOrOrg } from './chat.service.js';
import { DEFAULT_COUNTRY_CODE, toE164 } from '../../lib/phone.js';

/**
 * Pure, deterministic validators that run on LLM-extracted lead intel.
 * The LLM proposes raw values; these functions normalize or reject them.
 * Keeping this logic in regex-land (where regex shines: strict format checks)
 * catches LLM hallucinations like 11-digit phones or fabricated emails.
 */

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Re-exports keep the public surface stable for existing call sites that
// import the phone helpers from `lead-intel.validators`.
export { DEFAULT_COUNTRY_CODE, toE164, DEFAULT_COUNTRY_CODE_BY_TENANT } from '../../lib/phone.js';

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
