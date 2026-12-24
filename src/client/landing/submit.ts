import { MAX_PASTE_BYTES } from "../../utils";
import { encryptText } from "../crypto";
import { rememberPaste } from "../pastes";
import type { PasteDocument } from "./document";
import { byId } from "./dom";
import type { Drafts } from "./drafts";
import type { LanguagePicker } from "./language";
import type { Status } from "./status";
import { showSuccessDialog } from "./success";

const TTL_SECONDS: Record<string, number> = {
  burn: 86400,
  "1h": 3600,
  "1d": 86400,
  "7d": 604800,
  "30d": 2592000,
};
// A full 5MB paste on a slow uplink needs far longer than a note does.
const uploadTimeout = (bytes: number) =>
  Math.max(30_000, Math.ceil(bytes / 50));

export function bindSubmit(options: {
  form: HTMLFormElement;
  doc: PasteDocument;
  drafts: Drafts;
  language: LanguagePicker;
  error: Status;
  isUploading: () => boolean;
}) {
  const { form, doc, drafts, language, error } = options;
  const saveButton = byId<HTMLButtonElement>("saveBtn");
  const saveLabel = saveButton.querySelector("span");
  const e2ee = byId<HTMLInputElement>("e2eeToggle");
  const ttl = byId<HTMLSelectElement>("ttlInput");
  let submitting = false;

  const busy = (label: string | null) => {
    submitting = label !== null;
    saveButton.disabled = submitting;
    saveButton.setAttribute("aria-busy", String(submitting));
    if (saveLabel) saveLabel.textContent = label ?? "Save";
  };
  const fail = (message: string) => {
    busy(null);
    error.show(message, 12_000);
  };

  async function submit() {
    if (submitting || document.querySelector("dialog[open]")) return;
    if (options.isUploading()) {
      error.show("Please wait for the upload to finish before saving.", 8000);
      return;
    }

    error.clear();
    const text = doc.publishText();
    if (!text.trim()) {
      fail("Nothing to save — the editor is empty.");
      doc.textarea.focus();
      return;
    }

    const encrypted = e2ee.checked;
    const selectedTtl = ttl.value;
    const ttlLabel = ttl.selectedOptions[0]?.text ?? selectedTtl;
    const ext = language.ext;

    let payload = text;
    let key = "";
    if (encrypted) {
      busy("Encrypting…");
      try {
        ({ payload, key } = await encryptText(text));
      } catch {
        fail(
          "Encryption failed — WebCrypto is unavailable (needs HTTPS or localhost).",
        );
        return;
      }
    }

    // Checked after encryption: base64 inflates the payload by about 35%.
    const bytes = new TextEncoder().encode(payload).byteLength;
    if (bytes > MAX_PASTE_BYTES) {
      fail(
        encrypted
          ? "Too large — the 5MB limit applies after encryption, which adds about 35%."
          : "Too large — pastes are capped at 5MB.",
      );
      return;
    }

    busy("Saving…");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), uploadTimeout(bytes));
    let response: Response;
    let body: string;
    try {
      response = await fetch("/api/paste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: payload,
          ttl: selectedTtl,
          encrypted,
        }),
        signal: controller.signal,
      });
      body = await response.text();
    } catch {
      fail(
        controller.signal.aborted
          ? "Save timed out. Your text is still here; the server may have saved it. Check your connection before trying again."
          : "Network error — paste not saved. Check your connection.",
      );
      return;
    } finally {
      clearTimeout(timer);
    }

    let data: { id?: unknown; deleteToken?: unknown; error?: unknown } = {};
    try {
      data = JSON.parse(body) ?? {};
    } catch {
      if (response.ok) {
        fail("Invalid server response. Try saving again.");
        return;
      }
    }
    if (!response.ok) {
      fail(
        typeof data.error === "string" ? data.error : "Failed to save paste.",
      );
      return;
    }
    const { id, deleteToken } = data;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      fail("Invalid server response: missing paste ID. Try saving again.");
      return;
    }

    const burn = selectedTtl === "burn";
    let canRevoke = false;
    if (typeof deleteToken === "string") {
      const title = encrypted
        ? undefined
        : text
            .trim()
            .split("\n", 1)[0]
            .replace(/^#+\s*/, "")
            .slice(0, 60);
      canRevoke = rememberPaste(id, deleteToken, {
        createdAt: Date.now(),
        expiresAt: Date.now() + (TTL_SECONDS[selectedTtl] ?? 86400) * 1000,
        ext,
        burn,
        encrypted,
        title,
      });
    }
    drafts.saved(text);
    busy(null);
    if (deleteToken && !canRevoke) {
      error.show("Saved, but this browser could not store the delete key.");
    }

    showSuccessDialog({
      id,
      path: `/${id}${ext ? `.${ext}` : ""}${key ? `#${key}` : ""}`,
      burn,
      encrypted,
      ttlLabel,
      canRevoke,
      onNewPaste: drafts.startFresh,
    });
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    submit();
  });
}
