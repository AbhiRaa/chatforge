/**
 * Phase 1 (Bulletproof Lead Gen) backfill: populate the authoritative
 * `products` table from WooCommerce for each configured tenant.
 *
 * Historically product fields (stock, price, etc.) were only stored as
 * serialized chunk text and re-parsed at query time, which was lossy. The
 * new `products` table is the source of truth; this script seeds it so we
 * don't have to wait for the next scheduled sync.
 *
 * Usage:
 *   pnpm tsx --env-file=../../.env scripts/backfill-products.ts [--dry-run] [--tenant-id <id>]
 */
import { getDatabase } from '../src/config/database.js';
import { WooCommerceAdapter, type WooCommerceConfig } from '../src/modules/integration/woocommerce.adapter.js';
import { upsertProductRow } from '../src/modules/integration/sync.service.js';

interface Args {
  dryRun: boolean;
  tenantId?: string;
}

function parseArgs(): Args {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const tenantIdx = args.indexOf('--tenant-id');
  const tenantId = tenantIdx >= 0 ? args[tenantIdx + 1] : undefined;
  return { dryRun, tenantId };
}

function extractWooConfig(raw: unknown): WooCommerceConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const cfg = (raw as Record<string, unknown>)['woocommerce'];
  if (!cfg || typeof cfg !== 'object') return null;
  const c = cfg as Record<string, unknown>;
  if (
    typeof c['url'] === 'string' &&
    typeof c['consumerKey'] === 'string' &&
    typeof c['consumerSecret'] === 'string' &&
    c['url'].length > 0 &&
    (c['consumerKey'] as string).length > 0 &&
    (c['consumerSecret'] as string).length > 0
  ) {
    return {
      url: c['url'] as string,
      consumerKey: c['consumerKey'] as string,
      consumerSecret: c['consumerSecret'] as string,
      rateLimit: typeof c['rateLimit'] === 'number' ? (c['rateLimit'] as number) : undefined,
    };
  }
  return null;
}

async function main(): Promise<void> {
  const { dryRun, tenantId } = parseArgs();
  const db = getDatabase();

  console.log(`backfill-products: dryRun=${dryRun} tenantId=${tenantId ?? 'ALL'}`);

  const tenants = await db.tenant.findMany({
    where: tenantId ? { id: tenantId } : undefined,
    select: { id: true, name: true, config: true, settings: true },
  });

  console.log(`Found ${tenants.length} tenant(s) to consider`);

  let totalFetched = 0;
  let totalUpserted = 0;
  let totalErrors = 0;

  for (const tenant of tenants) {
    const wooConfig =
      extractWooConfig(tenant.config) ?? extractWooConfig(tenant.settings);

    if (!wooConfig) {
      console.log(`tenant=${tenant.id} name="${tenant.name}" skip=no_woocommerce_config`);
      continue;
    }

    let fetched = 0;
    let upserted = 0;
    let errors = 0;

    try {
      const adapter = new WooCommerceAdapter(wooConfig);
      const products = await adapter.getAllProducts();
      fetched = products.length;

      for (const product of products) {
        try {
          if (!dryRun) {
            await upsertProductRow(tenant.id, product);
          }
          upserted++;
        } catch (err) {
          errors++;
          console.error(
            `  [ERR] tenant=${tenant.id} sourceId=${product.sourceId} name="${product.name}"`,
            err instanceof Error ? err.message : err,
          );
        }
      }
    } catch (err) {
      errors++;
      console.error(
        `tenant=${tenant.id} fatal fetch error:`,
        err instanceof Error ? err.message : err,
      );
    }

    console.log(
      `tenant=${tenant.id} fetched=${fetched} upserted=${upserted}${dryRun ? ' (dry-run)' : ''} errors=${errors}`,
    );

    totalFetched += fetched;
    totalUpserted += upserted;
    totalErrors += errors;
  }

  console.log(
    `\nTotal: fetched=${totalFetched} upserted=${totalUpserted}${dryRun ? ' (dry-run)' : ''} errors=${totalErrors}`,
  );

  await db.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  try {
    await getDatabase().$disconnect();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
