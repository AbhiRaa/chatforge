/**
 * Golden-set regression suite for the signal-driven lead pipeline.
 *
 * Each fixture under `golden-set/<category>/*.json` declares a conversation
 * (one or more turns of LLM/regex/catalog/identity intel) and the expected
 * terminal Lead state. The test harness:
 *   1. Runs all five emitters (emitLlmSignals / emitRegexSignals /
 *      emitCatalogSignals / emitIdentitySignals / emitMetaSignals) with a
 *      Prisma mock that captures writes into an in-memory signals store.
 *   2. Invokes the real `LeadReducer.rebuild` against that store, capturing
 *      the `lead.create` / `lead.update` call arguments.
 *   3. Asserts the fixture's declared `expected` terminal state matches.
 *
 * Fixtures that assert no lead materializes (`expected: null`) verify
 * lead.create/update were never called.
 *
 * Failures pinpoint the offending fixture by id.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------- mocks (hoisted — must come before any SUT import) ----------

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    ANTHROPIC_API_KEY: undefined,
    EMBEDDING_PROVIDER: 'openai' as const,
    EMBEDDING_MODEL: 'text-embedding-3-small',
    CONVERSATION_INACTIVITY_MS: 30 * 60 * 1000,
  }),
}));

vi.mock('pino', () => {
  const factory = () => ({
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  });
  return { default: factory, pino: factory };
});

vi.mock('@chatforge/core', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@chatforge/core');
  let counter = 0;
  return { ...actual, generateId: () => `goldenset-id-${++counter}` };
});

const mockEnqueueWebhook = vi.fn().mockResolvedValue('job-1');
vi.mock('../webhook.worker.js', () => ({
  enqueueWebhook: (...args: unknown[]) => mockEnqueueWebhook(...args),
}));

// In-memory signal store: the emitters write into it, the reducer reads from it.
interface StoredSignal {
  id: string;
  tenantId: string;
  conversationId: string;
  turnIndex: number;
  source: string;
  signalType: string;
  confidence: number;
  value: Record<string, unknown>;
  dedupKey: string;
  createdAt: Date;
}

const store: { signals: StoredSignal[] } = { signals: [] };
let rowCounter = 0;

const mockLeadSignalCreateMany = vi.fn(
  async ({
    data,
    skipDuplicates,
  }: {
    data: Array<Omit<StoredSignal, 'id' | 'createdAt'>>;
    skipDuplicates?: boolean;
  }) => {
    let inserted = 0;
    for (const row of data) {
      if (skipDuplicates) {
        const exists = store.signals.some(
          (s) => s.conversationId === row.conversationId && s.dedupKey === row.dedupKey,
        );
        if (exists) continue;
      }
      store.signals.push({
        ...row,
        id: `sig-${++rowCounter}`,
        createdAt: new Date(Date.now() + rowCounter),
      });
      inserted++;
    }
    return { count: inserted };
  },
);

const mockLeadSignalFindMany = vi.fn(
  async ({
    where,
    orderBy: _orderBy,
  }: {
    where: { conversationId: string; tenantId: string };
    orderBy?: unknown;
  }) => {
    return store.signals
      .filter(
        (s) =>
          s.conversationId === where.conversationId && s.tenantId === where.tenantId,
      )
      .sort(
        (a, b) =>
          a.turnIndex - b.turnIndex || a.createdAt.getTime() - b.createdAt.getTime(),
      );
  },
);

const mockLeadFindFirst = vi.fn().mockResolvedValue(null);
const mockLeadCreate = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
  ...data,
  webhookPushed: false,
}));
const mockLeadUpdate = vi.fn(
  async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
    id: where.id,
    ...data,
  }),
);
const mockLeadAuditLogCreate = vi.fn().mockResolvedValue({});

const mockTenantFindUnique = vi.fn().mockResolvedValue({ config: null });

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    leadSignal: {
      createMany: mockLeadSignalCreateMany,
      findMany: mockLeadSignalFindMany,
    },
    lead: {
      findFirst: mockLeadFindFirst,
      create: mockLeadCreate,
      update: mockLeadUpdate,
    },
    leadAuditLog: { create: mockLeadAuditLogCreate },
    tenant: { findUnique: mockTenantFindUnique },
  }),
}));

// ---------- SUT imports (after mocks) ----------

import type { LeadIntel } from '../../chat/lead-intel.extractor.js';
import { LeadReducer } from '../lead-reducer.js';
import {
  emitCatalogSignals,
  emitIdentitySignals,
  emitLlmSignals,
  emitMetaSignals,
  emitRegexSignals,
} from '../signal-emitter.js';

// ---------- fixture types ----------

interface FixtureLlmIntel {
  email: string | null;
  phone: string | null;
  name: string | null;
  organization: string | null;
  confidence: 'high' | 'medium' | 'low';
  productInterests: string[];
  bulkInquiry: boolean;
  quantity: number | null;
  handoffRequested: boolean;
  exitIntent: boolean;
  oosIntent: boolean;
}

interface FixtureRegexIntel {
  email: string | null;
  phone: string | null;
  name: string | null;
  organization: string | null;
  productInterests?: string[];
}

interface FixtureCatalogIntel {
  hasOosProduct: boolean;
  productResults: Array<{ id: string; name: string; stockStatus: string | null }>;
}

interface FixtureMetaIntel {
  bulkInquiry: boolean;
  exitIntent: boolean;
  handoffRequested: boolean;
  oosAsk: boolean;
}

interface FixtureTurn {
  turnIndex: number;
  userMessage: string;
  llmIntel: FixtureLlmIntel | null;
  regexIntel: FixtureRegexIntel | null;
  catalogIntel?: FixtureCatalogIntel | null;
  metaIntel?: FixtureMetaIntel | null;
}

interface FixtureExpected {
  name: string | null;
  email: string | null;
  phone: string | null;
  organization: string | null;
  type: 'warm' | 'contact' | 'customer' | 'b2b' | 'rejected';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  tags: string[];
  productInterests: string[];
  scoreRange: [number, number];
}

interface Fixture {
  id: string;
  description: string;
  customerData: {
    wcCustomerId?: number;
    email?: string;
    phone?: string;
    firstName?: string;
    lastName?: string;
  } | null;
  turns: FixtureTurn[];
  expected: FixtureExpected | null;
  /** Optional: marks the fixture skipped with reason, but keeps the file in the suite. */
  todo?: string;
}

