import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { hashToken, type PasteRecord } from "./paste-store";

export { PasteStore } from "./paste-store";

import landingJs from "../public/landing.js" with { type: "text" };
import pastesPageJs from "../public/pastes-page.js" with { type: "text" };
import previewJs from "../public/preview.js" with { type: "text" };
import qrJs from "../public/qr.js" with { type: "text" };
import themeJs from "../public/theme.js" with { type: "text" };
import viewerJs from "../public/viewer.js" with { type: "text" };
import { formatTimeLeft } from "./client/shared";
import { faviconSvg } from "./icons";
import { renderCode, renderMarkdown } from "./server-renderer";
import { parseTheme, THEME_COOKIE, type Theme } from "./theme";
import {
  ENC_PREFIX,
  generateShortId,
  getTtlSeconds,
  MAX_PASTE_BYTES,
  TTL_MAP,
} from "./utils";
import { burnPage } from "./views/burn";
import { landingPage } from "./views/landing";
import { notFoundPage } from "./views/not-found";
import { pastesPage } from "./views/pastes";
import { viewerPage } from "./views/viewer";

type AppContext = Context<{ Bindings: Env }>;

function storeStub(id: string, env: Env) {
  if (!env.PASTE_STORE) throw new Error("Paste storage binding unavailable");
  return env.PASTE_STORE.get(env.PASTE_STORE.idFromName(id));
}

// Single source of truth for paste IDs: exactly what generateShortId(12) issues.
export const PASTE_ID_RE = /^[A-Za-z0-9_-]{12}$/;
// `/:id` with an optional `.ext` that asks for a code view.
const SLUG_RE = /^([A-Za-z0-9_-]{12})(?:\.([a-z0-9]{1,12}))?$/;

// In-memory limiter (30/min/IP); fallback when the native binding is absent.
export const rateLimitMap = new Map<
  string,
  { count: number; resetAt: number }
>();
const MAX_RATE_LIMIT_ENTRIES = 2000;

export function pruneRateLimitMap(
  now: number,
  map: Map<string, { count: number; resetAt: number }> = rateLimitMap,
) {
  if (map.size > 200) {
    for (const [ip, record] of map.entries()) {
      if (now > record.resetAt) {
        map.delete(ip);
      }
    }
  }
  // Hard cap to prevent unbounded memory growth under high IP churn
  if (map.size > MAX_RATE_LIMIT_ENTRIES) {
    const excess = map.size - MAX_RATE_LIMIT_ENTRIES;
    let count = 0;
    for (const ip of map.keys()) {
      map.delete(ip);
      if (++count >= excess) break;
    }
  }
}

export function isRateLimited(
  ip: string,
  limit = 30,
  windowMs = 60000,
  map: Map<string, { count: number; resetAt: number }> = rateLimitMap,
): boolean {
  const now = Date.now();
  pruneRateLimitMap(now, map);
  const record = map.get(ip);
  if (!record || now > record.resetAt) {
    map.set(ip, { count: 1, resetAt: now + windowMs });
    return false;
  }
  record.count++;
  return record.count > limit;
}

// Prefers the native binding when provisioned, else in-memory (see above).
export async function checkRateLimit(
  env: Env | undefined,
  ip: string,
): Promise<boolean> {
  const limiter = env?.PASTE_RATE_LIMITER;
  if (limiter) {
    try {
      const { success } = await limiter.limit({ key: ip });
      return !success;
    } catch {
      // Fall through to in-memory on binding errors.
    }
  }
  return isRateLimited(ip);
}

const app = new Hono<{ Bindings: Env }>();

// Global Security Middleware
app.use("*", async (c, next) => {
  await next();
  c.header("X-Frame-Options", "DENY");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  // Unlisted pastes still get crawled once linked publicly; only / should be findable.
  if (c.req.path !== "/") c.header("X-Robots-Tag", "noindex, nofollow");
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none';",
  );
  c.header(
    "Permissions-Policy",
    "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  );
  c.header("Cross-Origin-Opener-Policy", "same-origin");
});

// Graceful 500s on storage or network blips.
app.onError((err, c) => {
  console.error("px0 unhandled error:", err);
  const accept = c.req.header("accept") || "";
  if (accept.includes("application/json") || c.req.path.startsWith("/api/")) {
    return c.json({ error: "Internal server error" }, 500);
  }
  return c.text("Internal server error", 500);
});

