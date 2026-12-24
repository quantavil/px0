import { formatBytes } from "../attachments";
import type { PasteDocument } from "./document";
import { replaceRange } from "./editor";

export function createTray(
  doc: PasteDocument,
  ui: {
    tray: HTMLElement;
    summary: HTMLElement;
    list: HTMLElement;
    onRemoved: () => void;
  },
) {
  let signature = "";

  function remove(id: string) {
    const textarea = doc.textarea;
    const refs = [
      ...textarea.value.matchAll(new RegExp(`!\\[[^\\]]*\\]\\[${id}\\]`, "gi")),
    ];
    doc.dismiss(id);
    // Back to front so earlier offsets stay valid; each is one undo step.
    for (const ref of refs.reverse()) {
      replaceRange(textarea, ref.index, ref.index + ref[0].length, "");
    }
    ui.onRemoved();
  }

  function span(className: string, text: string) {
    const node = document.createElement("span");
    node.className = className;
    node.textContent = text;
    return node;
  }

  return function render() {
    const entries = doc.listed();
    const next = entries
      .map((e) => `${e.attachment.id}:${e.used}:${e.attachment.byteSize}`)
      .join("|");
    if (next === signature) return;
    signature = next;

    ui.tray.hidden = entries.length === 0;
    const used = entries.filter((entry) => entry.used);
    const bytes = used.reduce((sum, e) => sum + e.attachment.byteSize, 0);
    ui.summary.textContent = entries.length
      ? `${used.length} image${used.length === 1 ? "" : "s"} · ${formatBytes(bytes)}`
      : "";

    ui.list.replaceChildren(
      ...entries.map(({ attachment, used }) => {
        const chip = document.createElement("div");
        chip.className = used ? "attachment-chip" : "attachment-chip unused";
        chip.setAttribute("role", "listitem");

        const thumb = document.createElement("img");
        thumb.className = "attachment-thumb";
        thumb.src = attachment.dataUrl;
        thumb.alt = "";

        const name = span("attachment-name", attachment.name);
        name.title = `${attachment.name} [${attachment.id}]`;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "attachment-btn-remove";
        button.textContent = "✕";
        button.title = `Remove ${attachment.name}`;
        button.setAttribute("aria-label", `Remove ${attachment.name}`);
        button.addEventListener("click", () => remove(attachment.id));

        const note = used ? null : span("attachment-note", "not uploaded");
        const size = span("attachment-size", formatBytes(attachment.byteSize));
        for (const node of [thumb, name, size, note, button]) {
          if (node) chip.appendChild(node);
        }
        return chip;
      }),
    );
  };
}
