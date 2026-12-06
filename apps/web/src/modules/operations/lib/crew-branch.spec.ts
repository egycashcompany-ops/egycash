// «الفرع» — which branch a one-branch crew page shows (docs/12-planning/atm-crew-board.md §10.1, §12.5).
// The server decides what may be read (the context); the address only picks inside it.
import { describe, expect, it } from 'vitest';
import { pickBoardBranch } from './crew-branch';

const CONTEXT = {
  branches: [
    { id: 'b-giza', canPlan: true },
    { id: 'b-tanta', canPlan: false },
  ],
  defaultBranchId: 'b-giza',
};

describe('pickBoardBranch — the address’s branch when offered, else the context’s default, else none', () => {
  it('keeps a branch the context offers, whether or not the caller plans it', () => {
    expect(pickBoardBranch('b-tanta', CONTEXT)).toBe('b-tanta');
    expect(pickBoardBranch('b-giza', CONTEXT)).toBe('b-giza');
  });

  it('a stale or foreign branch in the address gives way to the default — never sent to the server', () => {
    expect(pickBoardBranch('b-aswan', CONTEXT)).toBe('b-giza');
    expect(pickBoardBranch('', CONTEXT)).toBe('b-giza');
    expect(pickBoardBranch(null, CONTEXT)).toBe('b-giza');
  });

  it('no default and nothing offered in the address: none — the page asks the desk to choose', () => {
    const several = { ...CONTEXT, defaultBranchId: null };
    expect(pickBoardBranch(null, several)).toBeNull();
    expect(pickBoardBranch('b-aswan', several)).toBeNull();
    expect(pickBoardBranch('b-tanta', several)).toBe('b-tanta');
  });

  it('a caller the board reaches nowhere, and a context not answered yet: none', () => {
    expect(pickBoardBranch('b-giza', { branches: [], defaultBranchId: null })).toBeNull();
    expect(pickBoardBranch('b-giza', undefined)).toBeNull();
    expect(pickBoardBranch(null, undefined)).toBeNull();
  });
});