// Favicon Route (SVG Bolt Icon)
app.get("/favicon.ico", (c) => {
  return c.body(faviconSvg, 200, { "Content-Type": "image/svg+xml" });
});

// Public scripts may revalidate; private paste responses remain no-store.
for (const [path, script] of [
  ["landing", landingJs],
  ["viewer", viewerJs],
  ["pastes-page", pastesPageJs],
  ["preview", previewJs],
  ["qr", qrJs],
  ["theme", themeJs],
]) {
  let etagPromise: Promise<string> | undefined;
  app.get(`/static/${path}.js`, async (c) => {
    etagPromise ??= crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(script))
      .then(
        (bytes) =>
          `"${Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("")}"`,
      );
    const etag = await etagPromise;
    const headers = {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, no-cache",
      ETag: etag,
    };
    const matches = c.req
      .header("if-none-match")
      ?.split(",")
      .some(
        (value) =>
          value.trim().replace(/^W\//, "") === etag || value.trim() === "*",
      );
    if (matches) return c.body(null, 304, headers);
    return c.body(script, 200, headers);
  });
}

// HTML carries the reader's theme, so shared caches must key on the cookie.
function themeOf(c: AppContext): Theme {
  c.header("Vary", "Cookie", { append: true });
  return parseTheme(getCookie(c, THEME_COOKIE));
}

const notFound = (c: AppContext, headers?: Record<string, string>) =>
  c.html(notFoundPage(themeOf(c)), 404, headers);

// 1. Landing Page Route
app.get("/", (c) => {
  return c.html(landingPage(themeOf(c)));
});

// Pastes made in this browser; the list itself lives in localStorage.
app.get("/pastes", (c) => c.html(pastesPage(themeOf(c))));

// Bulk delete, so "Delete all" costs one rate-limit hit per batch.
const MAX_BULK_DELETE = 25;
app.post(
  "/api/pastes/delete",
  bodyLimit({
    maxSize: 8 * 1024,
    onError: (c) => c.json({ error: "Request body too large" }, 413),
  }),
  async (c) => {
    const ip = c.req.header("cf-connecting-ip") || "127.0.0.1";
    if (await checkRateLimit(c.env, ip)) {
      return c.json(
        { error: "Rate limit exceeded. Please try again later." },
        429,
      );
    }
    let body: { pastes?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const pastes = body?.pastes;
    if (!Array.isArray(pastes) || pastes.length > MAX_BULK_DELETE) {
      return c.json({ error: `Send 1-${MAX_BULK_DELETE} pastes` }, 400);
    }
    const gone: string[] = [];
    await Promise.all(
      pastes.map(async (item) => {
        const { id, token } = item ?? {};
        if (typeof id !== "string" || typeof token !== "string") return;
        // An ID this server never issues cannot exist on it.
        const result = PASTE_ID_RE.test(id)
          ? await storeStub(id, c.env).destroy(token)
          : "missing";
        if (result !== "denied") gone.push(id);
      }),
    );
    return c.json({ gone });
  },
);

// Bound wire bytes separately: JSON escaping can expand each content byte sixfold.
app.use(
  "/api/paste",
  bodyLimit({
    maxSize: MAX_PASTE_BYTES * 6 + 1024,
    onError: (c) => c.json({ error: "Request body too large" }, 413),
  }),
);

// 2. Submit Paste API
app.post("/api/paste", async (c) => {
  const clientIp = c.req.header("cf-connecting-ip") || "127.0.0.1";
  if (await checkRateLimit(c.env, clientIp)) {
    return c.json(
      { error: "Rate limit exceeded. Please try again later." },
      429,
    );
  }

  // Accept raw bodies too so `curl` users skip JSON escaping; match the
  // media type exactly so lookalikes (e.g. json-patch+json) miss the JSON path.
  const rawContentType =
    c.req.header("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  const isJson = rawContentType === "application/json";

  let content: unknown;
  let ttl: unknown;
  let encrypted = false;

  if (isJson) {
    let body: { content?: unknown; ttl?: unknown; encrypted?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    ({ content, ttl } = body || {});
    encrypted = body?.encrypted === true;
  } else if (rawContentType === "multipart/form-data") {
    // `curl -F file=@notes.md`: store the file, not the multipart envelope.
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: "Invalid form body" }, 400);
    }
    const entry: unknown = form.get("file") ?? form.get("content");
    content = entry instanceof Blob ? await entry.text() : entry;
    ttl = form.get("ttl") ?? c.req.query("ttl");
  } else {
    content = await c.req.text();
    ttl = c.req.query("ttl");
  }

  if (typeof content !== "string" || content.trim().length === 0) {
    return c.json({ error: "Content required" }, 400);
  }
  // Lone surrogates can't be stored faithfully.
  const value = content.toWellFormed();

  if (new TextEncoder().encode(value).byteLength > MAX_PASTE_BYTES) {
    return c.json({ error: "Paste size exceeds 5MB limit" }, 413);
  }

  const selectedTtl = typeof ttl === "string" ? ttl : "30d";
  if (selectedTtl !== "burn" && !Object.hasOwn(TTL_MAP, selectedTtl)) {
    return c.json({ error: "Invalid TTL option" }, 400);
  }
  if (encrypted && !value.startsWith(ENC_PREFIX)) {
    return c.json({ error: "Invalid encrypted payload" }, 400);
  }
  const burn = selectedTtl === "burn";
  const ttlSeconds = burn ? 86400 : getTtlSeconds(selectedTtl);
  const deleteToken = generateShortId(16);
  const expiresAtMs = Date.now() + ttlSeconds * 1000;
  const paste = {
    value,
    burn,
    encrypted,
    deleteTokenHash: await hashToken(deleteToken),
    expiresAtMs,
  };
  let id = "";
  for (let attempt = 0; attempt < 4 && !id; attempt++) {
    const candidate = generateShortId(12);
    if (await storeStub(candidate, c.env).create(paste)) id = candidate;
  }
  if (!id) return c.json({ error: "ID collision, please retry" }, 503);

  const expiresAt = new Date(expiresAtMs).toISOString();
  // Raw-body callers get a pipeable URL; the header states the plaintext
  // posture (all crypto lives in the browser client, curl has none).
  return isJson
    ? c.json({ id, deleteToken, expiresAt })
    : c.text(`${new URL(c.req.url).origin}/${id}\n`, 200, {
        "X-Px0-Storage": "plaintext",
        "X-Px0-Delete-Token": deleteToken,
        "X-Px0-Expires-At": expiresAt,
      });
});

