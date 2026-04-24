import { describe, it, expect, vi, beforeEach } from 'vitest';

const hoisted = vi.hoisted(() => ({
  mockConversationFindFirst: vi.fn(),
  mockConversationFindUnique: vi.fn(),
  mockConversationUpdateMany: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockMessageCreate: vi.fn(),
  mockPublish: vi.fn(),
}));

const {
  mockConversationFindFirst,
  mockConversationFindUnique,
  mockConversationUpdateMany,
  mockUserFindUnique,
  mockMessageCreate,
  mockPublish,
} = hoisted;

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    conversation: {
      findFirst: hoisted.mockConversationFindFirst,
      findUnique: hoisted.mockConversationFindUnique,
      updateMany: hoisted.mockConversationUpdateMany,
    },
    chatMessage: { create: hoisted.mockMessageCreate },
    user: { findUnique: hoisted.mockUserFindUnique },
  }),
}));

vi.mock('../../chat/stream-broker.js', () => ({
  streamBroker: { publish: hoisted.mockPublish },
}));

vi.mock('@chatforge/core', async () => {
  const actual = await vi.importActual<typeof import('@chatforge/core')>(
    '@chatforge/core',
  );
  return {
    ...actual,
    generateId: () => 'reply-uuid',
  };
});

// Avoid loading the rest of admin.service's heavy dependency graph.
vi.mock('../../analytics/analytics.service.js', () => ({
  AnalyticsService: vi.fn().mockImplementation(() => ({})),
}));
vi.mock('../../tenant/tenant.service.js', () => ({
  TenantService: vi.fn().mockImplementation(() => ({})),
}));
vi.mock('../../knowledge/knowledge.service.js', () => ({
  KnowledgeService: vi.fn().mockImplementation(() => ({})),
}));
vi.mock('../../lead/lead.service.js', () => ({
  buildWebhookPayload: vi.fn(),
}));
vi.mock('../../lead/lead-scorer.js', () => ({
  computeScore: vi.fn(),
}));
vi.mock('../../lead/webhook.worker.js', () => ({
  enqueueWebhook: vi.fn(),
}));

import { AdminService } from '../admin.service.js';

