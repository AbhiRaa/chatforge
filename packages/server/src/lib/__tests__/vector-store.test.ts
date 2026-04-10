import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockExecuteRawUnsafe = vi.fn();

vi.mock('../../config/database.js', () => ({
  getDatabase: () => ({
    $executeRawUnsafe: mockExecuteRawUnsafe,
    $queryRawUnsafe: vi.fn().mockResolvedValue([]),
  }),
}));

import { createVectorStore, type VectorStore, type UpsertParams } from '../vector-store.js';

describe('PgVectorStore', () => {
  let store: VectorStore;

  beforeEach(() => {
    vi.clearAllMocks();
    store = createVectorStore();
  });

  describe('batchUpsert', () => {
    it('does nothing for an empty array', async () => {
      await store.batchUpsert([]);
      expect(mockExecuteRawUnsafe).not.toHaveBeenCalled();
    });

    it('inserts a single row in one SQL call', async () => {
      mockExecuteRawUnsafe.mockResolvedValue(1);

      const params: UpsertParams[] = [
        {
          id: 'chunk-1',
          documentId: 'doc-1',
          tenantId: 'tenant-1',
          content: 'Hello world',
          metadata: { title: 'Test' },
          embedding: [0.1, 0.2, 0.3],
        },
      ];

      await store.batchUpsert(params);

      expect(mockExecuteRawUnsafe).toHaveBeenCalledTimes(1);
      const sql = mockExecuteRawUnsafe.mock.calls[0]![0] as string;
      expect(sql).toContain('INSERT INTO knowledge_chunks');
      expect(sql).toContain('ON CONFLICT (id) DO UPDATE SET');
      expect(sql).toContain('$1');
      expect(sql).toContain('$6');
      // Should NOT have $7 (only one row)
      expect(sql).not.toContain('$7');

      // Verify the values passed
      const args = mockExecuteRawUnsafe.mock.calls[0]!;
      expect(args[1]).toBe('chunk-1');
      expect(args[2]).toBe('doc-1');
      expect(args[3]).toBe('tenant-1');
      expect(args[4]).toBe('Hello world');
      expect(args[5]).toBe('{"title":"Test"}');
      expect(args[6]).toBe('[0.1,0.2,0.3]');
    });

    it('inserts multiple rows in a single SQL call', async () => {
      mockExecuteRawUnsafe.mockResolvedValue(3);

      const params: UpsertParams[] = [
        {
          id: 'chunk-1',
          documentId: 'doc-1',
          tenantId: 'tenant-1',
          content: 'Content 1',
          metadata: { chunkIndex: 0 },
          embedding: [0.1, 0.2],
        },
        {
          id: 'chunk-2',
          documentId: 'doc-1',
          tenantId: 'tenant-1',
          content: 'Content 2',
          metadata: { chunkIndex: 1 },
          embedding: [0.3, 0.4],
        },
        {
          id: 'chunk-3',
          documentId: 'doc-1',
          tenantId: 'tenant-1',
          content: 'Content 3',
          metadata: { chunkIndex: 2 },
          embedding: [0.5, 0.6],
        },
      ];

      await store.batchUpsert(params);

      expect(mockExecuteRawUnsafe).toHaveBeenCalledTimes(1);
      const sql = mockExecuteRawUnsafe.mock.calls[0]![0] as string;
      // Should have placeholders for all 3 rows (6 cols each)
      expect(sql).toContain('$1');
      expect(sql).toContain('$6');
      expect(sql).toContain('$7');
      expect(sql).toContain('$12');
      expect(sql).toContain('$13');
      expect(sql).toContain('$18');

      // Verify all 18 values passed (3 rows x 6 cols)
      const args = mockExecuteRawUnsafe.mock.calls[0]!;
      // sql + 18 values = 19 total args
      expect(args).toHaveLength(19);
    });

    it('splits into multiple batches when exceeding batch size of 50', async () => {
      mockExecuteRawUnsafe.mockResolvedValue(50);

      const params: UpsertParams[] = Array.from({ length: 75 }, (_, i) => ({
        id: `chunk-${i}`,
        documentId: 'doc-1',
        tenantId: 'tenant-1',
        content: `Content ${i}`,
        metadata: { chunkIndex: i },
        embedding: [0.1],
      }));

      await store.batchUpsert(params);

      // Should be 2 batches: 50 + 25
      expect(mockExecuteRawUnsafe).toHaveBeenCalledTimes(2);

      // First batch: 50 rows x 6 cols = 300 values + sql = 301
      const firstCallArgs = mockExecuteRawUnsafe.mock.calls[0]!;
      expect(firstCallArgs).toHaveLength(301);

      // Second batch: 25 rows x 6 cols = 150 values + sql = 151
      const secondCallArgs = mockExecuteRawUnsafe.mock.calls[1]!;
      expect(secondCallArgs).toHaveLength(151);
    });

    it('uses jsonb cast for metadata and vector cast for embedding', async () => {
      mockExecuteRawUnsafe.mockResolvedValue(1);

      await store.batchUpsert([
        {
          id: 'c1',
          documentId: 'd1',
          tenantId: 't1',
          content: 'text',
          metadata: { key: 'value' },
          embedding: [1, 2, 3],
        },
      ]);

      const sql = mockExecuteRawUnsafe.mock.calls[0]![0] as string;
      expect(sql).toContain('::jsonb');
      expect(sql).toContain('::vector');
    });
  });

  describe('deleteByDocument', () => {
    it('includes tenant_id in the WHERE clause', async () => {
      mockExecuteRawUnsafe.mockResolvedValue(5);

      await store.deleteByDocument('doc-123', 'tenant-456');

      expect(mockExecuteRawUnsafe).toHaveBeenCalledTimes(1);
      const sql = mockExecuteRawUnsafe.mock.calls[0]![0] as string;
      expect(sql).toContain('WHERE document_id = $1 AND tenant_id = $2');
      expect(mockExecuteRawUnsafe.mock.calls[0]![1]).toBe('doc-123');
      expect(mockExecuteRawUnsafe.mock.calls[0]![2]).toBe('tenant-456');
    });
  });
});
