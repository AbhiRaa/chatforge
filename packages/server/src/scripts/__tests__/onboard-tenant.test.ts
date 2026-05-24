import { describe, expect, it } from 'vitest';

import { parseOnboardArgs } from '../onboard-tenant.parser.js';

const baseArgs = [
  '--slug', 'acme',
  '--name', 'Acme Co',
  '--site-url', 'https://acme.test',
  '--admin-email', 'owner@acme.test',
  '--allowed-origins', 'https://acme.test,https://www.acme.test',
  '--wc-consumer-key', 'ck_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
  '--wc-consumer-secret', 'cs_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
];

describe('onboard-tenant.parseOnboardArgs', () => {
  it('parses required flags + WC defaults', () => {
    const parsed = parseOnboardArgs(baseArgs);
    expect(parsed.slug).toBe('acme');
    expect(parsed.platform).toBe('WOOCOMMERCE');
    expect(parsed.adminName).toBe('Admin');
    expect(parsed.allowedOrigins).toEqual([
      'https://acme.test',
      'https://www.acme.test',
    ]);
    expect(parsed.triggerSync).toBe(false);
  });

  it('rejects an invalid slug', () => {
    expect(() =>
      parseOnboardArgs([...baseArgs.filter((_, i) => i < 0), ...baseArgs].map(
        (v) => (v === 'acme' ? 'Acme Co' : v),
      )),
    ).toThrow(/--slug must match/);
  });

  it('rejects platform=CUSTOM when WC creds are passed but missing for WC mode', () => {
    const args = baseArgs.filter(
      (a, i, arr) => !(a === '--wc-consumer-key' || arr[i - 1] === '--wc-consumer-key'),
    );
    expect(() => parseOnboardArgs(args)).toThrow(/--wc-consumer-key/);
  });

  it('accepts CUSTOM platform without WC creds', () => {
    const args = [
      '--slug', 'simple',
      '--name', 'Simple',
      '--site-url', 'https://simple.test',
      '--admin-email', 'a@simple.test',
      '--allowed-origins', 'https://simple.test',
      '--platform', 'CUSTOM',
    ];
    const parsed = parseOnboardArgs(args);
    expect(parsed.platform).toBe('CUSTOM');
    expect(parsed.wcConsumerKey).toBeUndefined();
  });

  it('rejects --brand-color that is not a 6-digit hex', () => {
    expect(() =>
      parseOnboardArgs([...baseArgs, '--brand-color', 'red']),
    ).toThrow(/6-digit hex/);
  });

  it('rejects --allowed-origins entries that are not valid URLs', () => {
    const args = baseArgs.map((v) =>
      v === 'https://acme.test,https://www.acme.test' ? 'not-a-url,also-bad' : v,
    );
    expect(() => parseOnboardArgs(args)).toThrow(/not a valid URL/);
  });

  it('trims and drops empty entries from --allowed-origins', () => {
    const args = baseArgs.map((v) =>
      v === 'https://acme.test,https://www.acme.test'
        ? '  https://acme.test  ,, https://www.acme.test '
        : v,
    );
    const parsed = parseOnboardArgs(args);
    expect(parsed.allowedOrigins).toEqual([
      'https://acme.test',
      'https://www.acme.test',
    ]);
  });

  it('sets triggerSync when --trigger-sync is passed', () => {
    const parsed = parseOnboardArgs([...baseArgs, '--trigger-sync']);
    expect(parsed.triggerSync).toBe(true);
  });
});
