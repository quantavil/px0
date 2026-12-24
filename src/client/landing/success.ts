import {
  clockSvg,
  closeIcon,
  copyIcon,
  externalLinkIcon,
  flameSvg,
  globeSvg,
  lockIcon,
  plusIcon,
  trashIcon,
} from "../../icons";
import { revokePaste } from "../pastes";
import { flashCopied } from "../shared";
import { armConfirm, bindQrToggle } from "../ui";
import { byId } from "./dom";

export function showSuccessDialog(options: {
  id: string;
  path: string;
  burn: boolean;
  encrypted: boolean;
  ttlLabel: string;
  canRevoke: boolean;
  onNewPaste: () => void;
}) {
  const { burn, encrypted } = options;
  const url = window.location.origin + options.path;
  const trigger = document.activeElement as HTMLElement | null;
  document.getElementById("pxModalOverlay")?.remove();

  const dialog = document.createElement("dialog");
  dialog.id = "pxModalOverlay";
  dialog.className = "px-dialog px-modal-overlay";
  dialog.setAttribute("aria-labelledby", "pxModalTitle");
  // Static markup only; the URL and labels are assigned as text below.
  dialog.innerHTML = `
    <div id="pxModalCard" class="dialog-card px-modal-card${burn ? " is-burn" : ""}">
      <div class="dialog-header">
        <h2 id="pxModalTitle">${burn ? flameSvg : encrypted ? lockIcon : globeSvg}<span>${burn ? "Burn-after-read ready" : "Paste link ready"}</span></h2>
        <button type="button" id="pxModalCloseBtn" class="btn-action" title="Close (Esc)" aria-label="Close">${closeIcon}</button>
      </div>
      <div class="px-modal-badges">
        <span class="badge ${encrypted ? "badge-encrypted" : "badge-public"}">${encrypted ? `${lockIcon} Encrypted` : `${globeSvg} Plaintext`}</span>
        <span class="badge ${burn ? "badge-burn-once" : "badge-ttl"}">${burn ? `${flameSvg} Burn after read (1 view)` : `${clockSvg} <span id="pxModalTtl"></span>`}</span>
      </div>
      <div class="px-modal-link-box">
        <input type="text" id="pxPasteUrl" class="px-modal-input" readonly aria-label="Paste URL" spellcheck="false" autocomplete="off">
        <button type="button" id="pxModalCopyBtn" class="btn-save" title="Copy link to clipboard">${copyIcon}<span class="px-modal-copy-text">Copy</span></button>
      </div>
      ${burn ? '<p class="px-modal-burn-warning"><strong>One-time view only:</strong> revealing this paste permanently deletes it. Send the link to your recipient before revealing it yourself.</p>' : ""}
      <div id="pxModalQr" class="qr-panel" hidden></div>
      <p id="pxModalNote" class="px-modal-note" role="status"></p>
      <div class="dialog-actions">
        ${burn ? "" : `<a target="_blank" rel="noopener noreferrer" id="pxModalOpenBtn" class="btn-ghost">${externalLinkIcon}<span>Open</span></a>`}
        <button type="button" id="pxModalNewBtn" class="btn-ghost">${plusIcon}<span>New Paste</span></button>
        <button type="button" id="pxModalQrBtn" class="btn-ghost">QR code</button>
        ${options.canRevoke ? `<button type="button" id="pxModalRevokeBtn" class="btn-danger">${trashIcon}<span id="pxModalRevokeLabel">Revoke</span></button>` : ""}
        <button type="button" id="pxModalDoneBtn" class="btn-quiet push">Done</button>
      </div>
    </div>`;
  document.body.appendChild(dialog);

  const input = byId<HTMLInputElement>("pxPasteUrl");
  input.value = url;
  const ttl = document.getElementById("pxModalTtl");
  if (ttl) ttl.textContent = options.ttlLabel;
  document.getElementById("pxModalOpenBtn")?.setAttribute("href", url);

  const copyButton = byId<HTMLButtonElement>("pxModalCopyBtn");
  const copyText = copyButton.querySelector(".px-modal-copy-text");
  const note = byId("pxModalNote");

  async function copy() {
    input.focus();
    input.select();
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch {
      // Everything outside a modal dialog is inert, so copy from the input.
      input.select();
      copied = document.execCommand("copy");
    }
    if (!copyText) return;
    if (copied) {
      flashCopied(copyButton);
      copyText.textContent = "Copied!";
      setTimeout(() => {
        copyText.textContent = "Copy";
      }, 2000);
    } else {
      copyText.textContent = "Select & copy";
      note.textContent = "Copy failed. Select the link and copy it manually.";
    }
  }

  const close = () => dialog.close();
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (document.activeElement === document.body) {
      (trigger && trigger !== document.body
        ? trigger
        : byId("saveBtn")
      ).focus();
    }
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  copyButton.addEventListener("click", copy);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      copy();
    }
  });
  byId("pxModalCloseBtn").addEventListener("click", close);
  byId("pxModalDoneBtn").addEventListener("click", close);
  byId("pxModalNewBtn").addEventListener("click", () => {
    close();
    options.onNewPaste();
  });
  bindQrToggle(byId("pxModalQrBtn"), byId("pxModalQr"), () => url);

  if (options.canRevoke) {
    const revoke = byId<HTMLButtonElement>("pxModalRevokeBtn");
    armConfirm(revoke, byId("pxModalRevokeLabel"), async () => {
      const ok = await revokePaste(options.id);
      if (ok) {
        note.textContent = "Revoked. The link no longer works.";
        for (const id of [
          "pxModalOpenBtn",
          "pxModalQrBtn",
          "pxModalQr",
          "pxModalCopyBtn",
          "pxModalRevokeBtn",
        ]) {
          const node = document.getElementById(id);
          if (node) node.hidden = true;
        }
        byId("pxModalDoneBtn").focus();
      }
      return ok;
    });
  }

  dialog.showModal();
  copy();
}
