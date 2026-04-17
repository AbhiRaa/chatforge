import { validateOutboundUrl } from '../../lib/url-guard.js';
import { WooCommerceAdapter, WooCommerceApiError, type WooCommerceConfig } from './woocommerce.adapter.js';

export type TestConnectionResult =
  | { ok: true; storeName: string; productCount: number }
  | {
      ok: false;
      reason: 'unreachable' | 'invalid_credentials' | 'not_woocommerce' | 'unknown';
      message: string;
    };

const PROBE_TIMEOUT_MS = 15_000;

/**
 * Exercises a WooCommerce site with the supplied credentials.
 * Returns a 200-style result object in every case — `ok:false` means the user
 * entered something bad, not that the server had an error.
 */
export async function testWooCommerceConnection(
  config: WooCommerceConfig,
): Promise<TestConnectionResult> {
  try {
    await validateOutboundUrl(config.url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: 'unreachable', message: msg };
  }

  let adapter: WooCommerceAdapter;
  try {
    adapter = new WooCommerceAdapter(config);
  } catch (err) {
    return {
      ok: false,
      reason: 'unreachable',
      message: err instanceof Error ? err.message : 'Invalid URL',
    };
  }

  try {
    const result = await withTimeout(adapter.getProducts(1, 1), PROBE_TIMEOUT_MS);
    const storeName = await fetchStoreName(config.url);
    return {
      ok: true,
      storeName,
      productCount: result.total,
    };
  } catch (err) {
    return mapError(err);
  }
}

async function fetchStoreName(url: string): Promise<string> {
  const base = url.replace(/\/$/, '');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const res = await fetch(`${base}/wp-json`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { name?: string };
      if (body.name && typeof body.name === 'string') return body.name;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // fall through to hostname fallback
  }
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function mapError(err: unknown): TestConnectionResult {
  if (err instanceof WooCommerceApiError) {
    if (err.status === 401 || err.status === 403) {
      return {
        ok: false,
        reason: 'invalid_credentials',
        message:
          'API keys rejected — regenerate them in WooCommerce → Settings → Advanced → REST API',
      };
    }
    if (err.status === 404) {
      return {
        ok: false,
        reason: 'not_woocommerce',
        message:
          'This site does not appear to be a WooCommerce store (REST API endpoint not found).',
      };
    }
    return { ok: false, reason: 'unknown', message: err.message };
  }

  if (err instanceof SyntaxError) {
    return {
      ok: false,
      reason: 'not_woocommerce',
      message: 'Site responded with non-JSON content — is the WooCommerce REST API enabled?',
    };
  }

  const errObj = err as { name?: string; message?: string; cause?: { code?: string } } | null;
  const code = errObj?.cause?.code ?? '';
  const message = errObj?.message ?? String(err);

  if (errObj?.name === 'TimeoutError' || message.includes('timed out')) {
    return {
      ok: false,
      reason: 'unreachable',
      message: 'Request timed out — check that the site is online and reachable.',
    };
  }

  if (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    message.toLowerCase().includes('fetch failed')
  ) {
    return {
      ok: false,
      reason: 'unreachable',
      message: 'Could not reach the site — check the URL and that your WordPress site is online.',
    };
  }

  return { ok: false, reason: 'unknown', message };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`Request timed out after ${ms}ms`);
      err.name = 'TimeoutError';
      reject(err);
    }, ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
