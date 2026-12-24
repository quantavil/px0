export interface ImageAttachment {
  id: string; // e.g. "fig-1"
  name: string; // e.g. "Quarterly Chart"
  dataUrl: string; // e.g. "data:image/webp;base64,..."
  byteSize: number; // approximate binary size in bytes
}

const FIG_DEF_REGEX =
  /^[ \t]*\[(fig-\d+)\]:[ \t]*(data:image\/(?:png|jpe?g|webp|gif|avif)[^\s]+)[ \t]*$/i;
const FENCE_REGEX = /^ {0,3}(?:```|~~~)/;

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return 0;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Pulls image data-URI definitions out of markdown. Lines inside fenced code
 * blocks are content, not definitions, and stay where they are.
 */
export function parseAttachments(rawMd: string): {
  cleanContent: string;
  attachments: ImageAttachment[];
} {
  const kept: string[] = [];
  const definitions = new Map<string, string>();
  let fenced = false;

  for (const line of rawMd.split("\n")) {
    if (FENCE_REGEX.test(line)) fenced = !fenced;
    const match = fenced ? null : line.replace(/\r$/, "").match(FIG_DEF_REGEX);
    if (!match) {
      kept.push(line);
      continue;
    }
    const id = match[1].toLowerCase();
    if (!definitions.has(id)) definitions.set(id, match[2]);
  }

  if (!definitions.size) return { cleanContent: rawMd, attachments: [] };

  const attachments = Array.from(definitions, ([id, dataUrl]) => {
    const alt = rawMd.match(new RegExp(`!\\[([^\\]]*)\\]\\[${id}\\]`, "i"));
    return {
      id,
      name: alt?.[1]?.trim() || id,
      dataUrl,
      byteSize: estimateDataUrlBytes(dataUrl),
    };
  });

  return { cleanContent: kept.join("\n").trimEnd(), attachments };
}

/** Figure ids the text actually points at; only these get published. */
export function referencedIds(markdown: string): Set<string> {
  return new Set(
    Array.from(markdown.matchAll(/\[(fig-\d+)\]/gi), (m) => m[1].toLowerCase()),
  );
}

/**
 * Folds pasted markdown that carries its own image definitions into the current
 * document, renumbering ids that are already taken by a different image.
 */
export function mergeAttachments(
  existing: ImageAttachment[],
  documentText: string,
  pasted: string,
): { text: string; added: ImageAttachment[] } {
  const parsed = parseAttachments(pasted);
  const all = [...existing];
  const added: ImageAttachment[] = [];
  const renames = new Map<string, string>();

  for (const attachment of parsed.attachments) {
    const taken = all.find((a) => a.id === attachment.id);
    if (taken?.dataUrl === attachment.dataUrl) continue;
    let id = attachment.id;
    if (taken || referencedIds(documentText).has(id)) {
      id = getNextFigId(all, `${documentText}\n${parsed.cleanContent}`);
      renames.set(attachment.id, id);
    }
    const next = { ...attachment, id };
    all.push(next);
    added.push(next);
  }

  const text = parsed.cleanContent.replace(
    /\[(fig-\d+)\]/gi,
    (ref, id: string) => {
      const next = renames.get(id.toLowerCase());
      return next ? `[${next}]` : ref;
    },
  );
  return { text, added };
}

export function formatMarkdownWithAttachments(
  cleanContent: string,
  attachments: ImageAttachment[],
): string {
  if (!attachments.length) return cleanContent;
  const defs = attachments
    .map((att) => `[${att.id}]: ${att.dataUrl}`)
    .join("\n");
  const base = cleanContent.trimEnd();
  return base ? `${base}\n\n${defs}\n` : `${defs}\n`;
}

export function getNextFigId(
  existingAttachments: ImageAttachment[],
  markdownContent = "",
): string {
  let highest = 0;
  for (const att of existingAttachments) {
    const num = parseInt(att.id.replace("fig-", ""), 10);
    if (!Number.isNaN(num) && num > highest) highest = num;
  }
  const matches = markdownContent.matchAll(/\[fig-(\d+)\]/g);
  for (const match of matches) {
    const num = parseInt(match[1], 10);
    if (!Number.isNaN(num) && num > highest) highest = num;
  }
  return `fig-${highest + 1}`;
}
