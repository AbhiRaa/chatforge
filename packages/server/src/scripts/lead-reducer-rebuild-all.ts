/**
 * Rebuild leads for every conversation that has at least one LeadSignal.
 *
 * Useful after a reducer/scorer change or to heal historical leads whose
 * original capture predated the signal-driven path. Idempotent: rerunning
 * produces the same lead rows (modulo `updatedAt` and score recomputation
 * when rules change). Re-scores under whatever scoring calibration is
 * currently deployed.
 *
 * Webhooks are NOT re-fired: the reducer only enqueues on the lead CREATE
 * transition, and a rebuild of an existing lead is an update.
 *
 * Usage (dev, via tsx):
 *   pnpm tsx --env-file=../../.env src/scripts/lead-reducer-rebuild-all.ts [--dry-run] [--since <ISO-date>]
 * Usage (prod, compiled):
 *   node packages/server/dist/scripts/lead-reducer-rebuild-all.js [--dry-run] [--since <ISO-date>]
 *
 * Default `--since` is 30 days ago. `--dry-run` skips the reducer call and
 * just prints how many conversations would be touched.
 */
import { getDatabase } from '../config/database.js';
import { LeadReducer } from '../modules/lead/lead-reducer.js';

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
      // webhookUrl intentionally omitted: a backfill re-score must not
      // re-notify partners. (The reducer only fires on CREATE anyway.)
      const lead = await reducer.rebuild(
        conv.tenantId,
        conv.id,
        conv.visitorId ?? undefined,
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