// 3. Delete Paste API (instant, regardless of TTL)
app.delete("/api/paste/:id", async (c) => {
  // Same budget as creation (id knowledge is the only credential here).
  if (
    await checkRateLimit(c.env, c.req.header("cf-connecting-ip") || "127.0.0.1")
  ) {
    return c.json(
      { error: "Rate limit exceeded. Please try again later." },
      429,
    );
  }
  const id = c.req.param("id");
  if (!PASTE_ID_RE.test(id)) {
    return c.json({ error: "Paste not found" }, 404);
  }
  // Header preferred (query strings linger in history/logs); query kept for compat.
  const providedToken =
    c.req.header("x-delete-token") || c.req.query("token") || "";

  const result = await storeStub(id, c.env).destroy(providedToken);
  if (result === "missing") return c.json({ error: "Paste not found" }, 404);
  if (result === "denied")
    return c.json({ error: "Unauthorized: Invalid delete token" }, 401);
  return c.json({ ok: true });
});

const NO_STORE = { "Cache-Control": "no-store" };
const GONE_TEXT = "Paste Expired or Not Found";

// Speculative loads must never consume a burn paste.
function isSpeculative(c: AppContext): boolean {
  const purpose =
    `${c.req.header("purpose")} ${c.req.header("sec-purpose")}`.toLowerCase();
  return purpose.includes("prefetch") || purpose.includes("prerender");
}

// Another site's link, image or form must not destroy a paste. Clients that
// send no Sec-Fetch-Site (curl, old browsers) are allowed. Origin is useless
// here: it is "null" under `Referrer-Policy: no-referrer`.
function isFromAnotherSite(c: AppContext): boolean {
  const site = c.req.header("sec-fetch-site");
  return site === "cross-site" || site === "same-site";
}

