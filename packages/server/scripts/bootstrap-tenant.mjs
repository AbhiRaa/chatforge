// One-shot bootstrap script to create the first tenant on a fresh deployment.
// The /api/admin/onboard endpoint requires auth, but there's no user yet.
// This script calls OnboardingService directly to bypass that chicken-and-egg.
//
// All tenant fields come from env vars so the script isn't tied to any
// specific tenant — every deployment bootstraps its own first tenant with
// its own values.
//
// Usage:
//   BOOTSTRAP_TENANT_SLUG=acme \
//   BOOTSTRAP_TENANT_NAME="Acme Supply" \
//   BOOTSTRAP_TENANT_DOMAIN=acme.example \
//   BOOTSTRAP_TENANT_SITE_URL=https://acme.example \
//   BOOTSTRAP_ADMIN_EMAIL=owner@acme.example \
//   BOOTSTRAP_ADMIN_NAME="Owner Name" \
//   WOOCOMMERCE_STORE_URL=... WOOCOMMERCE_CONSUMER_KEY=... WOOCOMMERCE_CONSUMER_SECRET=... \
//   node packages/server/scripts/bootstrap-tenant.mjs

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

// Load the repo-root .env so DATABASE_URL / JWT_SECRET / etc. are populated
// when the script is invoked directly with `node`. Mirrors how the dev
// server gets them implicitly. Uses Node 20.12+ `process.loadEnvFile`.
const scriptDir = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(scriptDir, '../../../.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

import { OnboardingService } from '../dist/modules/onboarding/onboarding.service.js';

const REQUIRED_ENV = [
  'BOOTSTRAP_TENANT_SLUG',
  'BOOTSTRAP_TENANT_NAME',
  'BOOTSTRAP_TENANT_DOMAIN',
  'BOOTSTRAP_TENANT_SITE_URL',
  'BOOTSTRAP_ADMIN_EMAIL',
  'BOOTSTRAP_ADMIN_NAME',
  'WOOCOMMERCE_STORE_URL',
  'WOOCOMMERCE_CONSUMER_KEY',
  'WOOCOMMERCE_CONSUMER_SECRET',
];

const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(`Missing required env vars: ${missing.join(', ')}`);
  process.exit(1);
}

const input = {
  name: process.env.BOOTSTRAP_TENANT_NAME,
  slug: process.env.BOOTSTRAP_TENANT_SLUG,
  domain: process.env.BOOTSTRAP_TENANT_DOMAIN,
  siteUrl: process.env.BOOTSTRAP_TENANT_SITE_URL,
  platform: process.env.BOOTSTRAP_TENANT_PLATFORM ?? 'WOOCOMMERCE',
  adminEmail: process.env.BOOTSTRAP_ADMIN_EMAIL,
  adminName: process.env.BOOTSTRAP_ADMIN_NAME,
  config: {
    woocommerce: {
      url: process.env.WOOCOMMERCE_STORE_URL,
      consumerKey: process.env.WOOCOMMERCE_CONSUMER_KEY,
      consumerSecret: process.env.WOOCOMMERCE_CONSUMER_SECRET,
    },
  },
};

const service = new OnboardingService();
const result = await service.onboard(input);

console.log('\n=== TENANT CREATED ===');
console.log('Tenant ID:    ', result.tenant.id);
console.log('Slug:         ', result.tenant.slug);
console.log('Domain:       ', result.tenant.domain);
console.log('\n=== ADMIN USER ===');
console.log('Email:        ', result.admin.email);
console.log('Password:     ', result.admin.password);
console.log('\n=== API KEYS ===');
console.log('Publishable:  ', result.keys.publishable.key);
console.log('Secret:       ', result.keys.secret.key);
console.log('\n=== EMBED SCRIPT ===');
console.log(result.embedScript);
console.log('');
process.exit(0);
