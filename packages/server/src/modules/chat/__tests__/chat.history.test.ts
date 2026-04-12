import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockGetHistory = vi.fn();
const mockSendMessageStream = vi.fn();
const mockGetConversation = vi.fn();
const mockListConversations = vi.fn();
const mockSearchProducts = vi.fn();
const mockLeadCapture = vi.fn();

vi.mock('../chat.service.js', () => ({
  ChatService: vi.fn().mockImplementation(() => ({
    sendMessageStream: mockSendMessageStream,
    getConversation: mockGetConversation,
    listConversations: mockListConversations,
    getHistory: mockGetHistory,
  })),
}));

vi.mock('../productSearch.service.js', () => ({
  ProductSearchService: vi.fn().mockImplementation(() => ({
    searchProducts: mockSearchProducts,
  })),
}));

vi.mock('../../lead/lead.service.js', () => ({
  LeadService: vi.fn().mockImplementation(() => ({
    capture: mockLeadCapture,
  })),
}));

import { ChatController } from '../chat.controller.js';
import { ChatService } from '../chat.service.js';
import { ProductSearchService } from '../productSearch.service.js';

function createMockReq(
  overrides: { body?: Record<string, unknown>; params?: Record<string, string>; query?: Record<string, string> } = {},
): Partial<Request> {
  return {
    body: overrides.body ?? {},
    params: overrides.params ?? {},
    query: overrides.query ?? {},
    on: vi.fn(),
  } as Partial<Request>;
}

function createMockRes(tenantId = 'tenant-1'): Partial<Response> {
  return {
    locals: {
      tenantId,
      tenant: {
        id: tenantId,
        name: 'Test Store',
        platform: 'CUSTOM',
        siteUrl: null,
        config: {},
      },
    },
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Partial<Response>;
}

describe('ChatController.getHistory', () => {
  let controller: ChatController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new ChatController(
      new (ChatService as unknown as new () => InstanceType<typeof ChatService>)(),
      new (ProductSearchService as unknown as new () => InstanceType<typeof ProductSearchService>)(),
    );
  });

  it('should return 200 with messages when conversation exists', async () => {
    const messages = [
      { id: 'msg-1', role: 'user', content: 'Hello', createdAt: new Date('2025-01-01') },
      { id: 'msg-2', role: 'assistant', content: 'Hi there!', createdAt: new Date('2025-01-01') },
    ];
    mockGetHistory.mockResolvedValue({
      messages,
      conversationId: 'conv-1',
    });

    const req = createMockReq({
      query: { visitorId: 'visitor-123' },
    });
    const res = createMockRes();

    await controller.getHistory(req as Request, res as unknown as Response);

    expect(mockGetHistory).toHaveBeenCalledWith('tenant-1', 'visitor-123', undefined);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      messages,
      conversationId: 'conv-1',
    });
  });

  it('should pass sessionId when provided', async () => {
    mockGetHistory.mockResolvedValue({
      messages: [],
      conversationId: null,
    });

    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const req = createMockReq({
      query: { visitorId: 'visitor-123', sessionId },
    });
    const res = createMockRes();

    await controller.getHistory(req as Request, res as unknown as Response);

    expect(mockGetHistory).toHaveBeenCalledWith('tenant-1', 'visitor-123', sessionId);
  });

  it('should return empty messages when no conversation found', async () => {
    mockGetHistory.mockResolvedValue({
      messages: [],
      conversationId: null,
    });

    const req = createMockReq({
      query: { visitorId: 'unknown-visitor' },
    });
    const res = createMockRes();

    await controller.getHistory(req as Request, res as unknown as Response);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      messages: [],
      conversationId: null,
    });
  });

  it('should throw ZodError when visitorId is missing', async () => {
    const req = createMockReq({
      query: {},
    });
    const res = createMockRes();

    await expect(
      controller.getHistory(req as Request, res as unknown as Response),
    ).rejects.toThrow();
  });

  it('should throw ZodError when visitorId is empty', async () => {
    const req = createMockReq({
      query: { visitorId: '' },
    });
    const res = createMockRes();

    await expect(
      controller.getHistory(req as Request, res as unknown as Response),
    ).rejects.toThrow();
  });

  it('should throw ZodError when sessionId is not a valid UUID', async () => {
    const req = createMockReq({
      query: { visitorId: 'visitor-123', sessionId: 'not-a-uuid' },
    });
    const res = createMockRes();

    await expect(
      controller.getHistory(req as Request, res as unknown as Response),
    ).rejects.toThrow();
  });
});
