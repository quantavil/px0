import { html, raw } from "hono/html";
import css from "../../public/pastes.min.css" with { type: "text" };
import { brandIcon, plusIcon } from "../icons";
import type { Theme } from "../theme";
import { themeHead, themeToggle } from "./theme";

export function pastesPage(theme: Theme) {
  return html`
      <!DOCTYPE html>
      <html lang="en" data-theme="${theme}">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
        ${themeHead(theme)}
        <title>My pastes - px0</title>
        <link rel="icon" type="image/svg+xml" href="/favicon.ico">
        <style>${raw(css)}</style>
      </head>
      <body>
        <header class="topbar">
          <a href="/" class="brand" title="px0">${raw(brandIcon)}</a>
          <div class="topbar-actions">
            ${themeToggle(theme)}
            <a href="/" class="btn-action" title="New Paste" aria-label="New Paste">${raw(plusIcon)}</a>
          </div>
        </header>

        <main class="pastes-main">
          <div class="pastes-head">
            <div>
              <h1>My pastes <span id="pasteCount" class="paste-count"></span></h1>
              <p>Saved from this browser, which keeps the key needed to delete each one.</p>
              <p id="pasteNotice" role="status"></p>
            </div>
            <button type="button" id="deleteAllBtn" class="btn-danger" hidden><span>Delete all</span></button>
          </div>
          <ul id="pasteList" class="paste-grid"></ul>
          <p id="pasteEmpty" class="paste-empty" hidden>No pastes saved in this browser. <a href="/">Write one</a>.</p>
          <noscript><p>This list is stored in your browser and needs JavaScript.</p></noscript>
        </main>
        <script src="/static/pastes-page.js" defer></script>
      </body>
      </html>
    `;
}
