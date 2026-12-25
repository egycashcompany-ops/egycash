// What a posting tells whoever watches the stock (P5 plan §10.1): one topic, for the branch whose stock
// moved, so its keeper's room hears it and no other branch's does.
import { beforeEach, expect, it, vi } from 'vitest';

const publish = vi.hoisted(() => vi.fn());
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: publish }));

const { signalStock } = await import('./stock-signals');

const BRANCH = '64a0000000000000000000a1';

beforeEach(() => {
  publish.mockReset();
});

it('the stock’s signal is an update of the branch whose stock moved, sent to that branch', () => {
  signalStock(BRANCH);
  expect(publish.mock.calls).toEqual([
    [
      {
        entityRef: { moduleId: 'administration', entityType: 'stock', entityId: BRANCH },
        action: 'update',
        at: expect.any(String) as string,
        branchId: BRANCH,
      },
    ],
  ]);
});