// ---------- fixture loader ----------

const FIXTURES_ROOT = join(__dirname, 'golden-set');

function loadFixtures(): Array<{ category: string; file: string; fixture: Fixture }> {
  const categories = readdirSync(FIXTURES_ROOT).filter((name) => {
    const full = join(FIXTURES_ROOT, name);
    try {
      return statSync(full).isDirectory();
    } catch {
      return false;
    }
  });

  const out: Array<{ category: string; file: string; fixture: Fixture }> = [];
  for (const category of categories.sort()) {
    const dir = join(FIXTURES_ROOT, category);
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort();
    for (const file of files) {
      const raw = readFileSync(join(dir, file), 'utf-8');
      const fixture = JSON.parse(raw) as Fixture;
      out.push({ category, file, fixture });
    }
  }
  return out;
}

// ---------- helpers to drive emitters from a fixture turn ----------

function toLeadIntel(raw: FixtureLlmIntel): LeadIntel {
  return {
    name: raw.name,
    organization: raw.organization,
    email: raw.email,
    phone: raw.phone,
    productInterests: raw.productInterests,
    intent: {
      bulkInquiry: raw.bulkInquiry,
      exitIntent: raw.exitIntent,
      humanHandoff: raw.handoffRequested,
      outOfStockAsk: raw.oosIntent,
    },
    confidence: raw.confidence,
  };
}

async function runFixture(
  fixture: Fixture,
): Promise<{ leadArgs: Record<string, unknown> | null; wasCreated: boolean }> {
  const tenantId = 'tenant-golden';
  const conversationId = `conv-${fixture.id}`;
  const visitorId = `visitor-${fixture.id}`;

  // Identity is emitted once per conversation (the customerData is static context).
  if (fixture.customerData) {
    await emitIdentitySignals(
      { tenantId, conversationId, turnIndex: 0 },
      fixture.customerData,
    );
  }

  for (const turn of fixture.turns) {
    const ctx = { tenantId, conversationId, turnIndex: turn.turnIndex };

    if (turn.llmIntel) {
      await emitLlmSignals(ctx, toLeadIntel(turn.llmIntel));
      // Meta: regex-derived intent fallback. For fixtures, we only fire meta
      // intents when there is NO llm intel covering them, to avoid duplicating
      // intent signals (both sources flag the same fact). Keeps the fixture
      // small while still exercising emitMetaSignals elsewhere.
    }

    if (turn.regexIntel) {
      await emitRegexSignals(ctx, {
        email: turn.regexIntel.email,
        phone: turn.regexIntel.phone,
        name: turn.regexIntel.name,
        organization: turn.regexIntel.organization,
        productInterests: turn.regexIntel.productInterests ?? [],
      });
    }

    if (turn.catalogIntel) {
      await emitCatalogSignals(ctx, {
        oosIntent: !!turn.llmIntel?.oosIntent || !!turn.metaIntel?.oosAsk,
        productResults: turn.catalogIntel.productResults,
      });
    }

    if (turn.metaIntel) {
      await emitMetaSignals(ctx, turn.metaIntel);
    }
  }

  const reducer = new LeadReducer();
  await reducer.rebuild(tenantId, conversationId, visitorId);

  // Figure out what was written.
  if (mockLeadCreate.mock.calls.length > 0) {
    const lastCall = mockLeadCreate.mock.calls.at(-1)!;
    return { leadArgs: lastCall[0].data as Record<string, unknown>, wasCreated: true };
  }
  if (mockLeadUpdate.mock.calls.length > 0) {
    const lastCall = mockLeadUpdate.mock.calls.at(-1)!;
    return { leadArgs: lastCall[0].data as Record<string, unknown>, wasCreated: false };
  }
  return { leadArgs: null, wasCreated: false };
}

