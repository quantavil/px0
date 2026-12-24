// Markdown textarea helpers. The transforms are pure so they can be unit tested.
export interface Edit {
  from: number;
  to: number;
  insert: string;
  selectFrom: number;
  selectTo: number;
}

export function wrapEdit(
  value: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder: string,
): Edit {
  const selected = value.slice(start, end) || placeholder;
  return {
    from: start,
    to: end,
    insert: `${before}${selected}${after}`,
    selectFrom: start + before.length,
    selectTo: start + before.length + selected.length,
  };
}

export function isInsideFence(value: string, index: number): boolean {
  const fences = value.slice(0, index).match(/^ {0,3}(?:```|~~~)/gm);
  return (fences?.length ?? 0) % 2 === 1;
}

/** Enter inside a list: continue it, or leave it when the item is empty. */
export function listEdit(
  value: string,
  start: number,
  end: number,
): Edit | null {
  const lineStart = start === 0 ? 0 : value.lastIndexOf("\n", start - 1) + 1;
  if (isInsideFence(value, lineStart)) return null;

  const head = value.slice(lineStart, start);
  const match = head.match(/^(\s*)([-*+]|\d+\.)\s+(\[[ xX]\]\s+)?(.*)$/);
  if (!match) return null;

  const [, indent, marker, task, content] = match;
  const nextBreak = value.indexOf("\n", end);
  const tail = value.slice(end, nextBreak === -1 ? value.length : nextBreak);

  if (!content.trim() && !tail.trim()) {
    return {
      from: lineStart,
      to: end + tail.length,
      insert: "",
      selectFrom: lineStart,
      selectTo: lineStart,
    };
  }

  const next = marker.endsWith(".")
    ? `${Number.parseInt(marker, 10) + 1}.`
    : marker;
  const insert = `\n${indent}${next} ${task ? "[ ] " : ""}`;
  const caret = start + insert.length;
  return { from: start, to: end, insert, selectFrom: caret, selectTo: caret };
}

export function replaceRange(
  textarea: HTMLTextAreaElement,
  from: number,
  to: number,
  insert: string,
) {
  textarea.focus();
  textarea.setSelectionRange(from, to);
  if (from === to && !insert) return;
  // insertText keeps the native undo stack; setRangeText and .value do not.
  const command = insert ? "insertText" : "delete";
  if (!document.execCommand(command, false, insert)) {
    textarea.setRangeText(insert, from, to, "end");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

export function applyEdit(textarea: HTMLTextAreaElement, edit: Edit) {
  replaceRange(textarea, edit.from, edit.to, edit.insert);
  textarea.setSelectionRange(edit.selectFrom, edit.selectTo);
}
