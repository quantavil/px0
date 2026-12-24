import { closeIcon } from "../../icons";
import { listPastes, revokePaste, type SavedPaste } from "../pastes";
import { formatTimeLeft } from "../shared";
import { armConfirm } from "../ui";

function describe(paste: SavedPaste): string {
  const parts = [
    paste.encrypted ? "Encrypted (key not stored here)" : "Plaintext",
  ];
  if (paste.burn) parts.push("burn once");
  if (paste.expiresAt) parts.push(formatTimeLeft(paste.expiresAt - Date.now()));
  return parts.join(" · ");
}

export function showMyPastes() {
  document.getElementById("pxPastesDialog")?.remove();
  const dialog = document.createElement("dialog");
  dialog.id = "pxPastesDialog";
  dialog.className = "px-dialog";
  dialog.setAttribute("aria-labelledby", "pxPastesTitle");
  dialog.innerHTML = `
    <div class="dialog-card">
      <div class="dialog-header">
        <h2 id="pxPastesTitle">My pastes</h2>
        <button type="button" class="btn-action" data-close title="Close (Esc)" aria-label="Close">${closeIcon}</button>
      </div>
      <p class="px-modal-note">Created in this browser. Revoke deletes a paste from the server.</p>
      <ul class="paste-list"></ul>
    </div>`;
  const list = dialog.querySelector<HTMLUListElement>(".paste-list");
  if (!list) return;

  const empty = () => {
    const item = document.createElement("li");
    item.textContent = "No pastes saved on this device yet.";
    list.appendChild(item);
  };

  const pastes = listPastes();
  if (!pastes.length) empty();
  for (const paste of pastes) {
    const item = document.createElement("li");
    item.className = "paste-item";

    const text = document.createElement("div");
    text.className = "paste-item-text";
    const link = document.createElement("a");
    link.href = `/${paste.id}${paste.ext ? `.${paste.ext}` : ""}`;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = paste.title || paste.id;
    const meta = document.createElement("small");
    meta.textContent = describe(paste);
    text.appendChild(link);
    text.appendChild(meta);

    const revoke = document.createElement("button");
    revoke.type = "button";
    revoke.className = "btn-danger";
    const label = document.createElement("span");
    label.textContent = "Revoke";
    revoke.appendChild(label);
    armConfirm(revoke, label, async () => {
      const ok = await revokePaste(paste.id);
      if (ok) {
        item.remove();
        if (!list.children.length) empty();
      }
      return ok;
    });

    item.appendChild(text);
    item.appendChild(revoke);
    list.appendChild(item);
  }

  document.body.appendChild(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog
    .querySelector("[data-close]")
    ?.addEventListener("click", () => dialog.close());
  dialog.showModal();
}
