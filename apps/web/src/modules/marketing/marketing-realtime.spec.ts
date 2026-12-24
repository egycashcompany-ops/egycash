// The module's realtime rows, proven against its query keys (ADR-029, design §12.1): a signal must
// reach exactly what the module's own writes re-read, and every key a screen reads must sit under a
// prefix a signal names.
import { describe, expect, it } from 'vitest';
import { keysForTopic } from '../../platform/realtime/invalidation-registry';
import { LIST_SUBTREES } from './api/lists-queries';
import {
  branchAreaBanksKey,
  branchAreaListKey,
  clientKey,
  clientListKey,
  marketingKeys,
  rowListKey,
  unlinkedRowsKey,
  wholeListKey,
} from './api/marketing-keys';

const sorted = (keys: readonly (readonly unknown[])[]): string[] =>
  keys.map((key) => key.join('/')).sort();

describe('the marketing screens’ realtime rows', () => {
  it('re-read for everyone else what a list’s own write re-reads here', () => {
    const topics = { services: 'service', areas: 'area', paperKinds: 'paperKind' } as const;
    for (const [list, subtrees] of Object.entries(LIST_SUBTREES)) {
      const topic = `marketing.${topics[list as keyof typeof topics]}`;
      expect(sorted(keysForTopic(topic)), topic).toEqual(sorted(subtrees));
    }
    expect(keysForTopic('marketing.client')).toEqual([[...marketingKeys.clients]]);
    expect(keysForTopic('marketing.branchAreas')).toEqual([[...marketingKeys.branchAreas]]);
  });

  it('reach every read the screens make', () => {
    for (const key of [clientListKey({ page: 1 }), clientKey('c-1'), unlinkedRowsKey()]) {
      expect(key.slice(0, 2)).toEqual([...marketingKeys.clients]);
    }
    for (const key of [rowListKey('areas', { page: 1 }), wholeListKey('areas')]) {
      expect(key.slice(0, 2)).toEqual([...marketingKeys.lists]);
    }
    for (const key of [branchAreaBanksKey(), branchAreaListKey('b-1', { page: 1 })]) {
      expect(key.slice(0, 2)).toEqual([...marketingKeys.branchAreas]);
    }
  });
});
