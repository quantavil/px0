import { DurableObject } from "cloudflare:workers";

export type PasteRecord = {
  value: string;
  expiresAtMs?: number;
  burn: boolean;
  encrypted: boolean;
};

export type StoredPaste = PasteRecord & {
  deleteTokenHash?: string;
  /** Plaintext token, only on records written before tokens were hashed. */
  deleteToken?: string;
};

const CHUNK_UNITS = 32768;

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// Constant-time over two hex digests.
function digestsMatch(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function publicRecord(paste: StoredPaste): PasteRecord {
  const { deleteToken: _, deleteTokenHash: __, ...record } = paste;
  return record;
}

// One SQLite-backed object per ID serializes creation, reveal and deletion.
// Payload chunks stay well below SQLite's row/string size limit. Nothing is
// written until a paste exists, so probing random IDs leaves no storage behind.
export class PasteStore extends DurableObject<Env> {
  #hasTables(): boolean {
    return (
      this.ctx.storage.sql
        .exec("SELECT name FROM sqlite_master WHERE name='state'")
        .toArray().length > 0
    );
  }

  /** `undefined`: never stored. `null`: burned, deleted or expired. */
  #load(): StoredPaste | null | undefined {
    if (!this.#hasTables()) return undefined;
    const row = this.ctx.storage.sql
      .exec<{ metadata: string | null }>(
        "SELECT metadata FROM state WHERE id=1",
      )
      .toArray()[0];
    if (!row) return undefined;
    if (!row.metadata) return null;
    const meta = JSON.parse(row.metadata) as Omit<StoredPaste, "value">;
    if (meta.expiresAtMs && meta.expiresAtMs <= Date.now()) {
      this.#remove();
      return null;
    }
    const value = this.ctx.storage.sql
      .exec<{ value: string }>("SELECT value FROM chunks ORDER BY position")
      .toArray()
      .map((chunk) => chunk.value)
      .join("");
    return { ...meta, value };
  }

  #write({ value, ...meta }: StoredPaste) {
    const { sql } = this.ctx.storage;
    this.ctx.storage.transactionSync(() => {
      sql.exec(
        "CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), metadata TEXT)",
      );
      sql.exec(
        "CREATE TABLE IF NOT EXISTS chunks (position INTEGER PRIMARY KEY, value TEXT NOT NULL)",
      );
      sql.exec(
        "INSERT OR REPLACE INTO state VALUES (1, ?)",
        JSON.stringify(meta),
      );
      sql.exec("DELETE FROM chunks");
      for (let start = 0; start < value.length; ) {
        let end = Math.min(start + CHUNK_UNITS, value.length);
        // Never split a surrogate pair: SQLite would store U+FFFD for each half.
        const last = value.charCodeAt(end - 1);
        if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--;
        sql.exec(
          "INSERT INTO chunks VALUES (?, ?)",
          start,
          value.slice(start, end),
        );
        start = end;
      }
    });
  }

  #remove() {
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("DELETE FROM chunks");
      // The tombstone keeps the ID taken until the alarm clears storage.
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO state VALUES (1, NULL)",
      );
    });
  }

  /** Returns false when the ID is already taken. */
  async create(paste: StoredPaste & { expiresAtMs: number }): Promise<boolean> {
    if (this.#load() !== undefined) return false;
    this.#write(paste);
    await this.ctx.storage.setAlarm(paste.expiresAtMs);
    return true;
  }

  async read(): Promise<PasteRecord | null> {
    const paste = this.#load();
    return paste ? publicRecord(paste) : null;
  }

  /** Reads and destroys a burn paste; only one caller ever receives it. */
  async consume(): Promise<PasteRecord | null> {
    const paste = this.#load();
    if (!paste?.burn) return null;
    this.#remove();
    return publicRecord(paste);
  }

  async destroy(token: string): Promise<"deleted" | "missing" | "denied"> {
    const provided = await hashToken(token);
    const paste = this.#load();
    if (!paste) return "missing";
    const expected =
      paste.deleteTokenHash ??
      (paste.deleteToken ? await hashToken(paste.deleteToken) : undefined);
    // Fail closed: token-less records can never be deleted by token.
    if (!expected || !digestsMatch(expected, provided)) return "denied";
    this.#remove();
    return "deleted";
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}
