// One-shot bootstrap script to create the first tenant.
// The /api/admin/onboard endpoint requires auth, but there's no user yet.
// This script calls OnboardingService directly to bypass that chicken-and-egg.
//
// Usage: node packages/server/scripts/bootstrap-tenant.mjs

import { OnboardingService } from '../dist/modules/onboarding/onboarding.service.js';

const input = {
  name: 'Surgical Shoppe',
  slug: 'surgicalshoppe',
  domain: 'surgicalshoppe.co.in',
  siteUrl: 'https://surgicalshoppe.co.in',
  platform: 'WOOCOMMERCE',
  adminEmail: 'abhinav@surgicalshoppe.co.in',
  adminName: 'Abhinav',
  config: {
    woocommerce: {
      url: process.env.WOOCOMMERCE_STORE_URL,
      consumerKey: process.env.WOOCOMMERCE_CONSUMER_KEY,
      consumerSecret: process.env.WOOCOMMERCE_CONSUMER_SECRET,
    },
  },
};

if (!input.config.woocommerce.url || !input.config.woocommerce.consumerKey) {
  console.error('Missing WOOCOMMERCE_STORE_URL / WOOCOMMERCE_CONSUMER_KEY in env');
  process.exit(1);
}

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
