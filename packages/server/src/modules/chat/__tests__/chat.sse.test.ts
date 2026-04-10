import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockSendMessageStream = vi.fn();
const mockGetConversation = vi.fn();
const mockListConversations = vi.fn();
const mockLeadCapture = vi.fn();

vi.mock('../chat.service.js', () => ({
  ChatService: vi.fn().mockImplementation(() => ({
    sendMessageStream: mockSendMessageStream,
    getConversation: mockGetConversation,
    listConversations: mockListConversations,
  })),
}));

vi.mock('../productSearch.service.js', () => ({
  ProductSearchService: vi.fn().mockImplementation(() => ({
    searchProducts: vi.fn(),
  })),
}));

vi.mock('../../lead/lead.service.js', () => ({
  LeadService: vi.fn().mockImplementation(() => ({
    capture: mockLeadCapture,
  })),
}));

import { ChatController } from '../chat.controller.js';
import { ChatService } from '../chat.service.js';

function createMockReq(body: Record<string, unknown> = {}): Partial<Request> {
  return { body, params: {}, query: {}, on: vi.fn() } as Partial<Request>;
}

interface MockSSERes {
  locals: Record<string, unknown>;
  status: ReturnType<typeof vi.fn>;
  json: ReturnType<typeof vi.fn>;
  setHeader: ReturnType<typeof vi.fn>;
  flushHeaders: ReturnType<typeof vi.fn>;
  write: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
  writtenData: string[];
}

function createMockSSERes(tenantId = 'tenant-1'): MockSSERes {
  const writtenData: string[] = [];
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
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn((data: string) => { writtenData.push(data); return true; }),
    end: vi.fn(),
    writtenData,
  };
}

