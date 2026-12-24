import { beforeEach, describe, expect, test } from "bun:test";
import { formatTimeLeft } from "../src/client/shared";
import { renderMarkdown, sanitizeOutputHtml } from "../src/server-renderer";
import {
  bytesToBase64,
  bytesToBase64Url,
  decodeBase64Url,
  generateShortId,
  getTtlSeconds,
  MAX_PASTE_BYTES,
  sanitizeHtml,
  THIRTY_DAYS_IN_SECONDS,
} from "../src/utils";
import app, { pruneRateLimitMap, rateLimitMap } from "./local-app";

describe("Pastebin Core Utilities & Security", () => {
  test("generateShortId produces 8-character URL-safe string", () => {
    const id = generateShortId(8);
    expect(id).toHaveLength(8);
    expect(id).toMatch(/^[A-Za-z0-9\-_]+$/);
  });

  test("sanitizeHtml escapes raw HTML tags to prevent XSS", () => {
    const maliciousInput =
      '<script>alert("XSS")</script><iframe src="evil.com"></iframe>';
    const sanitized = sanitizeHtml(maliciousInput);

    expect(sanitized).not.toContain("<script>");
    expect(sanitized).not.toContain("<iframe>");
    expect(sanitized).toContain("&lt;script&gt;");
    expect(sanitized).toContain("&lt;iframe");
  });

  test("decodeBase64Url correctly restores padding for unpadded 43-character base64url keys", () => {
    const unpaddedKey = "UaZD6h08SrC744sIl_dxgGbTsXaNkSQ8u1PMqRlMB54";
    expect(() => decodeBase64Url(unpaddedKey)).not.toThrow();
    const decoded = decodeBase64Url(unpaddedKey);
    expect(decoded.length).toBe(32);
  });

  test("bytesToBase64 and bytesToBase64Url encode Uint8Array without stack overflow", () => {
    const data = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
    expect(bytesToBase64(data)).toBe("SGVsbG8=");
    expect(bytesToBase64Url(data)).toBe("SGVsbG8");

    // Test large byte array chunk safety
    const largeData = new Uint8Array(100000);
    expect(() => bytesToBase64(largeData)).not.toThrow();
  });

  test("THIRTY_DAYS_IN_SECONDS matches exactly 30 days", () => {
    expect(THIRTY_DAYS_IN_SECONDS).toBe(30 * 24 * 60 * 60);
    expect(THIRTY_DAYS_IN_SECONDS).toBe(2592000);
  });

  test("MAX_PASTE_BYTES is 5MB", () => {
    expect(MAX_PASTE_BYTES).toBe(5 * 1024 * 1024);
  });

  test("getTtlSeconds correctly converts expiration keys to seconds", () => {
    expect(getTtlSeconds("15m")).toBe(900);
    expect(getTtlSeconds("1h")).toBe(3600);
    expect(getTtlSeconds("1d")).toBe(86400);
    expect(getTtlSeconds("30d")).toBe(2592000);
    expect(getTtlSeconds("invalid")).toBe(2592000); // defaults to 30d
  });
});

