import { MAX_PASTE_BYTES } from "../utils";
import { formatBytes } from "./attachments";
import { createDocument } from "./landing/document";
import { byId } from "./landing/dom";
import { createDrafts } from "./landing/drafts";
import { applyEdit, listEdit, wrapEdit } from "./landing/editor";
import { createLanguagePicker } from "./landing/language";
import { createPreviewPane } from "./landing/preview-pane";
import { createStatus } from "./landing/status";
import { bindSubmit } from "./landing/submit";
import { createTray } from "./landing/tray";
import { createUploader } from "./landing/upload";

const PREFS = "px0_prefs";
const DUPLICATE = "px0_duplicate";

const SHORTCUTS: Record<string, [string, string, string]> = {
  b: ["**", "**", "bold text"],
  i: ["*", "*", "italic text"],
  k: ["[", "](url)", "link text"],
};

/** Remembers the visibility and expiry choices, but never "burn once". */
function bindPreferences(e2ee: HTMLInputElement, ttl: HTMLSelectElement) {
  const paint = () => {
    ttl.dataset.burn = String(ttl.value === "burn");
  };
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS) ?? "{}");
    if (prefs.e2ee === true) e2ee.checked = true;
    if (["1h", "1d", "7d", "30d"].includes(prefs.ttl)) ttl.value = prefs.ttl;
  } catch {}
  paint();

  const store = () => {
    paint();
    try {
      localStorage.setItem(
        PREFS,
        JSON.stringify({
          e2ee: e2ee.checked,
          ttl: ttl.value === "burn" ? undefined : ttl.value,
        }),
      );
    } catch {}
  };
  ttl.addEventListener("change", store);
  for (const radio of document.querySelectorAll('input[name="mode"]')) {
    radio.addEventListener("change", store);
  }
}

function takeDuplicate(): { text: string; ext: string } | null {
  try {
    const value = sessionStorage.getItem(DUPLICATE);
    if (!value) return null;
    sessionStorage.removeItem(DUPLICATE);
    const data = JSON.parse(value);
    return typeof data?.text === "string"
      ? { text: data.text, ext: String(data.ext ?? "") }
      : null;
  } catch {
    return null;
  }
}

