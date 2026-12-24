// What the documents on an approval chain share, whichever module's they are: what each keeps of its chain
// and how it is written. What the engine reads of it is `platform/approval-subjects`.
//
// What stays with each module: the types it registers and the Unit it decides at, its refusals, who
// may not decide its documents, and how a round of its own may end.
//
// Nothing here loads the engine, so a document's model does not either.
export * from './document';
