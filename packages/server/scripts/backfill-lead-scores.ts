/**
 * Recompute `score` + `scoreBreakdown` + derived type/priority for every
 * existing lead using the deterministic scorer. Prints a distribution.
 *
 * Usage:
 *   pnpm tsx --env-file=../../.env scripts/backfill-lead-scores.ts [--dry-run] [--tenant-id <id>]
 */
import { getDatabase } from '../src/config/database.js';
import { computeScore } from '../src/modules/lead/lead-scorer.js';

function parseArgs() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const tenantIdx = args.indexOf('--tenant-id');
  const tenantId = tenantIdx >= 0 ? args[tenantIdx + 1] : undefined;
  return { dryRun, tenantId };
}

async function main() {
  const { dryRun, tenantId } = parseArgs();
  const db = getDatabase();

  console.log(`backfill-lead-scores: dryRun=${dryRun} tenantId=${tenantId ?? 'ALL'}`);

  const leads = await db.lead.findMany({
    where: tenantId ? { tenantId } : {},
    select: {
      id: true,
      tenantId: true,
      email: true,
      phone: true,
      name: true,
      organization: true,
      tags: true,
      productInterests: true,
      createdAt: true,
      metadata: true,
    },
  });

  console.log(`Found ${leads.length} lead(s)`);

  const distribution: Record<string, number> = {};
  let updated = 0;

  for (const lead of leads) {
    const staleAgeDays = Math.floor(
      (Date.now() - lead.createdAt.getTime()) / (1000 * 60 * 60 * 24),
    );
    const meta = (lead.metadata ?? {}) as Record<string, unknown>;
    const scoring = computeScore({
      email: lead.email,
      phone: lead.phone,
      name: lead.name,
      organization: lead.organization,
      wcCustomer: !!meta['wcCustomerId'],
      bulkInquiry: lead.tags.includes('bulk_inquiry'),
      quantity: null,
      oosWithContact: lead.tags.includes('out_of_stock') && !!(lead.email || lead.phone),
      productInterestCount: lead.productInterests.length,
      handoffRequested: false,
      exitIntentWithContact:
        lead.tags.includes('exit_intent') && !!(lead.email || lead.phone),
      llmConfidence: 'medium',
      staleAgeDays,
    });

    const bucket =
      scoring.score >= 80
        ? '80+'
        : scoring.score >= 60
          ? '60-79'
          : scoring.score >= 40
            ? '40-59'
            : scoring.score >= 20
              ? '20-39'
              : '<20';
    distribution[bucket] = (distribution[bucket] ?? 0) + 1;

    if (!dryRun) {
      await db.lead.update({
        where: { id: lead.id },
        data: {
          score: scoring.score,
          scoreBreakdown: scoring.breakdown as unknown as object,
          type: scoring.type as string,
          priority: scoring.priority as string,
        },
      });
      updated++;
    }
  }

  console.log('\nScore distribution:');
  for (const [bucket, count] of Object.entries(distribution).sort()) {
    console.log(`  ${bucket.padEnd(6)}: ${count}`);
  }
  console.log(`\nUpdated ${updated} lead(s) (dryRun=${dryRun})`);

  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
