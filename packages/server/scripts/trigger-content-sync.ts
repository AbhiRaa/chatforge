import { triggerContentSync } from '../src/modules/integration/content-sync.worker.js';
import { closeAllQueues } from '../src/lib/queue/index.js';

async function main() {
  const tenantId = process.argv[2] ?? 'cd6db26c-1944-498e-89dc-3eec88b80ac9';
  const cadence = (process.argv[3] as 'daily' | 'weekly' | undefined) ?? 'daily';
  const jobId = await triggerContentSync(tenantId, cadence);
  console.log(JSON.stringify({ tenantId, cadence, jobId }));
  await closeAllQueues();
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
