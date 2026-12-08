// «الفرع» — which branch a one-branch crew page shows (docs/12-planning/atm-crew-board.md §10.1, §12.5,
// §19). The server decides what may be read (the context); the address only picks inside it. Since
// §19 the page never waits for a choice while a branch is offered: it opens with data at once.
import { describe, expect, it } from 'vitest';
import { pickBoardBranch } from './crew-branch';

const CONTEXT = {
  branches: [
    { id: 'b-giza', canPlan: true },
    { id: 'b-tanta', canPlan: false },
  ],
  defaultBranchId: 'b-giza',
};

describe('pickBoardBranch — the address’s branch when offered, else the context’s default, else the first offered', () => {
  it('keeps a branch the context offers, whether or not the caller plans it', () => {
    expect(pickBoardBranch('b-tanta', CONTEXT)).toBe('b-tanta');
    expect(pickBoardBranch('b-giza', CONTEXT)).toBe('b-giza');
  });

  it('a stale or foreign branch in the address gives way to the default — never sent to the server', () => {
    expect(pickBoardBranch('b-aswan', CONTEXT)).toBe('b-giza');
    expect(pickBoardBranch('', CONTEXT)).toBe('b-giza');
    expect(pickBoardBranch(null, CONTEXT)).toBe('b-giza');
  });

  it('the default is the context’s, not the first: a desk of Tanta opens on Tanta', () => {
    const tanta = { ...CONTEXT, defaultBranchId: 'b-tanta' };
    expect(pickBoardBranch(null, tanta)).toBe('b-tanta');
    expect(pickBoardBranch('b-aswan', tanta)).toBe('b-tanta');
    expect(pickBoardBranch('b-giza', tanta)).toBe('b-giza');
  });

  it('an answer that names no default while branches are offered: the first offered, never none (§19)', () => {
    const several = { ...CONTEXT, defaultBranchId: null };
    expect(pickBoardBranch(null, several)).toBe('b-giza');
    expect(pickBoardBranch('b-aswan', several)).toBe('b-giza');
    expect(pickBoardBranch('b-tanta', several)).toBe('b-tanta');
  });

  it('a caller the board reaches nowhere, and a context not answered yet: none', () => {
    expect(pickBoardBranch('b-giza', { branches: [], defaultBranchId: null })).toBeNull();
    expect(pickBoardBranch('b-giza', undefined)).toBeNull();
    expect(pickBoardBranch(null, undefined)).toBeNull();
  });
});
