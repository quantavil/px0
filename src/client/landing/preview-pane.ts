import { loadPreviewModule, type PreviewModule } from "../preview-module";
import type { PasteDocument } from "./document";

export type View = "write" | "split" | "preview";

export function createPreviewPane(
  doc: PasteDocument,
  ui: {
    container: HTMLElement;
    pane: HTMLElement;
    buttons: Record<View, HTMLButtonElement>;
    /** "" for markdown, otherwise the source file extension. */
    codeExt: () => string;
  },
) {
  let view: View = "write";
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: Promise<PreviewModule> | null = null;

  const load = () => {
    pending ??= loadPreviewModule().catch((err) => {
      pending = null;
      throw err;
    });
    return pending;
  };

  function syncScroll() {
    if (view !== "split") return;
    const source = doc.textarea;
    const range = source.scrollHeight - source.clientHeight;
    const ratio = range > 0 ? source.scrollTop / range : 0;
    ui.pane.scrollTop = ratio * (ui.pane.scrollHeight - ui.pane.clientHeight);
  }

  async function render() {
    if (view === "write") return;
    const current = ++generation;
    const text = doc.publishText();
    try {
      const module = await load();
      if (current !== generation) return;
      const ext = ui.codeExt();
      const html = !text.trim()
        ? '<p class="preview-empty">Nothing to preview yet.</p>'
        : ext
          ? module.renderCode(text, ext)
          : module.renderMarkdown(text);
      // Both renderers sanitize their output.
      ui.pane.innerHTML = html;
      syncScroll();
    } catch (err) {
      console.error("Failed to render preview:", err);
      if (current === generation && !ui.pane.innerHTML.trim()) {
        ui.pane.innerHTML =
          '<p class="large-paste-note">Preview could not be loaded. Check your connection.</p>';
      }
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (view !== "write") timer = setTimeout(render, 120);
  }

  function setView(next: View) {
    view = next;
    clearTimeout(timer);
    ui.container.classList.toggle("split-active", view === "split");
    ui.container.classList.toggle("preview-active", view === "preview");
    for (const [name, button] of Object.entries(ui.buttons)) {
      button.setAttribute("aria-pressed", String(name === view));
    }
    if (view === "write") generation++;
    else render();
  }

  const toggle = (target: View) => setView(view === target ? "write" : target);

  ui.buttons.write.addEventListener("click", () => {
    setView("write");
    doc.textarea.focus();
  });
  ui.buttons.split.addEventListener("click", () => toggle("split"));
  ui.buttons.preview.addEventListener("click", () => setView("preview"));
  for (const button of [ui.buttons.split, ui.buttons.preview]) {
    for (const type of ["pointerenter", "focus"]) {
      button.addEventListener(type, () => load().catch(() => {}), {
        once: true,
      });
    }
  }

  doc.textarea.addEventListener("scroll", syncScroll, { passive: true });

  // Split needs width; a narrowed window falls back to the full preview.
  const narrow = window.matchMedia("(max-width: 640px)");
  narrow.addEventListener("change", () => {
    if (narrow.matches && view === "split") setView("preview");
  });

  return {
    schedule,
    render,
    togglePreview() {
      toggle("preview");
      if (view === "write") doc.textarea.focus();
    },
    toggleSplit() {
      if (!narrow.matches) toggle("split");
    },
  };
}
