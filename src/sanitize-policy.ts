// The one markup policy for both sanitizers: DOMPurify in the browser and
// sanitize-html on the Worker (which has no DOM). Change it here, not there.

/** Prefix of every id a paste may carry, so content can't claim application ids. */
export const ANCHOR_PREFIX = "md-";

export const ALLOWED_TAGS = [
  // text blocks
  ...["address", "article", "aside", "blockquote", "dd", "div", "dl", "dt"],
  ...["figcaption", "figure", "footer", "header", "hgroup", "hr", "li", "main"],
  ...["menu", "nav", "ol", "p", "pre", "section", "ul"],
  ...["h1", "h2", "h3", "h4", "h5", "h6"],
  // inline
  ...["a", "abbr", "b", "bdi", "bdo", "br", "cite", "code", "data", "del"],
  ...["dfn", "em", "i", "kbd", "mark", "q", "rb", "rp", "rt", "rtc", "ruby"],
  ...["s", "samp", "small", "span", "strong", "sub", "sup", "time", "u"],
  ...["var", "wbr"],
  // tables, disclosure, media, task lists
  ...["caption", "col", "colgroup", "table", "tbody", "td", "tfoot", "th"],
  ...["thead", "tr", "details", "summary", "img", "picture", "source", "input"],
];

const HEADING = ["id"];

export const ALLOWED_ATTRIBUTES: Record<string, string[]> = {
  "*": ["class", "title"],
  a: [
    "href",
    "target",
    "rel",
    "id",
    "data-md-fn-ref",
    "data-md-fn-backref",
    "aria-describedby",
    "aria-label",
  ],
  img: ["src", "srcset", "alt", "width", "height", "loading"],
  input: ["type", "checked", "disabled"],
  ol: ["start"],
  li: ["id"],
  td: ["colspan", "rowspan", "align"],
  th: ["colspan", "rowspan", "scope", "align"],
  details: ["open"],
  source: ["srcset", "media", "type"],
  section: ["data-footnotes"],
  h1: HEADING,
  h2: HEADING,
  h3: HEADING,
  h4: HEADING,
  h5: HEADING,
  h6: HEADING,
};

export const ALLOWED_CLASS_RE =
  /^(?:sh__[-\w]+|language-[-\w+#.]+|footnotes|sr-only)$/;

export const ALLOWED_SCHEMES = ["http", "https", "mailto", "tel"];

export function isAllowedAttribute(tag: string, name: string): boolean {
  return Boolean(
    ALLOWED_ATTRIBUTES["*"]?.includes(name) ||
      ALLOWED_ATTRIBUTES[tag]?.includes(name),
  );
}
