// Pastes created on this device: the delete token plus a little metadata.
const TOKEN_PREFIX = "px0_del_";
const META_PREFIX = "px0_meta_";

export interface PasteMeta {
  createdAt?: number;
  expiresAt?: number;
  ext?: string;
  burn?: boolean;
  encrypted?: boolean;
  title?: string;
}

export interface SavedPaste extends PasteMeta {
  id: string;
}

/** `/abc.py` -> { id: "abc", ext: "py" } */
export function parsePastePath(pathname: string): { id: string; ext: string } {
  const [id = "", ext = ""] = pathname.replace(/^\//, "").split(".");
  return { id, ext: /^[a-z0-9]{1,12}$/.test(ext) && ext !== "md" ? ext : "" };
}

export function rememberPaste(
  id: string,
  token: string,
  meta: PasteMeta,
): boolean {
  try {
    localStorage.setItem(`${TOKEN_PREFIX}${id}`, token);
    localStorage.setItem(`${META_PREFIX}${id}`, JSON.stringify(meta));
    return true;
  } catch {
    return false;
  }
}

export function getDeleteToken(id: string): string | null {
  try {
    return localStorage.getItem(`${TOKEN_PREFIX}${id}`);
  } catch {
    return null;
  }
}

export function forgetPaste(id: string): void {
  try {
    localStorage.removeItem(`${TOKEN_PREFIX}${id}`);
    localStorage.removeItem(`${META_PREFIX}${id}`);
  } catch {}
}

export function listPastes(now = Date.now()): SavedPaste[] {
  const pastes: SavedPaste[] = [];
  try {
    const ids = Object.keys(localStorage)
      .filter((key) => key.startsWith(TOKEN_PREFIX))
      .map((key) => key.slice(TOKEN_PREFIX.length));
    for (const id of ids) {
      let meta: PasteMeta = {};
      try {
        meta = JSON.parse(localStorage.getItem(`${META_PREFIX}${id}`) ?? "{}");
      } catch {}
      if (meta.expiresAt && meta.expiresAt <= now) forgetPaste(id);
      else pastes.push({ ...meta, id });
    }
  } catch {}
  return pastes.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

/** True when the paste is gone from the server (deleted now or already). */
export async function revokePaste(id: string): Promise<boolean> {
  const token = getDeleteToken(id);
  if (!token) return false;
  try {
    const res = await fetch(`/api/paste/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "X-Delete-Token": token },
    });
    if (!res.ok && res.status !== 404) return false;
  } catch {
    return false;
  }
  forgetPaste(id);
  return true;
}

/** Deletes many at once; returns the IDs that are gone from the server. */
export async function revokePastes(ids: string[]): Promise<string[]> {
  const gone: string[] = [];
  for (let start = 0; start < ids.length; start += 25) {
    const pastes = ids
      .slice(start, start + 25)
      .map((id) => ({ id, token: getDeleteToken(id) }));
    try {
      const res = await fetch("/api/pastes/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pastes }),
      });
      if (!res.ok) break;
      const data = (await res.json()) as { gone?: string[] };
      for (const id of data.gone ?? []) {
        forgetPaste(id);
        gone.push(id);
      }
    } catch {
      break;
    }
  }
  return gone;
}
