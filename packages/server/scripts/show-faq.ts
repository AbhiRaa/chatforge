import { getDatabase } from '../src/config/database.js';

async function main() {
  const db = getDatabase();
  const tenantId = 'cd6db26c-1944-498e-89dc-3eec88b80ac9';

  const faq = await db.knowledgeDocument.findFirst({
    where: { tenantId, title: 'Faqs' },
    select: { content: true },
  });
  console.log('--- Faqs page content ---');
  console.log(faq?.content ?? '(not found)');

  console.log('\n--- Shipping Policy page content ---');
  const ship = await db.knowledgeDocument.findFirst({
    where: { tenantId, title: 'Shipping Policy' },
    select: { content: true },
  });
  console.log(ship?.content ?? '(not found)');

  console.log('\n--- wc_payment_gateways full content ---');
  const pay = await db.knowledgeDocument.findFirst({
    where: { tenantId, sourceId: 'wc_payment_gateways' },
    select: { content: true },
  });
  console.log(pay?.content ?? '(not found)');

  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
