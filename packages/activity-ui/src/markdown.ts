import katex from "katex";
import { Marked, type Tokens } from "marked";
import { Prism } from "prism-react-renderer";
import { normalizeCodeLanguage } from "./code-language";
import { markdownImageWidth, readMarkdownImageSize } from "./image-sizing";

type MathToken = Tokens.Generic & {
  expression: string;
  displayMode: boolean;
};

export type MarkdownRenderOptions = {
  protectMath?: boolean;
  imageUrl?: (source: string) => string;
};

const markdownParser = createMarkdownParser(false);
const protectedMathMarkdownParser = createMarkdownParser(true);

export function renderMarkdownToHtml(markdown: string, options: MarkdownRenderOptions = {}) {
  const parser = options.protectMath ? protectedMathMarkdownParser : markdownParser;
  const tokens = parser.lexer(markdown ?? "");
  const imageUrl = options.imageUrl;
  if (imageUrl) {
    parser.walkTokens(tokens, token => {
      if (token.type === "image") token.href = imageUrl(token.href);
    });
  }
  return parser.parser(tokens);
}

function createMarkdownParser(protectMath: boolean) {
  return new Marked(
    {
      breaks: true,
      gfm: true
    },
    {
      renderer: {
        html({ text }: Tokens.HTML | Tokens.Tag) {
          // Raw HTML may keep attribute-free formatting, but cannot supply
          // page-wide styles, forms, classes or IDs. Generated math/image HTML
          // uses its own bounded renderers and still passes through DOMPurify.
          return escapeHtml(text).replace(/&lt;(\/?(?:b|strong|i|em|s|del|u|sub|sup|kbd|mark|small|br|p|div|span|blockquote|ul|ol|li|h[1-6]|table|thead|tbody|tfoot|tr|td|th|hr|pre|code|details|summary)\s*\/?)&gt;/gi, "<$1>");
        },
        code({ text, lang, escaped }: Tokens.Code) {
          const language = lang?.match(/^\S*/)?.[0] ?? "";
          const normalizedLanguage = normalizeCodeLanguage(language);
          const renderedCode = `${text.replace(/\n$/, "")}\n`;
          const grammar = normalizedLanguage === "text" ? undefined : Prism.languages[normalizedLanguage];
          const code = escaped ? renderedCode : grammar
            ? Prism.highlight(renderedCode, grammar, normalizedLanguage)
            : escapeHtml(renderedCode);
          const languageClass = language ? ` language-${escapeHtmlAttribute(language)}` : "";
          return `<pre class="notranslate" translate="no"><code class="notranslate${languageClass}" translate="no">${code}</code></pre>\n`;
        },
        codespan({ text }: Tokens.Codespan) {
          return `<code class="notranslate" translate="no">${text}</code>`;
        },
        image({ href, text, title }: Tokens.Image) {
          const width = markdownImageWidth(readMarkdownImageSize(href));
          return `<img src="${escapeHtmlAttribute(href)}" alt="${escapeHtmlAttribute(text)}"${title ? ` title="${escapeHtmlAttribute(title)}"` : ""}${width ? ` style="width: ${width}; height: auto"` : ""}>`;
        }
      },
      extensions: [
        {
          name: "displayMath",
          level: "block",
          start(source) {
            return source.search(/^ {0,3}\$\$/m);
          },
          tokenizer(source) {
            const match = /^ {0,3}\$\$[ \t]*\n?([\s\S]*?)\n? {0,3}\$\$[ \t]*(?:\n|$)/.exec(source);
            const expression = match?.[1]?.trim();
            if (!match || !expression) {
              return undefined;
            }
            return {
              type: "displayMath",
              raw: match[0],
              expression,
              displayMode: true
            } satisfies MathToken;
          },
          renderer(token) {
            return renderMathToken(token as MathToken, protectMath);
          }
        },
        {
          name: "inlineParenthesizedMath",
          level: "inline",
          start(source) {
            return source.indexOf("\\(");
          },
          tokenizer(source) {
            const match = /^\\\(((?:\\.|[^\\\n])*?)\\\)/.exec(source);
            const expression = match?.[1]?.trim();
            if (!match || !expression) {
              return undefined;
            }
            return {
              type: "inlineParenthesizedMath",
              raw: match[0],
              expression,
              displayMode: false
            } satisfies MathToken;
          },
          renderer(token) {
            return renderMathToken(token as MathToken, protectMath);
          }
        },
        {
          name: "inlineDollarMath",
          level: "inline",
          start(source) {
            return source.indexOf("$");
          },
          tokenizer(source) {
            const match = /^\$(?!\$)(?!\s)((?:\\.|[^\\$\n])*?[^\\$\s])\$(?!\$)/.exec(source);
            const expression = match?.[1]?.trim();
            if (!match || !expression) {
              return undefined;
            }
            return {
              type: "inlineDollarMath",
              raw: match[0],
              expression,
              displayMode: false
            } satisfies MathToken;
          },
          renderer(token) {
            return renderMathToken(token as MathToken, protectMath);
          }
        }
      ]
    }
  );
}

function renderMathToken(token: MathToken, protectMath: boolean) {
  const rendered = katex.renderToString(token.expression, {
    displayMode: token.displayMode,
    strict: "ignore",
    throwOnError: false,
    trust: false,
    maxSize: 50,
    maxExpand: 1000
  });
  const protectedAttributes = protectMath
    ? ` contenteditable="false" data-markdown-math-source="${escapeHtmlAttribute(encodeURIComponent(token.raw.trimEnd()))}" data-markdown-math-display="${String(token.displayMode)}"`
    : "";

  if (token.displayMode) {
    return `<div class="markdown-math-display"${protectedAttributes}>${rendered}</div>\n`;
  }
  return `<span class="markdown-math-inline"${protectedAttributes}>${rendered}</span>`;
}

function escapeHtmlAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeHtml(value: string) {
  return escapeHtmlAttribute(value).replace(/'/g, "&#39;");
}