describe('AdminService.replyToConversation', () => {
  let service: AdminService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AdminService();
    mockMessageCreate.mockResolvedValue({ id: 'reply-uuid' });
    // Default: the claim wins (count=1) so the publisher path fires.
    // Tests that exercise the loser path override this via mockResolvedValueOnce.
    mockConversationUpdateMany.mockResolvedValue({ count: 1 });
    mockConversationFindUnique.mockResolvedValue({
      agentTakenOverAt: new Date('2026-04-23T10:00:00Z'),
    });
    mockUserFindUnique.mockResolvedValue({ name: 'Alex Agent' });
  });

  it('throws 404 when the conversation belongs to another tenant', async () => {
    mockConversationFindFirst.mockResolvedValue(null);

    await expect(
      service.replyToConversation({
        tenantId: 'tenant-1',
        conversationId: 'conv-cross',
        userId: 'user-1',
        content: 'Hi there',
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    expect(mockMessageCreate).not.toHaveBeenCalled();
    expect(mockPublish).not.toHaveBeenCalled();
  });

  it('persists human_reply message with agent-name snapshot from the user row', async () => {
    mockConversationFindFirst.mockResolvedValue({
      id: 'conv-1',
      agentTakenOverAt: null,
    });

    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-1',
      content: 'Thanks for reaching out — can you share the order id?',
    });

    const createCall = mockMessageCreate.mock.calls[0]![0]! as {
      data: {
        conversationId: string;
        role: string;
        content: string;
        metadata: { source: string; agentName: string; agentUserId: string };
      };
    };
    expect(createCall.data.conversationId).toBe('conv-1');
    expect(createCall.data.role).toBe('assistant');
    expect(createCall.data.content).toBe(
      'Thanks for reaching out — can you share the order id?',
    );
    expect(createCall.data.metadata.source).toBe('human_reply');
    expect(createCall.data.metadata.agentName).toBe('Alex Agent');
    expect(createCall.data.metadata.agentUserId).toBe('user-1');
  });

  it('TODO-232 L2: falls back to "Support" when user.name is empty string', async () => {
    // `??` only falls back on null/undefined; pre-fix an empty-string name
    // produced a blank byline. Post-fix uses `|| 'Support'` with trim.
    mockConversationFindFirst.mockResolvedValue({
      id: 'conv-1',
      agentTakenOverAt: new Date('2026-04-23T10:00:00Z'),
    });
    mockUserFindUnique.mockResolvedValue({ name: '' });

    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-empty-name',
      content: 'hi',
    });

    const createCall = mockMessageCreate.mock.calls[0]![0]! as {
      data: { metadata: { agentName: string } };
    };
    expect(createCall.data.metadata.agentName).toBe('Support');
  });

  it('TODO-232 L2: trims whitespace-only user.name to "Support"', async () => {
    mockConversationFindFirst.mockResolvedValue({
      id: 'conv-1',
      agentTakenOverAt: new Date('2026-04-23T10:00:00Z'),
    });
    mockUserFindUnique.mockResolvedValue({ name: '   ' });

    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-whitespace-name',
      content: 'hi',
    });

    const createCall = mockMessageCreate.mock.calls[0]![0]! as {
      data: { metadata: { agentName: string } };
    };
    expect(createCall.data.metadata.agentName).toBe('Support');
  });

  it('falls back to "Support" when the user row is missing — Rule 2 clean', async () => {
    mockConversationFindFirst.mockResolvedValue({
      id: 'conv-1',
      agentTakenOverAt: null,
    });
    mockUserFindUnique.mockResolvedValue(null);

    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-deleted',
      content: 'hi',
    });

    const createCall = mockMessageCreate.mock.calls[0]![0]! as {
      data: { metadata: { agentName: string } };
    };
    expect(createCall.data.metadata.agentName).toBe('Support');
    expect(JSON.stringify(createCall).toLowerCase()).not.toContain('chatforge');
  });

  it('sets agentTakenOverAt exactly once (idempotent on subsequent replies)', async () => {
    // First reply → flag was null, atomic claim wins, should fire takeover.
    mockConversationFindFirst.mockResolvedValueOnce({
      id: 'conv-1',
      agentTakenOverAt: null,
    });
    mockConversationUpdateMany.mockResolvedValueOnce({ count: 1 });
    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-1',
      content: 'first',
    });
    expect(mockConversationUpdateMany).toHaveBeenCalledTimes(1);
    const agentTakeoverEvents = mockPublish.mock.calls.filter(
      ([, evt]) => evt.event === 'agent-takeover',
    );
    expect(agentTakeoverEvents.length).toBe(1);

    // Second reply → local snapshot already carries agentTakenOverAt so the
    // atomic-claim branch is never entered. No extra updateMany, no extra
    // takeover publish.
    mockConversationFindFirst.mockResolvedValueOnce({
      id: 'conv-1',
      agentTakenOverAt: new Date('2026-04-23T10:00:00Z'),
    });
    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-1',
      content: 'second',
    });
    expect(mockConversationUpdateMany).toHaveBeenCalledTimes(1);
    const agentTakeoverEventsAfter = mockPublish.mock.calls.filter(
      ([, evt]) => evt.event === 'agent-takeover',
    );
    expect(agentTakeoverEventsAfter.length).toBe(1);
  });

  it('atomic claim: concurrent admin whose updateMany returns count=0 stays silent (TODO-232 H1)', async () => {
    // Simulates the losing side of a concurrent takeover race: local
    // snapshot says null, but updateMany reports count=0 because the
    // other admin won. We must NOT publish a duplicate agent-takeover.
    mockConversationFindFirst.mockResolvedValue({
      id: 'conv-1',
      agentTakenOverAt: null,
    });
    mockConversationUpdateMany.mockResolvedValueOnce({ count: 0 });
    // findUnique returns the winner's timestamp so the response body
    // carries the authoritative first-takeover moment.
    const winnerTs = new Date('2026-04-23T09:59:59Z');
    mockConversationFindUnique.mockResolvedValueOnce({ agentTakenOverAt: winnerTs });

    const result = await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-2',
      content: 'concurrent second admin',
    });

    // Message was still persisted (every reply persists).
    expect(mockMessageCreate).toHaveBeenCalledTimes(1);
    // But no takeover publish from the loser.
    const takeoverEvents = mockPublish.mock.calls.filter(
      ([, evt]) => evt.event === 'agent-takeover',
    );
    expect(takeoverEvents.length).toBe(0);
    // Response carries the winner's timestamp, not this request's createdAt.
    expect(result.agentTakenOverAt.toISOString()).toBe(winnerTs.toISOString());
  });

  it('fans out the reply via streamBroker.publish with id-bearing message event', async () => {
    mockConversationFindFirst.mockResolvedValue({
      id: 'conv-1',
      agentTakenOverAt: new Date('2026-04-23T10:00:00Z'),
    });

    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-1',
      content: 'follow-up',
    });

    const messageEvent = mockPublish.mock.calls.find(
      ([, evt]) => evt.event === 'message',
    );
    expect(messageEvent).toBeDefined();
    const [conversationId, evt] = messageEvent!;
    expect(conversationId).toBe('conv-1');
    expect(evt.id).toBe('reply-uuid');
    expect(evt.data.metadata.source).toBe('human_reply');
    expect(evt.data.content).toBe('follow-up');
  });

  it('Rule 2: serialized SSE payload contains no chatforge string', async () => {
    mockConversationFindFirst.mockResolvedValue({
      id: 'conv-1',
      agentTakenOverAt: new Date('2026-04-23T10:00:00Z'),
    });

    await service.replyToConversation({
      tenantId: 'tenant-1',
      conversationId: 'conv-1',
      userId: 'user-1',
      content: 'Hey, happy to help!',
    });

    const wire = mockPublish.mock.calls.map((c) => JSON.stringify(c)).join('\n');
    expect(wire.toLowerCase()).not.toContain('chatforge');
  });
});
