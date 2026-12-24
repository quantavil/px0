import { clockSvg, copyIcon, lockIcon } from "../icons";
import { MAX_RENDER_CHARS } from "../utils";
import { decryptText } from "./crypto";
import {
  forgetPaste,
  getDeleteToken,
  parsePastePath,
  revokePaste,
} from "./pastes";
import { loadPreviewModule } from "./preview-module";
import {
  copyToClipboard,
  flashCopied,
  formatTimeLeft,
  stripRasterDataUrls,
} from "./shared";
import { armConfirm, bindQrToggle } from "./ui";

declare global {
  interface Window {
    __PX0_DATA__?: {
      rawContent: string;
      isEncrypted: boolean;
      expiresAtMs?: number;
    };
    __PX0_DECRYPTED_TEXT__?: string;
  }
}

const byId = <T = HTMLElement>(id: string) =>
  document.getElementById(id) as unknown as T | null;

const path = () => parsePastePath(window.location.pathname);

function initPx0Data() {
  if (window.__PX0_DATA__) return;
  const el = byId("px0-data");
  if (!el) return;
  const expiresAt = el.getAttribute("data-expires-at")?.trim();
  let rawContent = "";
  try {
    rawContent = JSON.parse(el.textContent?.trim() ?? '""');
  } catch {
    rawContent = el.textContent?.trim() ?? "";
  }
  window.__PX0_DATA__ = {
    rawContent,
    isEncrypted: el.getAttribute("data-encrypted") === "true",
    expiresAtMs: expiresAt ? Number(expiresAt) : undefined,
  };
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(message: string) {
  const node = byId("toast");
  if (!node) return;
  clearTimeout(toastTimer);
  node.textContent = message;
  toastTimer = setTimeout(() => {
    node.textContent = "";
  }, 3500);
}

function startExpiryCountdown() {
  const expiresAtMs = window.__PX0_DATA__?.expiresAtMs;
  const badge = byId("expiryBadge");
  // initPageViewer re-runs on hashchange; never start a second interval.
  if (expiresAtMs === undefined || !badge || badge.dataset.ticking) return;
  badge.dataset.ticking = "1";

  const update = () => {
    const remaining = expiresAtMs - Date.now();
    // formatTimeLeft can return "<1m left": set it as text, then add the icon.
    badge.textContent = formatTimeLeft(remaining);
    badge.insertAdjacentHTML("afterbegin", `${clockSvg} `);
    if (remaining > 0) return;
    badge.className = "badge badge-expired";
    badge.title = "This paste has expired — reloading will no longer find it";
    clearInterval(interval);
  };
  // Minute resolution, so there is no point ticking every second.
  const interval = setInterval(update, 15000);
  update();
}

// The readable text: decrypted in the browser, or stored as-is. Never ciphertext.
function pasteText(): string {
  if (window.__PX0_DECRYPTED_TEXT__ !== undefined)
    return window.__PX0_DECRYPTED_TEXT__;
  const data = window.__PX0_DATA__;
  return data?.isEncrypted ? "" : (data?.rawContent ?? "");
}

async function copy(text: string, button: Element, done: string) {
  if (await copyToClipboard(text)) {
    flashCopied(button);
    toast(done);
  } else {
    toast("Copy failed. Select the text and copy it manually.");
  }
}

// Unlike /raw, this also works for decrypted pastes.
function download() {
  const text = pasteText();
  if (!text) return;
  const { id, ext } = path();
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${id || "paste"}.${ext || "md"}`;
  // Firefox needs the anchor in the DOM, and revoking at once can race.
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const button = byId("downloadBtn");
  if (button) flashCopied(button);
}

function duplicate() {
  try {
    sessionStorage.setItem(
      "px0_duplicate",
      JSON.stringify({ text: pasteText(), ext: path().ext }),
    );
  } catch {
    toast("Too large to duplicate. Use Copy instead.");
    return;
  }
  window.location.href = "/";
}

function attachCodeBlockCopyButtons(output: HTMLElement) {
  output.querySelectorAll("pre").forEach((pre) => {
    if (pre.querySelector(".code-copy-btn")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy-btn";
    button.title = "Copy code";
    button.setAttribute("aria-label", "Copy code");
    button.innerHTML = copyIcon;
    button.addEventListener("click", () =>
      copy(pre.querySelector("code")?.textContent ?? "", button, "Code copied"),
    );
    pre.appendChild(button);
  });
}

/** Controls that depend on what was rendered into the page. */
function decorate(output: HTMLElement) {
  attachCodeBlockCopyButtons(output);
  const code = output.querySelector(".code-view");
  const wrap = byId("wrapBtn");
  if (!code || !wrap) return;
  wrap.hidden = false;
  wrap.onclick = () => {
    const wrapped = code.classList.toggle("wrap");
    wrap.setAttribute("aria-pressed", String(wrapped));
  };
}

function showActions() {
  const actions = byId("pasteActions");
  if (actions) actions.hidden = false;
}

function bindDelete() {
  const button = byId<HTMLButtonElement>("deleteBtn");
  const label = byId("deleteLabel");
  if (!button || !label || button.dataset.bound) return;
  button.dataset.bound = "1";
  const { id } = path();
  // Only the browser that created the paste holds its delete token.
  if (!getDeleteToken(id)) return;
  button.style.display = "inline-flex";
  armConfirm(button, label, async () => {
    const ok = await revokePaste(id);
    if (ok) {
      forgetPaste(id);
      window.location.href = "/";
    }
    return ok;
  });
}

function bindSharing() {
  const link = byId("copyLinkBtn");
  if (!link || link.dataset.bound) return;
  link.dataset.bound = "1";
  link.addEventListener("click", () =>
    copy(window.location.href, link, "Link copied"),
  );

  const share = byId("shareBtn");
  if (share && typeof navigator.share === "function") {
    share.hidden = false;
    share.addEventListener("click", () => {
      // Rejects when the user closes the share sheet.
      navigator.share({ url: window.location.href }).catch(() => {});
    });
  }
  const qrButton = byId("qrBtn");
  const qrPanel = byId("qrPanel");
  if (qrButton && qrPanel) {
    bindQrToggle(qrButton, qrPanel, () => window.location.href);
  }
}

function bindActions() {
  const copyButton = byId("copyContentBtn");
  if (copyButton && !copyButton.dataset.bound) {
    copyButton.dataset.bound = "1";
    copyButton.addEventListener("click", () =>
      copy(pasteText(), copyButton, "Content copied"),
    );
    byId("downloadBtn")?.addEventListener("click", download);
    byId("duplicateBtn")?.addEventListener("click", duplicate);
  }
}

/** Burn pastes: keep the #key on the reveal POST, and never burn blind. */
function prepareReveal() {
  const form = byId<HTMLFormElement>("revealForm");
  if (!form) return;
  const hash = window.location.hash;
  const base = form.getAttribute("action")?.split("#")[0] ?? "";
  form.setAttribute("action", `${base}${hash}`);

  const blocked = form.getAttribute("data-encrypted") === "true" && !hash;
  const button = byId<HTMLButtonElement>("revealBtn");
  const note = byId("revealNote");
  if (button) button.disabled = blocked;
  if (note) {
    note.textContent = blocked
      ? "This link is missing its decryption key (the part after #). Revealing now would destroy the paste unread — ask the sender for the complete link."
      : "";
  }
}

function showUnlockCard(output: HTMLElement, failed = false) {
  // Outside .markdown-body so the card keeps interface typography.
  output.className = "unlock-host";
  output.innerHTML = `
    <div class="unlock-card-wrapper"><div class="unlock-card">
      ${lockIcon}
      <h2 class="unlock-title">${failed ? "Decryption Failed" : "Decryption Key Required"}</h2>
      <p class="unlock-subtitle">${failed ? "Invalid decryption key or corrupted payload." : "This paste is encrypted. Open the complete link, including the key after #, or enter the key below."}</p>
      <div class="unlock-form-row">
        <input type="text" id="manualKeyInput" class="unlock-input" placeholder="Paste decryption key…" aria-label="Decryption key" aria-describedby="keyErr" autocomplete="off" spellcheck="false">
        <button type="button" id="btnDecryptAction" class="btn-save btn-unlock-submit">${failed ? "Try Again" : "Decrypt"}</button>
      </div>
      <p id="keyErr" class="unlock-err-msg" role="alert">${failed ? "Check the complete link or ask the sender for the correct key." : ""}</p>
    </div></div>`;
  const input = output.querySelector<HTMLInputElement>("#manualKeyInput");
  const button = output.querySelector<HTMLButtonElement>("#btnDecryptAction");
  const error = output.querySelector<HTMLElement>("#keyErr");
  const submit = () => {
    const value = input?.value.trim().replace(/^.*#/, "") ?? "";
    if (!value) {
      if (error) error.textContent = "Enter the decryption key.";
      return;
    }
    if (button) button.disabled = true;
    if (window.location.hash === `#${value}`) initPageViewer();
    else window.location.hash = value;
  };
  button?.addEventListener("click", submit);
  input?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) submit();
  });
  input?.addEventListener("input", () => {
    if (error) error.textContent = "";
  });
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) input?.focus();
}

