import { OnboardingService } from '../modules/onboarding/onboarding.service.js';
import { TenantService } from '../modules/tenant/tenant.service.js';
import { ApiKeyService } from '../modules/api-key/api-key.service.js';
import { triggerProductSync } from '../modules/integration/sync.worker.js';
import { WcStatusLabelsService } from '../modules/integration/wc-status-labels.service.js';
import { AppError } from '../lib/errors.js';

import { HELP, parseOnboardArgs, type OnboardArgs } from './onboard-tenant.parser.js';

function maskKey(key: string): string {
  if (key.length <= 12) return key;
  return `${key.slice(0, 10)}…${key.slice(-4)}`;
}

async function main(): Promise<void> {
  let args: OnboardArgs;
  try {
    args = parseOnboardArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    process.stderr.write(HELP);
    process.exit(1);
  }

  const onboarding = new OnboardingService();
  const tenants = new TenantService();
  const apiKeys = new ApiKeyService();

  let onboardResult;
  try {
    onboardResult = await onboarding.onboard({
      name: args.name,
      slug: args.slug,
      platform: args.platform,
      siteUrl: args.siteUrl,
      adminEmail: args.adminEmail,
      adminName: args.adminName,
      adminPassword: args.adminPassword,
    });
  } catch (err) {
    if (err instanceof AppError && err.code === 'TENANT_SLUG_EXISTS') {
      process.stderr.write(
        `Tenant with slug "${args.slug}" already exists. Pick a different slug, ` +
          `or soft-delete the existing tenant via the dashboard before retrying.\n`,
      );
      process.exit(2);
    }
    throw err;
  }

  // 1. Branding + WC creds in one update — encryption applies to
  //    consumerSecret automatically via TenantService.update().
  const widgetConfig: Record<string, unknown> = {
    botName: args.botName,
    companyName: args.name,
    welcomeMessage: args.welcomeMessage,
    avatar: args.logoUrl,
    showPoweredBy: false,
  };
  if (args.brandColor) {
    widgetConfig['theme'] = { primaryColor: args.brandColor };
  }

  const config: Record<string, unknown> = { ...widgetConfig };
  let wcConfig: { url: string; consumerKey: string; consumerSecret: string } | null = null;
  if (args.platform === 'WOOCOMMERCE' && args.wcConsumerKey && args.wcConsumerSecret) {
    wcConfig = {
      url: args.siteUrl,
      consumerKey: args.wcConsumerKey,
      consumerSecret: args.wcConsumerSecret,
    };
    config['woocommerce'] = wcConfig;
  }

  await tenants.update(onboardResult.tenant.id, { config });

  // Warm the order-status label map from the merchant's WooCommerce so the
  // first customer order-tracking query reads real status names. Best-effort:
  // if the store is unreachable at onboarding, the chat intercept's staleness
  // gate re-attempts discovery on the first order query.
  if (wcConfig) {
    await new WcStatusLabelsService()
      .discover(onboardResult.tenant.id, wcConfig)
      .catch(() => {});
  }

  // 2. Origin allowlist on the publishable key. An empty allowlist
  //    leaves the widget callable from any origin, so this is required.
  await apiKeys.update(onboardResult.tenant.id, onboardResult.keys.publishable.id, {
    allowedOrigins: args.allowedOrigins,
  });

  // 3. Optionally enqueue a manual product-sync job.
  let syncJobId: string | null = null;
  if (args.triggerSync && args.platform === 'WOOCOMMERCE') {
    syncJobId = await triggerProductSync(onboardResult.tenant.id);
  }

  const pubKey = onboardResult.keys.publishable.key;
  const apiBase = process.env['API_BASE_URL'] ?? 'https://YOUR-CHAT-DOMAIN';
  const embedSnippet = `<script src="${apiBase}/widget.js" data-tenant="${pubKey}" async></script>`;

  process.stdout.write(`
─────────────────────────────────────────────────────────────────────
 Tenant onboarded: ${args.name} (slug=${args.slug})
─────────────────────────────────────────────────────────────────────
  Tenant ID:        ${onboardResult.tenant.id}
  Admin email:      ${onboardResult.admin.email}
  Admin password:   ${args.adminPassword ? '(as supplied)' : onboardResult.admin.password}
  Publishable key:  ${maskKey(pubKey)}   <-- copy in full from the line below
  Allowed origins:  ${args.allowedOrigins.join(', ')}
${syncJobId ? `  Sync job:         ${syncJobId}\n` : ''}
─────── Embed snippet (paste in the tenant's site footer) ───────
${embedSnippet}

─────── Full publishable key (do not log; pass via password manager) ───────
${pubKey}
`);
}

main()
  .then(async () => {
    const { closeAllQueues } = await import('../lib/queue/index.js');
    await closeAllQueues();
    process.exit(0);
  })
  .catch((err) => {
    process.stderr.write(
      `onboard-tenant failed: ${(err as Error).stack ?? (err as Error).message}\n`,
    );
    process.exit(1);
  });
