/** The lazily loaded renderer bundle (marked, sugar-high, DOMPurify). */
export interface PreviewModule {
  renderMarkdown(markdown: string): string;
  renderCode(source: string, ext: string): string;
}

export async function loadPreviewModule(): Promise<PreviewModule> {
  const module: unknown = await import("/static/preview.js");
  return module as PreviewModule;
}
