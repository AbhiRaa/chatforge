import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Database mock ──────────────────────────────────────────────────────────
// A minimal mock that covers only the Prisma calls touched by
// `getOrCreateConversation` / `isConversationStale` / `closeConversation`
// and the user-message insert that follows. The streaming LLM path is
// stubbed out so the test runs synchronously.

const mockConversationFindFirst = vi.fn();
const mockConversationFindUnique = vi.fn();
const mockConversationCreate = vi.fn();
const mockConversationUpdate = vi.fn();
const mockMessageFindFirst = vi.fn();
const mockMessageCreate = vi.fn();
const mockLeadFindFirst = vi.fn();

vi.mock('../../../config/env.js', () => ({
  parseEnv: () => ({
    LLM_PROVIDER: 'openai' as const,
    OPENAI_API_KEY: 'test-key',
    EMBEDDING_PROVIDER: 'openai' as const,
    EMBEDDING_MODEL: 'text-embedding-3-small',
    CONVERSATION_INACTIVITY_MS: 30 * 60 * 1000,
  }),
}));

async function* emptyStream(): AsyncIterable<string> {
  // no-op — streaming isn't the focus of these tests
}

vi.mock('../../../lib/index.js', () => ({
  createLLMProvider: () => ({
    chat: vi.fn().mockResolvedValue(''),
    chatStream: () => emptyStream(),
    completeStructured: vi.fn().mockRejectedValue(new Error('off')),
  }),
  createEmbeddingProvider: () => ({ embed: vi.fn(), embedBatch: vi.fn() }),
  createVectorStore: () => ({
    upsert: vi.fn(),
    search: vi.fn().mockResolvedValue([]),
    deleteByDocument: vi.fn(),
  }),
  chunkText: (t: string) => [t],
}));

vi.mock('../../knowledge/knowledge.service.js', () => ({
  KnowledgeService: class {
    buildContext = vi.fn().mockResolvedValue({ context: '', sources: [] });
  },
}));

vi.mock('../../usage/usage.service.js', () => ({
  UsageService: class {
    trackMessage = vi.fn().mockResolvedValue(undefined);
  },
}));

vi.mock('../../bot-schedule/bot-schedule.service.js', () => ({
  BotScheduleService: class {
    get = vi.fn().mockResolvedValue(null);
  },
}));

vi.mock('../../lead/lead.service.js', () => ({
  LeadService: class {
    capture = vi.fn();
  },
}));

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    conversation: {
      findFirst: mockConversationFindFirst,
      findUnique: mockConversationFindUnique,
      create: mockConversationCreate,
      update: mockConversationUpdate,
      findMany: vi.fn().mockResolvedValue([]),
    },
    chatMessage: {
      findFirst: mockMessageFindFirst,
      create: mockMessageCreate,
      findMany: vi.fn().mockResolvedValue([]),
    },
    lead: {
      findFirst: mockLeadFindFirst,
      create: vi.fn(),
    },
  }),
}));

vi.mock('@chatforge/core', () => ({
  generateId: () => 'generated-id',
  HTTP_STATUS: { OK: 200, NOT_FOUND: 404 },
  MAX_MESSAGE_LENGTH: 4000,
}));

import { ChatService } from '../chat.service.js';

const tenantConfig = { name: 'Test Store', contactInfo: 'support@test.com' };

