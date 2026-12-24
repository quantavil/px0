import { MAX_PASTE_BYTES } from "../../utils";
import {
  estimateDataUrlBytes,
  getNextFigId,
  mergeAttachments,
} from "../attachments";
import { compressImageToWebP, MAX_KEPT_GIF_BYTES } from "../image-compress";
import type { PasteDocument } from "./document";
import { replaceRange } from "./editor";
import type { Status } from "./status";

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const IMAGE_TYPE = /^image\/(png|jpe?g|webp|gif|pjpeg|x-png|jfif)$/i;
const IMAGE_NAME = /\.(png|jpe?g|webp|gif)$/i;
const TEXT_TYPE =
  /^(?:text\/|application\/(?:json|javascript|xml|x-sh|x-yaml|yaml|toml|sql))/i;
const TEXT_NAME =
  /\.(?:md|markdown|txt|log|json|[cm]?js|tsx?|jsx|py|rs|go|html?|css|sh|c|h|cpp|java|sql|ya?ml|toml|xml|csv|ini|conf|env)$/i;

export function imageFiles(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const isImage = (file: File) =>
    file.type.startsWith("image/") || IMAGE_NAME.test(file.name);
  const files = Array.from(data.files ?? []).filter(isImage);
  if (files.length) return files;
  return Array.from(data.items ?? [])
    .filter((item) => item.kind === "file" || item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null && isImage(file));
}

/** Spreadsheet cells and rich text carry a picture of themselves; keep the text. */
function isTextual(data: DataTransfer): boolean {
  const text = data.getData("text/plain").trim();
  if (!text) return false;
  return (
    /[\t\n]/.test(text) ||
    /<(?:table|ul|ol|h[1-6])\b/i.test(data.getData("text/html"))
  );
}

