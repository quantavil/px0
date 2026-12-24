import { html, raw } from "hono/html";
import css from "../../public/landing.min.css" with { type: "text" };
import {
  brandIcon,
  globeSvg,
  helpIcon,
  imageIcon,
  listIcon,
  lockIcon,
  plusIcon,
  saveIcon,
} from "../icons";
import type { Theme } from "../theme";
import { themeHead, themeToggle } from "./theme";

export function landingPage(theme: Theme) {
  return html`
      <!DOCTYPE html>
      <html lang="en" data-theme="${theme}">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content">
        ${themeHead(theme)}
        <meta name="description" content="Minimalist markdown pastebin with zero-knowledge encryption and burn-after-read.">
        <title>px0 - Minimalist Markdown Pastebin</title>
        <link rel="icon" type="image/svg+xml" href="/favicon.ico">
        <style>${raw(css)}</style>
      </head>
      <body>
        <form id="pasteForm">
          <header class="topbar">
            <a href="/" class="brand" title="px0">${raw(brandIcon)}</a>

            <div class="seg view-seg" role="group" aria-label="View">
              <button type="button" id="btnWrite" class="seg-btn" aria-pressed="true">Write</button>
              <button type="button" id="btnSplit" class="seg-btn" aria-pressed="false" aria-controls="previewPane" title="Split view (Ctrl+\)">Split</button>
              <button type="button" id="btnPreview" class="seg-btn" aria-pressed="false" aria-controls="previewPane" title="Preview (Ctrl+E)">Preview</button>
            </div>

            <div class="topbar-actions">
              <button type="button" id="btnUpload" class="btn-action" title="Add an image or open a text file" aria-label="Add image or open file">${raw(imageIcon)}</button>
              <input type="file" id="imageInput" accept="image/png,image/jpeg,image/webp,image/gif,text/*,.md,.markdown,.txt,.log,.json,.js,.mjs,.ts,.tsx,.jsx,.py,.rs,.go,.html,.css,.sh,.c,.h,.cpp,.java,.sql,.yaml,.yml,.toml" multiple class="sr-only" tabindex="-1" aria-hidden="true">
              <button type="button" id="btnPastes" class="btn-action" title="My pastes" aria-label="My pastes" aria-haspopup="dialog">${raw(listIcon)}</button>
              ${themeToggle(theme)}
              <a href="/" id="newPasteLink" class="btn-action" title="New Paste" aria-label="New Paste">${raw(plusIcon)}</a>
            </div>
          </header>

          <main class="writing-main" aria-label="Write a paste">
            <h1 class="sr-only">px0 — minimalist markdown pastebin</h1>

            <div id="editorContainer" class="editor-container">
              <textarea id="content" name="content" autocomplete="off" spellcheck="false" aria-label="Paste content" placeholder="Go ahead, type something…&#10;(markdown or code, or drop a file here)"></textarea>
              <div id="previewPane" class="preview-pane markdown-body" role="region" aria-label="Preview" tabindex="0"></div>
            </div>

            <div id="attachmentsTray" class="attachments-tray" role="group" hidden aria-label="Attached images">
              <span id="attachmentsSummary" class="attachments-summary"></span>
              <div id="attachmentsList" class="attachments-list" role="list"></div>
            </div>

            <div class="statusbar">
              <div class="status-left">
                <span id="charCount" title="0 lines (0 B of 5 MB)">0 lines · 0 B</span>
                <span id="draftContainer" role="status"></span>
                <span id="draftStatus" role="status"></span>
                <span id="uploadStatus" class="upload-status" role="status"></span>
                <span id="saveError" class="save-error" role="alert" title="Dismiss"></span>
              </div>
              <select id="langSelect" class="field-select lang-select" aria-label="Syntax" title="How the paste is displayed">
                <option value="auto" selected>Auto</option>
                <option value="md">Markdown</option>
                <option value="txt">Plain text</option>
                <option value="js">JavaScript</option>
                <option value="ts">TypeScript</option>
                <option value="py">Python</option>
                <option value="rs">Rust</option>
                <option value="go">Go</option>
                <option value="c">C</option>
                <option value="cpp">C++</option>
                <option value="java">Java</option>
                <option value="html">HTML</option>
                <option value="css">CSS</option>
                <option value="json">JSON</option>
                <option value="sh">Shell</option>
                <option value="sql">SQL</option>
                <option value="yaml">YAML</option>
              </select>
            </div>
          </main>

          <footer class="footer-bar">
            <div class="footer-left">
              <div class="mode-seg" role="group" aria-label="Paste mode">
                <label class="seg-option" title="Store as-is — anyone with the link can read it">
                  <input type="radio" name="mode" id="modePlaintext" aria-label="Plaintext" checked>
                  <span class="badge badge-public" id="modePlaintextLabel">${raw(globeSvg)}<span class="seg-full">Plaintext</span><span class="seg-short" aria-hidden="true">Plain</span></span>
                </label>
                <label class="seg-option" title="Encrypted: only people with the complete link can read it">
                  <input type="radio" name="mode" id="e2eeToggle" aria-label="Encrypted">
                  <span class="badge badge-encrypted" id="toggleLabel">${raw(lockIcon)}<span class="seg-full">Encrypted</span><span class="seg-short" aria-hidden="true">Encrypt</span></span>
                </label>
              </div>
              <div id="ttlDropdown">
                <select id="ttlInput" class="field-select" aria-label="Expires after" title="Expires after">
                  <option value="burn">Burn once</option>
                  <option value="1h">1 Hour</option>
                  <option value="1d" selected>1 Day</option>
                  <option value="7d">7 Days</option>
                  <option value="30d">30 Days</option>
                </select>
              </div>
            </div>

            <div class="footer-right">
              <button type="button" class="btn-action" id="btnHelp" popovertarget="helpPopover" title="Privacy, shortcuts and curl" aria-label="Help and privacy">${raw(helpIcon)}</button>
              <button type="submit" id="saveBtn" class="btn-save" title="Save Paste (Ctrl+S)">${raw(saveIcon)}<span>Save</span></button>
            </div>
          </footer>
        </form>

        <div id="helpPopover" class="px-popover help-popover" popover role="dialog" aria-label="Help and privacy">
          <div class="dialog-card">
            <h2>Privacy</h2>
            <p>Encrypted pastes need the complete link to read. Drafts are saved unencrypted on this device.</p>
            <label><input type="checkbox" id="draftPreference" checked> Save drafts on this device</label>
            <h2>Shortcuts</h2>
            <dl>
              <dt><kbd>Ctrl S</kbd></dt><dd>Save paste</dd>
              <dt><kbd>Ctrl E</kbd></dt><dd>Write / preview</dd>
              <dt><kbd>Ctrl \</kbd></dt><dd>Split view</dd>
              <dt><kbd>Ctrl B / I / K</kbd></dt><dd>Bold, italic, link</dd>
            </dl>
            <h2>From a terminal</h2>
            <pre tabindex="0"><code id="curlExample">curl --data-binary @notes.md "/api/paste?ttl=1d"</code></pre>
          </div>
        </div>
        <script src="/static/landing.js" defer></script>
      </body>
      </html>
    `;
}
