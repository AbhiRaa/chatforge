// Set (or clear) a tenant's logistics/shipping provider config until the
// TODO-260 Phase 2 dashboard UI exists. Goes through TenantService.update so
// the apiKey is validated (ShippingConfigSchema) and AES-encrypted at rest,
// then flushes the tenant's API-key cache so the chat path sees it immediately.
//
// Usage (run inside the server container):
//   TENANT_ID=<uuid> PROVIDER=nimbuspost SHIPPING_API_KEY=<key> \
//     node dist/scripts/set-shipping-config.js
//
//   # remove the integration:
//   TENANT_ID=<uuid> CLEAR=1 node dist/scripts/set-shipping-config.js
//
// Never pass the key on the bare command line in a shared shell — use the env
// assignment form above so it doesn't linger in history/process args longer
// than necessary. Rotate the key afterwards if it was exposed.

import { TenantService } from '../modules/tenant/tenant.service.js';

async function main(): Promise<void> {
  const tenantId = process.env['TENANT_ID'];
  if (!tenantId) {
    process.stderr.write('TENANT_ID is required\n');
    process.exit(1);
  }

  const tenants = new TenantService();

  if (process.env['CLEAR'] === '1') {
    await tenants.update(tenantId, { config: { shipping: null } });
    await tenants.invalidateApiKeyCache(tenantId);
    process.stdout.write(`Shipping config cleared for tenant ${tenantId}; cache flushed.\n`);
    return;
  }

  const provider = process.env['PROVIDER'] ?? 'nimbuspost';
  const apiKey = process.env['SHIPPING_API_KEY'];
  if (!apiKey) {
    process.stderr.write('SHIPPING_API_KEY is required (or set CLEAR=1 to remove)\n');
    process.exit(1);
  }

  await tenants.update(tenantId, { config: { shipping: { provider, apiKey } } });
  await tenants.invalidateApiKeyCache(tenantId);
  process.stdout.write(
    `Shipping config set for tenant ${tenantId} (provider=${provider}); apiKey encrypted, cache flushed.\n`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(
      `set-shipping-config failed: ${(err as Error).stack ?? (err as Error).message}\n`,
    );
    process.exit(1);
  });