function initLanding() {
  const form = byId<HTMLFormElement>("pasteForm");
  const textarea = byId<HTMLTextAreaElement>("content");
  const editor = byId("editorContainer");
  const charCount = byId("charCount");
  const e2ee = byId<HTMLInputElement>("e2eeToggle");

  const doc = createDocument(textarea);
  const error = createStatus(byId("saveError"));
  const uploadStatus = createStatus(byId("uploadStatus"));
  const drafts = createDrafts(doc, {
    container: byId("draftContainer"),
    status: createStatus(byId("draftStatus")),
    preference: byId<HTMLInputElement>("draftPreference"),
  });
  const language = createLanguagePicker(byId<HTMLSelectElement>("langSelect"));
  const preview = createPreviewPane(doc, {
    container: editor,
    pane: byId("previewPane"),
    buttons: {
      write: byId<HTMLButtonElement>("btnWrite"),
      split: byId<HTMLButtonElement>("btnSplit"),
      preview: byId<HTMLButtonElement>("btnPreview"),
    },
    codeExt: () => language.ext,
  });
  const renderTray = createTray(doc, {
    tray: byId("attachmentsTray"),
    summary: byId("attachmentsSummary"),
    list: byId("attachmentsList"),
    onRemoved: () => {
      doc.changed();
      drafts.schedule();
    },
  });

  const encoder = new TextEncoder();
  function refresh() {
    const value = textarea.value;
    const lines = value ? value.split("\n").length : 0;
    const size = formatBytes(encoder.encode(doc.publishText()).byteLength);
    // Encryption adds about a third, so the usable ceiling is lower.
    const limit = formatBytes(
      e2ee.checked ? Math.floor(MAX_PASTE_BYTES * 0.74) : MAX_PASTE_BYTES,
    );
    charCount.textContent = `${lines} lines · ${size}`;
    charCount.title = `${lines} lines (${size} of ${limit})`;
    language.update(value);
    renderTray();
    preview.schedule();
  }
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRefresh = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 120);
  };
  doc.onChange(refresh);

  const uploader = createUploader(doc, {
    button: byId<HTMLButtonElement>("btnUpload"),
    input: byId<HTMLInputElement>("imageInput"),
    dropZone: editor,
    status: uploadStatus,
    error,
    onInserted: () => {
      doc.changed();
      drafts.schedule();
    },
    onTextFile: (name) => {
      const ext = name.split(".").pop()?.toLowerCase() ?? "";
      const select = byId<HTMLSelectElement>("langSelect");
      const known = Array.from(select.options).some((o) => o.value === ext);
      if (known) select.value = ext;
      doc.changed();
    },
  });

  textarea.addEventListener("input", (event) => {
    if (!uploader.applying) error.clear();
    // Definitions are only lifted out of text that arrived in one piece,
    // never while someone is typing one.
    const type = (event as InputEvent).inputType;
    if (!type || type === "insertFromPaste" || type === "insertFromDrop") {
      doc.extractInline();
    }
    if (!textarea.value.trim() && !doc.listed().length) drafts.clearBadge();
    scheduleRefresh();
    drafts.schedule();
  });

  textarea.addEventListener("keydown", (event) => {
    if (event.isComposing || event.altKey || event.shiftKey) return;
    const { selectionStart, selectionEnd, value } = textarea;
    if (event.ctrlKey || event.metaKey) {
      const shortcut = SHORTCUTS[event.key.toLowerCase()];
      if (!shortcut) return;
      event.preventDefault();
      applyEdit(
        textarea,
        wrapEdit(value, selectionStart, selectionEnd, ...shortcut),
      );
      return;
    }
    if (event.key !== "Enter") return;
    const edit = listEdit(value, selectionStart, selectionEnd);
    if (!edit) return;
    event.preventDefault();
    applyEdit(textarea, edit);
  });

  document.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (document.querySelector("dialog[open]")) return;
    const key = event.key.toLowerCase();
    if (key === "s") form.requestSubmit();
    else if (key === "e" && !event.shiftKey) preview.togglePreview();
    else if (key === "\\") preview.toggleSplit();
    else return;
    event.preventDefault();
  });

  byId("saveError").addEventListener("click", () => error.clear());
  byId("langSelect").addEventListener("change", () => preview.render());
  e2ee.addEventListener("change", refresh);
  byId("modePlaintext").addEventListener("change", refresh);

  byId("newPasteLink").addEventListener("click", (event) => {
    // Modified clicks open a new tab; leave this one alone.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button)
      return;
    event.preventDefault();
    uploadStatus.clear();
    error.clear();
    language.reset();
    drafts.startFresh();
  });
  // With draft saving off, leaving this page would lose the text.
  byId<HTMLAnchorElement>("btnPastes").addEventListener("click", (event) => {
    const keep =
      !byId<HTMLInputElement>("draftPreference").checked && textarea.value;
    (event.currentTarget as HTMLAnchorElement).target = keep ? "_blank" : "";
  });
  byId("curlExample").textContent =
    `curl --data-binary @notes.md "${window.location.origin}/api/paste?ttl=1d"`;

  bindPreferences(e2ee, byId<HTMLSelectElement>("ttlInput"));
  bindSubmit({
    form,
    doc,
    drafts,
    language,
    error,
    isUploading: () => uploader.busy,
  });

  const duplicate = takeDuplicate();
  if (duplicate) {
    drafts.replaceWith(duplicate.text);
    if (duplicate.ext) language.set(duplicate.ext);
  } else {
    drafts.restore();
  }
  refresh();

  // Autofocus on desktop only (it would pop the keyboard on phones), after
  // the first paint so it does not force layout during evaluation.
  if (
    !textarea.value &&
    window.matchMedia("(hover: hover) and (pointer: fine)").matches
  ) {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!textarea.value && document.activeElement === document.body) {
          textarea.focus({ preventScroll: true });
        }
      });
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initLanding);
} else {
  initLanding();
}
