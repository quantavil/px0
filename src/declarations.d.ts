// The browser bundle served at /static/preview.js, and its text import in the
// Worker. Declared before "*.js" so this more specific shape wins.
declare module "*/preview.js" {
  const content: string;
  export default content;
  export const renderMarkdown: (
    md: string,
    sanitize?: (html: string) => string,
  ) => string;
  export const renderCode: (source: string, ext: string) => string;
  export const sanitizeOutputHtml: (dirty: string) => string;
}

// Lazy QR renderer: a text import in the Worker, a module in the browser.
declare module "*/qr.js" {
  const content: string;
  export default content;
  export const renderQr: (url: string) => string;
}

declare module "*.js" {
  const content: string;
  export default content;
}

declare module "*.css" {
  const content: string;
  export default content;
}
