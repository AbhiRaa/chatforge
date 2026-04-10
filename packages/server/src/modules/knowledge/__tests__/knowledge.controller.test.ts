import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response } from 'express';

const mockIngest = vi.fn();
const mockSearch = vi.fn();
const mockDeleteDocument = vi.fn();
const mockListDocuments = vi.fn();

vi.mock('../knowledge.service.js', () => ({
  KnowledgeService: vi.fn().mockImplementation(() => ({
    ingest: mockIngest,
    search: mockSearch,
    deleteDocument: mockDeleteDocument,
    listDocuments: mockListDocuments,
  })),
}));

import { KnowledgeController } from '../knowledge.controller.js';
import { KnowledgeService } from '../knowledge.service.js';

function createMockReq(
  overrides: { body?: Record<string, unknown>; params?: Record<string, string>; query?: Record<string, string> } = {},
): Partial<Request> {
  return {
    body: overrides.body ?? {},
    params: overrides.params ?? {},
    query: overrides.query ?? {},
  } as Partial<Request>;
}

function createMockRes(tenantId = 'tenant-1'): Partial<Response> {
  const res: Partial<Response> = {
    locals: { tenantId } as Record<string, unknown>,
    status: vi.fn().mockReturnThis() as unknown as Response['status'],
    json: vi.fn().mockReturnThis() as unknown as Response['json'],
    send: vi.fn().mockReturnThis() as unknown as Response['send'],
  };
  return res;
}

describe('KnowledgeController', () => {
  let controller: KnowledgeController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new KnowledgeController(new KnowledgeService() as unknown as InstanceType<typeof KnowledgeService>);
  });

  describe('ingest', () => {
    it('should return 202 with ingested document', async () => {
      const document = { id: 'doc-1', title: 'FAQ', type: 'FAQ' };
      mockIngest.mockResolvedValue(document);

      const req = createMockReq({
        body: { title: 'FAQ', content: 'Some FAQ content', type: 'FAQ' },
      });
      const res = createMockRes();

      await controller.ingest(req as Request, res as Response);

      expect(mockIngest).toHaveBeenCalledWith('tenant-1', {
        title: 'FAQ',
        content: 'Some FAQ content',
        type: 'FAQ',
        metadata: {},
      });
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({ data: document });
    });

    it('should throw ZodError when title is missing', async () => {
      const req = createMockReq({
        body: { content: 'Some content' },
      });
      const res = createMockRes();

      await expect(controller.ingest(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when content is empty', async () => {
      const req = createMockReq({
        body: { title: 'FAQ', content: '' },
      });
      const res = createMockRes();

      await expect(controller.ingest(req as Request, res as Response)).rejects.toThrow();
    });

    it('should throw ZodError when type is invalid', async () => {
      const req = createMockReq({
        body: { title: 'FAQ', content: 'Content', type: 'INVALID_TYPE' },
      });
      const res = createMockRes();

      await expect(controller.ingest(req as Request, res as Response)).rejects.toThrow();
    });
  });

  describe('search', () => {
    it('should return 200 with search results', async () => {
      const results = [{ id: 'doc-1', title: 'FAQ', score: 0.95 }];
      mockSearch.mockResolvedValue(results);

      const req = createMockReq({
        query: { query: 'shipping policy', topK: '5' },
      });
      const res = createMockRes();

      await controller.search(req as Request, res as Response);

      expect(mockSearch).toHaveBeenCalledWith('tenant-1', { query: 'shipping policy', topK: 5 });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ data: results });
    });

    it('should throw ZodError when query is missing', async () => {
      const req = createMockReq({
        query: {},
      });
      const res = createMockRes();

      await expect(controller.search(req as Request, res as Response)).rejects.toThrow();
    });

    it('should use default topK when not provided', async () => {
      mockSearch.mockResolvedValue([]);

      const req = createMockReq({
        query: { query: 'return policy' },
      });
      const res = createMockRes();

      await controller.search(req as Request, res as Response);

      expect(mockSearch).toHaveBeenCalledWith('tenant-1', { query: 'return policy', topK: 5 });
    });
  });

  describe('deleteDocument', () => {
    it('should return 204 on successful delete', async () => {
      mockDeleteDocument.mockResolvedValue(undefined);

      const req = createMockReq({
        params: { documentId: 'doc-1' },
      });
      const res = createMockRes();

      await controller.deleteDocument(req as Request, res as Response);

      expect(mockDeleteDocument).toHaveBeenCalledWith('tenant-1', 'doc-1');
      expect(res.status).toHaveBeenCalledWith(204);
      expect(res.send).toHaveBeenCalled();
    });
  });

  describe('listDocuments', () => {
    it('should return 200 with documents array', async () => {
      const documents = [{ id: 'doc-1', title: 'FAQ' }, { id: 'doc-2', title: 'Policy' }];
      mockListDocuments.mockResolvedValue(documents);

      const req = createMockReq();
      const res = createMockRes();

      await controller.listDocuments(req as Request, res as Response);

      expect(mockListDocuments).toHaveBeenCalledWith('tenant-1');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ data: documents });
    });
  });
});
