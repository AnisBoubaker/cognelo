import { randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { AppError, runJudge0Job, type ResolvedExecutionRunner } from "@cognelo/core";
import type { CodingHomeworkParsedFunction } from "./algorithm";
import type { HomeworkTestFile } from "./function-test-runner";

type Job = Awaited<ReturnType<typeof runJudge0Job>>;
const quote = (arg: string) => "'" + arg.replaceAll("'", "'\\''") + "'";
export class HomeworkIsolationReview extends AppError {
  constructor(readonly functionName: string, readonly comparison: "original-build" | "original-run" | "extraction" = "extraction", symbol?: string) {
    const context = comparison === "original-build" ? "The original project builds" : comparison === "original-run" ? "The original project runs this test" : "The submitted definition could not be extracted reliably";
    super(409, "HOMEWORK_ISOLATION_REVIEW", `${context}, but isolating ${functionName} loses required context${symbol ? " (" + symbol + ")" : ""}. Review this submission before assigning a grade.`);
  }
}

function sourceArchive(files: HomeworkTestFile[]) {
  const archive: Record<string, Uint8Array> = {};
  for (const file of files) {
    if (file.path.split("/").some(part => !part || part === "." || part === "..") || /[\\":\x00-\x1f]/.test(file.path)) throw new AppError(409, "HOMEWORK_TEST_SETUP", "Invalid submitted source path.");
    archive["project/" + file.path] = strToU8(file.text);
  }
  return archive;
}
export function isolationTools(runner: ResolvedExecutionRunner, projectId: number, executable: string, language: "c" | "python") {
  async function job(archive: Record<string, Uint8Array>, compile: string | null, run: string): Promise<Job> {
    if (compile) archive.compile = strToU8("#!/bin/bash\nset -eu\n" + compile);
    archive.run = strToU8("#!/bin/bash\nset -eu\n" + run);
    const result = await runJudge0Job(runner, { language_id: projectId, additional_files: Buffer.from(zipSync(archive, { level: 0 })).toString("base64"),
      cpu_time_limit: 2, wall_time_limit: 5, memory_limit: 128000, enable_network: false,
      enable_per_process_and_thread_time_limit: runner.settings.enablePerProcessAndThreadLimits,
      enable_per_process_and_thread_memory_limit: runner.settings.enablePerProcessAndThreadLimits });
    if (!result.status?.id || result.status.id >= 13) throw new AppError(503, "HOMEWORK_TEST_RUNNER_FAILED", "Judge0 could not inspect the original project.");
    return result;
  }
  return {
    async prepare(files: HomeworkTestFile[], fn: CodingHomeworkParsedFunction, teacher: HomeworkTestFile[]) {
      const file = files.find(item => item.path === fn.sourcePath)!;
      if (language === "python") {
        const identifiers = new Set(fn.functionCode.match(/\b[A-Z][A-Z_0-9]*\b/g) ?? []);
        if (![...file.text.matchAll(/^([A-Z][A-Z_0-9]*)\s*(?:[:=])/gm)].some(m => identifiers.has(m[1]))) return fn.functionCode;
        const archive = sourceArchive([file]);
        archive["target.txt"] = strToU8(fn.functionCode);
        archive["prepare.py"] = strToU8(pythonConstantPreparation);
        const result = await job(archive, null, `exec ${quote(executable)} -I -S prepare.py ${quote("project/" + file.path)}\n`);
        if (result.status?.id !== 3) return fn.functionCode;
        return Buffer.from(String(result.stdout ?? ""), "base64").toString("utf8").trimEnd() || fn.functionCode;
      }
      const identifiers = (text: string) => text.match(/[A-Za-z_]\w*/g) ?? [];
      const defineNames = (sources: HomeworkTestFile[]) => new Set(sources.flatMap(f =>
        [...f.text.matchAll(/^\s*#\s*define\s+([A-Za-z_]\w*)/gm)].map(m => m[1])));
      const shared = defineNames(teacher);
      const missing = new Set([...defineNames(files)].filter(name => !shared.has(name) && !name.startsWith("__")));
      const used = identifiers(fn.functionCode);
      if (!used.some(name => missing.has(name))) return fn.functionCode;
      const start = fn.startOffset;
      if (start === undefined) return fn.functionCode;
      const archive = sourceArchive(files), marker = "COGNELO_" + randomUUID().replaceAll("-", "");
      archive["project/" + file.path] = strToU8(file.text.slice(0, start) + "\n" + marker + "\n" + file.text.slice(start));
      archive.wanted = strToU8([...missing].join("\n"));
      // Snapshot visible definitions at this function after GCC resolves real includes, guards and redefinitions.
      const collect = `NR==FNR {wanted[$1]=1; next} $1=="#define" && ($2 in wanted) {defs[$2]=$0} $1=="#undef" {delete defs[$2]} $0=="${marker}" {for (k in defs) print defs[k]; print "${marker}"; exit}`;
      const result = await job(archive, `${quote(executable)} -std=gnu11 -Iproject -E -dD -P ${quote("project/" + file.path)} -o expanded\n`,
        `awk ${quote(collect)} wanted expanded\n`);
      if (result.status?.id !== 3) return fn.functionCode;
      const snapshot = Buffer.from(String(result.stdout ?? ""), "base64").toString("utf8").trimEnd().split("\n");
      if (snapshot.pop() !== marker) throw new HomeworkIsolationReview(fn.functionName);
      const definitions = new Map<string, string>();
      for (const line of snapshot) {
        const match = /^#define ([A-Za-z_]\w*)[ \t]+([\w \t()+*/%<>&|^~.-]{1,512})$/.exec(line);
        if (match && !/\+\+|--|\/\*|\/\/|[A-Za-z_]\w*\s*\(/.test(match[2])) definitions.set(match[1], match[2]);
      }
      const needed = new Set<string>();
      const queue = [...used];
      while (queue.length) {
        const name = queue.pop()!;
        if (needed.has(name) || !definitions.has(name)) continue;
        needed.add(name);
        queue.push(...identifiers(definitions.get(name)!));
      }
      const constants = [...needed];
      const before = constants.map((name, i) => `#ifndef ${name}\n#define ${name} ${definitions.get(name)}\n#define ${marker}_${i} 1\n#endif`);
      const after = constants.map((name, i) => `#ifdef ${marker}_${i}\n#undef ${name}\n#undef ${marker}_${i}\n#endif`);
      return constants.length ? "\n" + [...before, fn.functionCode, ...after].join("\n") + "\n" : fn.functionCode;
    },
    async originalCBuilds(files: HomeworkTestFile[]) {
      const units = files.filter(f => /\.c$/i.test(f.path)).map(f => quote("project/" + f.path));
      if (!units.length) return false;
      const result = await job(sourceArchive(files), `${quote(executable)} -std=gnu11 -Iproject -fPIC -shared -Wl,--no-undefined ${units.join(" ")} -lm -pthread -o original.so\n`, "true\n");
      if (result.status?.id === 3) return true;
      if (result.status?.id === 6) return false;
      throw new AppError(503, "HOMEWORK_ORIGINAL_BUILD_UNAVAILABLE", "The original build could not be verified. Retry before recording a grade.");
    }
  };
}

// AST offsets are UTF-8 byte offsets. Only replace global name loads in the target's own scope.
// Strings, local variables, attributes, nested scopes and the teacher's helpers remain intact.
const pythonConstantPreparation = String.raw`import ast, collections, symtable, sys
source = open(sys.argv[1], "rb").read()
text = open("target.txt", encoding="utf-8").read()
module = ast.parse(source)
values = {}
writes = collections.Counter()
for stmt in module.body:
    for n in ast.walk(stmt):
        if isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)):
            writes[n.id] += 1
        if isinstance(n, ast.alias):
            writes[n.asname or n.name.split(".")[0]] += 1
    targets = stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target] if isinstance(stmt, ast.AnnAssign) else []
    for var in targets:
        if isinstance(var, ast.Name) and var.id.isupper() and stmt.value is not None:
            try:
                value = ast.literal_eval(stmt.value)
                if type(value) in (int, float) and len(repr(value)) <= 128:
                    values[var.id] = repr(value)
            except (ValueError, TypeError, OverflowError):
                pass
fn = ast.parse(text).body[0]
symbols = next(t for t in symtable.symtable(text, "target", "exec").get_children() if t.get_name() == fn.name)
data = text.encode("utf8")
lines = [0]
for line in data.splitlines(keepends=True):
    lines.append(lines[-1] + len(line))
edits = []
def visit(n):
    if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda, ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
        return
    if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load) and n.id in values and writes[n.id] == 1 and symbols.lookup(n.id).is_global():
        edits.append((lines[n.lineno-1]+n.col_offset, lines[n.end_lineno-1]+n.end_col_offset, ("("+values[n.id]+")").encode()))
    for child in ast.iter_child_nodes(n):
        visit(child)
for stmt in fn.body:
    visit(stmt)
for start, end, replacement in sorted(edits, reverse=True):
    data = data[:start] + replacement + data[end:]
sys.stdout.buffer.write(data)
`;
