import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockSendMessageStream = vi.fn();
const mockGetConversation = vi.fn();
const mockListConversations = vi.fn();
const mockSearchProducts = vi.fn();
const mockLeadCapture = vi.fn();
const mockAnalyticsTrack = vi.fn();

vi.mock('../chat.service.js', () => ({
  ChatService: vi.fn().mockImplementation(() => ({
    sendMessageStream: mockSendMessageStream,
    getConversation: mockGetConversation,
    listConversations: mockListConversations,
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

vi.mock('../../analytics/analytics.service.js', () => ({
  AnalyticsService: vi.fn().mockImplementation(() => ({
    track: mockAnalyticsTrack,
  })),
}));

import { ChatController } from '../chat.controller.js';
import { ChatService } from '../chat.service.js';
import { ProductSearchService } from '../productSearch.service.js';

function createMockReq(
  overrides: {
    body?: Record<string, unknown>;
    params?: Record<string, string>;
    query?: Record<string, string>;
    headers?: Record<string, string>;
  } = {},
): Partial<Request> {
  const headers = overrides.headers ?? {};
  return {
    body: overrides.body ?? {},
    params: overrides.params ?? {},
    query: overrides.query ?? {},
    on: vi.fn(),
    get: vi.fn((name: string) => headers[name.toLowerCase()]),
  } as unknown as Partial<Request>;
}

function createMockRes(tenantId = 'tenant-1'): Partial<Response> & { writtenData: string[] } {
  const writtenData: string[] = [];
  const res = {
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
  } as unknown as Partial<Response> & { writtenData: string[] };
  return res;
}

describe('ChatController', () => {
  let controller: ChatController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new ChatController(
      new (ChatService as unknown as new () => InstanceType<typeof ChatService>)(),
      new (ProductSearchService as unknown as new () => InstanceType<typeof ProductSearchService>)(),
    );
  });

  describe('sendMessage', () => {
    it('should set SSE headers and stream tokens', async () => {
      async function* tokenGenerator() {
        yield 'Hello';
        yield ' world';
      }

      mockSendMessageStream.mockResolvedValue({
        conversationId: 'conv-1',
        stream: tokenGenerator(),
        products: [],
        needsHandoff: false,
      });

      const req = createMockReq({
        body: { message: 'Hi', visitorId: 'visitor-1' },
      });
      const res = createMockRes();

      await controller.sendMessage(req as Request, res as unknown as Response);

      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
      expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache');
      expect(res.setHeader).toHaveBeenCalledWith('Connection', 'keep-alive');
      expect(res.flushHeaders).toHaveBeenCalled();

      // Verify tokens were written
      const tokenWrites = res.writtenData.filter((d: string) => d.includes('"token"'));
      expect(tokenWrites).toHaveLength(2);

      // Verify done event
      const doneWrite = res.writtenData.find((d: string) => d.includes('"done":true'));
      expect(doneWrite).toBeDefined();
      expect(doneWrite).toContain('"conversationId":"conv-1"');

      expect(res.end).toHaveBeenCalled();
    });

    it('should include product cards before text stream', async () => {
      async function* tokenGenerator() {
        yield 'Check these out';
      }

      mockSendMessageStream.mockResolvedValue({
        conversationId: 'conv-1',
        stream: tokenGenerator(),
        products: [
          {
            id: 'p1',
            name: 'Product 1',
            price: 99.99,
            description: 'A test product',
            images: ['https://example.com/img.jpg'],
            sourceUrl: 'https://example.com/p1',
            stockStatus: 'instock',
          },
        ],
        needsHandoff: false,
      });

      const req = createMockReq({
        body: { message: 'Show products', visitorId: 'visitor-1' },
      });
      const res = createMockRes();

      await controller.sendMessage(req as Request, res as unknown as Response);

      const productWrite = res.writtenData.find((d: string) => d.includes('"products"'));
      expect(productWrite).toBeDefined();
      expect(productWrite).toContain('"name":"Product 1"');
    });

    it('should include needsHandoff in done event when true', async () => {
      async function* tokenGenerator() {
        yield 'Let me transfer you';
      }

      mockSendMessageStream.mockResolvedValue({
        conversationId: 'conv-1',
        stream: tokenGenerator(),
        products: [],
        needsHandoff: true,
      });

      const req = createMockReq({
        body: { message: 'Talk to human', visitorId: 'visitor-1' },
      });
      const res = createMockRes();

      await controller.sendMessage(req as Request, res as unknown as Response);

      const doneWrite = res.writtenData.find((d: string) => d.includes('"done":true'));
      expect(doneWrite).toContain('"needsHandoff":true');
    });

    it('should write error event on stream failure', async () => {
      mockSendMessageStream.mockRejectedValue(new Error('LLM provider failed'));

      const req = createMockReq({
        body: { message: 'Hello', visitorId: 'visitor-1' },
      });
      const res = createMockRes();

      await controller.sendMessage(req as Request, res as unknown as Response);

      const errorWrite = res.writtenData.find((d: string) => d.includes('"error"'));
      expect(errorWrite).toBeDefined();
      expect(errorWrite).toContain('LLM provider failed');
      expect(res.end).toHaveBeenCalled();
    });

    it('should throw ZodError on invalid input (missing visitorId)', async () => {
      const req = createMockReq({
        body: { message: 'Hi' },
      });
      const res = createMockRes();

      await expect(controller.sendMessage(req as Request, res as unknown as Response)).rejects.toThrow();
    });
  });

  describe('captureLead', () => {
    it('should return 201 with captured lead', async () => {
      const lead = { id: 'lead-1', email: 'user@test.com' };
      mockLeadCapture.mockResolvedValue(lead);

      const req = createMockReq({
        body: { email: 'user@test.com', name: 'User' },
      });
      const res = createMockRes();

      await controller.captureLead(req as Request, res as unknown as Response);

      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(lead);
    });

    it('should throw ZodError on invalid email', async () => {
      const req = createMockReq({
        body: { email: 'not-an-email' },
      });
      const res = createMockRes();

      await expect(controller.captureLead(req as Request, res as unknown as Response)).rejects.toThrow();
    });
  });

  describe('getConversation', () => {
    it('should return 200 with conversation', async () => {
      const conversation = { id: 'conv-1', messages: [] };
      mockGetConversation.mockResolvedValue(conversation);

      const req = createMockReq({
        params: { conversationId: '550e8400-e29b-41d4-a716-446655440000' },
      });
      const res = createMockRes();

      await controller.getConversation(req as Request, res as unknown as Response);

      expect(mockGetConversation).toHaveBeenCalledWith('tenant-1', '550e8400-e29b-41d4-a716-446655440000');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(conversation);
    });

    it('should throw ZodError on invalid UUID', async () => {
      const req = createMockReq({
        params: { conversationId: 'not-a-uuid' },
      });
      const res = createMockRes();

      await expect(controller.getConversation(req as Request, res as unknown as Response)).rejects.toThrow();
    });
  });

  describe('listConversations', () => {
    it('should return 200 with conversations array', async () => {
      const conversations = [{ id: 'conv-1' }, { id: 'conv-2' }];
      mockListConversations.mockResolvedValue(conversations);

      const req = createMockReq();
      const res = createMockRes();

      await controller.listConversations(req as Request, res as unknown as Response);

      expect(mockListConversations).toHaveBeenCalledWith('tenant-1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(conversations);
    });
  });

  describe('searchProducts', () => {
    it('should return 200 with search results', async () => {
      const results = [{ id: 'p1', name: 'Product 1' }];
      mockSearchProducts.mockResolvedValue(results);

      const req = createMockReq({
        body: { query: 'stethoscope', limit: 5 },
      });
      const res = createMockRes();

      await controller.searchProducts(req as Request, res as unknown as Response);

      expect(mockSearchProducts).toHaveBeenCalledWith('tenant-1', 'stethoscope', 5);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ results });
    });

    it('should return 500 when productSearchService is not configured', async () => {
      const controllerWithoutSearch = new ChatController(
        new ChatService() as unknown as InstanceType<typeof ChatService>,
      );

      const req = createMockReq({
        body: { query: 'test' },
      });
      const res = createMockRes();

      await controllerWithoutSearch.searchProducts(req as Request, res as unknown as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ error: 'Product search not configured' });
    });
  });

  describe('recordVisit', () => {
    const CHROME_UA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

    it('creates widget-visit AnalyticsEvent for a legitimate browser UA', async () => {
      const req = createMockReq({
        body: { sessionId: 'session-abc' },
        headers: { 'user-agent': CHROME_UA },
      });
      const res = createMockRes();

      await controller.recordVisit(req as Request, res as unknown as Response);

      expect(mockAnalyticsTrack).toHaveBeenCalledTimes(1);
      expect(mockAnalyticsTrack).toHaveBeenCalledWith('tenant-1', {
        eventType: 'widget-visit',
        payload: { userAgent: CHROME_UA, sessionId: 'session-abc' },
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ ok: true });
    });

    it('responds 200 but creates NO row when UA matches a bot pattern', async () => {
      const req = createMockReq({
        body: { sessionId: 'session-abc' },
        headers: { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' },
      });
      const res = createMockRes();

      await controller.recordVisit(req as Request, res as unknown as Response);

      expect(mockAnalyticsTrack).not.toHaveBeenCalled();
      // Silent filtering: bots can't distinguish a filtered response from a
      // recorded one by status code.
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ ok: true });
    });

    it('treats a missing User-Agent as a bot (no row)', async () => {
      const req = createMockReq({
        body: { sessionId: 'session-abc' },
        headers: {}, // no user-agent header
      });
      const res = createMockRes();

      await controller.recordVisit(req as Request, res as unknown as Response);

      expect(mockAnalyticsTrack).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('tolerates an empty body (sessionId is optional)', async () => {
      const req = createMockReq({
        body: {},
        headers: { 'user-agent': CHROME_UA },
      });
      const res = createMockRes();

      await controller.recordVisit(req as Request, res as unknown as Response);

      expect(mockAnalyticsTrack).toHaveBeenCalledWith('tenant-1', {
        eventType: 'widget-visit',
        payload: { userAgent: CHROME_UA },
      });
    });

    it('attributes the event to the resolved tenant (isolation)', async () => {
      const req = createMockReq({
        body: { sessionId: 'session-abc' },
        headers: { 'user-agent': CHROME_UA },
      });
      const res = createMockRes('tenant-ACME');

      await controller.recordVisit(req as Request, res as unknown as Response);

      expect(mockAnalyticsTrack).toHaveBeenCalledWith(
        'tenant-ACME',
        expect.objectContaining({ eventType: 'widget-visit' }),
      );
    });
  });
});
