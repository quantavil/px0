import { html, raw } from "hono/html";
import css from "../../public/viewer.min.css" with { type: "text" };
import {
  brandIcon,
  clockSvg,
  copyIcon,
  downloadIcon,
  duplicateIcon,
  flameSvg,
  globeSvg,
  linkIcon,
  lockIcon,
  plusIcon,
  qrIcon,
  rawIcon,
  shareIcon,
  trashIcon,
  wrapIcon,
} from "../icons";
import type { Theme } from "../theme";
import { themeHead, themeToggle } from "./theme";

export function viewerPage({
  theme,
  id,
  ext,
  isEncrypted,
  isBurnAfterRead,
  expiresAtMs,
  ttlLabel,
  renderedHtml,
  safeJsonData,
}: {
  theme: Theme;
  id: string;
  ext: string;
  isEncrypted: boolean;
  isBurnAfterRead: boolean;
  expiresAtMs: number | undefined;
  ttlLabel: string;
  renderedHtml: string;
  safeJsonData: string;
}) {
  return html`
      <!DOCTYPE html>
      <html lang="en" data-theme="${theme}">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
        ${themeHead(theme)}
        <meta name="description" content="Minimalist markdown pastebin with zero-knowledge encryption and burn-after-read.">
        <title>Paste ${id} - px0</title>
        <link rel="icon" type="image/svg+xml" href="/favicon.ico">
        <style>${raw(css)}</style>
      </head>
      <body>
        <header class="topbar viewer-bar">
          <a href="/" class="brand" title="px0">${raw(brandIcon)}</a>
          <div class="paste-meta">
            ${isEncrypted ? html`<span class="badge badge-encrypted" title="Zero-Knowledge Encrypted">${raw(lockIcon)} Encrypted</span>` : html`<span class="badge badge-public" title="Stored unencrypted">${raw(globeSvg)} Plaintext</span>`}
            ${expiresAtMs !== undefined ? html`<span class="badge badge-ttl" id="expiryBadge" title="Time remaining until this paste expires">${raw(clockSvg)} ${ttlLabel}</span>` : ""}
            ${isBurnAfterRead ? html`<span class="badge badge-burn-once" title="This paste self-destructed on view">${raw(flameSvg)} Burned</span>` : ""}
            ${ext ? html`<span class="badge badge-public" title="Shown as source code">.${ext}</span>` : ""}
          </div>

          <div class="topbar-actions">
            ${
              // A burned paste has no working link left to hand out.
              isBurnAfterRead
                ? ""
                : html`<button type="button" class="btn-save" id="copyLinkBtn" title="Copy link" aria-label="Copy link">${raw(linkIcon)}<span class="copy-link-label">Copy link</span></button>
            <button type="button" class="btn-action" id="shareBtn" title="Share" aria-label="Share" hidden>${raw(shareIcon)}</button>
            <button type="button" class="btn-action" id="qrBtn" title="QR code" aria-label="QR code" aria-controls="qrPanel">${raw(qrIcon)}</button>`
            }
            <div id="pasteActions" class="paste-actions" ${isEncrypted ? "hidden" : ""}>
              <button type="button" class="btn-action" id="copyContentBtn" title="Copy Content" aria-label="Copy Content">${raw(copyIcon)}</button>
              <button type="button" class="btn-action" id="downloadBtn" title="Download" aria-label="Download">${raw(downloadIcon)}</button>
              ${
                // /raw serves stored bytes (ciphertext for E2EE); Download covers that case instead.
                isBurnAfterRead || isEncrypted
                  ? ""
                  : html`<a href="/raw/${id}" target="_blank" rel="noopener" class="btn-action" id="rawBtn" title="View Raw" aria-label="View Raw">${raw(rawIcon)}</a>`
              }
              <button type="button" class="btn-action" id="wrapBtn" title="Wrap lines" aria-label="Wrap lines" aria-pressed="false" hidden>${raw(wrapIcon)}</button>
              <button type="button" class="btn-action" id="duplicateBtn" title="Duplicate to editor" aria-label="Duplicate to editor">${raw(duplicateIcon)}</button>
            </div>
            ${
              // Nothing left to delete once it has burned.
              isBurnAfterRead
                ? ""
                : html`<button type="button" id="deleteBtn" class="btn-danger" style="display: none;" title="Delete this paste instantly" aria-label="Delete">${raw(trashIcon)}<span id="deleteLabel">Delete</span></button>`
            }
          </div>
          <div class="topbar-nav">
            ${themeToggle(theme)}
            <a href="/" class="btn-action" title="New Paste" aria-label="New Paste">${raw(plusIcon)}</a>
          </div>
        </header>

        ${isBurnAfterRead ? html`<p class="burn-notice" role="note"><strong>This is the only copy.</strong> It has been deleted from the server, so copy or download it before you leave this page.</p>` : ""}

        ${isBurnAfterRead ? "" : html`<div id="qrPanel" class="qr-panel" role="region" aria-label="QR code" hidden></div>`}

        <main class="viewer-container" aria-label="Paste">
          <h1 class="sr-only">Paste ${id}</h1>
          <div class="viewer-body">
            <div id="output" class="markdown-body">
              ${isEncrypted ? html`<p class="viewer-msg">Decrypting end-to-end encrypted payload in browser…</p>` : raw(renderedHtml)}
            </div>
          </div>
        </main>
        <div id="toast" class="toast" role="status"></div>

        <script id="px0-data" type="application/json" data-encrypted="${isEncrypted ? "true" : "false"}" data-expires-at="${expiresAtMs ?? ""}">${raw(safeJsonData)}</script>
        <script src="/static/viewer.js" defer></script>
      </body>
      </html>
    `;
}
