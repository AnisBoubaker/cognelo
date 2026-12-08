import { parser } from "@lezer/python";
import type { CodingHomeworkParserAdapter, CodingHomeworkParseResult } from "./algorithm";

/** Only module-level functions are targets. Class methods and nested functions belong to their owner. */
export const pythonHomeworkParser: CodingHomeworkParserAdapter = {
  languageKey: "python",
  async parse(files) {
    const result: CodingHomeworkParseResult = { functions: [], diagnostics: [] };
    for (const file of files) {
      const tree = parser.parse(file.content);
      const invalid: number[] = [];
      tree.iterate({ enter(node) { if (node.type.isError) invalid.push(node.from); } });
      if (invalid.length) result.diagnostics.push({ code: "PYTHON_SYNTAX", path: file.path, severity: "error", message: "Could not parse Python source." });
      let line = 1, offset = 0, errorIndex = 0;
      for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
        const fn = node.name === "DecoratedStatement" ? node.getChild("FunctionDefinition") : node;
        const name = fn?.name === "FunctionDefinition" && fn.getChild("VariableName");
        while (errorIndex < invalid.length && invalid[errorIndex] < node.from) errorIndex++;
        if (!name || invalid[errorIndex] <= node.to) continue;
        if (result.functions.length >= 2000) return { functions: [], diagnostics: [{ code: "FUNCTION_ANALYSIS_LIMIT", path: file.path, severity: "error", message: "Too many functions." }] };
        line += file.content.slice(offset, node.from).split("\n").length - 1;
        offset = node.from;
        const code = file.content.slice(node.from, node.to).trimEnd();
        const bodyStartOffset = fn.getChild("Body")?.getChild(":")?.to;
        const endOffset = node.from + code.length;
        result.functions.push({ functionName: file.content.slice(name.from, name.to), functionCode: code, astText: fn.toString(),
          sourcePath: file.path, languageKey: "python", startOffset: node.from, endOffset, bodyStartOffset, bodyEndOffset: endOffset,
          startLine: line, endLine: line + code.split("\n").length - 1 });
      }
    }
    return result;
  }
};
