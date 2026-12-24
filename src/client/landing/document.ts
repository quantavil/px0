import {
  formatMarkdownWithAttachments,
  type ImageAttachment,
  parseAttachments,
  referencedIds,
} from "../attachments";

/**
 * The paste being written: textarea text plus the images it can reference.
 * Images stay in memory after their reference is removed so Undo restores them,
 * but only referenced ones are ever published.
 */
export function createDocument(textarea: HTMLTextAreaElement) {
  let attachments: ImageAttachment[] = [];
  const dismissed = new Set<string>();
  const listeners: (() => void)[] = [];
  let generation = 0;

  const listed = () => {
    const used = referencedIds(textarea.value);
    return attachments
      .map((attachment) => ({ attachment, used: used.has(attachment.id) }))
      .filter((entry) => entry.used || !dismissed.has(entry.attachment.id));
  };
  const serialise = (entries: { attachment: ImageAttachment }[]) =>
    formatMarkdownWithAttachments(
      textarea.value,
      entries.map((entry) => entry.attachment),
    );
  const changed = () => {
    for (const listener of listeners) listener();
  };

  return {
    textarea,
    changed,
    listed,
    get attachments() {
      return attachments;
    },
    /** Bumped when the whole document is replaced; cancels in-flight uploads. */
    get generation() {
      return generation;
    },
    onChange(listener: () => void) {
      listeners.push(listener);
    },
    add(...added: ImageAttachment[]) {
      attachments.push(...added);
    },
    dismiss(id: string) {
      dismissed.add(id);
    },
    publishText: () => serialise(listed().filter((entry) => entry.used)),
    draftText: () => serialise(listed()),
    load(markdown: string) {
      generation++;
      const parsed = parseAttachments(markdown);
      textarea.value = parsed.cleanContent;
      attachments = parsed.attachments;
      dismissed.clear();
      changed();
    },
    /** Moves image definitions out of text that arrived in one piece. */
    extractInline() {
      if (!/data:image\//i.test(textarea.value)) return;
      const parsed = parseAttachments(textarea.value);
      if (!parsed.attachments.length) return;
      for (const next of parsed.attachments) {
        if (!attachments.some((a) => a.id === next.id)) attachments.push(next);
      }
      textarea.value = parsed.cleanContent;
    },
  };
}
export type PasteDocument = ReturnType<typeof createDocument>;
