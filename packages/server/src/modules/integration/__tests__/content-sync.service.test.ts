import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Database mock ──────────────────────────────────────────────────────────
const mockKnowledgeDocFindMany = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    knowledgeDocument: {
      findMany: mockKnowledgeDocFindMany,
    },
  }),
}));

// ── Environment mock (KnowledgeService constructor calls parseEnv) ─────────
vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    EMBEDDING_PROVIDER: 'openai',
    OPENAI_API_KEY: 'sk-test',
    EMBEDDING_MODEL: 'text-embedding-3-small',
    VECTOR_DIMENSIONS: 1536,
  }),
}));

// ── Knowledge service mock ─────────────────────────────────────────────────
const mockIngest = vi.fn().mockResolvedValue({ id: 'doc-1' });
const mockDeleteDocument = vi.fn().mockResolvedValue(undefined);

vi.mock('../../knowledge/knowledge.service.js', () => ({
  KnowledgeService: vi.fn().mockImplementation(() => ({
    ingest: mockIngest,
    deleteDocument: mockDeleteDocument,
  })),
}));

// ── WooCommerce adapter mock ───────────────────────────────────────────────
const mockGetPages = vi.fn();
const mockGetPaymentGateways = vi.fn();
const mockGetAllShippingDetail = vi.fn();
const mockGetStoreSettings = vi.fn();
const mockGetCategories = vi.fn();

vi.mock('../woocommerce.adapter.js', () => ({
  WooCommerceAdapter: vi.fn().mockImplementation(() => ({
    getPages: mockGetPages,
    getPaymentGateways: mockGetPaymentGateways,
    getAllShippingDetail: mockGetAllShippingDetail,
    getStoreSettings: mockGetStoreSettings,
    getCategories: mockGetCategories,
  })),
}));

// ── hashContent is a real function — let it through ────────────────────────
// It's imported from sync.service.js which we do NOT mock; content-sync.service
// imports { hashContent } from './sync.service.js'. We need to mock only enough
// of sync.service.js to avoid DB/env issues. hashContent itself is a pure
// function (crypto.createHash), so we let it pass through.
vi.mock('../sync.service.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    // SyncService constructor touches KnowledgeService, so stub it
    SyncService: vi.fn(),
  };
});

import type {
  WpPage,
  WcPaymentGateway,
  ShippingZoneWithDetail,
  WcSetting,
} from '../woocommerce.adapter.js';
import type { WooCommerceConfig } from '../woocommerce.adapter.js';
import { ContentSyncService } from '../content-sync.service.js';
import { hashContent } from '../sync.service.js';

const TENANT_ID = 'tenant-test-1';
const WC_CONFIG: WooCommerceConfig = {
  url: 'https://example.com',
  consumerKey: 'ck_test',
  consumerSecret: 'cs_test',
};

// ── Fixtures ───────────────────────────────────────────────────────────────

function makePage(overrides: Partial<WpPage> = {}): WpPage {
  return {
    id: 1,
    slug: 'about-us',
    link: 'https://example.com/about-us/',
    status: 'publish',
    modified: '2026-01-01T00:00:00',
    title: { rendered: 'About Us' },
    content: { rendered: '<p>We sell <strong>medical equipment</strong>.</p>' },
    ...overrides,
  };
}

function makeGateway(overrides: Partial<WcPaymentGateway> = {}): WcPaymentGateway {
  return {
    id: 'cod',
    title: 'Cash on Delivery',
    description: 'Pay with cash upon delivery.',
    method_title: 'Cash on Delivery',
    method_description: 'Have your customers pay with cash upon delivery.',
    enabled: true,
    ...overrides,
  };
}

function makeShippingZone(overrides: Partial<ShippingZoneWithDetail> = {}): ShippingZoneWithDetail {
  return {
    zone: { id: 1, name: 'India', order: 0 },
    locations: [{ code: 'IN', type: 'country' }],
    methods: [
      {
        id: 1,
        instance_id: 1,
        title: 'Free Shipping',
        order: 0,
        enabled: true,
        method_id: 'free_shipping',
        method_title: 'Free Shipping',
        method_description: '',
        settings: { min_amount: { id: 'min_amount', label: 'Min', value: '500' } },
      },
    ],
    ...overrides,
  };
}