describe('Chat SSE streaming integration', () => {
  let controller: ChatController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new ChatController(
      new ChatService() as unknown as InstanceType<typeof ChatService>,
    );
  });

  it('should stream multiple tokens as SSE events and end with done', async () => {
    async function* tokenStream() {
      yield 'Hello';
      yield ', ';
      yield 'how';
      yield ' can';
      yield ' I';
      yield ' help?';
    }

    mockSendMessageStream.mockResolvedValue({
      conversationId: 'conv-sse-1',
      stream: tokenStream(),
      products: [],
      needsHandoff: false,
    });

    const req = createMockReq({ message: 'Hi there', visitorId: 'visitor-sse-1' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    // Verify SSE headers
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache');
    expect(res.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive');

    // Each token should be a separate SSE data event
    const tokenEvents = res.writtenData.filter((d) => d.includes('"token"'));
    expect(tokenEvents).toHaveLength(6);

    // Verify individual tokens
    expect(tokenEvents[0]).toContain('"token":"Hello"');
    expect(tokenEvents[1]).toContain('"token":", "');
    expect(tokenEvents[5]).toContain('"token":" help?"');

    // Each event should follow SSE format: data: {...}\n\n
    for (const event of tokenEvents) {
      expect(event).toMatch(/^data: \{.*\}\n\n$/);
    }

    // Last event should be done with conversationId
    const lastEvent = res.writtenData[res.writtenData.length - 1];
    expect(lastEvent).toContain('"done":true');
    expect(lastEvent).toContain('"conversationId":"conv-sse-1"');

    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('should send product cards before token stream', async () => {
    async function* tokenStream() {
      yield 'Here are some products';
    }

    const products = [
      {
        id: 'p1',
        name: 'Stethoscope',
        price: 1500,
        description: 'Medical stethoscope',
        images: ['https://example.com/steth.jpg'],
        sourceUrl: 'https://example.com/p1',
        stockStatus: 'instock',
      },
      {
        id: 'p2',
        name: 'BP Monitor',
        price: 2500,
        description: 'Digital BP monitor',
        images: ['https://example.com/bp.jpg'],
        sourceUrl: 'https://example.com/p2',
        stockStatus: 'instock',
      },
    ];

    mockSendMessageStream.mockResolvedValue({
      conversationId: 'conv-products',
      stream: tokenStream(),
      products,
      needsHandoff: false,
    });

    const req = createMockReq({ message: 'Show me stethoscopes', visitorId: 'v-1' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    // First event should be the product cards
    const productEvent = res.writtenData[0];
    expect(productEvent).toContain('"products"');
    expect(productEvent).toContain('"name":"Stethoscope"');
    expect(productEvent).toContain('"name":"BP Monitor"');

    // Parse the product event to verify structure
    const jsonStr = productEvent!.replace('data: ', '').replace('\n\n', '');
    const parsed = JSON.parse(jsonStr);
    expect(parsed.products).toHaveLength(2);
    expect(parsed.products[0]).toEqual({
      id: 'p1',
      name: 'Stethoscope',
      price: '1500',
      description: 'Medical stethoscope',
      image: 'https://example.com/steth.jpg',
      url: 'https://example.com/p1',
      sourceUrl: 'https://example.com/p1',
      stockStatus: 'instock',
    });

    // Token stream follows after products
    const tokenEvents = res.writtenData.filter((d) => d.includes('"token"'));
    expect(tokenEvents).toHaveLength(1);
    expect(tokenEvents[0]).toContain('"token":"Here are some products"');
  });

  it('should handle empty product array without sending product event', async () => {
    async function* tokenStream() {
      yield 'No products found';
    }

    mockSendMessageStream.mockResolvedValue({
      conversationId: 'conv-no-products',
      stream: tokenStream(),
      products: [],
      needsHandoff: false,
    });

    const req = createMockReq({ message: 'Search something', visitorId: 'v-2' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    const productEvents = res.writtenData.filter((d) => d.includes('"products"'));
    expect(productEvents).toHaveLength(0);

    const tokenEvents = res.writtenData.filter((d) => d.includes('"token"'));
    expect(tokenEvents).toHaveLength(1);
  });

  it('should include needsHandoff flag in done event when handoff is needed', async () => {
    async function* tokenStream() {
      yield 'Let me connect you with our team';
    }

    mockSendMessageStream.mockResolvedValue({
      conversationId: 'conv-handoff',
      stream: tokenStream(),
      products: [],
      needsHandoff: true,
    });

    const req = createMockReq({ message: 'Talk to a human', visitorId: 'v-3' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    const doneEvent = res.writtenData.find((d) => d.includes('"done":true'));
    expect(doneEvent).toBeDefined();

    const jsonStr = doneEvent!.replace('data: ', '').replace('\n\n', '');
    const parsed = JSON.parse(jsonStr);
    expect(parsed.needsHandoff).toBe(true);
    expect(parsed.conversationId).toBe('conv-handoff');
  });

  it('should not include needsHandoff in done event when false', async () => {
    async function* tokenStream() {
      yield 'Just a normal response';
    }

    mockSendMessageStream.mockResolvedValue({
      conversationId: 'conv-normal',
      stream: tokenStream(),
      products: [],
      needsHandoff: false,
    });

    const req = createMockReq({ message: 'Hello', visitorId: 'v-4' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    const doneEvent = res.writtenData.find((d) => d.includes('"done":true'));
    const jsonStr = doneEvent!.replace('data: ', '').replace('\n\n', '');
    const parsed = JSON.parse(jsonStr);
    expect(parsed.needsHandoff).toBeUndefined();
  });

  it('should send error event when stream throws mid-iteration', async () => {
    async function* failingStream() {
      yield 'Partial response';
      throw new Error('LLM connection lost');
    }

    mockSendMessageStream.mockResolvedValue({
      conversationId: 'conv-error',
      stream: failingStream(),
      products: [],
      needsHandoff: false,
    });

    const req = createMockReq({ message: 'Hello', visitorId: 'v-5' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    // Should have written the partial token first
    const tokenEvents = res.writtenData.filter((d) => d.includes('"token"'));
    expect(tokenEvents).toHaveLength(1);
    expect(tokenEvents[0]).toContain('Partial response');

    // Should have written an error event
    const errorEvent = res.writtenData.find((d) => d.includes('"error"'));
    expect(errorEvent).toBeDefined();
    expect(errorEvent).toContain('LLM connection lost');

    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('should send error event when sendMessageStream rejects entirely', async () => {
    mockSendMessageStream.mockRejectedValue(new Error('Service unavailable'));

    const req = createMockReq({ message: 'Hello', visitorId: 'v-6' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    // Should only have an error event + no token events
    const tokenEvents = res.writtenData.filter((d) => d.includes('"token"'));
    expect(tokenEvents).toHaveLength(0);

    const errorEvent = res.writtenData.find((d) => d.includes('"error"'));
    expect(errorEvent).toBeDefined();
    expect(errorEvent).toContain('Service unavailable');
    expect(res.end).toHaveBeenCalledTimes(1);
  });

  it('should handle products with missing optional fields', async () => {
    async function* tokenStream() {
      yield 'Product info';
    }

    mockSendMessageStream.mockResolvedValue({
      conversationId: 'conv-partial-products',
      stream: tokenStream(),
      products: [
        {
          id: 'p1',
          name: 'Simple Product',
          price: null,
          description: 'No price product',
          images: [],
          sourceUrl: null,
          stockStatus: 'instock',
        },
      ],
      needsHandoff: false,
    });

    const req = createMockReq({ message: 'Show products', visitorId: 'v-7' });
    const res = createMockSSERes();

    await controller.sendMessage(req as Request, res as unknown as Response);

    const productEvent = res.writtenData[0];
    const jsonStr = productEvent!.replace('data: ', '').replace('\n\n', '');
    const parsed = JSON.parse(jsonStr);

    expect(parsed.products[0].price).toBeNull();
    expect(parsed.products[0].image).toBeNull();
    expect(parsed.products[0].url).toBe('');
    expect(parsed.products[0].sourceUrl).toBe('');
  });
});