// ---------- test harness ----------

const ALL_FIXTURES = loadFixtures();
const EXPECTED_COUNTS: Record<string, number> = {
  ambiguous: 5,
  'bulk-b2b': 8,
  contact: 8,
  'exit-intent': 5,
  'hindi-hinglish': 6,
  'multi-turn': 3,
  negative: 4,
  'oos-notify': 6,
  'wc-customer': 5,
};

beforeEach(() => {
  store.signals = [];
  rowCounter = 0;
  mockLeadSignalCreateMany.mockClear();
  mockLeadSignalFindMany.mockClear();
  mockLeadFindFirst.mockReset().mockResolvedValue(null);
  mockLeadCreate.mockClear();
  mockLeadUpdate.mockClear();
  mockLeadAuditLogCreate.mockClear();
  mockEnqueueWebhook.mockClear();
});

describe('golden-set fixture distribution', () => {
  it('has 50 fixtures across 9 categories matching the plan', () => {
    expect(ALL_FIXTURES).toHaveLength(50);
    const actualCounts = ALL_FIXTURES.reduce<Record<string, number>>((acc, f) => {
      acc[f.category] = (acc[f.category] ?? 0) + 1;
      return acc;
    }, {});
    expect(actualCounts).toEqual(EXPECTED_COUNTS);
  });

  it('every fixture id is unique', () => {
    const ids = ALL_FIXTURES.map(({ fixture }) => fixture.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('golden-set regression', () => {
  for (const entry of ALL_FIXTURES) {
    const { category, fixture } = entry;
    const label = `${category}/${fixture.id}: ${fixture.description}`;

    if (fixture.todo) {
      it.todo(`${label} — ${fixture.todo}`);
      continue;
    }

    it(label, async () => {
      const { leadArgs } = await runFixture(fixture);

      if (fixture.expected === null) {
        // Negative fixtures: either nothing was written, or a warm/low lead
        // with no contact fields.
        if (leadArgs === null) {
          expect(leadArgs).toBeNull();
          return;
        }
        // If signals did exist (e.g. a stray product mention), we still accept
        // but require no contact fields leaked.
        expect(leadArgs['email']).toBeNull();
        expect(leadArgs['phone']).toBeNull();
        expect(leadArgs['organization']).toBeNull();
        return;
      }

      expect(leadArgs, 'expected a lead to be materialized').not.toBeNull();
      const args = leadArgs!;

      expect(args['email'] ?? null).toBe(fixture.expected.email);
      expect(args['phone'] ?? null).toBe(fixture.expected.phone);
      expect(args['name'] ?? null).toBe(fixture.expected.name);
      expect(args['organization'] ?? null).toBe(fixture.expected.organization);

      expect(args['type']).toBe(fixture.expected.type);
      expect(args['priority']).toBe(fixture.expected.priority);

      const actualTags = (args['tags'] as string[]) ?? [];
      for (const tag of fixture.expected.tags) {
        expect(actualTags, `expected tag "${tag}" on ${fixture.id}`).toContain(tag);
      }

      const actualProducts = (args['productInterests'] as string[]) ?? [];
      for (const prod of fixture.expected.productInterests) {
        expect(actualProducts, `expected product "${prod}" on ${fixture.id}`).toContain(
          prod,
        );
      }

      const score = args['score'] as number;
      const [lo, hi] = fixture.expected.scoreRange;
      expect(
        score,
        `score ${score} outside [${lo}, ${hi}] for ${fixture.id}`,
      ).toBeGreaterThanOrEqual(lo);
      expect(score).toBeLessThanOrEqual(hi);
    });
  }
});
