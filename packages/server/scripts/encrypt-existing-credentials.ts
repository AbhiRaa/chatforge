/**
 * One-time backfill to encrypt plaintext integration credentials stored in
 * `tenant.config`. Idempotent: values already in ciphertext form (per isEncrypted)
 * are left alone, so re-running the script is safe.
 *
 * Usage:
 *   pnpm tsx --env-file=../../.env scripts/encrypt-existing-credentials.ts [--dry-run]
 *
 * Currently covers:
 *   - woocommerce.consumerSecret
 *
 * Extend with new integration fields (Shopify adminApiToken, HubSpot
 * privateAppToken, Slack webhookUrl, Zendesk apiToken) as their schemas land.
 */
import { getDatabase } from '../src/config/database.js';
import { encrypt, isEncrypted } from '../src/lib/encryption.js';

interface Rewrite {
  path: string;
  from: 'plaintext';
  to: 'encrypted';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function rewriteConfig(config: Record<string, unknown>, rewrites: Rewrite[]): Record<string, unknown> {
  const result: Record<string, unknown> = { ...config };

  const woo = result['woocommerce'];
  if (isObject(woo) && typeof woo['consumerSecret'] === 'string') {
    const secret = woo['consumerSecret'];
    if (!isEncrypted(secret)) {
      result['woocommerce'] = { ...woo, consumerSecret: encrypt(secret) };
      rewrites.push({ path: 'woocommerce.consumerSecret', from: 'plaintext', to: 'encrypted' });
    }
  }

  return result;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const db = getDatabase();

  const tenants = await db.tenant.findMany({ select: { id: true, slug: true, config: true } });

  let encryptedCount = 0;
  let skippedCount = 0;
  let touchedTenants = 0;

  console.log(`encrypt-existing-credentials: dryRun=${dryRun} tenants=${tenants.length}`);

  for (const tenant of tenants) {
    if (!isObject(tenant.config)) continue;

    const rewrites: Rewrite[] = [];
    const nextConfig = rewriteConfig(tenant.config as Record<string, unknown>, rewrites);

    // Count already-encrypted woocommerce.consumerSecret as skipped, for observability.
    const woo = (tenant.config as Record<string, unknown>)['woocommerce'];
    if (
      isObject(woo) &&
      typeof woo['consumerSecret'] === 'string' &&
      rewrites.length === 0 &&
      isEncrypted(woo['consumerSecret'])
    ) {
      skippedCount++;
    }

    if (rewrites.length === 0) continue;
    touchedTenants++;
    encryptedCount += rewrites.length;

    console.log(
      `[${dryRun ? 'dry-run' : 'encrypt'}] tenant=${tenant.slug} fields=${rewrites.map((r) => r.path).join(',')}`,
    );

    if (!dryRun) {
      await db.tenant.update({
        where: { id: tenant.id },
        data: { config: nextConfig as object },
      });
    }
  }

  console.log(
    `\nDone. ${dryRun ? 'Would have encrypted' : 'Encrypted'} ${encryptedCount} field(s) across ` +
      `${touchedTenants} tenant(s). Skipped ${skippedCount} already-encrypted value(s).`,
  );
}

main()
  .catch((err) => {
    console.error('encrypt-existing-credentials failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await getDatabase().$disconnect();
  });
