import { randomUUID } from "node:crypto";
import { strToU8, zipSync } from "fflate";
import { AppError, runJudge0Job, type ResolvedExecutionRunner } from "@cognelo/core";
import { z } from "zod";
import type { CodingHomeworkParsedFunction } from "./algorithm";
import { prepareCTestDependencies } from "./c-test-dependencies";
import { pythonDependencyPreparation } from "./python-test-dependencies";
import type { HomeworkTestFile } from "./function-test-runner";
import type { HomeworkTestExecution } from "./function-tests";

export type HomeworkIsolationContext = {
  student: HomeworkTestFile[];
  teacher: HomeworkTestFile[];
  target: CodingHomeworkParsedFunction;
  studentFunctions: CodingHomeworkParsedFunction[];
  referenceFunctions: CodingHomeworkParsedFunction[];
  protectedNames: ReadonlySet<string>;
  providedPaths: ReadonlySet<string>;
  globalContext?: string;
};

export type HomeworkPreparedFunction = {
  replacement: () => string;
  fileAdditions?: HomeworkTestFile[];
  repair?: (execution: HomeworkTestExecution) => boolean;
};

const pythonSupportSchema = z.object({
  before: z.string().max(2_000_000),
  after: z.string().max(2_000_000),
  files: z.array(z.object({ path: z.string(), text: z.string().max(2_000_000) })).max(1000)
});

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
export function isolationTools(runner: ResolvedExecutionRunner, projectId: number, executable: string, language: "c" | "python", signal?: AbortSignal) {
  async function job(archive: Record<string, Uint8Array>, compile: string | null, run: string): Promise<Job> {
    if (compile) archive.compile = strToU8("#!/bin/bash\nset -eu\n" + compile);
    archive.run = strToU8("#!/bin/bash\nset -eu\n" + run);
    const result = await runJudge0Job(runner, { language_id: projectId, additional_files: Buffer.from(zipSync(archive, { level: 0 })).toString("base64"),
      cpu_time_limit: 2, wall_time_limit: 5, memory_limit: 128000, enable_network: false,
      enable_per_process_and_thread_time_limit: runner.settings.enablePerProcessAndThreadLimits,
      enable_per_process_and_thread_memory_limit: runner.settings.enablePerProcessAndThreadLimits }, { signal });
    if (!result.status?.id || result.status.id >= 13) throw new AppError(503, "HOMEWORK_TEST_RUNNER_FAILED", "Judge0 could not inspect the original project.");
    return result;
  }
  return {
    async prepare(context: HomeworkIsolationContext): Promise<HomeworkPreparedFunction> {
      const { student: files, teacher, target: fn, providedPaths, protectedNames, globalContext = "" } = context;
      const file = files.find(item => item.path === fn.sourcePath)!;
      if (language === "python") {
        const archive = sourceArchive(files.filter(item => !providedPaths.has(item.path)));
        for (const [path, content] of Object.entries(sourceArchive(teacher))) archive["reference/" + path.slice("project/".length)] = content;
        archive["plan.json"] = strToU8(JSON.stringify({ path: fn.sourcePath, code: fn.functionCode, startLine: fn.startLine,
          studentPaths: files.filter(item => !providedPaths.has(item.path)).map(item => item.path),
          teacherPaths: teacher.map(item => item.path), protectedNames: [...protectedNames] }));
        archive["prepare.py"] = strToU8(pythonDependencyPreparation);
        const result = await job(archive, null, `exec ${quote(executable)} -I -S prepare.py\n`);
        if (result.status?.id !== 3) return { replacement: () => [globalContext, fn.functionCode].filter(Boolean).join("\n") };
        try {
          const plan = pythonSupportSchema.parse(JSON.parse(Buffer.from(String(result.stdout ?? ""), "base64").toString("utf8")));
          const paths = new Set(files.map(item => item.path).filter(path => !providedPaths.has(path)));
          if (plan.files.some(item => !paths.has(item.path) || item.path === fn.sourcePath)) throw new Error("Unexpected support file.");
          return { replacement: () => [plan.before, globalContext, fn.functionCode, plan.after].filter(Boolean).join("\n") + "\n", fileAdditions: plan.files };
        } catch {
          throw new HomeworkIsolationReview(fn.functionName);
        }
      }
      const dependencies = prepareCTestDependencies(context);
      const prepared = (before: string[] = [], after: string[] = []): HomeworkPreparedFunction => ({
        replacement: () => ["\n", ...before, '#pragma GCC diagnostic push', '#pragma GCC diagnostic error "-Wimplicit-function-declaration"', '#pragma GCC diagnostic error "-Wincompatible-pointer-types"',
          '#pragma GCC diagnostic error "-Wint-conversion"', dependencies.prelude(), ...(globalContext ? [globalContext] : []),
          fn.functionCode, "#pragma GCC diagnostic pop", ...after, "\n"].join("\n"),
        repair: dependencies.addMissing
      });
      const identifiers = (text: string) => text.match(/[A-Za-z_]\w*/g) ?? [];
      const defineNames = (sources: HomeworkTestFile[]) => new Set(sources.flatMap(f =>
        [...f.text.matchAll(/^\s*#\s*define\s+([A-Za-z_]\w*)/gm)].map(m => m[1])));
      const shared = defineNames([...teacher, { path: "", text: globalContext }]);
      const missing = new Set([...defineNames(files.filter(item => !providedPaths.has(item.path)))].filter(name => !shared.has(name) && !dependencies.owns(name) && !name.startsWith("__")));
      const used = identifiers(fn.functionCode);
      if (!used.some(name => missing.has(name))) return prepared();
      const start = fn.startOffset;
      if (start === undefined) return prepared();
      const macroSources = [...files.filter(item => !providedPaths.has(item.path)), ...teacher.filter(item => providedPaths.has(item.path))];
      const archive = sourceArchive(macroSources), marker = "COGNELO_" + randomUUID().replaceAll("-", "");
      archive["project/" + file.path] = strToU8(file.text.slice(0, start) + "\n" + marker + "\n" + file.text.slice(start));
      archive.wanted = strToU8([...missing].join("\n"));
      // Snapshot visible definitions at this function after GCC resolves real includes, guards and redefinitions.
      const collect = `NR==FNR {wanted[$1]=1; next} $1=="#define" && ($2 in wanted) {defs[$2]=$0} $1=="#undef" {delete defs[$2]} $0=="${marker}" {for (k in defs) print defs[k]; print "${marker}"; exit}`;
      const result = await job(archive, `${quote(executable)} -std=gnu11 -Iproject -E -dD -P ${quote("project/" + file.path)} -o expanded\n`,
        `awk ${quote(collect)} wanted expanded\n`);
      if (result.status?.id !== 3) return prepared();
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
      return prepared(before, after);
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
