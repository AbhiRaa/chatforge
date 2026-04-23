import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockChatMessageFindUnique = vi.fn();
const mockMessageFeedbackUpsert = vi.fn();

vi.mock('../../../config/database.js', () => ({
  getDatabase: () => ({
    chatMessage: {
      findUnique: mockChatMessageFindUnique,
    },
    messageFeedback: {
      upsert: mockMessageFeedbackUpsert,
    },
  }),
}));

vi.mock('@chatforge/core', () => ({
  generateId: () => 'feedback-id-1',
}));

import { FeedbackService } from '../feedback.service.js';
import { AppError } from '../../../lib/errors.js';

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';

describe('FeedbackService', () => {
  let service: FeedbackService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new FeedbackService();
  });

  it('upserts a positive rating for an assistant message', async () => {
    mockChatMessageFindUnique.mockResolvedValue({
      id: 'msg-1',
      role: 'assistant',
      conversation: { tenantId: TENANT_A },
    });

    await service.upsertFeedback(TENANT_A, 'msg-1', 1);

    expect(mockMessageFeedbackUpsert).toHaveBeenCalledWith({
      where: { messageId: 'msg-1' },
      update: { rating: 1 },
      create: {
        id: 'feedback-id-1',
        tenantId: TENANT_A,
        messageId: 'msg-1',
        rating: 1,
      },
    });
  });

  it('supports rating change via the same upsert path (update branch)', async () => {
    mockChatMessageFindUnique.mockResolvedValue({
      id: 'msg-2',
      role: 'assistant',
      conversation: { tenantId: TENANT_A },
    });

    await service.upsertFeedback(TENANT_A, 'msg-2', -1);

    const call = mockMessageFeedbackUpsert.mock.calls[0]![0];
    expect(call.update).toEqual({ rating: -1 });
    expect(call.create.rating).toBe(-1);
  });

  it('rejects feedback when the message belongs to a different tenant', async () => {
    // Message exists but lives under tenant B.
    mockChatMessageFindUnique.mockResolvedValue({
      id: 'msg-x',
      role: 'assistant',
      conversation: { tenantId: TENANT_B },
    });

    await expect(
      service.upsertFeedback(TENANT_A, 'msg-x', 1),
    ).rejects.toBeInstanceOf(AppError);

    expect(mockMessageFeedbackUpsert).not.toHaveBeenCalled();
  });

  it('rejects feedback when the message does not exist', async () => {
    mockChatMessageFindUnique.mockResolvedValue(null);

    await expect(
      service.upsertFeedback(TENANT_A, 'missing', 1),
    ).rejects.toThrow(/Message not found/);

    expect(mockMessageFeedbackUpsert).not.toHaveBeenCalled();
  });

  it('rejects feedback on non-assistant (user) messages', async () => {
    mockChatMessageFindUnique.mockResolvedValue({
      id: 'msg-3',
      role: 'user',
      conversation: { tenantId: TENANT_A },
    });

    await expect(
      service.upsertFeedback(TENANT_A, 'msg-3', 1),
    ).rejects.toThrow(/Only assistant messages/);

    expect(mockMessageFeedbackUpsert).not.toHaveBeenCalled();
  });

  it('includes conversation.tenantId in the lookup projection so ownership can be verified', async () => {
    mockChatMessageFindUnique.mockResolvedValue({
      id: 'msg-4',
      role: 'assistant',
      conversation: { tenantId: TENANT_A },
    });

    await service.upsertFeedback(TENANT_A, 'msg-4', 1);

    const call = mockChatMessageFindUnique.mock.calls[0]![0];
    expect(call.select.conversation.select.tenantId).toBe(true);
  });
});
