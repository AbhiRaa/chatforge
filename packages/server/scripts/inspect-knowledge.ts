import { getDatabase } from '../src/config/database.js';

async function main() {
  const db = getDatabase();
  const tenantId = 'cd6db26c-1944-498e-89dc-3eec88b80ac9';

  const byType = await db.knowledgeDocument.groupBy({
    by: ['type'],
    where: { tenantId },
    _count: { _all: true },
  });
  console.log('\n=== Documents by type ===');
  for (const row of byType) {
    console.log(`  ${row.type.padEnd(10)} ${row._count._all}`);
  }

  const bySource = await db.$queryRaw<Array<{ source: string; count: number }>>`
    SELECT
      CASE
        WHEN source_id LIKE 'wp_page_%' THEN 'wp_page'
        WHEN source_id = 'wc_payment_gateways' THEN 'wc_payment_gateways'
        WHEN source_id = 'wc_shipping' THEN 'wc_shipping'
        WHEN source_id = 'wc_settings' THEN 'wc_settings'
        WHEN source_id LIKE 'wc_category_%' THEN 'wc_category'
        WHEN source_id ~ '^[0-9]+$' THEN 'wc_product'
        ELSE 'other'
      END AS source,
      COUNT(*)::int AS count
    FROM knowledge_documents
    WHERE tenant_id = ${tenantId}
    GROUP BY source
    ORDER BY count DESC;
  `;
  console.log('\n=== Documents by source ===');
  for (const row of bySource) {
    console.log(`  ${row.source.padEnd(22)} ${row.count}`);
  }

  const pages = await db.knowledgeDocument.findMany({
    where: { tenantId, sourceId: { startsWith: 'wp_page_' } },
    select: { title: true, type: true, chunkCount: true, status: true },
    orderBy: { title: 'asc' },
  });
  console.log(`\n=== WP pages (${pages.length}) ===`);
  for (const p of pages) {
    console.log(`  [${p.type.padEnd(7)}] [${(p.status ?? '').padEnd(9)}] chunks=${String(p.chunkCount).padEnd(3)} ${p.title}`);
  }

  const categories = await db.knowledgeDocument.findMany({
    where: { tenantId, sourceId: { startsWith: 'wc_category_' } },
    select: { title: true, chunkCount: true },
    orderBy: { title: 'asc' },
  });
  console.log(`\n=== Categories (${categories.length}) ===`);
  for (const c of categories) {
    console.log(`  chunks=${String(c.chunkCount).padEnd(3)} ${c.title}`);
  }

  const singletons = await db.knowledgeDocument.findMany({
    where: {
      tenantId,
      sourceId: { in: ['wc_payment_gateways', 'wc_shipping', 'wc_settings'] },
    },
    select: { title: true, type: true, sourceId: true, chunkCount: true, content: true },
  });
  console.log('\n=== Singletons ===');
  for (const s of singletons) {
    const preview = s.content.slice(0, 200).replace(/\n/g, ' \u21B5 ');
    console.log(`\n  ${s.sourceId} [${s.type}] chunks=${s.chunkCount}`);
    console.log(`  title: ${s.title}`);
    console.log(`  preview: ${preview}...`);
  }

  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
