import { describe, expect, it } from "vitest";
import { renderMarkdownToHtml } from "./markdown";

describe("shared Markdown rendering", () => {
  it("renders standard Markdown and fenced code", () => {
    const html = renderMarkdownToHtml([
      "## Requirements",
      "",
      "Use **two values**:",
      "",
      "- read both values",
      "- print the result",
      "",
      "```c",
      "printf(\"done\\n\");",
      "```"
    ].join("\n"));

    expect(html).toContain("<h2>Requirements</h2>");
    expect(html).toContain("<strong>two values</strong>");
    expect(html).toContain("<ul>");
    expect(html).toContain('<pre class="notranslate" translate="no">');
    expect(html).toContain('<code class="notranslate language-c" translate="no">');
  });

  it("marks inline code as non-translatable without protecting surrounding prose", () => {
    const html = renderMarkdownToHtml("Use `while` to repeat the instructions.");

    expect(html).toContain('<code class="notranslate" translate="no">while</code>');
    expect(html).toContain("<p>Use ");
    expect(html).not.toContain('<p class="notranslate"');
  });

  it("highlights declared languages and aliases across complete multiline code blocks", () => {
    for (const language of ["python", "py", "PYTHON example.py"]) {
      const html = renderMarkdownToHtml(`\`\`\`${language}\ndef greet(name):\n    \"\"\"A multiline\n    description.\"\"\"\n    return \"Hello, \" + name\n\`\`\``);
      expect(html).toContain('<span class="token keyword">def</span>');
      expect(html).toContain('<span class="token function">greet</span>');
      expect(html).toContain('<span class="token triple-quoted-string string">"""A multiline\n    description."""</span>');
      expect(html).toContain('<span class="token keyword">return</span>');
    }
  });

  it("escapes code and keeps unfamiliar or missing language labels readable", () => {
    const source = '<img src=x onerror="alert(1)">';
    for (const language of ["", "unknown-language", "text", "python", "html"]) {
      const html = renderMarkdownToHtml(`\`\`\`${language}\n${source}\n\`\`\``);
      expect(html).not.toMatch(/<img\b/);
      expect(html).toContain("&lt;");
      expect(html).toContain('translate="no"');
      if (["", "unknown-language", "text"].includes(language)) expect(html).not.toContain('class="token');
    }
  });

  it("renders Cognelo URI image sizing without changing ordinary Markdown images", () => {
    expect(renderMarkdownToHtml("![Pixels](/api/media-assets/a1/content#cognelo-size=px:320)"))
      .toContain('<img src="/api/media-assets/a1/content#cognelo-size=px:320" alt="Pixels" style="width: 320px; height: auto">');
    expect(renderMarkdownToHtml("![Original](/api/media-assets/a2/content#cognelo-size=original:50:1200)"))
      .toContain('style="width: 600px; height: auto"');
    expect(renderMarkdownToHtml("![Container](/api/media-assets/a3/content#cognelo-size=container:62.5)"))
      .toContain('style="width: 62.5%; height: auto"');
    expect(renderMarkdownToHtml("![Default](/api/media-assets/a4/content)"))
      .toContain('<img src="/api/media-assets/a4/content" alt="Default">');
  });

  it("rewrites only parsed image sources, preserving sizing, links, and example code", () => {
    const media = "/api/media-assets/a1/content";
    const source = `[guide](${media}) ![figure](${media}#cognelo-size=px:320) \`![example](${media})\``;
    const html = renderMarkdownToHtml(source, { imageUrl: href => href.replace("/content", "/content?session=local") });
    expect(html.match(/session=local/g)).toHaveLength(1);
    expect(html).toContain(`src="${media}?session=local#cognelo-size=px:320"`);
    expect(html).toContain('width: 320px');
    expect(html).toContain(`href="${media}"`);
  });

  it("renders portable GFM tables", () => {
    const html = renderMarkdownToHtml([
      "| Name | Unit | Value |",
      "| --- | --- | --- |",
      "| Radius | m | 3.20 |"
    ].join("\n"));

    expect(html).toContain("<table>");
    expect(html).toContain("<thead>");
    expect(html).toContain("<th>Name</th>");
    expect(html).toContain("<tbody>");
    expect(html).toContain("<td>Radius</td>");
    expect(html).toContain("<td>3.20</td>");
  });

  it("renders display and inline LaTeX without exposing their delimiters", () => {
    const html = renderMarkdownToHtml([
      "The inline value is $r^2$ or \\(m + 1\\).",
      "",
      "$$",
      "V = \\sqrt{\\frac{2mg}{0.5\\rho\\pi r^2}}",
      "$$"
    ].join("\n"));

    expect(html).toContain('class="markdown-math-inline"');
    expect(html).toContain('class="markdown-math-display"');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain("<math");
    expect(html).not.toContain("$$");
  });

  it("can protect rendered LaTeX while retaining its original Markdown source", () => {
    const displaySource = ["$$", "V = \\sqrt{r^2}", "$$"].join("\n");
    const markdown = `The radius is $r^2$.\n\n${displaySource}`;
    const protectedHtml = renderMarkdownToHtml(markdown, { protectMath: true });
    const studentHtml = renderMarkdownToHtml(markdown);

    expect(protectedHtml).toContain('contenteditable="false"');
    expect(protectedHtml).toContain('data-markdown-math-display="true"');
    expect(protectedHtml).toContain(`data-markdown-math-source="${encodeURIComponent(displaySource)}"`);
    expect(protectedHtml).toContain(`data-markdown-math-source="${encodeURIComponent("$r^2$")}"`);
    expect(studentHtml).not.toContain("data-markdown-math-source");
    expect(studentHtml).not.toContain("contenteditable");
  });

  it("does not treat ordinary currency as inline math", () => {
    const html = renderMarkdownToHtml("The prices are $5 and $ 10.");

    expect(html).toContain("$5 and $ 10.");
    expect(html).not.toContain('class="markdown-math-inline"');
  });

  it("leaves math delimiters inside code spans and fences untouched", () => {
    const html = renderMarkdownToHtml([
      "Use `$$not math$$` literally.",
      "",
      "```text",
      "$$also not math$$",
      "```"
    ].join("\n"));

    expect(html).toContain("$$not math$$");
    expect(html).toContain("$$also not math$$");
    expect(html).not.toContain('class="markdown-math-display"');
    expect(html).not.toContain('class="markdown-math-inline"');
  });

  it("renders invalid LaTeX as a non-throwing KaTeX error", () => {
    expect(() => renderMarkdownToHtml("$$\\notARealCommand{x}$$")).not.toThrow();
    expect(renderMarkdownToHtml("$$\\notARealCommand{x}$$")).toContain("\\notARealCommand");
  });
});

it("bounds explicit math dimensions in untrusted Markdown", () => {
  const html = renderMarkdownToHtml("$\\rule{1000000em}{1000000em}$");
  expect(html).not.toMatch(/style="[^"]*1000000/);
  expect(html).toContain("50em");
});

it("retains basic raw formatting while escaping HTML that could alter the application UI", () => {
  const html = renderMarkdownToHtml('<div><style>body{display:none}</style><form><input name="password"><button>Submit</button></form><span style="position:fixed" class="dialog-backdrop">Overlay</span></div>');
  expect(html).not.toMatch(/<(style|form|input|button)\b/);
  expect(html).not.toMatch(/<span[^>]*(style|class)=/);
  expect(renderMarkdownToHtml("H<sub>2</sub>O<br>next")).toContain("H<sub>2</sub>O<br>next");
});
