import DOMPurify from "dompurify";
import { marked } from "marked";
import markedFootnote from "marked-footnote";
import { highlight } from "sugar-high";
import { lang } from "sugar-high/lang";
import {
  ALLOWED_ATTRIBUTES,
  ALLOWED_CLASS_RE,
  ALLOWED_TAGS,
  ANCHOR_PREFIX,
  isAllowedAttribute,
} from "../sanitize-policy";
import { MAX_RENDER_CHARS, sanitizeHtml } from "../utils";
import {
  isAllowedUrl,
  isDangerousSrcset,
  isDangerousUrl,
  maskRasterPayloads,
  stripRasterDataUrls,
} from "./shared";

// Browser side of the shared policy; the per-tag rules live in the hooks below.
const PURIFY_CONFIG = {
  ALLOWED_TAGS,
  ALLOWED_ATTR: [...new Set(Object.values(ALLOWED_ATTRIBUTES).flat())],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ADD_FORBID_CONTENTS: ["textarea", "option"],
};

let purifyHooked = false;

function purifyBrowser(dirty: string): string | null {
  try {
    if (typeof window === "undefined") return null;
    if (!DOMPurify.isSupported) return null;
    // Same rules as the server sanitizer, enforced as hooks so DOMPurify's
    // defaults can't silently allow more than sanitize-html does.
    if (!purifyHooked) {
      DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
        const tag = node.nodeName.toLowerCase();
        const name = String(data.attrName || "").toLowerCase();
        const value = String(data.attrValue ?? "");
        if (!isAllowedAttribute(tag, name)) {
          data.keepAttr = false;
        } else if (name === "class") {
          data.attrValue = value
            .split(/\s+/)
            .filter((name) => ALLOWED_CLASS_RE.test(name))
            .join(" ");
        } else if (name === "id") {
          if (!value.startsWith(ANCHOR_PREFIX)) data.keepAttr = false;
        } else if (name === "srcset") {
          if (isDangerousSrcset(value)) data.keepAttr = false;
        } else if (name === "href" || name === "src") {
          if (!isAllowedUrl(tag, value)) data.keepAttr = false;
        }
      });
      DOMPurify.addHook("afterSanitizeAttributes", (node) => {
        if (node.nodeName === "INPUT") {
          node.setAttribute("type", "checkbox");
          node.setAttribute("disabled", "");
        }
        const href = node.nodeName === "A" ? node.getAttribute("href") : null;
        if (href && !href.startsWith("#")) {
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        }
      });
      purifyHooked = true;
    }
    return DOMPurify.sanitize(dirty, PURIFY_CONFIG);
  } catch {
    return null;
  }
}

export function sanitizeOutputHtml(htmlStr: string): string {
  // Fail closed if the browser sanitizer is unavailable. The Worker uses its
  // own parser-based sanitizer, never a regex approximation of browser HTML.
  return purifyBrowser(htmlStr) ?? sanitizeHtml(htmlStr);
}

const slugCounts = new Map<string, number>();

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/&[#a-z0-9]+;/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
}

// Like sanitizeHtml, but an already-written `&amp;` in a URL stays one entity.
function escapeAttr(value: string): string {
  return sanitizeHtml(value).replace(/&amp;amp;/g, "&amp;");
}

function anchorAttrs(href: string, title: string | null | undefined): string {
  const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
  return `href="${escapeAttr(href)}"${titleAttr} target="_blank" rel="noopener"`;
}

// One marked config for server, live preview, and decrypted pastes.
marked.use(markedFootnote({ prefixId: `${ANCHOR_PREFIX}fn-` }));
marked.use({
  gfm: true,
  breaks: true,
  renderer: {
    heading({ tokens, depth }) {
      const inner = this.parser.parseInline(tokens);
      let slug = slugify(
        this.parser.parseInline(tokens, this.parser.textRenderer),
      );
      if (!slug) return `<h${depth}>${inner}</h${depth}>\n`;
      const seen = slugCounts.get(slug) ?? 0;
      slugCounts.set(slug, seen + 1);
      if (seen) slug += `-${seen}`;
      return `<h${depth} id="${ANCHOR_PREFIX}${slug}">${inner}</h${depth}>\n`;
    },
    link({ href, title, tokens }) {
      // An external image inside a link is already text; never nest anchors.
      const inner = this.parser
        .parseInline(tokens)
        .replace(/<a class="external-image"[^>]*>([\s\S]*?)<\/a>/g, "$1");
      const cleanHref = href ? href.trim() : "";
      if (!cleanHref || isDangerousUrl(cleanHref)) return inner;
      // In-page links stay in this tab: a new one would lack the #key.
      if (cleanHref.startsWith("#")) {
        const target = cleanHref.slice(1);
        const anchor = target.startsWith(ANCHOR_PREFIX)
          ? target
          : ANCHOR_PREFIX + target;
        return `<a href="#${escapeAttr(anchor)}">${inner}</a>`;
      }
      return `<a ${anchorAttrs(cleanHref, title)}>${inner}</a>`;
    },
    image({ href, title, text }) {
      const cleanHref = href ? href.trim() : "";
      if (!cleanHref || isDangerousUrl(cleanHref)) {
        return sanitizeHtml(text || "");
      }
      // CSP only loads same-origin and data: images, so link to remote ones.
      if (/^(?:https?:)?\/\//i.test(cleanHref)) {
        return `<a class="external-image" ${anchorAttrs(cleanHref, title)}>Image: ${sanitizeHtml(text || cleanHref)}</a>`;
      }
      const titleAttr = title ? ` title="${escapeAttr(title)}"` : "";
      return `<img src="${escapeAttr(cleanHref)}" alt="${sanitizeHtml(text || "")}"${titleAttr} loading="lazy">`;
    },
  },
});

