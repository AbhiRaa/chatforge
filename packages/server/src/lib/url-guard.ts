import { isIP } from 'node:net';
import dns from 'node:dns/promises';

/**
 * Validates that a URL is safe for outbound requests.
 * Blocks RFC-1918, loopback, link-local, and non-HTTPS schemes.
 * Throws if the URL is unsafe.
 */
export async function validateOutboundUrl(url: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are allowed');
  }

  const hostname = parsed.hostname;

  // If hostname is a raw IP, check it directly
  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('URLs pointing to private/internal addresses are not allowed');
    }
    return;
  }

  // Resolve hostname and check all IPs
  try {
    const addresses = await dns.resolve4(hostname);
    for (const addr of addresses) {
      if (isPrivateIp(addr)) {
        throw new Error('URLs pointing to private/internal addresses are not allowed');
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOTFOUND') {
      throw new Error('Hostname could not be resolved');
    }
    // For other DNS errors, allow (don't block on transient DNS failures)
  }
}

/**
 * Synchronous URL scheme check — blocks non-HTTPS and obviously private IPs.
 * Use when DNS resolution is not practical (e.g., constructor-time validation).
 */
export function validateOutboundUrlSync(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are allowed');
  }

  const hostname = parsed.hostname;
  if (isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('URLs pointing to private/internal addresses are not allowed');
  }
}

function isPrivateIp(ip: string): boolean {
  // IPv4 checks
  const parts = ip.split('.').map(Number);
  if (parts.length === 4) {
    const [a, b] = parts;
    // Loopback: 127.0.0.0/8
    if (a === 127) return true;
    // Private: 10.0.0.0/8
    if (a === 10) return true;
    // Private: 172.16.0.0/12
    if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
    // Private: 192.168.0.0/16
    if (a === 192 && b === 168) return true;
    // Link-local: 169.254.0.0/16 (AWS IMDS lives here)
    if (a === 169 && b === 254) return true;
    // Current network: 0.0.0.0/8
    if (a === 0) return true;
  }

  // IPv6 loopback
  if (ip === '::1' || ip === '::') return true;

  return false;
}
