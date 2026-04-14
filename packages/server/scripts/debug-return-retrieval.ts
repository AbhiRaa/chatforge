import { getDatabase } from '../src/config/database.js';
import { KnowledgeService } from '../src/modules/knowledge/knowledge.service.js';

async function main() {
  const db = getDatabase();
  const tenantId = 'cd6db26c-1944-498e-89dc-3eec88b80ac9';

  console.log('\n=== Content of return-related pages ===');
  const returnDocs = await db.knowledgeDocument.findMany({
    where: {
      tenantId,
      sourceId: { startsWith: 'wp_page_' },
      OR: [
        { title: { contains: 'eturn', mode: 'insensitive' } },
        { title: { contains: 'efund', mode: 'insensitive' } },
      ],
    },
    select: { id: true, title: true, type: true, chunkCount: true, content: true, sourceUrl: true },
  });
  for (const d of returnDocs) {
    console.log(`\n--- ${d.title} (${d.type}, chunks=${d.chunkCount}) ---`);
    console.log(`url: ${d.sourceUrl}`);
    console.log(d.content.slice(0, 1500));
  }

  console.log('\n\n=== Vector search: "What is your return policy?" ===');
  const service = new KnowledgeService();
  const results = await service.search(tenantId, {
    query: 'What is your return policy?',
    topK: 10,
  });
  for (const [i, r] of results.entries()) {
    const title = (r.metadata['title'] as string) ?? '(no title)';
    console.log(`\n[${i + 1}] score=${r.score.toFixed(4)} title="${title}"`);
    console.log(`    ${r.content.slice(0, 250).replace(/\n/g, ' ')}`);
  }

  console.log('\n=== Vector search: "How do I return an item?" ===');
  const results2 = await service.search(tenantId, {
    query: 'How do I return an item?',
    topK: 10,
  });
  for (const [i, r] of results2.entries()) {
    const title = (r.metadata['title'] as string) ?? '(no title)';
    console.log(`[${i + 1}] score=${r.score.toFixed(4)} title="${title}"`);
  }

  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