function excerpt(text: string): string {
  const bound = MAX_RENDER_CHARS.toLocaleString("en-US");
  return `<p class="large-paste-note">Large paste — showing the first ${bound} characters as text. Copy or download to get the complete paste.</p><pre class="large-paste-excerpt"><code>${sanitizeHtml(text.slice(0, MAX_RENDER_CHARS))}</code></pre>`;
}

// Deeply nested input can overflow the parser's stack; show the source instead.
function renderFailure(text: string): string {
  return `<p class="large-paste-note">This paste could not be formatted, so it is shown as text.</p><pre class="large-paste-excerpt"><code>${sanitizeHtml(text.slice(0, MAX_RENDER_CHARS))}</code></pre>`;
}

export function renderMarkdown(
  md: string,
  sanitize: (html: string) => string = sanitizeOutputHtml,
): string {
  if (!md) return "";
  // Image payloads are swapped out so parser cost never depends on their size.
  const { masked, restore } = maskRasterPayloads(md);
  const textOnly = stripRasterDataUrls(masked);
  if (textOnly.length > MAX_RENDER_CHARS) return excerpt(textOnly);
  if (!md.trim()) return "";

  try {
    slugCounts.clear();
    const parsed = marked.parse(masked, { async: false }) as string;

    // marked escapes code; unescape before highlighting to avoid double-escapes.
    const highlighted = parsed.replace(
      /<pre><code(?: class="(language-[^"\s]+)")?>([\s\S]*?)<\/code><\/pre>/g,
      (_m, langClass: string | undefined, rawCode: string) => {
        const unescaped = rawCode
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&#(?:39|039);/g, "'")
          .replace(/&amp;/g, "&");
        const classAttr = langClass ? ` class="${langClass}"` : "";
        const canonical = langClass
          ? lang(langClass.replace(/^language-/, ""))
          : undefined;
        return `<pre><code${classAttr}>${highlight(unescaped, canonical ? { lang: canonical } : undefined)}</code></pre>`;
      },
    );

    return restore(sanitize(highlighted));
  } catch {
    return renderFailure(textOnly);
  }
}

/** A whole paste shown as source code, one `.sh__line` per line. */
export function renderCode(source: string, ext: string): string {
  if (!source) return "";
  if (source.length > MAX_RENDER_CHARS) return excerpt(source);
  const language = /^[a-z0-9]{1,12}$/.test(ext) ? ext : "txt";
  const preset = lang(language);
  const plain = () =>
    source
      .split("\n")
      .map((line) => `<span class="sh__line">${sanitizeHtml(line)}</span>`)
      .join("\n");
  let body: string;
  try {
    // Unknown extensions stay uncoloured. highlight() escapes all token text.
    body =
      !preset || language === "txt"
        ? plain()
        : highlight(source, { lang: preset }).replace(/ style="[^"]*"/g, "");
  } catch {
    body = plain();
  }
  return `<pre class="code-view"><code class="language-${language}">${body}</code></pre>`;
}

// Scroll to in-page anchors without replacing the URL hash, which holds the key.
if (typeof document !== "undefined") {
  document.addEventListener?.("click", (event) => {
    const link = (event.target as Element | null)?.closest?.(
      `a[href^="#${ANCHOR_PREFIX}"]`,
    );
    if (!link) return;
    event.preventDefault();
    const id = (link.getAttribute("href") ?? "").slice(1);
    // Footnote ids are percent-encoded as written; heading ids are not.
    let target = document.getElementById(id);
    try {
      target ??= document.getElementById(decodeURIComponent(id));
    } catch {}
    target?.scrollIntoView();
  });
}
