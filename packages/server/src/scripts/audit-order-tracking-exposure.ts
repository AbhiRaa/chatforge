import { PrismaClient } from '@prisma/client';

/**
 * One-shot audit of historical order-tracking exposure.
 *
 * Selects every assistant ChatMessage row whose metadata.intent is
 * `order_tracking` (the marker written by the chat intercept) and emits a
 * CSV row per match. Used to enumerate which orders were surfaced to which
 * visitors before the identity-verification fix landed.
 *
 * Usage:
 *
 *   node dist/scripts/audit-order-tracking-exposure.js
 *   node dist/scripts/audit-order-tracking-exposure.js --tenant-slug surgicalshoppe
 *
 * Output: CSV to stdout (header row first). Errors and progress notes go
 * to stderr so the stdout stream stays parseable. Read-only — never
 * mutates any row.
 */
function parseTenantSlug(argv: string[]): string | null {
  const idx = argv.indexOf('--tenant-slug');
  if (idx < 0) return null;
  const value = argv[idx + 1];
  if (!value || value.startsWith('--')) {
    process.stderr.write('--tenant-slug requires a value\n');
    process.exit(1);
  }
  return value;
}

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

async function main(): Promise<void> {
  const tenantSlug = parseTenantSlug(process.argv);

  const prisma = new PrismaClient();
  try {
    const tenantFilter = tenantSlug
      ? await prisma.tenant.findUnique({ where: { slug: tenantSlug }, select: { id: true } })
      : null;

    if (tenantSlug && !tenantFilter) {
      process.stderr.write(`No tenant with slug=${tenantSlug}\n`);
      process.exit(1);
    }

    // Pull conversations (tenant + visitor) along with their assistant rows
    // in a single query. The metadata->>'intent' filter is a Postgres JSONB
    // path operator — Prisma's `path` filter handles the SQL gen.
    const rows = await prisma.chatMessage.findMany({
      where: {
        role: 'assistant',
        metadata: { path: ['intent'], equals: 'order_tracking' },
        ...(tenantFilter ? { conversation: { tenantId: tenantFilter.id } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        conversationId: true,
        content: true,
        metadata: true,
        createdAt: true,
        conversation: {
          select: {
            visitorId: true,
            tenant: { select: { slug: true } },
          },
        },
      },
    });

    process.stderr.write(`Found ${rows.length} order-tracking message rows\n`);

    process.stdout.write(
      'tenantSlug,conversationId,messageId,visitorId,createdAt,orderId,branch,contentLength\n',
    );

    for (const row of rows) {
      const meta = (row.metadata ?? {}) as { orderId?: unknown; branch?: unknown };
      const orderId = typeof meta.orderId === 'string' ? meta.orderId : '';
      // Pre-commit-3 rows do not carry a branch; mark them 'legacy_unverified'
      // since the prior intercept ran every lookup without authz and stored
      // the formatted response on success or an "I couldn't find order #X"
      // line on miss. Distinguish by checking whether the content matches
      // the old miss prefix.
      let branch: string;
      if (typeof meta.branch === 'string') {
        branch = meta.branch;
      } else {
        branch = row.content.startsWith("I couldn't find order #")
          ? 'legacy_miss'
          : 'legacy_exposure';
      }
      process.stdout.write(
        [
          csvEscape(row.conversation.tenant.slug),
          csvEscape(row.conversationId),
          csvEscape(row.id),
          csvEscape(row.conversation.visitorId),
          csvEscape(row.createdAt.toISOString()),
          csvEscape(orderId),
          csvEscape(branch),
          String(row.content.length),
        ].join(',') + '\n',
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  process.stderr.write(`audit failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
