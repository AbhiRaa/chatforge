/**
 * Phase 0 backfill: add `out_of_stock` tag to leads whose interested product
 * has an `Availability: Out of Stock` line in any indexed knowledge chunk.
 *
 * Rationale: a historical bug in productSearch dedup caused OOS tags to be
 * silently dropped on leads that captured a phone/email during a restock-
 * notify flow. This script retroactively tags those leads so SDRs can follow
 * up. Idempotent — safe to re-run.
 *
 * Usage:
 *   pnpm --filter @chatforge/server tsx scripts/backfill-oos-tags.ts [--dry-run] [--tenant-id <id>]
 */
import { getDatabase } from '../src/config/database.js';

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

async function main() {
  const { dryRun, tenantId } = parseArgs();
  const db = getDatabase();

  console.log(
    `backfill-oos-tags: dryRun=${dryRun} tenantId=${tenantId ?? 'ALL'}`,
  );

  const leads = await db.lead.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      productInterests: { isEmpty: false },
    },
    select: {
      id: true,
      tenantId: true,
      productInterests: true,
      tags: true,
      email: true,
      phone: true,
    },
  });

  console.log(`Found ${leads.length} lead(s) with product interests`);

  let inspected = 0;
  let updated = 0;
  let alreadyTagged = 0;

  for (const lead of leads) {
    inspected++;
    if (lead.tags.includes('out_of_stock')) {
      alreadyTagged++;
      continue;
    }

    // Build a loose OR match across the lead's product interests against
    // chunk content. We require "Availability: Out of Stock" AND at least one
    // product-interest token to appear in the same chunk.
    const tokens = lead.productInterests
      .flatMap((p) => p.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 4))
      .slice(0, 10);

    if (tokens.length === 0) continue;

    // Postgres ILIKE ANY trick: match any token in chunk content
    const orClauses = tokens.map((t) => ({ content: { contains: t, mode: 'insensitive' as const } }));

    const oosChunk = await db.knowledgeChunk.findFirst({
      where: {
        tenantId: lead.tenantId,
        content: { contains: 'Availability: Out of Stock', mode: 'insensitive' },
        OR: orClauses,
      },
      select: { id: true },
    });

    if (!oosChunk) continue;

    updated++;
    const newTags = [...lead.tags, 'out_of_stock'];
    console.log(
      `  [${dryRun ? 'DRY' : 'UPD'}] lead=${lead.id} tenant=${lead.tenantId} ` +
        `contact=${lead.email ?? lead.phone ?? '(none)'} ` +
        `products=${JSON.stringify(lead.productInterests)}`,
    );
    if (!dryRun) {
      await db.lead.update({
        where: { id: lead.id },
        data: { tags: newTags },
      });
    }
  }

  console.log(
    `\nSummary: inspected=${inspected} updated=${updated} already_tagged=${alreadyTagged} dryRun=${dryRun}`,
  );
  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
