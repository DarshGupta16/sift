import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

marked.setOptions({
  breaks: true,
  gfm: true,
});

/**
 * Renders Markdown safely for display in the dashboard.
 * All LLM-generated or external HTML is sanitized before injection.
 */
export function renderSafeMarkdown(source: string): string {
  if (!source) return "";
  let rawHtml = marked.parse(source, { async: false }) as string;
  rawHtml = rawHtml.replace(/^(\s*)<p>/, '$1<p class="lead">');
  rawHtml = rawHtml.replace(/<p>(\s*—\s*Sift editorial[\s\S]*?)<\/p>/, '<p class="sig">$1</p>');
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      "h1",
      "h2",
      "h3",
      "h4",
      "p",
      "br",
      "hr",
      "ul",
      "ol",
      "li",
      "strong",
      "em",
      "b",
      "i",
      "blockquote",
      "code",
      "pre",
      "a",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
    ],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      p: ["class"],
    },
    allowedClasses: {
      p: ["lead", "sig"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      a: (_tagName, attribs) => ({
        tagName: "a",
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      }),
    },
  });
}