describe("Client Shared Utilities & Post-Sanitizer", () => {
  test("sanitizeOutputHtml strips inline event handlers and dangerous URIs", () => {
    const maliciousHtml =
      '<a href="javascript:alert(1)" onclick="alert(2)">Click</a><img src="x" onerror="alert(3)">';
    const cleaned = sanitizeOutputHtml(maliciousHtml);
    expect(cleaned).not.toContain('href="javascript:alert(1)"');
    expect(cleaned).not.toContain("onclick=");
    expect(cleaned).not.toContain("onerror=");
  });

  test("sanitizeOutputHtml strips handlers separated by / instead of whitespace", () => {
    // HTML accepts `/` as an attribute separator, so `<img/onerror=…>` used to
    // survive a whitespace-only match.
    const cleaned = sanitizeOutputHtml('<img/src="x"/onerror="alert(1)">');
    expect(cleaned).not.toContain("onerror");
  });

  test("renderMarkdown converts headings, lists, task lists, and strikethroughs", () => {
    const md =
      "# Title\n\n- [ ] Todo item\n- [x] Done item\n- Normal bullet\n\n1. Numbered item\n\n~~strikethrough~~";
    const parsed = renderMarkdown(md);
    expect(parsed).toContain('<h1 id="md-title">Title</h1>');
    expect(parsed).toContain('type="checkbox"');
    expect(parsed).toContain("checked");
    expect(parsed).toContain("Normal bullet");
    expect(parsed).toContain("<ol>");
    expect(parsed).toContain("<del>strikethrough</del>");
  });

  test("renderMarkdown does not double-escape quotes in code block highlighting", () => {
    const md = '```js\nconst str = "hello";\n```';
    const parsed = renderMarkdown(md);
    expect(parsed).toContain('class="sh__token--string"');
    expect(parsed).not.toContain("&amp;quot;");
  });

  // The live preview, the server render and the decrypted-paste render must
  // all come from one renderer; previously E2EE pastes went through a
  // hand-rolled parser that could not render tables at all.
  test("renderMarkdown renders GFM tables (regression: E2EE pastes lost them)", () => {
    const parsed = renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |");
    expect(parsed).toContain("<table>");
    expect(parsed).toContain("<th>a</th>");
    expect(parsed).toContain("<td>2</td>");
  });

  test("renderMarkdown neutralizes javascript: links and inline handlers", () => {
    const parsed = renderMarkdown(
      '[x](javascript:alert(1))\n\n<img src="y" onerror="alert(2)">',
    );
    expect(parsed).not.toContain("javascript:alert(1)");
    expect(parsed).not.toContain("onerror=");
  });

  test("formatTimeLeft renders remaining paste lifetime in days/hours/minutes", () => {
    const MIN = 60000;
    const HOUR = 60 * MIN;
    const DAY = 24 * HOUR;
    expect(formatTimeLeft(2 * DAY + 5 * HOUR + 30 * MIN)).toBe("2d 5h left");
    expect(formatTimeLeft(12 * HOUR + 7 * MIN)).toBe("12h 7m left");
    expect(formatTimeLeft(45 * MIN)).toBe("45m left");
    expect(formatTimeLeft(30 * 1000)).toBe("<1m left");
    expect(formatTimeLeft(0)).toBe("expired");
    expect(formatTimeLeft(-5000)).toBe("expired");
  });
});

