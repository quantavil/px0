import type { PasteDocument } from "./document";
import type { Status } from "./status";

const DRAFT = "px0_draft";
const PREVIOUS = "px0_previous_draft";
const PREVIOUS_AT = "px0_previous_draft_at";
const DISABLED = "px0_drafts_disabled";
// The recovery copy is a safety net, not an archive.
const PREVIOUS_TTL_MS = 24 * 60 * 60 * 1000;

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remove = (...keys: string[]) => {
  try {
    for (const key of keys) localStorage.removeItem(key);
  } catch {}
};

export function createDrafts(
  doc: PasteDocument,
  ui: {
    container: HTMLElement;
    status: Status;
    preference: HTMLInputElement;
  },
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let previous = "";
  /** What this tab last wrote or loaded; anything else belongs to another tab. */
  let owned: string | null = null;

  ui.preference.checked = read(DISABLED) !== "true";
  const enabled = () => ui.preference.checked;

  if (Date.now() - Number(read(PREVIOUS_AT) ?? 0) > PREVIOUS_TTL_MS) {
    remove(PREVIOUS, PREVIOUS_AT);
  }

  /** Keeps `text` recoverable. Throws if it cannot be stored. */
  function stash(text: string) {
    previous = text;
    if (!enabled()) return;
    localStorage.setItem(PREVIOUS, text);
    localStorage.setItem(PREVIOUS_AT, String(Date.now()));
  }

  function save() {
    clearTimeout(timer);
    if (!dirty || !enabled()) return;
    try {
      const value = doc.draftText();
      const stored = read(DRAFT);
      if (stored !== null && stored !== owned && stored !== value) {
        stash(stored);
        showPrevious();
      }
      if (value.trim()) {
        localStorage.setItem(DRAFT, value);
        owned = value;
        ui.status.show("Draft saved on this device");
      } else {
        remove(DRAFT);
        owned = null;
        ui.status.clear();
      }
      dirty = false;
    } catch {
      ui.status.show("Draft could not be saved on this device");
    }
  }

  function schedule() {
    if (!enabled()) return;
    dirty = true;
    ui.status.show("Saving local draft…");
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  }

  /** Forgets the current draft without touching another tab's. */
  function drop() {
    clearTimeout(timer);
    dirty = false;
    if (read(DRAFT) === owned) remove(DRAFT);
    owned = null;
  }

  function button(label: string, onClick: () => void) {
    const node = document.createElement("button");
    node.type = "button";
    node.className = "draft-discard";
    node.textContent = label;
    node.addEventListener("click", onClick);
    return node;
  }

  function showPrevious() {
    const value = previous || (enabled() ? read(PREVIOUS) : null);
    if (!value) return;
    const restore = button("Restore previous draft", () => {
      const current = doc.draftText();
      doc.load(value);
      previous = "";
      try {
        if (current.trim()) stash(current);
        else remove(PREVIOUS, PREVIOUS_AT);
      } catch {}
      ui.container.replaceChildren();
      showPrevious();
      schedule();
      doc.textarea.focus();
    });
    ui.container.replaceChildren(restore);
  }

  /** Clears the editor, keeping what was there recoverable. */
  function startFresh() {
    const current = doc.draftText();
    if (current.trim()) {
      try {
        stash(current);
      } catch {
        ui.status.show("Cannot keep a recovery copy on this device");
        return;
      }
    }
    drop();
    doc.load("");
    ui.status.clear();
    ui.container.replaceChildren();
    showPrevious();
    doc.textarea.focus();
  }

  function restore() {
    showPrevious();
    const saved = enabled() ? read(DRAFT) : null;
    if (!saved || doc.textarea.value) return;
    owned = saved;
    doc.load(saved);
    const badge = document.createElement("span");
    badge.className = "draft-badge";
    const discard = button("Discard", startFresh);
    discard.id = "discardDraftBtn";
    discard.title = "Clear the editor (the draft stays recoverable)";
    badge.appendChild(document.createTextNode("Draft restored"));
    badge.appendChild(discard);
    ui.container.replaceChildren(badge);
  }

  /** Replaces the editor with `text`, e.g. when duplicating a paste. */
  function replaceWith(text: string) {
    const saved = enabled() ? read(DRAFT) : null;
    if (saved) {
      try {
        stash(saved);
      } catch {}
      remove(DRAFT);
    }
    doc.load(text);
    showPrevious();
    schedule();
  }

  ui.preference.addEventListener("change", () => {
    try {
      localStorage.setItem(DISABLED, String(!enabled()));
    } catch {}
    if (enabled()) {
      schedule();
      return;
    }
    clearTimeout(timer);
    dirty = false;
    owned = null;
    remove(DRAFT, PREVIOUS, PREVIOUS_AT);
    ui.status.show("Local draft saving off");
  });

  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") save();
  });

  return {
    schedule,
    restore,
    startFresh,
    replaceWith,
    /** After a successful save, unless the text changed meanwhile. */
    saved(submitted: string) {
      if (previous === submitted || read(PREVIOUS) === submitted) {
        previous = "";
        remove(PREVIOUS, PREVIOUS_AT);
      }
      if (doc.publishText() !== submitted) return;
      drop();
      ui.container.replaceChildren();
      ui.status.show("Paste saved");
    },
    clearBadge() {
      ui.container.replaceChildren();
    },
  };
}
export type Drafts = ReturnType<typeof createDrafts>;
