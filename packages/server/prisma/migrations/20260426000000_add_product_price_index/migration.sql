-- TODO-262 Phase 2: compound index on (tenant_id, price) for fast tenant-scoped
-- price ordering used by the structured product query router.
-- The HNSW index drop that prisma migrate diff suggests is spurious — Prisma
-- does not model custom access methods, so the baseline-managed HNSW index
-- on knowledge_chunks must be left alone.

-- CreateIndex
CREATE INDEX "products_tenant_id_price_idx" ON "products"("tenant_id", "price");
