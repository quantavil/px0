import { html, raw } from "hono/html";
import css from "../../public/not-found.min.css" with { type: "text" };
import { brandIcon, flameSvg, plusIcon } from "../icons";
import type { Theme } from "../theme";
import { themeHead, themeToggle } from "./theme";

export function burnPage({
  theme,
  id,
  ext,
  isEncrypted,
}: {
  theme: Theme;
  id: string;
  ext: string;
  isEncrypted: boolean;
}) {
  return html`
        <!DOCTYPE html>
        <html lang="en" data-theme="${theme}">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
          ${themeHead(theme)}
          <title>Burn-After-Read Paste | px0</title>
          <link rel="icon" type="image/svg+xml" href="/favicon.ico">
          <style>${raw(css)}</style>
        </head>
        <body>
          <header class="topbar">
            <a href="/" class="brand" title="px0 homepage">${raw(brandIcon)}</a>
            <div class="topbar-actions">
              ${themeToggle(theme)}
              <a href="/" class="btn-action" title="New Paste" aria-label="New Paste">${raw(plusIcon)}</a>
            </div>
          </header>
          <main class="not-found-wrapper">
            <div class="status-icon">${raw(flameSvg)}</div>
            <h1 class="not-found-title">Burn-After-Read Paste</h1>
            <p class="not-found-subtitle">This paste can be viewed once. Revealing it deletes it from the server, so be ready to copy what you need.</p>
            <form id="revealForm" method="post" action="/${id}${ext ? `.${ext}` : ""}" data-encrypted="${isEncrypted ? "true" : "false"}">
              <button type="submit" id="revealBtn" class="btn-danger">${raw(flameSvg)}<span>Reveal & Self-Destruct</span></button>
            </form>
            <p id="revealNote" class="reveal-note" role="alert"></p>
          </main>
          <script src="/static/viewer.js" defer></script>
        </body>
        </html>
      `;
}
