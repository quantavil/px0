# px0 - Minimalist Markdown Pastebin with Zero-Knowledge E2EE

`px0` is a high-performance, minimalist Markdown pastebin built for Cloudflare Workers & Bun. It features Zero-Knowledge End-to-End Encryption (E2EE), light and dim themes, GitHub Flavored Markdown rendering with `sugar-high` syntax highlighting, draft autosave, markdown editor shortcuts, customizable expiration, and Burn-After-Read self-destructing pastes.

---

## Key Features

- **Zero-Knowledge E2EE**: Submissions are encrypted client-side using Web Crypto API (`AES-256-GCM`) before reaching the server. The secret decryption key stays in the URL hash fragment (`/#key`) and is **never sent to the server**. Plaintext is the default; E2EE is one tap in the bottom bar.
- **Light and Dim Themes**: Warm light by default, with a soft charcoal option one tap away. The choice is kept in a cookie and rendered by the server, so there is no flash and no inline script.
- **Write / Split / Preview**: Switch views from the top bar (`Ctrl+E`, `Ctrl+\`). Phones get a full-screen Write or Preview.
- **Code Mode**: Pick a syntax (or let it auto-detect) and the link carries an extension, such as `/:id.py`, which shows the paste as highlighted code with line numbers.
- **Sharing**: Copy link, native share and QR code from the viewer and the success dialog, plus duplicate-to-editor.
- **My Pastes**: Pastes created on this device are listed locally and can be revoked.
- **Editorial Typography**: High-legibility serif reading body (`Charter / Georgia`) paired with clean monospace code/editor and system sans chrome.
- **Draft Autosave & Recovery**: Unsaved text automatically debounces to `localStorage`. Reopening or refreshing restores your draft with a one-click `[Discard]` badge; cleared on successful paste creation. Draft saving can be turned off.
- **Markdown Textarea Ergonomics**: Native keyboard helpers without heavy dependencies:
  - `Enter`: Auto-continues bulleted (`- `, `* `) and numbered (`1. `) lists; empty Enter exits list mode.
  - `Ctrl/Cmd+B`: Wraps selected text in `**bold**`.
  - `Ctrl/Cmd+I`: Wraps selected text in `*italic*`.
  - `Ctrl/Cmd+K`: Wraps selected text in `[link](url)`.
- **Live Encoded Byte Counter**: Footer counter tracks lines and live UTF-8 byte payload weight against the 5MB ceiling: `›_ 12 lines (3.4 KB / 5MB)`.
- **Bundled TypeScript Client**: Client-side logic ([src/client/](src/client/)) is written in 100% typed TypeScript and minified via Bun into static JS assets served at `/static/*.js`. Eliminates raw inline script template strings and prevents script-breakout XSS by design.
- **Client-Side Inline WebP Image Compression**: Insert images directly into pastes via toolbar button, file drag-and-drop, clipboard paste (`Ctrl/Cmd+V`), or mobile keyboard insertion (`beforeinput`). Images are compressed natively in the browser via Canvas WebP (bounded to max 1280px, quality 0.65) and embedded as clean Markdown reference links (`![filename][fig-N]`). Eliminates third-party backend proxies and preserves E2EE security without leaking images to external hosts.
- **Burn-After-Read Self-Destruct**: A `Burn once` paste is destroyed by the first explicit reveal (a `POST`, atomic in a Durable Object). Link previews, `HEAD` requests, prefetchers and other sites cannot consume it.
- **Download as Markdown**: Every paste view offers a Download button that saves the content as `<id>.md`. Works on E2EE pastes by writing the text decrypted in the browser.
- **CLI-Friendly Creation**: `POST /api/paste` accepts raw binary/text payloads as well as JSON, so a file can be piped straight from a terminal without escaping:
  ```bash
  curl -sX POST --data-binary @notes.md "https://px0.iyzi.workers.dev/api/paste?ttl=1d"
  curl -s https://px0.iyzi.workers.dev/<id>                  # plain text back
  curl -s "https://px0.iyzi.workers.dev/raw/<id>?confirm=1"  # reveal a burn paste
  ```
  Without `ttl`, API pastes last 30 days.
- **Flexible Expiration Options**: Choose the lifetime in the bottom bar:
  - `Burn once`
  - `1 Hour` | `1 Day` (Default) | `7 Days` | `30 Days`
- **Expiry Countdown**: Every paste view shows a live `Xd Xh left` countdown badge tracking time until the paste expires.
- **Instant Delete**: Creators receive a client-side delete token stored in `localStorage` allowing permanent deletion via `DELETE /api/paste/:id` using the secure `X-Delete-Token` header. The server stores only a hash of it.
- **Hardened Security**: Strict `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store` on paste responses, and rate limiting (30 requests / minute per IP).

---

## Tech Stack

- **Runtime**: [Bun](https://bun.sh) & [Cloudflare Workers](https://workers.cloudflare.com)
- **Web Framework**: [Hono](https://hono.dev)
- **Client Scripting**: Native TypeScript (`src/client/`) bundled via `bun build`
- **Linter & Formatter**: [Biome](https://biomejs.dev)
- **Markdown Engine**: [marked](https://marked.js.org)
- **Syntax Highlighter**: [sugar-high](https://github.com/huozhi/sugar-high)
- **Storage**: SQLite-backed Durable Objects, one per paste
- **Sanitizers**: DOMPurify (browser) and sanitize-html (Worker), sharing one policy in `src/sanitize-policy.ts`
- **QR codes**: [uqr](https://github.com/unjs/uqr)
- **Encryption**: Web Crypto API (`AES-GCM` 256-bit)
- **Testing**: [Playwright](https://playwright.dev) browser tests & Bun Test

---

## Getting Started

### Installation

```bash
# Clone the repository
git clone https://github.com/quantavil/px0.git
cd px0

# Install dependencies
bun install
```

### Local Development

```bash
bun run dev        # builds, then serves on http://localhost:3000
```

`public/` is generated and not committed. `bun run dev`, `test`, `test:worker`, `test:e2e` and `wrangler deploy` all build it first.

---

## Testing & Quality Assurance

```bash
bun run check        # TypeScript
bun run lint         # Biome
bun run test         # unit and integration tests
bun run test:worker  # real workerd checks through Miniflare
bun run test:e2e     # Playwright browser tests
```

Use the Bun version in `package.json` (`packageManager`). After changing `wrangler.json`, run `bunx wrangler types` and commit `worker-configuration.d.ts`.

---

## Deployment (Cloudflare Workers)

The Worker stores each paste in its own SQLite-backed Durable Object. The bindings and migration are already in `wrangler.json`.

```bash
bunx wrangler login   # once
bun run deploy
```

---

## License

MIT License.
