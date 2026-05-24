import { parseArgs } from 'node:util';

export interface OnboardArgs {
  slug: string;
  name: string;
  siteUrl: string;
  platform: 'WOOCOMMERCE' | 'SHOPIFY' | 'CUSTOM';
  adminEmail: string;
  adminName: string;
  adminPassword?: string;
  wcConsumerKey?: string;
  wcConsumerSecret?: string;
  allowedOrigins: string[];
  brandColor?: string;
  botName?: string;
  welcomeMessage?: string;
  logoUrl?: string;
  triggerSync: boolean;
}

export const HELP = `
Usage: node packages/server/dist/scripts/onboard-tenant.js [flags]

Required:
  --slug <kebab>            Lowercase, digits, dashes — used in URLs / DB
  --name <string>           Display name shown in dashboards / emails
  --site-url <url>          Tenant's storefront URL (also used as WC base url)
  --admin-email <email>     First admin user's login email
  --allowed-origins <csv>   Comma-separated origins where the widget loads

Optional:
  --platform <name>         WOOCOMMERCE (default) | SHOPIFY | CUSTOM
  --admin-name <string>     Defaults to "Admin"
  --admin-password <pw>     Strong password; generated if omitted
  --wc-consumer-key <ck>    Required if platform=WOOCOMMERCE
  --wc-consumer-secret <cs> Required if platform=WOOCOMMERCE; encrypted at rest
  --brand-color <hex>       Theme primaryColor (#rrggbb)
  --bot-name <string>       Header label of the chat widget
  --welcome-message <s>     First message the bot shows
  --logo-url <url>          Avatar in the chat header
  --trigger-sync            Enqueue an immediate WooCommerce product-sync job

Idempotency: re-running with an existing slug exits with TENANT_SLUG_EXISTS
and no side effects. Pick a different slug or revoke the existing tenant
through the dashboard before retrying.
`;

export function parseOnboardArgs(argv: string[]): OnboardArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      slug: { type: 'string' },
      name: { type: 'string' },
      'site-url': { type: 'string' },
      platform: { type: 'string', default: 'WOOCOMMERCE' },
      'admin-email': { type: 'string' },
      'admin-name': { type: 'string', default: 'Admin' },
      'admin-password': { type: 'string' },
      'wc-consumer-key': { type: 'string' },
      'wc-consumer-secret': { type: 'string' },
      'allowed-origins': { type: 'string' },
      'brand-color': { type: 'string' },
      'bot-name': { type: 'string' },
      'welcome-message': { type: 'string' },
      'logo-url': { type: 'string' },
      'trigger-sync': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
    strict: true,
  });

  if (values.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }

  const required = (key: string, value: string | undefined): string => {
    if (!value) {
      throw new Error(`Missing required flag: --${key}`);
    }
    return value;
  };

  const slug = required('slug', values.slug);
  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new Error('--slug must match /^[a-z0-9-]+$/ (lowercase, digits, dashes)');
  }

  const platform = (values.platform ?? 'WOOCOMMERCE').toUpperCase();
  if (platform !== 'WOOCOMMERCE' && platform !== 'SHOPIFY' && platform !== 'CUSTOM') {
    throw new Error(`--platform must be WOOCOMMERCE | SHOPIFY | CUSTOM (got: ${values.platform})`);
  }

  const allowedOriginsRaw = required('allowed-origins', values['allowed-origins']);
  const allowedOrigins = allowedOriginsRaw
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
  if (allowedOrigins.length === 0) {
    throw new Error('--allowed-origins must contain at least one origin');
  }
  for (const origin of allowedOrigins) {
    try {
      new URL(origin);
    } catch {
      throw new Error(`--allowed-origins entry is not a valid URL: ${origin}`);
    }
  }

  if (platform === 'WOOCOMMERCE') {
    required('wc-consumer-key', values['wc-consumer-key']);
    required('wc-consumer-secret', values['wc-consumer-secret']);
  }

  const brandColor = values['brand-color'];
  if (brandColor && !/^#[0-9a-fA-F]{6}$/.test(brandColor)) {
    throw new Error('--brand-color must be a 6-digit hex like #ff0088');
  }

  return {
    slug,
    name: required('name', values.name),
    siteUrl: required('site-url', values['site-url']),
    platform: platform as OnboardArgs['platform'],
    adminEmail: required('admin-email', values['admin-email']),
    adminName: values['admin-name'] ?? 'Admin',
    adminPassword: values['admin-password'],
    wcConsumerKey: values['wc-consumer-key'],
    wcConsumerSecret: values['wc-consumer-secret'],
    allowedOrigins,
    brandColor,
    botName: values['bot-name'],
    welcomeMessage: values['welcome-message'],
    logoUrl: values['logo-url'],
    triggerSync: values['trigger-sync'] ?? false,
  };
}