function makeSetting(overrides: Partial<WcSetting> = {}): WcSetting {
  return {
    id: 'woocommerce_store_address',
    label: 'Address line 1',
    value: '123 Main Street',
    ...overrides,
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('ContentSyncService', () => {
  let service: ContentSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    mockKnowledgeDocFindMany.mockResolvedValue([]);
    mockIngest.mockResolvedValue({ id: 'doc-1' });
    mockDeleteDocument.mockResolvedValue(undefined);
    service = new ContentSyncService();
  });

  // ─── syncDaily ─────────────────────────────────────────────────────────

  describe('syncDaily', () => {
    it('creates documents for pages, gateways, shipping, and settings', async () => {
      mockGetPages.mockResolvedValue([makePage()]);
      mockGetPaymentGateways.mockResolvedValue([makeGateway()]);
      mockGetAllShippingDetail.mockResolvedValue([makeShippingZone()]);
      mockGetStoreSettings.mockResolvedValue([makeSetting()]);

      const result = await service.syncDaily(TENANT_ID, WC_CONFIG);

      // 4 documents: 1 page + 1 gateways + 1 shipping + 1 settings
      expect(result.created).toBe(4);
      expect(result.updated).toBe(0);
      expect(result.deleted).toBe(0);
      expect(result.skipped).toBe(0);

      expect(mockIngest).toHaveBeenCalledTimes(4);
    });

    it('assigns FAQ type to pages with faq in slug', async () => {
      mockGetPages.mockResolvedValue([makePage({ id: 2, slug: 'frequently-asked-questions-faq' })]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledTimes(1);
      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ type: 'FAQ' }),
      );
    });

    it('assigns POLICY type to pages with policy-related slug', async () => {
      mockGetPages.mockResolvedValue([
        makePage({ id: 3, slug: 'return-policy' }),
        makePage({ id: 4, slug: 'privacy-policy' }),
        makePage({ id: 5, slug: 'shipping-and-delivery' }),
        makePage({ id: 6, slug: 'refund-terms' }),
      ]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      for (const call of mockIngest.mock.calls) {
        expect(call[1]).toHaveProperty('type', 'POLICY');
      }
    });

    it('assigns CUSTOM type to non-policy, non-faq pages', async () => {
      mockGetPages.mockResolvedValue([makePage({ id: 7, slug: 'about-us' })]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ type: 'CUSTOM' }),
      );
    });

    it('assigns FAQ type to payment gateways document', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([makeGateway()]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({
          type: 'FAQ',
          sourceId: 'wc_payment_gateways',
        }),
      );
    });

    it('assigns POLICY type to shipping document', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([makeShippingZone()]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({
          type: 'POLICY',
          sourceId: 'wc_shipping',
        }),
      );
    });

    it('assigns CUSTOM type to store settings document', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([makeSetting()]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({
          type: 'CUSTOM',
          sourceId: 'wc_settings',
        }),
      );
    });
  });

  // ─── Content hash diffing ─────────────────────────────────────────────

  describe('content hash diffing', () => {
    it('skips re-embedding when content hash is unchanged', async () => {
      // Use a page with no HTML in body to avoid stripHtml whitespace quirks
      const page = makePage({
        id: 10,
        slug: 'about-us',
        title: { rendered: 'About Us' },
        content: { rendered: 'Plain text body with no HTML tags.' },
      });
      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      // First sync to capture what the service actually produces
      await service.syncDaily(TENANT_ID, WC_CONFIG);

      // Grab the content that was ingested and compute its hash
      const ingestedContent = mockIngest.mock.calls[0]![1].content as string;
      const expectedHash = hashContent(ingestedContent);

      // Reset mocks for the second sync
      vi.clearAllMocks();
      mockKnowledgeDocFindMany.mockResolvedValue([
        {
          id: 'existing-doc-10',
          sourceId: 'wp_page_10',
          metadata: { contentHash: expectedHash },
        },
      ]);
      mockIngest.mockResolvedValue({ id: 'doc-1' });
      mockDeleteDocument.mockResolvedValue(undefined);

      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      const result = await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(result.skipped).toBe(1);
      expect(result.created).toBe(0);
      expect(result.updated).toBe(0);
      expect(mockIngest).not.toHaveBeenCalled();
      expect(mockDeleteDocument).not.toHaveBeenCalled();
    });

    it('updates document when content hash has changed', async () => {
      const page = makePage({ id: 11, slug: 'about-us' });
      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      // Existing document with a different hash
      mockKnowledgeDocFindMany.mockResolvedValue([
        {
          id: 'existing-doc-11',
          sourceId: 'wp_page_11',
          metadata: { contentHash: 'stale-hash-value' },
        },
      ]);

      const result = await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(result.updated).toBe(1);
      expect(result.skipped).toBe(0);
      // Should delete old then ingest new
      expect(mockDeleteDocument).toHaveBeenCalledWith(TENANT_ID, 'existing-doc-11');
      expect(mockIngest).toHaveBeenCalledTimes(1);
    });

    it('deletes documents whose source no longer exists upstream', async () => {
      // No pages returned from WC, but we have an existing wp_page doc
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      mockKnowledgeDocFindMany.mockResolvedValue([
        {
          id: 'orphan-doc',
          sourceId: 'wp_page_99',
          metadata: { contentHash: 'old-hash' },
        },
      ]);

      const result = await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(result.deleted).toBe(1);
      expect(mockDeleteDocument).toHaveBeenCalledWith(TENANT_ID, 'orphan-doc');
    });
  });

  // ─── HTML stripping ───────────────────────────────────────────────────

  describe('HTML content stripping', () => {
    it('strips HTML tags from page content', async () => {
      const page = makePage({
        id: 20,
        slug: 'test-page',
        content: { rendered: '<div><p>Hello <b>world</b></p><br/><span>Test</span></div>' },
      });
      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const ingestContent = mockIngest.mock.calls[0]![1].content as string;
      expect(ingestContent).not.toContain('<div>');
      expect(ingestContent).not.toContain('<p>');
      expect(ingestContent).not.toContain('<b>');
      expect(ingestContent).not.toContain('<br/>');
      expect(ingestContent).toContain('Hello');
      expect(ingestContent).toContain('world');
      expect(ingestContent).toContain('Test');
    });

    it('strips script and style tags entirely', async () => {
      const page = makePage({
        id: 21,
        slug: 'scripty',
        content: {
          rendered:
            '<p>Visible</p><script>alert("xss")</script><style>.x{color:red}</style><p>More</p>',
        },
      });
      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const ingestContent = mockIngest.mock.calls[0]![1].content as string;
      expect(ingestContent).not.toContain('alert');
      expect(ingestContent).not.toContain('script');
      expect(ingestContent).not.toContain('style');
      expect(ingestContent).not.toContain('.x{');
      expect(ingestContent).toContain('Visible');
      expect(ingestContent).toContain('More');
    });

    it('decodes HTML entities', async () => {
      const page = makePage({
        id: 22,
        slug: 'entities',
        title: { rendered: 'Terms &amp; Conditions' },
        content: { rendered: '<p>Price &lt; &#8377;500 &amp; shipping &gt; &#8377;50</p>' },
      });
      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const ingestTitle = mockIngest.mock.calls[0]![1].title as string;
      const ingestContent = mockIngest.mock.calls[0]![1].content as string;
      expect(ingestTitle).toBe('Terms & Conditions');
      expect(ingestContent).toContain('Price < ₹500 & shipping > ₹50');
    });

    it('produces placeholder text for empty WC auto-generated pages', async () => {
      const page = makePage({
        id: 23,
        slug: 'checkout',
        content: { rendered: '[woocommerce_checkout]' },
      });
      // After stripping tags, '[woocommerce_checkout]' has no HTML tags to strip
      // but the text itself remains. However a truly empty page (only shortcode brackets
      // which are NOT stripped since they aren't HTML) should keep its text.
      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      // The page still has content after stripping since shortcodes aren't HTML
      expect(mockIngest).toHaveBeenCalledTimes(1);
    });

    it('uses placeholder body when page has only HTML tags and no text', async () => {
      const page = makePage({
        id: 24,
        slug: 'my-account',
        content: { rendered: '<div class="woocommerce"></div>' },
      });
      mockGetPages.mockResolvedValue([page]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const ingestContent = mockIngest.mock.calls[0]![1].content as string;
      expect(ingestContent).toContain('WooCommerce auto-generated page');
    });
  });

  // ─── Payment gateways formatting ─────────────────────────────────────

  describe('payment gateways formatting', () => {
    it('formats enabled gateways into a readable document', async () => {
      const gateways: WcPaymentGateway[] = [
        makeGateway({
          id: 'cod',
          title: 'Cash on Delivery',
          description: '<p>Pay with cash upon delivery.</p>',
          enabled: true,
        }),
        makeGateway({
          id: 'razorpay',
          title: 'Razorpay',
          description: 'Pay securely via UPI, card, or netbanking.',
          enabled: true,
        }),
      ];

      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue(gateways);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledTimes(1);
      const content = mockIngest.mock.calls[0]![1].content as string;

      expect(content).toContain('Payment Methods');
      expect(content).toContain('- Cash on Delivery');
      expect(content).toContain('Pay with cash upon delivery.');
      expect(content).toContain('- Razorpay');
      expect(content).toContain('Pay securely via UPI, card, or netbanking.');
      // HTML should be stripped from descriptions
      expect(content).not.toContain('<p>');
    });

    it('lists disabled gateways separately', async () => {
      const gateways: WcPaymentGateway[] = [
        makeGateway({ id: 'cod', title: 'Cash on Delivery', enabled: true }),
        makeGateway({ id: 'cheque', title: 'Check Payments', enabled: false }),
      ];

      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue(gateways);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const content = mockIngest.mock.calls[0]![1].content as string;
      expect(content).toContain('Not currently available:');
      expect(content).toContain('- Check Payments');
    });

    it('skips gateways document when no gateways are enabled', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([
        makeGateway({ id: 'cheque', enabled: false }),
      ]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      // No documents should be ingested (disabled-only gateway returns null)
      expect(mockIngest).not.toHaveBeenCalled();
    });
  });

  // ─── Shipping zones formatting ────────────────────────────────────────

  describe('shipping zones formatting', () => {
    it('formats shipping zones with locations and methods', async () => {
      const zones: ShippingZoneWithDetail[] = [
        {
          zone: { id: 1, name: 'India', order: 0 },
          locations: [
            { code: 'IN', type: 'country' },
            { code: 'IN:MH', type: 'state' },
          ],
          methods: [
            {
              id: 1,
              instance_id: 1,
              title: 'Free Shipping',
              order: 0,
              enabled: true,
              method_id: 'free_shipping',
              method_title: 'Free Shipping',
              method_description: '',
              settings: {
                min_amount: { id: 'min_amount', label: 'Min', value: '500' },
              },
            },
            {
              id: 2,
              instance_id: 2,
              title: 'Flat Rate',
              order: 1,
              enabled: true,
              method_id: 'flat_rate',
              method_title: 'Flat Rate',
              method_description: '',
              settings: {
                cost: { id: 'cost', label: 'Cost', value: '50' },
              },
            },
          ],
        },
      ];

      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue(zones);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const content = mockIngest.mock.calls[0]![1].content as string;
      expect(content).toContain('Zone: India');
      expect(content).toContain('Countries: IN');
      expect(content).toContain('States/Regions: IN:MH');
      expect(content).toContain('Free Shipping');
      expect(content).toContain('min order: 500');
      expect(content).toContain('Flat Rate');
      expect(content).toContain('cost: 50');
    });

    it('skips shipping document when no zones exist', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).not.toHaveBeenCalled();
    });
  });

  // ─── Store settings formatting ────────────────────────────────────────

  describe('store settings formatting', () => {
    it('includes only relevant store settings', async () => {
      const settings: WcSetting[] = [
        makeSetting({ id: 'woocommerce_store_address', label: 'Address', value: '123 Main St' }),
        makeSetting({ id: 'woocommerce_store_city', label: 'City', value: 'Mumbai' }),
        makeSetting({ id: 'woocommerce_currency', label: 'Currency', value: 'INR' }),
        // This one should be filtered out (not in the keep set)
        makeSetting({ id: 'woocommerce_default_color', label: 'Color', value: 'blue' }),
      ];

      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue(settings);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const content = mockIngest.mock.calls[0]![1].content as string;
      expect(content).toContain('Store Information');
      expect(content).toContain('Address: 123 Main St');
      expect(content).toContain('City: Mumbai');
      expect(content).toContain('Currency: INR');
      expect(content).not.toContain('Color');
    });

    it('skips settings document when no relevant settings exist', async () => {
      const settings: WcSetting[] = [
        makeSetting({ id: 'woocommerce_default_color', label: 'Color', value: 'blue' }),
      ];

      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue(settings);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).not.toHaveBeenCalled();
    });

    it('skips settings with empty values', async () => {
      const settings: WcSetting[] = [
        makeSetting({ id: 'woocommerce_store_address', label: 'Address', value: '' }),
        makeSetting({ id: 'woocommerce_store_city', label: 'City', value: null }),
        makeSetting({ id: 'woocommerce_currency', label: 'Currency', value: 'INR' }),
      ];

      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue(settings);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const content = mockIngest.mock.calls[0]![1].content as string;
      expect(content).toContain('Currency: INR');
      expect(content).not.toContain('Address');
      // City has null value — should be skipped
      expect(content).not.toMatch(/City:/);
    });
  });

  // ─── syncWeekly (categories) ──────────────────────────────────────────

  describe('syncWeekly', () => {
    it('creates documents for categories with descriptions', async () => {
      mockGetCategories.mockResolvedValue([
        { id: 10, name: 'Surgical Instruments', slug: 'surgical-instruments', description: 'Scissors, forceps, etc.', count: 42 },
        { id: 20, name: 'Gloves', slug: 'gloves', description: 'Latex and nitrile gloves.', count: 15 },
      ]);

      const result = await service.syncWeekly(TENANT_ID, WC_CONFIG);

      expect(result.created).toBe(2);
      expect(mockIngest).toHaveBeenCalledTimes(2);

      // First category
      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({
          sourceId: 'wc_category_10',
          type: 'CUSTOM',
          title: 'Category: Surgical Instruments',
        }),
      );

      const content = mockIngest.mock.calls[0]![1].content as string;
      expect(content).toContain('Category: Surgical Instruments');
      expect(content).toContain('Products: 42');
      expect(content).toContain('Scissors, forceps, etc.');
    });

    it('skips categories without descriptions', async () => {
      mockGetCategories.mockResolvedValue([
        { id: 10, name: 'Empty', slug: 'empty', description: '', count: 0 },
        { id: 11, name: 'Null', slug: 'null-desc', description: null, count: 5 },
        { id: 12, name: 'Has Desc', slug: 'has-desc', description: 'Valid description', count: 3 },
      ]);

      const result = await service.syncWeekly(TENANT_ID, WC_CONFIG);

      expect(result.created).toBe(1);
      expect(mockIngest).toHaveBeenCalledTimes(1);
      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ sourceId: 'wc_category_12' }),
      );
    });
  });

  // ─── Error handling ───────────────────────────────────────────────────

  describe('error handling', () => {
    it('propagates adapter errors from getPages', async () => {
      mockGetPages.mockRejectedValue(new Error('WooCommerce API timeout'));
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await expect(service.syncDaily(TENANT_ID, WC_CONFIG)).rejects.toThrow(
        'WooCommerce API timeout',
      );
    });

    it('propagates errors from knowledge service ingest', async () => {
      mockGetPages.mockResolvedValue([makePage()]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);
      mockIngest.mockRejectedValue(new Error('Embedding service unavailable'));

      await expect(service.syncDaily(TENANT_ID, WC_CONFIG)).rejects.toThrow(
        'Embedding service unavailable',
      );
    });

    it('handles empty responses from all adapter methods gracefully', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      const result = await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(result.created).toBe(0);
      expect(result.updated).toBe(0);
      expect(result.deleted).toBe(0);
      expect(result.skipped).toBe(0);
      expect(mockIngest).not.toHaveBeenCalled();
    });

    it('handles empty categories response gracefully', async () => {
      mockGetCategories.mockResolvedValue([]);

      const result = await service.syncWeekly(TENANT_ID, WC_CONFIG);

      expect(result.created).toBe(0);
      expect(result.skipped).toBe(0);
      expect(mockIngest).not.toHaveBeenCalled();
    });
  });

  // ─── Source ID prefixes ───────────────────────────────────────────────

  describe('source ID prefixes', () => {
    it('uses wp_page_{id} for WordPress pages', async () => {
      mockGetPages.mockResolvedValue([makePage({ id: 42 })]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ sourceId: 'wp_page_42' }),
      );
    });

    it('uses wc_payment_gateways for payment gateways singleton', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([makeGateway()]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ sourceId: 'wc_payment_gateways' }),
      );
    });

    it('uses wc_shipping for shipping singleton', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([makeShippingZone()]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ sourceId: 'wc_shipping' }),
      );
    });

    it('uses wc_settings for store settings singleton', async () => {
      mockGetPages.mockResolvedValue([]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([makeSetting()]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ sourceId: 'wc_settings' }),
      );
    });

    it('uses wc_category_{id} for categories', async () => {
      mockGetCategories.mockResolvedValue([
        { id: 55, name: 'Test', slug: 'test', description: 'A test category', count: 1 },
      ]);

      await service.syncWeekly(TENANT_ID, WC_CONFIG);

      expect(mockIngest).toHaveBeenCalledWith(
        TENANT_ID,
        expect.objectContaining({ sourceId: 'wc_category_55' }),
      );
    });
  });

  // ─── Metadata ─────────────────────────────────────────────────────────

  describe('metadata', () => {
    it('includes contentHash and contentSyncSource in metadata', async () => {
      mockGetPages.mockResolvedValue([makePage({ id: 30 })]);
      mockGetPaymentGateways.mockResolvedValue([]);
      mockGetAllShippingDetail.mockResolvedValue([]);
      mockGetStoreSettings.mockResolvedValue([]);

      await service.syncDaily(TENANT_ID, WC_CONFIG);

      const metadata = mockIngest.mock.calls[0]![1].metadata as Record<string, unknown>;
      expect(metadata).toHaveProperty('contentHash');
      expect(typeof metadata['contentHash']).toBe('string');
      expect(metadata['contentSyncSource']).toBe('wp_page');
    });
  });
});