export function createUploader(
  doc: PasteDocument,
  ui: {
    button: HTMLButtonElement;
    input: HTMLInputElement;
    dropZone: HTMLElement;
    status: Status;
    error: Status;
    onInserted: () => void;
    onTextFile: (name: string) => void;
  },
) {
  const textarea = doc.textarea;
  let queue: Promise<void> = Promise.resolve();
  let pending = 0;
  let applying = false;
  let lastPaste = { signature: "", at: 0 };

  /** Inserts at the caret as one undoable step. */
  function insert(text: string) {
    applying = true;
    replaceRange(
      textarea,
      textarea.selectionStart,
      textarea.selectionEnd,
      text,
    );
    applying = false;
  }

  async function addImage(file: File, generation: number) {
    const label = file.name || "Image";
    if (file.size > MAX_IMAGE_BYTES) {
      ui.error.show(`"${label}" exceeds 25MB limit.`, 8000);
      return false;
    }
    if (!IMAGE_TYPE.test(file.type) && !IMAGE_NAME.test(file.name)) {
      ui.error.show(
        `"${label}" is not a supported format (PNG, JPEG, WebP, GIF only).`,
        8000,
      );
      return false;
    }

    let dataUrl: string;
    try {
      dataUrl = await compressImageToWebP(file);
    } catch (err) {
      console.error("Image compression error:", err);
      ui.error.show(`Failed to process "${label}".`, 8000);
      return false;
    }
    if (generation !== doc.generation) return false;
    if (file.type === "image/gif" && file.size > MAX_KEPT_GIF_BYTES) {
      ui.error.show(
        `"${label}" is over 1MB, so only its first frame was kept.`,
        8000,
      );
    }

    const name =
      (file.name || "image")
        .replace(/\.[^/.]+$/, "")
        .replace(/[[\]\\]/g, "")
        .replace(/[\r\n\t]/g, " ")
        .trim() || "image";
    const id = getNextFigId(doc.attachments, textarea.value);
    const { selectionStart: start, selectionEnd: end, value } = textarea;
    const prefix = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
    const suffix = end < value.length && value[end] === "\n" ? "" : "\n";
    const scrollTop = textarea.scrollTop;

    doc.add({ id, name, dataUrl, byteSize: estimateDataUrlBytes(dataUrl) });
    insert(`${prefix}![${name}][${id}]${suffix}`);
    textarea.scrollTop = scrollTop;
    return true;
  }

  async function addText(file: File, generation: number) {
    if (file.size > MAX_PASTE_BYTES) {
      ui.error.show(`"${file.name}" is over the 5MB paste limit.`, 8000);
      return false;
    }
    const text = await file.text();
    if (generation !== doc.generation) return false;
    if (text.includes("\0")) {
      ui.error.show(`"${file.name}" is not a supported format.`, 8000);
      return false;
    }
    const wasEmpty = !textarea.value.trim();
    insertMarkdown(text);
    if (wasEmpty) ui.onTextFile(file.name);
    return true;
  }

  function insertMarkdown(text: string) {
    const merged = mergeAttachments(doc.attachments, textarea.value, text);
    doc.add(...merged.added);
    insert(merged.text);
  }

  function enqueue(files: File[], source: "paste" | "drop" | "picker") {
    if (!files.length) return;
    // Some keyboards fire both `paste` and `beforeinput` for one image.
    if (source === "paste") {
      const signature = files.map((f) => `${f.name}:${f.size}`).join("|");
      const now = Date.now();
      const repeat =
        signature === lastPaste.signature && now - lastPaste.at < 500;
      lastPaste = { signature, at: now };
      if (repeat) return;
    }

    if (!pending) ui.error.clear();
    pending++;
    const generation = doc.generation;
    queue = queue.then(async () => {
      let added = 0;
      try {
        for (const [index, file] of files.entries()) {
          if (generation !== doc.generation) break;
          const isImage =
            file.type.startsWith("image/") || IMAGE_NAME.test(file.name);
          const isText =
            !isImage &&
            (TEXT_TYPE.test(file.type) || TEXT_NAME.test(file.name));
          if (isImage) {
            ui.status.show(
              files.length > 1
                ? `Compressing image ${index + 1}/${files.length}…`
                : "Compressing image…",
            );
          }
          const ok = isText
            ? await addText(file, generation)
            : await addImage(file, generation);
          if (ok) {
            added++;
            ui.onInserted();
          }
        }
      } catch (err) {
        console.error("Failed to add file:", err);
        ui.error.show("Could not read that file.", 8000);
      } finally {
        pending--;
        if (!added || generation !== doc.generation) ui.status.clear();
        else {
          ui.status.show(
            files.length > 1 ? `Added ${added}/${files.length}` : "Added",
            4000,
          );
        }
      }
    });
  }

  ui.button.addEventListener("click", () => ui.input.click());
  ui.input.addEventListener("change", () => {
    const files = Array.from(ui.input.files ?? []);
    ui.input.value = "";
    enqueue(files, "picker");
  });

  textarea.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data) return;
    const files = imageFiles(data);
    if (files.length && !isTextual(data)) {
      event.preventDefault();
      enqueue(files, "paste");
      return;
    }
    const text = data.getData("text/plain");
    if (/\[fig-\d+\]:[ \t]*data:image\//i.test(text)) {
      event.preventDefault();
      insertMarkdown(text);
      ui.onInserted();
    }
  });

  // Mobile keyboards insert images through beforeinput only.
  textarea.addEventListener("beforeinput", (event) => {
    const data = (event as InputEvent).dataTransfer;
    const files = imageFiles(data);
    if (!data || !files.length || isTextual(data)) return;
    event.preventDefault();
    enqueue(files, "paste");
  });

  const hasFiles = (event: DragEvent) =>
    event.dataTransfer?.types.includes("Files") ?? false;
  let depth = 0;
  const endDrag = () => {
    depth = 0;
    ui.dropZone.classList.remove("drag-over");
  };

  ui.dropZone.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    depth++;
    ui.dropZone.classList.add("drag-over");
  });
  ui.dropZone.addEventListener("dragleave", (event) => {
    if (hasFiles(event) && --depth <= 0) endDrag();
  });
  // Window-wide, so a miss never navigates the tab to file:///.
  window.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("drop", (event) => {
    endDrag();
    if (!hasFiles(event)) return;
    event.preventDefault();
    const data = event.dataTransfer;
    const files = Array.from(data?.files ?? []);
    enqueue(files.length ? files : imageFiles(data), "drop");
  });

  return {
    get busy() {
      return pending > 0;
    },
    /** True while the uploader itself is editing the textarea. */
    get applying() {
      return applying;
    },
  };
}
