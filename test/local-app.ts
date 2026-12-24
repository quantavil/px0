// Runs the real Worker and PasteStore under Bun (dev server and unit tests),
// with bun:sqlite standing in for Durable Object storage.
import { Database, type SQLQueryBindings } from "bun:sqlite";
import { plugin } from "bun";

plugin({
  name: "cloudflare-workers-shim",
  setup(build) {
    build.module("cloudflare:workers", () => ({
      loader: "object",
      exports: {
        DurableObject: class {
          constructor(
            protected ctx: unknown,
            protected env: unknown,
          ) {}
        },
      },
    }));
  },
});

// Imported only after the shim is registered.
const { PasteStore } = await import("../src/paste-store");
const worker = await import("../src/index");

const databases = new Map<string, Database>();

/** Tables a paste ID has created; unknown IDs must create none. */
export function storedTables(id: string): string[] {
  const db = databases.get(id);
  if (!db) return [];
  return db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type='table'",
    )
    .all()
    .map((row) => row.name);
}

function createState(db: Database) {
  let lock: Promise<unknown> = Promise.resolve();
  return {
    storage: {
      sql: {
        exec(query: string, ...params: SQLQueryBindings[]) {
          const rows = db.query(query).all(...params);
          return { toArray: () => rows };
        },
      },
      transactionSync: (work: () => unknown) => db.transaction(work)(),
      // No timers: PasteStore also enforces expiry on every read.
      setAlarm: async () => {},
      deleteAll: async () => {
        db.run("DROP TABLE IF EXISTS state");
        db.run("DROP TABLE IF EXISTS chunks");
      },
    },
    blockConcurrencyWhile<T>(work: () => Promise<T>): Promise<T> {
      const result = lock.then(work);
      lock = result.catch(() => {});
      return result;
    },
  };
}

const objects = new Map<string, InstanceType<typeof PasteStore>>();
const env = {
  PASTE_STORE: {
    idFromName: (name: string) => name,
    get(id: string) {
      let object = objects.get(id);
      if (!object) {
        const db = new Database(":memory:");
        databases.set(id, db);
        object = new PasteStore(
          createState(db) as unknown as DurableObjectState,
          env as unknown as Env,
        );
        objects.set(id, object);
      }
      return object;
    },
  },
};

/** Writes a record directly, for formats the API no longer produces. */
export function seedPaste(
  id: string,
  paste: Parameters<InstanceType<typeof PasteStore>["create"]>[0],
) {
  return env.PASTE_STORE.get(id).create(paste);
}

export const { rateLimitMap, pruneRateLimitMap } = worker;

export default {
  request: async (path: string, init?: RequestInit) =>
    worker.default.request(path, init, env as unknown as Env),
  fetch: (request: Request) =>
    worker.default.fetch(request, env as unknown as Env),
};
