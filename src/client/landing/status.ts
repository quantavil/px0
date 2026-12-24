/** A live-region message that can clear itself. */
export function createStatus(node: HTMLElement) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    show(text: string, clearAfterMs = 0) {
      clearTimeout(timer);
      node.textContent = text;
      if (clearAfterMs) {
        timer = setTimeout(() => {
          node.textContent = "";
        }, clearAfterMs);
      }
    },
    clear() {
      clearTimeout(timer);
      node.textContent = "";
    },
  };
}
export type Status = ReturnType<typeof createStatus>;