describe('inactivity-based conversation closure', () => {
  let service: ChatService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ChatService();
    mockLeadFindFirst.mockResolvedValue(null);
    mockMessageCreate.mockResolvedValue({
      id: 'msg-user',
      conversationId: 'new-conv',
      role: 'user',
      content: 'hello',
      metadata: {},
      createdAt: new Date(),
    });
    mockConversationCreate.mockImplementation((args: { data: { id: string } }) =>
      Promise.resolve({
        id: args.data.id,
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(),
        endedAt: null,
      }),
    );
  });

  it('closes a stale conversation with endedAt = lastMessage.createdAt (not wall-clock NOW)', async () => {
    const now = Date.now();
    const startedAt = new Date(now - 90 * 60 * 1000); // conversation began 90 min ago
    const lastActivityAt = new Date(now - 45 * 60 * 1000); // last message 45 min ago (stale)

    // Visitor-path lookup returns the existing open conversation. Without a
    // sessionId in the input, the sessionId path is skipped, so this is the
    // only findFirst call that runs.
    mockConversationFindFirst.mockResolvedValueOnce({
        id: 'old-conv',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt,
        endedAt: null,
      });
    mockMessageFindFirst.mockResolvedValueOnce({ createdAt: lastActivityAt });
    mockConversationFindUnique.mockResolvedValueOnce({ startedAt });

    await service.sendMessageStream(
      'tenant-1',
      { message: 'hello again', visitorId: 'v-1' },
      tenantConfig,
    );

    // Close call should have fired exactly once, targeting the stale id with
    // endedAt stamped at the last-activity moment (NOT Date.now()).
    expect(mockConversationUpdate).toHaveBeenCalledWith({
      where: { id: 'old-conv' },
      data: expect.objectContaining({ endedAt: lastActivityAt }),
    });

    // durationSec is persisted alongside endedAt.
    const data = mockConversationUpdate.mock.calls[0]![0].data;
    const expectedSec = Math.round(
      (lastActivityAt.getTime() - startedAt.getTime()) / 1000,
    );
    expect(data.durationSec).toBe(expectedSec);
  });

  it('continues an active (non-stale) conversation without closing it', async () => {
    const now = Date.now();
    const lastActivityAt = new Date(now - 5 * 60 * 1000); // 5 min ago — active

    mockConversationFindFirst.mockResolvedValueOnce({
        id: 'active-conv',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(now - 10 * 60 * 1000),
        endedAt: null,
      });
    mockMessageFindFirst.mockResolvedValueOnce({ createdAt: lastActivityAt });

    await service.sendMessageStream(
      'tenant-1',
      { message: 'another one', visitorId: 'v-1' },
      tenantConfig,
    );

    // No close — endedAt update should not have been called.
    const closeCalls = mockConversationUpdate.mock.calls.filter((c) =>
      Object.prototype.hasOwnProperty.call(c[0].data, 'endedAt'),
    );
    expect(closeCalls).toHaveLength(0);

    // And no new conversation created — the existing one is reused.
    expect(mockConversationCreate).not.toHaveBeenCalled();
  });

  it('does not mark a fresh conversation (no messages yet) as stale', async () => {
    const now = Date.now();
    mockConversationFindFirst.mockResolvedValueOnce({
        id: 'fresh-conv',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt: new Date(now - 1000),
        endedAt: null,
      });
    // No messages yet.
    mockMessageFindFirst.mockResolvedValueOnce(null);

    await service.sendMessageStream(
      'tenant-1',
      { message: 'first', visitorId: 'v-1' },
      tenantConfig,
    );

    const closeCalls = mockConversationUpdate.mock.calls.filter((c) =>
      Object.prototype.hasOwnProperty.call(c[0].data, 'endedAt'),
    );
    expect(closeCalls).toHaveLength(0);
    expect(mockConversationCreate).not.toHaveBeenCalled();
  });

  it('creates a new conversation after closing the stale one (fire-and-forget close)', async () => {
    const now = Date.now();
    const startedAt = new Date(now - 60 * 60 * 1000);
    const lastActivityAt = new Date(now - 35 * 60 * 1000);

    mockConversationFindFirst.mockResolvedValueOnce({
        id: 'stale-conv',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt,
        endedAt: null,
      });
    mockMessageFindFirst.mockResolvedValueOnce({ createdAt: lastActivityAt });
    mockConversationFindUnique.mockResolvedValueOnce({ startedAt });

    // Close fails, but the flow still produces a new conversation.
    mockConversationUpdate.mockRejectedValueOnce(new Error('db hiccup'));

    await service.sendMessageStream(
      'tenant-1',
      { message: 'new turn', visitorId: 'v-1' },
      tenantConfig,
    );

    expect(mockConversationCreate).toHaveBeenCalledTimes(1);
  });

  it('durationSec floor is zero (never negative) when clocks disagree', async () => {
    const now = Date.now();
    // startedAt artificially later than lastActivityAt (impossible in practice
    // but the math must be defensive).
    const startedAt = new Date(now - 5 * 60 * 1000);
    const lastActivityAt = new Date(now - 60 * 60 * 1000);

    mockConversationFindFirst.mockResolvedValueOnce({
        id: 'weird-conv',
        tenantId: 'tenant-1',
        visitorId: 'v-1',
        metadata: {},
        startedAt,
        endedAt: null,
      });
    mockMessageFindFirst.mockResolvedValueOnce({ createdAt: lastActivityAt });
    mockConversationFindUnique.mockResolvedValueOnce({ startedAt });

    await service.sendMessageStream(
      'tenant-1',
      { message: 'hi', visitorId: 'v-1' },
      tenantConfig,
    );

    const data = mockConversationUpdate.mock.calls[0]?.[0]?.data;
    expect(data?.durationSec).toBe(0);
  });
});
