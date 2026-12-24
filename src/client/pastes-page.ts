import { ENC_PREFIX } from "../utils";
import {
  forgetPaste,
  getDeleteToken,
  listPastes,
  rememberPaste,
  revokePaste,
  revokePastes,
  type SavedPaste,
} from "./pastes";
import { copyToClipboard, flashCopied, formatTimeLeft } from "./shared";
import { armConfirm } from "./ui";

const byId = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const list = byId<HTMLUListElement>("pasteList");
const deleteAll = byId<HTMLButtonElement>("deleteAllBtn");
const notice = byId("pasteNotice");
const cards = new Map<string, HTMLLIElement>();
let cleared = 0;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

// `append` is shadowed by the Worker's HTMLRewriter types.
function add(parent: Node, ...children: Node[]) {
  for (const child of children) parent.appendChild(child);
}

function count() {
  byId("pasteCount").textContent = cards.size ? String(cards.size) : "";
  byId("pasteEmpty").hidden = cards.size > 0;
  deleteAll.hidden = cards.size === 0;
}

function drop(id: string) {
  cards.get(id)?.remove();
  cards.delete(id);
  count();
}

function badges(paste: SavedPaste): HTMLElement {
  const row = element("div", "paste-badges");
  add(
    row,
    paste.encrypted
      ? element("span", "badge badge-encrypted", "Encrypted")
      : element("span", "badge badge-public", "Plaintext"),
  );
  if (paste.burn) {
    add(row, element("span", "badge badge-burn-once", "Burn once"));
  }
  if (paste.expiresAt) {
    const left = formatTimeLeft(paste.expiresAt - Date.now());
    add(row, element("span", "badge badge-ttl", left));
  }
  return row;
}

function card(paste: SavedPaste): HTMLLIElement {
  const item = element("li", "paste-card");
  const path = `/${paste.id}${paste.ext ? `.${paste.ext}` : ""}`;

  const link = element("a", "paste-title", paste.title || paste.id);
  link.href = path;

  const preview = element(
    "p",
    "paste-preview",
    paste.encrypted ? "Only the full link you copied can open this." : "",
  );

  const made = paste.createdAt
    ? new Date(paste.createdAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "Saved by an older version";
  const info = element("small", "paste-info", `${paste.id} · ${made}`);

  const actions = element("div", "paste-card-actions");
  // The key of an encrypted paste is not kept, so its bare link is useless.
  if (!paste.encrypted) {
    const copy = element("button", "btn-ghost", "Copy link");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      if (await copyToClipboard(`${location.origin}${path}`)) flashCopied(copy);
    });
    add(actions, copy);
  }
  const remove = element("button", "btn-danger");
  remove.type = "button";
  const label = element("span", "", "Delete");
  add(remove, label);
  armConfirm(remove, label, async () => {
    const ok = await revokePaste(paste.id);
    if (ok) drop(paste.id);
    return ok;
  });
  add(actions, remove);

  add(item, link, badges(paste), preview, info, actions);
  return item;
}

/** First chunk of a paste, or null when the server no longer has it. */
async function peek(id: string): Promise<string | null> {
  const res = await fetch(`/raw/${encodeURIComponent(id)}`);
  if (res.status === 404) return null;
  if (!res.ok || !res.body) throw new Error("unavailable");
  const reader = res.body.getReader();
  const { value } = await reader.read();
  await reader.cancel();
  return new TextDecoder().decode(value?.subarray(0, 600));
}

/** Fills in what a paste holds, and forgets the ones that no longer exist. */
async function inspect(paste: SavedPaste) {
  let text: string | null;
  try {
    text = await peek(paste.id);
  } catch {
    return;
  }
  if (!cards.has(paste.id)) return;
  if (text === null) {
    forgetPaste(paste.id);
    drop(paste.id);
    cleared++;
    notice.textContent = `Cleared ${cleared} that had already expired or been deleted.`;
    return;
  }

  const known = { ...paste };
  if (text.startsWith(ENC_PREFIX)) known.encrypted = true;
  else if (text.startsWith("This is a Burn-After-Read paste"))
    known.burn = true;
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const readable = !known.encrypted && !known.burn;
  if (readable && !known.title) {
    known.title = lines[0]?.replace(/^#+\s*/, "").slice(0, 60);
  }
  const token = getDeleteToken(paste.id);
  if (token) {
    const { id, ...meta } = known;
    rememberPaste(id, token, meta);
  }

  const fresh = card(known);
  const preview = fresh.querySelector(".paste-preview");
  if (preview && readable) preview.textContent = lines.slice(1, 4).join("\n");
  const old = cards.get(paste.id);
  if (old) list.replaceChild(fresh, old);
  cards.set(paste.id, fresh);
}

async function init() {
  const pastes = listPastes();
  for (const paste of pastes) {
    const item = card(paste);
    cards.set(paste.id, item);
    add(list, item);
  }
  count();

  const label = deleteAll.querySelector("span") as HTMLElement;
  armConfirm(deleteAll, label, async () => {
    const wanted = [...cards.keys()];
    const gone = await revokePastes(wanted);
    for (const id of gone) drop(id);
    return gone.length === wanted.length;
  });

  // A few at a time, so a long list does not fire hundreds of requests.
  const queue = [...pastes];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        await inspect(next);
      }
    }),
  );
}

init();
