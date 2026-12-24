// Unconstrained on purpose: Workers types merge into the global `Element`, so
// some DOM element types no longer satisfy `extends HTMLElement`.
export function byId<T = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as unknown as T;
}
