import { beforeEach, describe, expect, test } from "bun:test";
import { renderCode, renderMarkdown } from "../src/server-renderer";
import app, { rateLimitMap, seedPaste, storedTables } from "./local-app";

beforeEach(() => rateLimitMap.clear());

async function create(content: string, ttl = "1d") {
  const response = await app.request("/api/paste", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, ttl }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    id: string;
    deleteToken: string;
    expiresAt: string;
  };
}

const alive = async (id: string) =>
  (await (await app.request(`/raw/${id}?confirm=1`)).text()) === "secret";

describe("burn pastes survive everything except an explicit reveal", () => {
  test("GET ?confirm=1 and HEAD never consume", async () => {
    const { id } = await create("secret", "burn");
    const view = await app.request(`/${id}?confirm=1`);
    expect(await view.text()).not.toContain("px0-data");
    await app.request(`/${id}?confirm=1`, { method: "HEAD" });
    await app.request(`/raw/${id}?confirm=1`, { method: "HEAD" });
    expect(await alive(id)).toBe(true);
  });

  test("another site cannot trigger a reveal", async () => {
    const { id } = await create("secret", "burn");
    for (const site of ["cross-site", "same-site"]) {
      const headers = { "Sec-Fetch-Site": site };
      expect(
        (await app.request(`/${id}`, { method: "POST", headers })).status,
      ).toBe(403);
      expect(
        (await app.request(`/raw/${id}?confirm=1`, { headers })).status,
      ).toBe(403);
    }
    const reveal = await app.request(`/${id}`, {
      method: "POST",
      headers: { "Sec-Fetch-Site": "same-origin" },
    });
    expect(reveal.status).toBe(200);
    expect(await reveal.text()).toContain("secret");
    expect(await alive(id)).toBe(false);
  });

  test("curl gets a warning from /:id, not the content", async () => {
    const { id } = await create("secret", "burn");
    const response = await app.request(`/${id}?confirm=1`, {
      headers: { "User-Agent": "curl/8.9.0", Accept: "*/*" },
    });
    const text = await response.text();
    expect(text).toContain(`/raw/${id}?confirm=1`);
    expect(text).not.toContain("secret");
    expect(await alive(id)).toBe(true);
  });

  test("POST on an ordinary paste redirects to the view", async () => {
    const { id } = await create("kept");
    const response = await app.request(`/${id}.py`, { method: "POST" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/${id}.py`);
  });
});

describe("hostile input", () => {
  test("a data:image prefix does not bypass the render limit", () => {
    const attack = `data:image/png${"*a**a*".repeat(100_000)}`;
    const started = performance.now();
    expect(renderMarkdown(attack)).toContain("Large paste");
    expect(performance.now() - started).toBeLessThan(2000);
  });

  test("large image payloads do not slow emphasis parsing", () => {
    const image = `![i](data:image/png;base64,${"A".repeat(2_000_000)})`;
    const html = renderMarkdown(`${"*a**a*".repeat(500)} ${image}`);
    expect(html).toContain(`data:image/png;base64,${"A".repeat(2_000_000)}`);
  });

  test("input that overflows the parser falls back to text", async () => {
    for (const content of [">".repeat(20_000), "<iframe>".repeat(12_000)]) {
      const { id } = await create(content, "burn");
      const reveal = await app.request(`/${id}`, { method: "POST" });
      expect(reveal.status).toBe(200);
    }
  });

  test("characters split across storage chunks round-trip", async () => {
    const content = `${"a".repeat(32767)}😀${"b".repeat(40000)}`;
    const { id } = await create(content);
    expect(await (await app.request(`/raw/${id}`)).text()).toBe(content);
  });

  test("probing unknown IDs writes nothing", async () => {
    await app.request("/neverStored1");
    await app.request("/raw/neverStored1");
    expect(storedTables("neverStored1")).toEqual([]);
  });
});

describe("shared markup policy", () => {
  test("footnotes keep their anchors and links", () => {
    const html = renderMarkdown("Note[^1].\n\n[^1]: The detail.");
    expect(html).toContain('id="md-fn-ref-1"');
    expect(html).toContain('href="#md-fn-1"');
    expect(html).toContain('<li id="md-fn-1">');
    expect(html).toContain('href="#md-fn-ref-1"');
    expect(html).toContain("data-footnotes");
    expect(html).not.toContain('target="_blank"');
  });

  test("tel: is kept, other schemes and data: links are not", () => {
    const html = renderMarkdown(
      '<a href="tel:+911234">t</a><a href="ftp://x">f</a><a href="data:image/png;base64,AA">d</a>',
    );
    expect(html).toContain('href="tel:+911234"');
    expect(html).not.toContain("ftp:");
    expect(html).not.toContain("data:");
  });
});

describe("rendering", () => {
  test("link text is formatted, including badge images", () => {
    const html = renderMarkdown(
      "[**b**](https://e.com) [![ci](https://img.example/x.svg)](https://ci.example)",
    );
    expect(html).toContain("<strong>b</strong></a>");
    expect(html).toContain("Image: ci</a>");
    expect(html).not.toContain("![");
    expect(html).not.toContain("<img");
    expect(html.match(/<a /g)).toHaveLength(2);
  });

  test("in-page links stay in the tab and match heading ids", () => {
    const html = renderMarkdown("# My Part\n\n# My Part\n\n[go](#my-part)");
    expect(html).toContain('id="md-my-part"');
    expect(html).toContain('id="md-my-part-1"');
    expect(html).toContain('<a href="#md-my-part">go</a>');
  });

  test("raw HTML cannot claim application ids", () => {
    const html = renderMarkdown('<h2 id="deleteBtn">x</h2>');
    expect(html).not.toContain("deleteBtn");
  });

  test("alignment, details, c++ fences and ampersands survive", () => {
    const html = renderMarkdown(
      "|a|\n|:-:|\n|1|\n\n<details><summary>s</summary>d</details>\n\n```c++\nint x;\n```\n\n[q](/a?x=1&amp;y=2)",
    );
    expect(html).toContain('align="center"');
    expect(html).toContain("<details>");
    expect(html).toContain('class="language-c++"');
    expect(html).toContain('href="/a?x=1&amp;y=2"');
  });

  test("renderCode escapes source and emits one span per line", () => {
    for (const ext of ["js", "html", "txt", "nope"]) {
      const html = renderCode('</code></pre><img src=x onerror="1">\nb', ext);
      expect(html).not.toContain("<img");
      expect(html).not.toContain(" style=");
      expect(html.match(/class="sh__line"/g)).toHaveLength(2);
      expect(html).toStartWith(
        `<pre class="code-view"><code class="language-${ext}">`,
      );
    }
    expect(renderCode("x\n".repeat(60_000), "py")).toContain("Large paste");
  });

  test("an extension asks for a code view", async () => {
    const { id } = await create("# not a heading");
    const html = await (await app.request(`/${id}.py`)).text();
    expect(html).toContain('<pre class="code-view">');
    expect(html).not.toContain("<h1 id=");
    const markdown = await (await app.request(`/${id}.md`)).text();
    expect(markdown).toContain('<h1 id="md-not-a-heading">');
  });
});

describe("command-line clients", () => {
  test("curl and Accept: text/plain get the text", async () => {
    const { id } = await create("<b>plain</b>");
    for (const headers of [
      { "User-Agent": "curl/8.9.0", Accept: "*/*" },
      { Accept: "text/plain" },
    ] as Record<string, string>[]) {
      const response = await app.request(`/${id}`, { headers });
      expect(response.headers.get("content-type")).toContain("text/plain");
      expect(response.headers.get("vary")).toContain("Accept");
      expect(await response.text()).toBe("<b>plain</b>");
    }
  });

  test("multipart uploads store the file, not the envelope", async () => {
    const form = new FormData();
    form.set("file", new Blob(["from a file"]), "n.md");
    form.set("ttl", "1h");
    const response = await app.request("/api/paste", {
      method: "POST",
      body: form,
    });
    expect(response.status).toBe(200);
    const url = (await response.text()).trim();
    expect(response.headers.get("x-px0-expires-at")).toBeTruthy();
    const raw = await app.request(`/raw/${url.split("/").pop()}`);
    expect(await raw.text()).toBe("from a file");
  });

  test("records written before token hashing can still be deleted", async () => {
    await seedPaste("plainToken12", {
      value: "old",
      burn: false,
      encrypted: false,
      deleteToken: "old-token",
      expiresAtMs: Date.now() + 3600000,
    });
    const remove = (token: string) =>
      app.request("/api/paste/plainToken12", {
        method: "DELETE",
        headers: { "X-Delete-Token": token },
      });
    expect((await remove("wrong")).status).toBe(401);
    expect((await remove("old-token")).status).toBe(200);
  });
});

test("bulk delete removes only pastes whose token matches", async () => {
  const mine = await create("one");
  const other = await create("two");
  const response = await app.request("/api/pastes/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pastes: [
        { id: mine.id, token: mine.deleteToken },
        { id: other.id, token: "wrong" },
        { id: "yCwzRWpC", token: "legacy" },
      ],
    }),
  });
  const { gone } = (await response.json()) as { gone: string[] };
  expect(gone.sort()).toEqual([mine.id, "yCwzRWpC"].sort());
  expect((await app.request(`/raw/${mine.id}`)).status).toBe(404);
  expect((await app.request(`/raw/${other.id}`)).status).toBe(200);
});
