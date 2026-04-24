/**
 * EmailTemplate — declarative email body + subject generator.
 *
 * Each template exports `subject(vars) / html(vars) / text(vars)` functions
 * instead of a string template-literal so TypeScript can enforce that every
 * variable site is typed. No runtime substitution engine — the functions just
 * return strings. Keeps dependency count zero and typos fail at compile time.
 */
export interface EmailTemplate<TVars> {
  /** Stable identifier used for analytics tags and logs. */
  id: string;
  subject: (vars: TVars) => string;
  html: (vars: TVars) => string;
  text: (vars: TVars) => string;
}

/** HTML-escape user-provided strings before embedding them in the html body. */
export function escapeHtml(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
