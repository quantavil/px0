import { html, raw } from "hono/html";
import css from "../../public/not-found.min.css" with { type: "text" };
import { brandIcon, plusIcon } from "../icons";
import type { Theme } from "../theme";
import { themeHead, themeToggle } from "./theme";

export function notFoundPage(theme: Theme) {
  return html`
        <!DOCTYPE html>
        <html lang="en" data-theme="${theme}">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
          ${themeHead(theme)}
          <title>404 - Paste Unavailable | px0</title>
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
            <div class="status-code">404</div>
            <h1 class="not-found-title">Paste Unavailable</h1>
            <p class="not-found-subtitle">This paste has expired, self-destructed after reading, or never existed.</p>
          </main>
        </body>
        </html>
      `;
}
