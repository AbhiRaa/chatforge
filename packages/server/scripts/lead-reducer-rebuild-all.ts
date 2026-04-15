/**
 * Rebuild leads for every conversation that has at least one LeadSignal.
 *
 * Useful after a reducer rule change or to heal historical leads whose
 * original capture predated the signal-driven path. Idempotent: rerunning
 * produces the same lead rows (modulo `updatedAt` and score recomputation
 * when rules change).
 *
 * Usage:
 *   pnpm tsx --env-file=../../.env scripts/lead-reducer-rebuild-all.ts [--dry-run] [--since <ISO-date>]
 *
 * Default `--since` is 30 days ago. `--dry-run` skips the reducer call and
 * just prints how many conversations would be touched.
 */
import { getDatabase } from '../src/config/database.js';
import { LeadReducer } from '../src/modules/lead/lead-reducer.js';

function parseArgs() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const sinceIdx = args.indexOf('--since');
  let since: Date;
  if (sinceIdx >= 0 && args[sinceIdx + 1]) {
    since = new Date(args[sinceIdx + 1] as string);
    if (Number.isNaN(since.getTime())) {
      throw new Error(`Invalid --since value: ${args[sinceIdx + 1]}`);
    }
  } else {
    since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  }
  return { dryRun, since };
}

async function main() {
  const { dryRun, since } = parseArgs();
  const db = getDatabase();
  const reducer = new LeadReducer();

  console.log(
    `lead-reducer-rebuild-all: dryRun=${dryRun} since=${since.toISOString()}`,
  );

  // Find every conversation with ≥1 LeadSignal that started on/after `since`.
  // Use groupBy on LeadSignal + filter by conversation.startedAt — the join
  // is cheap because lead_signals has a composite index on conversationId.
  const candidateConversations = await db.conversation.findMany({
    where: {
      startedAt: { gte: since },
      signals: { some: {} },
    },
    select: { id: true, tenantId: true, visitorId: true },
  });

  console.log(`Found ${candidateConversations.length} conversation(s) with signals`);

  // Resolve webhookUrl per-tenant once to avoid re-reading tenant config in a
  // loop; this script is for ops/backfill and we don't need strict freshness.
  const tenantIds = Array.from(new Set(candidateConversations.map((c) => c.tenantId)));
  const tenants = await db.tenant.findMany({
    where: { id: { in: tenantIds } },
    select: { id: true, config: true },
  });
  const webhookByTenant = new Map<string, string | undefined>();
  for (const t of tenants) {
    const cfg = (t.config ?? {}) as Record<string, unknown>;
    const url = typeof cfg['webhookUrl'] === 'string' ? (cfg['webhookUrl'] as string) : undefined;
    webhookByTenant.set(t.id, url);
  }

  let rebuilt = 0;
  let leadsCreated = 0;
  let leadsUpdated = 0;
  let errors = 0;

  for (const conv of candidateConversations) {
    if (dryRun) {
      rebuilt++;
      continue;
    }

    const pre = await db.lead.findFirst({
      where: { conversationId: conv.id, tenantId: conv.tenantId },
      select: { id: true },
    });

    try {
      const lead = await reducer.rebuild(
        conv.tenantId,
        conv.id,
        conv.visitorId ?? undefined,
        webhookByTenant.get(conv.tenantId),
      );
      if (lead) {
        rebuilt++;
        if (!pre) {
          leadsCreated++;
        } else {
          leadsUpdated++;
        }
      }
    } catch (err) {
      // Reducer swallows errors internally, but defend anyway.
      console.error(`rebuild failed for conversation ${conv.id}:`, err);
      errors++;
    }
  }

  console.log('\nSummary:');
  console.log(
    JSON.stringify(
      {
        conversations: candidateConversations.length,
        rebuilt,
        errors,
        leadsCreated,
        leadsUpdated,
        dryRun,
      },
      null,
      2,
    ),
  );

  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
