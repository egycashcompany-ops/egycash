// What the server does with the commands a piece of shipped code sends — read back with `explain`.
//
// A plan is a property of the query AS SENT, so the specs never restate a filter: they run the real
// repository method, catch the command it puts on the wire (`connectMongo` turns command
// monitoring on), and explain THAT. A filter copied into a spec would go on passing after the code
// it was copied from had changed shape.
//
// Explain output moves between server versions (classic or slot-based plans, a pipeline pushed
// into the query layer or not), so the plan is read as data: stage names and index names wherever
// they sit, and the execution counters wherever they are reported.
import mongoose from 'mongoose';

export interface SentCommand {
  commandName: string;
  command: Record<string, unknown>;
}

/** Every command sent for `collection` while `run` runs, as the driver put it on the wire. */
export const commandsOn = async (
  collection: string,
  run: () => Promise<unknown>,
): Promise<SentCommand[]> => {
  const sent: SentCommand[] = [];
  const client = mongoose.connection.getClient();
  const listener = (event: SentCommand): void => {
    if (event.command[event.commandName] === collection) {
      sent.push({ commandName: event.commandName, command: event.command });
    }
  };
  client.on('commandStarted', listener);
  try {
    await run();
  } finally {
    client.off('commandStarted', listener);
  }
  return sent;
};

export interface PlanSummary {
  /** Every stage name in the winning plan, outermost first. */
  stages: string[];
  /** Every index the winning plan reads. */
  indexes: string[];
  docsExamined: number;
  keysExamined: number;
  returned: number;
  /** The plan sorts in memory — a `SORT` stage, as opposed to the merge of ordered index scans. */
  sortsInMemory: boolean;
  /** One line for an assertion message. */
  text: string;
}

const numberAt = (node: unknown, key: string): number | undefined => {
  if (node === null || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = numberAt(item, key);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const record = node as Record<string, unknown>;
  if (typeof record[key] === 'number') return record[key] as number;
  for (const value of Object.values(record)) {
    const found = numberAt(value, key);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** The winning plan(s) only — a rejected plan's stages say nothing about what ran. */
const winningPlans = (node: unknown, out: unknown[] = []): unknown[] => {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) winningPlans(item, out);
    return out;
  }
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === 'winningPlan') out.push(value);
    else if (key !== 'rejectedPlans') winningPlans(value, out);
  }
  return out;
};

export const summarize = (explained: unknown): PlanSummary => {
  const plan = JSON.stringify(winningPlans(explained));
  const stages = [...plan.matchAll(/"stage":"([A-Z_]+)"/g)].map((m) => m[1] as string);
  const indexes = [
    ...new Set([...plan.matchAll(/"indexName":"([^"]+)"/g)].map((m) => m[1] as string)),
  ];
  const docsExamined = numberAt(explained, 'totalDocsExamined') ?? -1;
  const keysExamined = numberAt(explained, 'totalKeysExamined') ?? -1;
  const returned = numberAt(explained, 'nReturned') ?? -1;
  const sortsInMemory = stages.includes('SORT');
  return {
    stages,
    indexes,
    docsExamined,
    keysExamined,
    returned,
    sortsInMemory,
    text: `${stages.join('>')} [${indexes.join(',')}] docsExamined=${String(docsExamined)} keysExamined=${String(keysExamined)} returned=${String(returned)}`,
  };
};

type Collection = mongoose.mongo.Collection;

/** Explain a caught `find` exactly as it was sent: its filter, sort, projection, skip and limit. */
export const explainFind = async (
  collection: Collection,
  sent: SentCommand,
): Promise<PlanSummary> => {
  const { filter, sort, projection, skip, limit } = sent.command as {
    filter?: Record<string, unknown>;
    sort?: Record<string, 1 | -1>;
    projection?: Record<string, unknown>;
    skip?: number;
    limit?: number;
  };
  const cursor = collection.find(filter ?? {}, {
    ...(sort === undefined ? {} : { sort }),
    ...(projection === undefined ? {} : { projection }),
    ...(skip === undefined ? {} : { skip }),
    ...(limit === undefined ? {} : { limit }),
  });
  return summarize(await cursor.explain('executionStats'));
};

/** Explain a caught `aggregate` (a `countDocuments` is one) with its pipeline as sent. */
export const explainAggregate = async (
  collection: Collection,
  sent: SentCommand,
): Promise<PlanSummary> => {
  const { pipeline } = sent.command as { pipeline: Record<string, unknown>[] };
  return summarize(await collection.aggregate(pipeline).explain('executionStats'));
};

/** Explain the selection of a caught `update` — the documents its `q` reads to find its targets. */
export const explainUpdateSelection = async (
  collection: Collection,
  sent: SentCommand,
  index = 0,
): Promise<PlanSummary> => {
  const { updates } = sent.command as { updates: { q: Record<string, unknown> }[] };
  const q = updates[index]?.q ?? {};
  return summarize(await collection.find(q).explain('executionStats'));
};
