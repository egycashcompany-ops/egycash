// What a write's answer changes on screen before anything is read again: two rows waiting under one
// client's name are linked one after the other, and the second must carry the version the first left.
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { MarketingUnlinkedRowsDto } from '@ecms/contracts';
import { clientDetail, waitingRow } from '../screen-fixtures';
import { showClient } from './clients-queries';
import { clientKey, unlinkedRowsKey } from './marketing-keys';

const SUGGESTED = {
  id: 'c-1',
  code: 'CL-00001',
  name: { ar: 'بنك النيل التجريبي', en: 'Sample Nile Bank' },
  version: 4,
};
const links = (sourceId: string) => [
  {
    source: 'operationsBank' as const,
    sourceId,
    name: SUGGESTED.name,
    isActive: true,
    state: 'linked' as const,
  },
];

describe('the client a write answered with', () => {
  it('is on its page at once, and gives its new version to the rows that suggest it', () => {
    const qc = new QueryClient();
    const waiting: MarketingUnlinkedRowsDto = {
      rows: [
        waitingRow({ sourceId: 'ob-9', suggestedClient: SUGGESTED }),
        waitingRow({ source: 'atmBank', sourceId: 'ab-9', suggestedClient: SUGGESTED }),
        waitingRow({ sourceId: 'ob-10', suggestedClient: { ...SUGGESTED, id: 'c-2' } }),
      ],
      unavailable: [],
    };
    qc.setQueryData(unlinkedRowsKey(), waiting);
    const answered = clientDetail({ version: 5, links: links('ob-9') });
    showClient(qc, answered);

    expect(qc.getQueryData(clientKey('c-1'))).toEqual(answered);
    const now = qc.getQueryData<MarketingUnlinkedRowsDto>(unlinkedRowsKey());
    expect(now?.rows.map((row) => [row.sourceId, row.suggestedClient?.version])).toEqual([
      ['ab-9', 5],
      ['ob-10', 4],
    ]);
  });

  it('makes no waiting list where none was read', () => {
    const qc = new QueryClient();
    showClient(qc, clientDetail());
    expect(qc.getQueryData(unlinkedRowsKey())).toBeUndefined();
  });
});
