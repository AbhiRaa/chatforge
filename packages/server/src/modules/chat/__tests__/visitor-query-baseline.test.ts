/**
 * TODO-262-REGRESSION-FIX commit 8/9 — baseline-replay regression
 * guard. Each entry in the fixture declares an expected route and
 * rationale. Any future change that flips a query's route fails
 * here and forces the PR author to update the fixture with explicit
 * reasoning before the change can land.
 *
 * Routes mirror the dispatch order in chat.service.ts:sendMessageStream:
 *   1. order-tracking intercept (when tenantConfig.orderTracking set)
 *   2. structured product-query router (TODO-262 Phase 2)
 *   3. embed-sort RAG fallback
 *
 * Handoff and bot-schedule lanes are state-dependent (rely on
 * conversation metadata or per-tenant schedules); deliberately not
 * gated by this fixture — they have their own dedicated tests.
 */

import { describe, it, expect } from 'vitest';
import baseline from './fixtures/visitor-query-baseline.json' with { type: 'json' };
import { classifyProductQuery, type ProductQueryPlan } from '../productQuery.classifier.js';
import { OrderTrackingService } from '../../integration/order-tracking.service.js';

interface BaselineEntry {
  query: string;
  expectedRoute: 'router' | 'embed_sort' | 'order_tracking';
  expectedPlan: Partial<ProductQueryPlan> | null;
  rationale: string;
}

const orderTracking = new OrderTrackingService();

function classifyRoute(query: string): {
  route: 'router' | 'embed_sort' | 'order_tracking';
  plan: ProductQueryPlan | null;
} {
  // 1. Order-tracking detection — pure detector, no tenant gate
  //    (the chat-service gate is `hasConfig && intent`; for the
  //    baseline we test the detector contract alone).
  const orderIntent = orderTracking.detectOrderIntent(query);
  if (orderIntent) {
    return { route: 'order_tracking', plan: null };
  }

  // 2. Structured product-query router.
  const plan = classifyProductQuery(query);
  if (plan) {
    return { route: 'router', plan };
  }

  // 3. Default: embed-sort fallback.
  return { route: 'embed_sort', plan: null };
}

describe('visitor-query-baseline (regression guard)', () => {
  it('fixture is non-empty', () => {
    expect((baseline as BaselineEntry[]).length).toBeGreaterThan(20);
  });

  for (const entry of baseline as BaselineEntry[]) {
    const label = entry.query.length > 60 ? `${entry.query.slice(0, 60)}…` : entry.query;
    it(`routes "${label}" → ${entry.expectedRoute}`, () => {
      const { route, plan } = classifyRoute(entry.query);

      expect(route).toBe(entry.expectedRoute);

      if (entry.expectedPlan) {
        expect(plan).toMatchObject(entry.expectedPlan);
      } else {
        // Either null (embed_sort/order_tracking) or any plan shape
        // is acceptable when expectedPlan is null — but for the
        // regression-guard contract we want the exact null in
        // non-router routes.
        if (entry.expectedRoute !== 'router') {
          expect(plan).toBeNull();
        }
      }
    });
  }
});
