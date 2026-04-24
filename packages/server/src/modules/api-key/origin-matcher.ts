/**
 * Matches the request's `Origin` header against a key's allowedOrigins list.
 *
 * Rules:
 * - Empty patterns array => unrestricted (backward-compatible behavior for keys
 *   created before TODO-201). Always returns true.
 * - Non-empty patterns => origin must be present, and must match at least one
 *   pattern exactly (or, for wildcard patterns, as a proper subdomain).
 *
 * Wildcard syntax: `https://*.example.com` matches any host that ends with
 * `.example.com` (including multi-level subdomains like `a.b.example.com`).
 * The wildcard requires AT LEAST one subdomain component — the bare origin
 * `https://example.com` is NOT matched by `https://*.example.com`, which is
 * the classic suffix-match trap (otherwise `https://evilexample.com` would
 * slip through a naive `.endsWith('example.com')` check).
 *
 * Ports and schemes are compared literally. A pattern `https://x.com` does
 * NOT match `https://x.com:443` and vice versa — admins must list each
 * origin they actually serve from.
 */
export function originMatches(
  origin: string | undefined,
  patterns: readonly string[],
): boolean {
  if (patterns.length === 0) return true;
  if (!origin) return false;

  for (const pattern of patterns) {
    if (pattern.includes('://*.')) {
      if (wildcardMatches(origin, pattern)) return true;
      continue;
    }
    if (origin === pattern) return true;
  }
  return false;
}

function wildcardMatches(origin: string, pattern: string): boolean {
  // Extract scheme and suffix from `scheme://*.suffix`
  const schemeEnd = pattern.indexOf('://');
  if (schemeEnd < 0) return false;
  const scheme = pattern.slice(0, schemeEnd);
  const afterScheme = pattern.slice(schemeEnd + 3);
  if (!afterScheme.startsWith('*.')) return false;
  const suffix = afterScheme.slice(2); // e.g. "example.com"
  if (!suffix || suffix.includes('*')) return false;

  const originScheme = origin.slice(0, origin.indexOf('://'));
  if (originScheme !== scheme) return false;
  const originHost = origin.slice(origin.indexOf('://') + 3);

  // Must be a proper subdomain: end with `.${suffix}` AND have at least one
  // char before that dot. This rejects both the bare suffix
  // (`https://example.com` vs `https://*.example.com`) and the look-alike
  // suffix trap (`https://evilexample.com`).
  if (!originHost.endsWith('.' + suffix)) return false;
  const prefix = originHost.slice(0, originHost.length - suffix.length - 1);
  if (prefix.length === 0) return false;
  // Prefix must not contain the `://` separator or other garbage — we enforce
  // "valid hostname characters" loosely here. Multi-level subdomains (`a.b`)
  // are allowed inside the prefix.
  if (prefix.includes('/')) return false;

  return true;
}

/**
 * Validates a single origin pattern string. Returns true when the pattern is
 * suitable for storage in ApiKey.allowedOrigins.
 *
 * Accepts:
 * - `https://example.com` / `http://example.com` (exact origin, no trailing slash, no path)
 * - `https://example.com:3000` (exact origin with explicit port)
 * - `https://*.example.com` (wildcard subdomain)
 */
export function isValidOriginPattern(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length === 0) return false;
  if (raw.endsWith('/')) return false;
  if (raw.includes(' ')) return false;

  const schemeEnd = raw.indexOf('://');
  if (schemeEnd < 0) return false;
  const scheme = raw.slice(0, schemeEnd);
  if (scheme !== 'https' && scheme !== 'http') return false;

  const afterScheme = raw.slice(schemeEnd + 3);
  if (afterScheme.length === 0) return false;
  // No paths or query strings
  if (afterScheme.includes('/') || afterScheme.includes('?') || afterScheme.includes('#')) {
    return false;
  }

  if (afterScheme.startsWith('*.')) {
    const suffix = afterScheme.slice(2);
    if (suffix.length === 0) return false;
    if (suffix.includes('*')) return false;
    // Suffix must have at least one dot — `*.com` is too broad to be safe.
    if (!suffix.includes('.')) return false;
    return isValidHostnameWithOptionalPort(suffix);
  }

  return isValidHostnameWithOptionalPort(afterScheme);
}

function isValidHostnameWithOptionalPort(host: string): boolean {
  const colonIdx = host.lastIndexOf(':');
  let hadExplicitPort = false;
  if (colonIdx >= 0 && /^\d+$/.test(host.slice(colonIdx + 1))) {
    const port = parseInt(host.slice(colonIdx + 1), 10);
    if (port <= 0 || port > 65535) return false;
    host = host.slice(0, colonIdx);
    hadExplicitPort = true;
  }
  // Minimal hostname validator: letters, digits, dot, hyphen. Normally require
  // a dot (TLD-ish), but allow dotless hosts when an explicit port is present —
  // that covers the dev case `http://localhost:5173` without opening the door
  // to `https://localhost` matching arbitrary hosts.
  if (!/^[a-zA-Z0-9.-]+$/.test(host)) return false;
  return host.includes('.') || hadExplicitPort;
}
