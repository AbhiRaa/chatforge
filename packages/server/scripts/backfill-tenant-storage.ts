/**
 * Populate every tenant's current storage aggregate on today's TenantUsage
 * row via `UsageService.recomputeStorage`. Idempotent — safe to re-run at
 * any time; storage uses absolute `set` semantics, not increment.
 *
 * Usage:
 *   pnpm tsx --env-file=../../.env scripts/backfill-tenant-storage.ts [--dry-run]
 */
import { getDatabase } from '../src/config/database.js';
import { UsageService } from '../src/modules/usage/usage.service.js';

function parseArgs() {
  const args = process.argv.slice(2);
  return { dryRun: args.includes('--dry-run') };
}

async function main() {
  const { dryRun } = parseArgs();
  const db = getDatabase();
  const usageService = new UsageService();

  console.log(`backfill-tenant-storage: dryRun=${dryRun}`);

  const tenants = await db.tenant.findMany({
    where: { deletedAt: null },
    select: { id: true, slug: true },
  });

  console.log(`Found ${tenants.length} active tenant(s)`);

  let processed = 0;
  let totalBytes = 0;

  for (const tenant of tenants) {
    const aggregate = await db.knowledgeDocument.aggregate({
      where: { tenantId: tenant.id },
      _sum: { fileSize: true },
    });
    const bytes = aggregate._sum.fileSize ?? 0;
    totalBytes += bytes;

    console.log(`  ${tenant.slug.padEnd(32)} ${bytes.toString().padStart(12)} bytes`);

    if (!dryRun) {
      await usageService.recomputeStorage(tenant.id);
      processed++;
    }
  }

  console.log(`\nUpdated ${processed} tenant(s) (dryRun=${dryRun})`);
  console.log(`Total storage across all tenants: ${totalBytes.toLocaleString()} bytes`);

  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