// Browsers always list text/html. Command-line tools get the text itself.
function wantsPlainText(c: AppContext): boolean {
  const accept = c.req.header("accept")?.toLowerCase() ?? "";
  if (accept.includes("text/html")) return false;
  if (accept.includes("text/plain")) return true;
  return /^(?:curl|wget|httpie|xh)\//i.test(c.req.header("user-agent") ?? "");
}

function burnWarning(c: AppContext, id: string) {
  return c.text(
    `This is a Burn-After-Read paste. Accessing it will permanently destroy it.\nTo view and self-destruct, open ${new URL(c.req.url).origin}/raw/${id}?confirm=1\n`,
    200,
    NO_STORE,
  );
}

function plainText(c: AppContext, value: string) {
  return c.text(value, 200, {
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...NO_STORE,
  });
}

function renderViewer(
  id: string,
  ext: string,
  record: PasteRecord,
  expiresAtMs: number | undefined,
  theme: Theme,
) {
  let renderedHtml = "";
  if (!record.encrypted) {
    // Same renderer as live preview / decrypted pastes: identical HTML everywhere.
    renderedHtml =
      ext && ext !== "md"
        ? renderCode(record.value, ext)
        : renderMarkdown(record.value);
  }
  const safeJsonData = JSON.stringify(record.value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\//g, "\\u002f");

  return viewerPage({
    theme,
    id,
    ext,
    isEncrypted: record.encrypted,
    isBurnAfterRead: record.burn,
    expiresAtMs,
    ttlLabel:
      expiresAtMs !== undefined ? formatTimeLeft(expiresAtMs - Date.now()) : "",
    renderedHtml,
    safeJsonData,
  });
}

// 4. Render View Route. GET never consumes a burn paste.
app.get("/:slug", async (c) => {
  const [, id, ext = ""] = SLUG_RE.exec(c.req.param("slug")) ?? [];
  if (!id) return notFound(c);
  const record = await storeStub(id, c.env).read();
  c.header("Vary", "Accept, User-Agent");
  if (!record) {
    return wantsPlainText(c) ? c.text(GONE_TEXT, 404) : notFound(c);
  }
  if (wantsPlainText(c)) {
    return record.burn ? burnWarning(c, id) : plainText(c, record.value);
  }
  // Private + unlisted: never let an edge cache re-serve.
  if (record.burn) {
    return c.html(
      burnPage({ theme: themeOf(c), id, ext, isEncrypted: record.encrypted }),
      200,
      NO_STORE,
    );
  }
  return c.html(
    renderViewer(id, ext, record, record.expiresAtMs, themeOf(c)),
    200,
    NO_STORE,
  );
});

// 5. Burn reveal: the only HTML path that destroys a paste.
app.post("/:slug", async (c) => {
  const [, id, ext = ""] = SLUG_RE.exec(c.req.param("slug")) ?? [];
  if (!id) return notFound(c);
  if (isFromAnotherSite(c)) {
    return c.text("Open the paste link directly to reveal it.", 403, NO_STORE);
  }
  const record = await storeStub(id, c.env).read();
  if (!record) return notFound(c, NO_STORE);
  if (!record.burn) return c.redirect(`/${c.req.param("slug")}`, 303);

  // Render first: if that fails or runs out of CPU, the paste survives.
  const page = renderViewer(id, ext, record, undefined, themeOf(c));
  if (!(await storeStub(id, c.env).consume())) {
    return notFound(c, NO_STORE);
  }
  return c.html(page, 200, NO_STORE);
});

// 6. View Raw Route
app.get("/raw/:id", async (c) => {
  const id = c.req.param("id");
  if (!PASTE_ID_RE.test(id)) return c.text(GONE_TEXT, 404);
  const record = await storeStub(id, c.env).read();
  if (!record) return c.text(GONE_TEXT, 404);

  if (!record.burn) return plainText(c, record.value);

  // HEAD is dispatched through this GET handler but must not destroy anything.
  if (
    c.req.query("confirm") !== "1" ||
    c.req.method === "HEAD" ||
    isSpeculative(c)
  ) {
    return burnWarning(c, id);
  }
  if (isFromAnotherSite(c)) {
    return c.text("Open the paste link directly to reveal it.", 403, NO_STORE);
  }
  const consumed = await storeStub(id, c.env).consume();
  if (!consumed) return c.text(GONE_TEXT, 404, NO_STORE);
  return plainText(c, consumed.value);
});

export default app;
