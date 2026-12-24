import sanitize from "sanitize-html";
import { renderMarkdown as render } from "./client/preview";
import { isAllowedUrl, isDangerousSrcset } from "./client/shared";
import {
  ALLOWED_ATTRIBUTES,
  ALLOWED_CLASS_RE,
  ALLOWED_SCHEMES,
  ALLOWED_TAGS,
  ANCHOR_PREFIX,
} from "./sanitize-policy";

// A real HTML parser handles malformed markup on the Worker, where DOMPurify
// has no DOM. The browser continues to use DOMPurify; neither ships the other's
// sanitizer in its client bundle.
export function sanitizeOutputHtml(dirty: string): string {
  return sanitize(dirty, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedClasses: { "*": [ALLOWED_CLASS_RE] },
    allowedSchemes: ALLOWED_SCHEMES,
    allowedSchemesByTag: {
      img: ["http", "https", "data"],
      source: ["http", "https", "data"],
    },
    // Mirrors the elements whose text DOMPurify drops along with them.
    nonTextTags: [
      "script",
      "style",
      "textarea",
      "option",
      "template",
      "noscript",
      "iframe",
      "svg",
      "math",
      "title",
      "audio",
      "video",
    ],
    nestingLimit: 100,
    transformTags: {
      "*": (tagName, attribs) => {
        for (const attribute of ["href", "src"]) {
          if (attribs[attribute] && !isAllowedUrl(tagName, attribs[attribute]))
            delete attribs[attribute];
        }
        if (attribs.srcset && isDangerousSrcset(attribs.srcset))
          delete attribs.srcset;
        if (attribs.id && !attribs.id.startsWith(ANCHOR_PREFIX))
          delete attribs.id;
        if (tagName === "a" && attribs.href && !attribs.href.startsWith("#")) {
          attribs.target = "_blank";
          attribs.rel = "noopener noreferrer";
        }
        if (tagName === "input") {
          attribs.type = "checkbox";
          attribs.disabled = "";
        }
        return { tagName, attribs };
      },
    },
  });
}

export { renderCode } from "./client/preview";

export function renderMarkdown(markdown: string): string {
  return render(markdown, sanitizeOutputHtml);
}