function showExcerpt(output: HTMLElement, plaintext: string) {
  output.innerHTML = "";
  const text = stripRasterDataUrls(plaintext);
  if (text.length > MAX_RENDER_CHARS) {
    const note = document.createElement("p");
    note.className = "large-paste-note";
    note.textContent = `Large paste — showing the first ${MAX_RENDER_CHARS.toLocaleString("en-US")} characters as text. Copy or download to get the complete paste.`;
    output.appendChild(note);
  }
  const pre = document.createElement("pre");
  pre.className = "large-paste-excerpt";
  const code = document.createElement("code");
  code.textContent = text.slice(0, MAX_RENDER_CHARS);
  pre.appendChild(code);
  output.appendChild(pre);
}

let decryptGeneration = 0;

async function initPageViewer() {
  const generation = ++decryptGeneration;
  prepareReveal();
  initPx0Data();
  startExpiryCountdown();
  bindDelete();
  bindSharing();
  const data = window.__PX0_DATA__;
  const output = byId("output");
  if (!data || !output) return;
  bindActions();

  if (!data.isEncrypted) {
    showActions();
    decorate(output);
    return;
  }

  const key = window.location.hash.slice(1);
  if (!key) {
    showUnlockCard(output);
    return;
  }

  let plaintext = "";
  try {
    plaintext = await decryptText(data.rawContent, key);
  } catch {
    if (generation === decryptGeneration) showUnlockCard(output, true);
    return;
  }
  if (generation !== decryptGeneration) return;
  window.__PX0_DECRYPTED_TEXT__ = plaintext;
  output.className = "markdown-body";
  showActions();

  try {
    const module = await loadPreviewModule();
    if (generation !== decryptGeneration) return;
    const { ext } = path();
    // Both renderers sanitize their output.
    output.innerHTML = ext
      ? module.renderCode(plaintext, ext)
      : module.renderMarkdown(plaintext);
  } catch (err) {
    if (generation !== decryptGeneration) return;
    console.error("Failed to load preview renderer:", err);
    showExcerpt(output, plaintext);
  }
  decorate(output);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    initPageViewer();
  });
} else {
  initPageViewer();
}
// The hash carries the E2EE key; once decrypted it no longer matters.
window.addEventListener("hashchange", () => {
  if (
    byId("revealForm") ||
    (window.__PX0_DATA__?.isEncrypted &&
      window.__PX0_DECRYPTED_TEXT__ === undefined)
  ) {
    initPageViewer();
  }
});
