// What the documents on an approval chain share, whichever module's they are: what each keeps and how it
// is written (`document.ts`), and what the engine reads of it (`chain.ts`).
//
// What stays with each module: the types it registers and the Unit it decides at, its refusals, who
// may not decide its documents, and how a round of its own may end.
//
// A folder of its own beside `platform/approvals`, the engine: a spec that replaces the engine's barrel
// still reaches these, and `chain.ts` reaches what it put there.
export * from './chain';
export * from './document';