describe("Hono Security & Route Handlers", () => {
  beforeEach(() => {
    rateLimitMap.clear();
  });
  test("Global middleware sets security headers on all routes", async () => {
    const res = await app.request("/");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    const csp = res.headers.get("Content-Security-Policy") || "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  test("GET /favicon.ico returns SVG icon with 200 OK", async () => {
    const res = await app.request("/favicon.ico");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
    const text = await res.text();
    expect(text).toContain("<svg");
  });

  test("GET /static/landing.js returns minified client landing script with 200 OK", async () => {
    const res = await app.request("/static/landing.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/javascript");
    expect(res.headers.get("Cache-Control")).toContain("no-cache");
    const jsText = await res.text();
    expect(jsText.length).toBeGreaterThan(100);
    // The editor bundle stays light: parsers and QR are loaded on demand.
    expect(jsText.length).toBeLessThan(40000);
    expect(jsText).not.toContain("DOMPurify");
  });

  test("GET /static/viewer.js returns minified client viewer script with 200 OK", async () => {
    const res = await app.request("/static/viewer.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/javascript");
    expect(res.headers.get("Cache-Control")).toContain("no-cache");
    const jsText = await res.text();
    expect(jsText.length).toBeGreaterThan(100);
    expect(jsText.length).toBeLessThan(18000);
    expect(jsText).not.toContain("DOMPurify");
  });

  test("GET /static/preview.js returns minified client preview script with 200 OK", async () => {
    const res = await app.request("/static/preview.js");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/javascript");
    expect(res.headers.get("Cache-Control")).toContain("no-cache");
    const jsText = await res.text();
    expect(jsText.length).toBeGreaterThan(100);
  });

  test("SSR templates serve minified inline CSS without comments and whitespace", async () => {
    // 1. Landing route
    const res = await app.request("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
    expect(styleMatch).toBeTruthy();
    const css = styleMatch?.[1] ?? "";
    expect(css).not.toContain("/*");
    expect(css).not.toContain("  ");
    expect(css.length).toBeGreaterThan(1000);

    // 2. Viewer route
    const createRes = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "test minified css" }),
    });
    const { id } = (await createRes.json()) as { id: string };
    const viewRes = await app.request(`/${id}`);
    expect(viewRes.status).toBe(200);
    const viewHtml = await viewRes.text();
    const viewStyleMatch = viewHtml.match(/<style>([\s\S]*?)<\/style>/);
    expect(viewStyleMatch).toBeTruthy();
    const viewCss = viewStyleMatch?.[1] ?? "";
    expect(viewCss).not.toContain("/*");
    expect(viewCss).not.toContain("  ");
    expect(viewCss.length).toBeGreaterThan(1000);

    // 3. 404 Not Found route
    const notFoundRes = await app.request("/nonexistent-paste-id");
    expect(notFoundRes.status).toBe(404);
    const notFoundHtml = await notFoundRes.text();
    const notFoundStyleMatch = notFoundHtml.match(/<style>([\s\S]*?)<\/style>/);
    expect(notFoundStyleMatch).toBeTruthy();
    const notFoundCss = notFoundStyleMatch?.[1] ?? "";
    expect(notFoundCss).not.toContain("/*");
    expect(notFoundCss).not.toContain("  ");
    expect(notFoundCss.length).toBeGreaterThan(500);
  });

  test("Server marked parser neutralizes javascript: URIs in markdown links", async () => {
    const maliciousMd = "[Click me](javascript:alert(1))";
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: maliciousMd }),
    });
    const data = (await res.json()) as { id: string };
    const viewRes = await app.request(`/${data.id}`);
    const htmlText = await viewRes.text();
    expect(htmlText).not.toContain('href="javascript:alert(1)"');
  });

  test("View route safely escapes </script> tags inside embedded rawContent script variable", async () => {
    const payload = "</script><img src=x onerror=alert(1)>";
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: payload }),
    });
    const data = (await res.json()) as { id: string };
    const viewRes = await app.request(`/${data.id}`);
    const htmlText = await viewRes.text();
    expect(htmlText).not.toContain('var rawContent = "</script>');
    expect(htmlText).toContain("\\u003c\\u002fscript\\u003e");
  });

  test("POST /api/paste rejects empty content", async () => {
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "" }),
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as { error?: string };
    expect(data.error).toBe("Content required");
  });

  test("POST /api/paste rejects invalid JSON body", async () => {
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "invalid-json{",
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as { error?: string };
    expect(data.error).toBe("Invalid JSON body");
  });

  test("POST /api/paste rejects non-string content", async () => {
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: 12345 }),
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as { error?: string };
    expect(data.error).toBe("Content required");
  });

  test("POST /api/paste rejects payloads exceeding 5MB limit", async () => {
    const hugeContent = "x".repeat(5 * 1024 * 1024 + 1);
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: hugeContent }),
    });

    expect(res.status).toBe(413);
    const data = (await res.json()) as { error?: string };
    expect(data.error).toContain("5MB limit");
  });

  test("POST /api/paste creates a valid paste ID and stores content", async () => {
    const markdownContent = "# Test Paste\n\nThis is a **test** paste.";
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: markdownContent, ttl: "1d" }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as { id: string };
    expect(data.id).toBeDefined();
    expect(data.id).toHaveLength(12);

    // Verify retrieval via GET /:id
    const viewRes = await app.request(`/${data.id}`);
    expect(viewRes.status).toBe(200);
    const htmlText = await viewRes.text();
    expect(htmlText).toContain('<h1 id="md-test-paste">Test Paste</h1>');
    expect(htmlText).toContain("<strong>test</strong>");

    // Verify retrieval via GET /raw/:id
    const rawRes = await app.request(`/raw/${data.id}`);
    expect(rawRes.status).toBe(200);
    expect(rawRes.headers.get("Content-Type")).toContain("text/plain");
    const rawText = await rawRes.text();
    expect(rawText).toBe(markdownContent);
  });

  test("Server renders blockquotes correctly for plaintext pastes (F1 fix)", async () => {
    const blockquoteMd = "> This is a blockquote";
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: blockquoteMd }),
    });
    const data = (await res.json()) as { id: string };
    const viewRes = await app.request(`/${data.id}`);
    const htmlText = await viewRes.text();
    expect(htmlText).toContain("<blockquote>");
  });

  test("POST /api/paste with burn TTL creates Burn-After-Read self-destructing paste", async () => {
    const sensitiveContent = "# Burn Secret\n\nThis message self-destructs!";
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: sensitiveContent, ttl: "burn" }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as { id: string };

    // Initial view without ?confirm=1 -> Interstitial warning page (bot/prefetch protection)
    const prefetchView = await app.request(`/${data.id}`);
    expect(prefetchView.status).toBe(200);
    const prefetchHtml = await prefetchView.text();
    expect(prefetchHtml).toContain("Burn-After-Read Paste");
    expect(prefetchHtml).toContain("Reveal & Self-Destruct");
    expect(prefetchHtml).toContain('id="revealBtn"');
    expect(prefetchHtml).toContain("/static/viewer.js");

    // Confirmed view -> Returns 200 OK with Burned After Read badge
    const firstView = await app.request(`/${data.id}`, { method: "POST" });
    expect(firstView.status).toBe(200);
    const firstHtml = await firstView.text();
    expect(firstHtml).toContain("Burned");
    expect(firstHtml).toContain("Burn Secret");
    // Deleted by this very request — no cache may re-serve it.
    expect(firstView.headers.get("Cache-Control")).toBe("no-store");

    // Second view -> Paste has self-destructed! Returns 404
    const secondView = await app.request(`/${data.id}`);
    expect(secondView.status).toBe(404);
  });

  test("POST /api/paste with E2EE payload and burn TTL includes revealBtn and viewer script on interstitial", async () => {
    const encContent = "__PX0_ENC__:abc123encryptedpayload";
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: encContent,
        ttl: "burn",
        encrypted: true,
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as { id: string };

    const prefetchView = await app.request(`/${data.id}`);
    expect(prefetchView.status).toBe(200);
    const prefetchHtml = await prefetchView.text();
    expect(prefetchHtml).toContain('id="revealBtn"');
    expect(prefetchHtml).toContain("/static/viewer.js");
  });

  test("DELETE /api/paste/:id requires valid deleteToken", async () => {
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "Protected paste content" }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { id: string; deleteToken: string };
    expect(data.deleteToken).toBeDefined();

    // Delete without token -> 401 Unauthorized
    const unauthDel = await app.request(`/api/paste/${data.id}`, {
      method: "DELETE",
    });
    expect(unauthDel.status).toBe(401);

    // Delete with invalid token -> 401 Unauthorized
    const wrongDel = await app.request(
      `/api/paste/${data.id}?token=invalidToken123`,
      {
        method: "DELETE",
      },
    );
    expect(wrongDel.status).toBe(401);

    // Delete with valid token -> 200 OK
    const validDel = await app.request(
      `/api/paste/${data.id}?token=${data.deleteToken}`,
      {
        method: "DELETE",
      },
    );
    expect(validDel.status).toBe(200);

    // Subsequent GET returns 404
    const checkView = await app.request(`/${data.id}`);
    expect(checkView.status).toBe(404);
  });

  test("POST /api/paste handles E2EE encrypted payload format correctly", async () => {
    const encryptedPayload = "__PX0_ENC__:SGVsbG8gV29ybGQ=";
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: encryptedPayload, encrypted: true }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as { id: string };

    const viewRes = await app.request(`/${data.id}`);
    expect(viewRes.status).toBe(200);
    const htmlText = await viewRes.text();
    expect(htmlText).toContain('data-encrypted="true"');
    expect(htmlText).toContain("Decrypting end-to-end encrypted payload");
    expect(htmlText).not.toContain('id="rawBtn"');
  });

  test("POST /api/paste accepts a raw text/plain body and answers with a URL", async () => {
    const res = await app.request("/api/paste?ttl=1d", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "# From curl\n\nNo JSON escaping required.",
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Px0-Storage")).toBe("plaintext");
    const url = (await res.text()).trim();
    expect(url).toMatch(/^https?:\/\/.+\/[A-Za-z0-9\-_]{12}$/);

    const viewRes = await app.request(`/${url.split("/").pop()}`);
    expect(viewRes.status).toBe(200);
    expect(await viewRes.text()).toContain("From curl");
  });

  test("POST /api/paste validates the ttl query on the raw-body path too", async () => {
    const res = await app.request("/api/paste?ttl=nonsense", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "hello",
    });
    expect(res.status).toBe(400);
  });

  test("Paste routes are noindex, the landing page is not", async () => {
    const landing = await app.request("/");
    expect(landing.headers.get("X-Robots-Tag")).toBeNull();

    const paste = await app.request("/some_paste_id");
    expect(paste.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });

  test("GET /nonexistent returns 404 expired paste page", async () => {
    const res = await app.request("/nonexistent_paste_id");
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).toContain("Paste Unavailable");
    expect(text).toContain(
      "expired, self-destructed after reading, or never existed",
    );
  });

  test("GET /raw/nonexistent returns 404 plaintext response", async () => {
    const res = await app.request("/raw/nonexistent_paste_id");
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).toBe("Paste Expired or Not Found");
  });

  test("POST /api/paste rejects invalid ttl parameter with 400 Bad Request", async () => {
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "test", ttl: "invalid_ttl_999" }),
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as { error: string };
    expect(data.error).toBe("Invalid TTL option");
  });

  test("POST /api/paste rejects oversized Content-Length header with 413", async () => {
    const res = await app.request("/api/paste", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": "40000000",
      },
      body: JSON.stringify({ content: "test" }),
    });

    expect(res.status).toBe(413);
    const data = (await res.json()) as { error: string };
    expect(data.error).toBe("Request body too large");
  });

  test("Global middleware sets Strict-Transport-Security and CSP frame-ancestors headers", async () => {
    const res = await app.request("/");
    expect(res.headers.get("Strict-Transport-Security")).toContain(
      "max-age=31536000",
    );
    const csp = res.headers.get("Content-Security-Policy") || "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  test("Rate limiter prunes expired entries and caps maximum entries", () => {
    rateLimitMap.clear();
    const now = Date.now();
    // Add expired entries
    for (let i = 0; i < 250; i++) {
      rateLimitMap.set(`10.0.0.${i}`, { count: 1, resetAt: now - 1000 });
    }
    pruneRateLimitMap(now);
    expect(rateLimitMap.size).toBe(0);

    // Test hard cap enforcement
    for (let i = 0; i < 2100; i++) {
      rateLimitMap.set(`192.168.${Math.floor(i / 256)}.${i % 256}`, {
        count: 1,
        resetAt: now + 60000,
      });
    }
    expect(rateLimitMap.size).toBe(2100);
    pruneRateLimitMap(now);
    expect(rateLimitMap.size).toBeLessThanOrEqual(2000);
    rateLimitMap.clear();
  });

  test("sanitizeOutputHtml strips dangerous tags including script, iframe, form, and object", () => {
    const dangerousHtml =
      '<script>alert("pwnd")</script><iframe src="evil.com"></iframe><form action="/steal"><input></form><object data="exploit.swf"></object><p>Safe text</p>';
    const cleaned = sanitizeOutputHtml(dangerousHtml);
    expect(cleaned).not.toContain("<script");
    expect(cleaned).not.toContain("<iframe");
    expect(cleaned).not.toContain("<form");
    expect(cleaned).not.toContain("<object");
    expect(cleaned).toContain("<p>Safe text</p>");
  });

  test("sanitizeOutputHtml neutralizes entity-encoded javascript URIs", () => {
    const encodedMalicious = '<a href="&#106;avascript:alert(1)">Click</a>';
    const cleaned = sanitizeOutputHtml(encodedMalicious);
    expect(cleaned).not.toContain("&#106;avascript:alert(1)");
    expect(cleaned).not.toContain("href=");
  });

  test("renderMarkdown preserves language class on fenced code blocks", () => {
    const md = '```python\ndef hello():\n    return "world"\n```';
    const parsed = renderMarkdown(md);
    expect(parsed).toContain('class="language-python"');
  });

  test("DELETE /api/paste/:id succeeds using header-only X-Delete-Token without query param", async () => {
    const createRes = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "Paste to delete with header token" }),
    });
    expect(createRes.status).toBe(200);
    const { id, deleteToken } = (await createRes.json()) as {
      id: string;
      deleteToken: string;
    };

    // DELETE request with only X-Delete-Token header (no query param)
    const delRes = await app.request(`/api/paste/${id}`, {
      method: "DELETE",
      headers: { "X-Delete-Token": deleteToken },
    });
    expect(delRes.status).toBe(200);
    const delJson = (await delRes.json()) as { ok: boolean };
    expect(delJson.ok).toBe(true);

    // Verify paste is deleted
    const viewRes = await app.request(`/${id}`);
    expect(viewRes.status).toBe(404);
  });

  test("landing defaults to plaintext mode with bottom settings bar", async () => {
    const landingRes = await app.request("/");
    expect(landingRes.status).toBe(200);
    const landingHtml = await landingRes.text();
    // Plaintext radio checked, E2EE off; all optionals live in the footer.
    expect(landingHtml).toMatch(
      /<input[^>]*id="modePlaintext"[^>]*\bchecked\b/,
    );
    expect(landingHtml).toContain('id="e2eeToggle"');
    expect(landingHtml).toContain('id="ttlDropdown"');
    expect(landingHtml).toContain('id="btnSplit"');
    expect(landingHtml).not.toContain('id="btnPassModal"');
    expect(landingHtml).not.toContain('id="inlinePassInput"');
  });

  test("SSR picks the theme from the cookie, light by default, with no inline script", async () => {
    for (const path of ["/", "/nonexistent_page_123"]) {
      const light = await app.request(path);
      const html = await light.text();
      expect(html).toContain('data-theme="light"');
      expect(html).toContain('<meta name="theme-color" content="#f7f5f0">');
      expect(html).toContain('id="themeToggle"');
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/);
      expect(light.headers.get("Vary")).toContain("Cookie");

      const dim = await app.request(path, {
        headers: { Cookie: "px0_theme=dim" },
      });
      const dimHtml = await dim.text();
      expect(dimHtml).toContain('data-theme="dim"');
      expect(dimHtml).toContain('<meta name="theme-color" content="#1e2129">');
    }

    const junk = await app.request("/", {
      headers: { Cookie: 'px0_theme="><script>' },
    });
    expect(await junk.text()).toContain('data-theme="light"');
  });

  test("QR and theme scripts are served on their own", async () => {
    for (const name of ["qr", "theme"]) {
      const res = await app.request(`/static/${name}.js`);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain(
        "application/javascript",
      );
    }
  });

  test("SSR renders #deleteBtn with display: none for stranger hygiene", async () => {
    const createRes = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "Public paste without token in SSR" }),
    });
    const { id } = (await createRes.json()) as { id: string };

    const viewRes = await app.request(`/${id}`);
    expect(viewRes.status).toBe(200);
    const htmlText = await viewRes.text();
    expect(htmlText).toContain('id="deleteBtn"');
    expect(htmlText).toMatch(
      /<button[^>]*id="deleteBtn"[^>]*(?:\shidden\b|display:\s*none)/,
    );
  });

  test("sanitizer blocks embedded tab/newline javascript: bypass", () => {
    for (const payload of [
      '<a href="java\tscript:alert(1)">x</a>',
      '<a href="java\nscript:alert(1)">x</a>',
      '<a href="java\rscript:alert(1)">x</a>',
      '<a href="jav\tascript:alert(1)">x</a>',
    ]) {
      const cleaned = sanitizeOutputHtml(payload);
      expect(cleaned).not.toContain("java");
      expect(cleaned).not.toContain("href=");
    }
  });

  test("sanitizer allows raster data: images, blocks html/svg", () => {
    expect(
      sanitizeOutputHtml('<img src="data:image/png;base64,AAA">'),
    ).toContain('src="data:image/png;base64,AAA"');
    expect(
      sanitizeOutputHtml('<img src="data:text/html,<h1>x</h1>">'),
    ).not.toContain("src=");
    expect(
      sanitizeOutputHtml('<img src="data:image/svg+xml;base64,AAA">'),
    ).not.toContain("src=");
  });

  test("sanitizer blocks javascript: hidden in second srcset candidate", () => {
    const cleaned = sanitizeOutputHtml(
      '<img srcset="a.jpg 1x, javascript:alert(1) 2x">',
    );
    expect(cleaned).not.toContain("srcset=");
  });

  test("burn /raw/:id resists prefetch without confirm", async () => {
    const createRes = await app.request("/api/paste", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "raw burn", ttl: "burn" }),
    });
    const { id } = (await createRes.json()) as { id: string };
    const prefetch = await app.request(`/raw/${id}`, {
      headers: { "Sec-Purpose": "prefetch" },
    });
    expect(prefetch.status).toBe(200);
    const text = await prefetch.text();
    expect(text).toContain("Burn-After-Read");
    // Still alive afterwards.
    const confirm = await app.request(`/raw/${id}?confirm=1`);
    expect(confirm.status).toBe(200);
    expect(await confirm.text()).toBe("raw burn");
  });

  test("rate limiter returns 429 after 30 pastes per minute", async () => {
    rateLimitMap.clear();
    let lastStatus = 200;
    for (let i = 0; i < 31; i++) {
      const res = await app.request("/api/paste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: `rl ${i}` }),
      });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
    rateLimitMap.clear();
  });
});
