import { HomeworkIsolationReview, isolationTools, type HomeworkIsolationContext, type HomeworkPreparedFunction } from "./function-isolation";
import type { TestGradingProgress } from "@cognelo/contracts";
import { matchesHomeworkOutput } from "./output-matcher";
import { AppError, readExecutionServiceJson, resolveExecutionRunner, runJudge0Job } from "@cognelo/core";
import { zipSync, strToU8 } from "fflate";
import { dirname } from "node:path/posix";
import { parseCodingHomeworkSourceFiles } from "./parsers";
import { homeworkSourceLanguage } from "./source-language";
import { homeworkFunctionTestScore, type HomeworkFunctionSuite, type HomeworkFunctionCase, type HomeworkFunctionResult, type HomeworkTestResult, type HomeworkTestExecution } from "./function-tests";

export type HomeworkTestFile = { path: string; text: string };
type Language = "c" | "python";
type Execute = (language: Language, files: HomeworkTestFile[], suite: HomeworkFunctionSuite, test: HomeworkFunctionCase) => Promise<HomeworkTestExecution>;
type GradingRunOptions = {
  report?: (event: TestGradingProgress) => Promise<void>;
  cases?: HomeworkTestResult[];
  prepare?: (context: HomeworkIsolationContext) => Promise<HomeworkPreparedFunction>;
  protectedNames?: ReadonlySet<string>;
  providedPaths?: ReadonlySet<string>;
  globalContext?: string;
  checkIsolation?: (language: Language, suite: HomeworkFunctionSuite, test: HomeworkFunctionCase, execution: HomeworkTestExecution) => Promise<void>;
};
const setupError = (message: string) => new AppError(409, "HOMEWORK_TEST_SETUP", message);

async function parseFiles(files: HomeworkTestFile[]) {
  const result = await parseCodingHomeworkSourceFiles(files.map(file => ({
    path: file.path, content: file.text, languageKey: homeworkSourceLanguage(file.path) ?? "unknown"
  })));
  if (result.diagnostics.some(issue => ["FUNCTION_ANALYSIS_LIMIT", "SOURCE_ANALYSIS_LIMIT"].includes(issue.code))) throw setupError("Source exceeds the function analysis limit.");
  return result.functions;
}

export async function evaluateFunctionTests(teacher: HomeworkTestFile[], student: HomeworkTestFile[], suites: HomeworkFunctionSuite[], execute: Execute, options: GradingRunOptions = {}) {
  const reference = await parseFiles(teacher), submitted = await parseFiles(student);
  const results: HomeworkFunctionResult[] = [];
  const privateTestCases = options.cases ?? [];
  const total = suites.reduce((sum, suite) => sum + suite.cases.length, 0);
  for (const suite of suites) {
    const matches = (fn: (typeof reference)[number]) => fn.sourcePath === suite.filePath && fn.functionName === suite.name;
    const target = reference.filter(matches), candidate = submitted.filter(matches);
    const original = target[0], language = homeworkSourceLanguage(suite.filePath);
    if (target.length !== 1 || original.startOffset === undefined || original.endOffset === undefined || !language) {
      throw setupError(`Select a unique reference definition for ${suite.filePath}: ${suite.name}.`);
    }
    const start = original.startOffset, end = original.endOffset;
    let prepared: HomeworkPreparedFunction | null = null;
    if (candidate.length === 1 && JSON.stringify(candidate[0].signature) === JSON.stringify(original.signature)) {
      prepared = { replacement: () => [options.globalContext, candidate[0].functionCode].filter(Boolean).join("\n") };
      try {
        if (options.prepare) prepared = await options.prepare({ student, teacher, target: candidate[0], studentFunctions: submitted,
          referenceFunctions: reference, protectedNames: options.protectedNames ?? new Set(), providedPaths: options.providedPaths ?? new Set(),
          globalContext: options.globalContext });
      } catch (error) {
        if (suite.weight > 0 || !(error instanceof HomeworkIsolationReview)) throw error;
      }
    }
    const additions = new Map(prepared?.fileAdditions?.map(file => [file.path, file]));
    const build = (replacement: string) => [
      ...teacher.map(file => {
        const text = file.path === suite.filePath ? file.text.slice(0, start) + replacement + file.text.slice(end) : file.text;
        const addition = additions.get(file.path);
        return { ...file, text: addition ? text + "\n" + addition.text : text };
      }),
      ...[...additions.values()].filter(file => !teacher.some(source => source.path === file.path))
    ];
    let passed = 0;
    let repairsRemaining = 5;
    for (const test of suite.cases) {
      const progress = { functionName: suite.name, test: test.title, index: privateTestCases.length + 1, total };
      await options.report?.({ ...progress, stage: "starting" });
      const result: HomeworkTestResult = { filePath: suite.filePath, name: suite.name, title: test.title, passed: false, weight: suite.weight,
        expectedOutput: test.expectedOutput, outputMatchMode: test.outputMatchMode ?? "exact", execution: null };
      privateTestCases.push(result);
      const checkedReference = await execute(language, teacher, suite, test);
      result.referencePassed = checkedReference.passed;
      if (!checkedReference.passed) {
        result.referenceFailure = checkedReference;
        if (suite.weight > 0) throw setupError(`Reference solution failed “${test.title}” for ${suite.name}. Check the test code and expected output.`);
      }
      if (!prepared) {
        result.skippedReason = !candidate.length ? "missing" : candidate.length > 1 ? "ambiguous" : "signature";
        await options.report?.({ ...progress, stage: "skipped" });
        continue;
      }
      result.execution = await execute(language, build(prepared.replacement()), suite, test);
      while (repairsRemaining > 0 && prepared.repair?.(result.execution)) {
        repairsRemaining--;
        result.execution = await execute(language, build(prepared.replacement()), suite, test);
      }
      await options.checkIsolation?.(language, suite, test, result.execution);
      result.passed = result.execution.passed;
      if (result.passed) passed++;
      await options.report?.({ ...progress, stage: result.passed ? "passed" : "failed" });
    }
    results.push({ filePath: suite.filePath, name: suite.name, weight: suite.weight, passed, total: suite.cases.length });
  }
  return { testScore: homeworkFunctionTestScore(results), testResults: results, privateTestCases };
}

/** Uploaded paths stay below project/. Only this service creates Judge0 entry scripts. */
export function functionTestArchive(language: Language, executable: string, files: HomeworkTestFile[], suite: Pick<HomeworkFunctionSuite, "filePath">, test: HomeworkFunctionCase) {
  const archive: Record<string, Uint8Array> = {};
  const sources = files.filter(file => homeworkSourceLanguage(file.path) === language);
  for (const file of sources) {
    if (file.path.split("/").some(part => !part || part === "." || part === "..") || /[\\":\x00-\x1f]/.test(file.path)) throw setupError("Invalid reference project path.");
    archive["project/" + file.path] = strToU8(file.text);
  }
  if (!Object.hasOwn(archive, "project/" + suite.filePath)) throw setupError("The reference file is missing.");
  const quote = (arg: string) => "'" + arg.replaceAll("'", "'\\''") + "'";
  const script = (body: string) => strToU8("#!/bin/bash\nset -eu\n" + body + "\n");
  if (language === "c") {
    const units = sources.filter(file => /\.c$/i.test(file.path) && file.path !== suite.filePath).map(file => quote("project/" + file.path));
    archive["driver.c"] = strToU8(`#include <stdio.h>\n#include "project/${suite.filePath}"\nstatic void cognelo_run_case(void) {\n${test.code}\n}\n#undef main\nint main(void) { cognelo_run_case(); return 0; }\n`);
    // Keep missing-symbol diagnostics stable across worker locales.
    archive.compile = script(["LC_ALL=C", quote(executable), "-std=gnu11 -Dmain=cognelo_reference_main -Iproject driver.c", ...units, "-lm -pthread -o program"].join(" "));
    archive.run = script("exec ./program");
  } else {
    const filename = "project/" + suite.filePath;
    const packageName = dirname(suite.filePath).split("/").filter(part => part !== ".").join(".");
    const moduleName = [packageName, "__homework_target__"].filter(Boolean).join(".");
    archive["driver.py"] = strToU8([
      "import importlib.util, sys",
      `sys.path[:0] = ["project", ${JSON.stringify(dirname(filename))}]`,
      `spec = importlib.util.spec_from_file_location(${JSON.stringify(moduleName)}, ${JSON.stringify(filename)})`,
      "module = importlib.util.module_from_spec(spec)",
      "sys.modules[spec.name] = module",
      "spec.loader.exec_module(module)",
      `exec(${JSON.stringify(test.code)}, module.__dict__)`
    ].join("\n"));
    archive.run = script("exec " + quote(executable) + " driver.py");
  }
  return Buffer.from(zipSync(archive, { level: 0 })).toString("base64");
}

export async function homeworkJudge0Executor(language: Language, signal?: AbortSignal) {
  const runner = await resolveExecutionRunner("judge0", process.env.EMAIL_CREDENTIALS_ENCRYPTION_KEY);
  const get = async (path: string) => {
    const timeout = AbortSignal.timeout(10_000);
    return readExecutionServiceJson(await fetch(runner.baseUrl + path, { headers: runner.headers, redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout }));
  };
  const languages = await get("/languages");
  if (!Array.isArray(languages)) throw setupError("Judge0 returned an invalid language catalogue.");
  const project = languages.find(item => item.name === "Multi-file program");
  const runtime = languages.filter(item => language === "python" ? /^Python \(3/.test(item.name) : /^C \(GCC/.test(item.name)).sort((a,b) => b.name.localeCompare(a.name, "en", { numeric: true }))[0];
  if (!Number.isInteger(project?.id) || !Number.isInteger(runtime?.id)) throw setupError("Enable multi-file programs and the homework language on Judge0.");
  const detail = await get("/languages/" + runtime.id) as { compile_cmd?: string; run_cmd?: string };
  const executable = (language === "c" ? detail.compile_cmd : detail.run_cmd)?.split(/\s+/)[0];
  if (!executable || !/^[a-zA-Z0-9_./+-]+$/.test(executable)) throw setupError("Judge0 did not report a usable compiler or interpreter.");
  const execute = async (selected: Language, files: HomeworkTestFile[], suite: Pick<HomeworkFunctionSuite, "filePath" | "name">, test: HomeworkFunctionCase) => {
    if (selected !== language) throw setupError("The test target does not match the homework language.");
    const job = await runJudge0Job(runner, { language_id: project.id, additional_files: functionTestArchive(language, executable, files, suite, test),
      stdin: Buffer.from(test.stdin).toString("base64"), cpu_time_limit: 2, wall_time_limit: 5, memory_limit: 128000, enable_network: false,
      enable_per_process_and_thread_time_limit: runner.settings.enablePerProcessAndThreadLimits,
      enable_per_process_and_thread_memory_limit: runner.settings.enablePerProcessAndThreadLimits }, { signal });
    const status = job.status?.id;
    if (!status || status === 13 || status === 14) throw new AppError(503, "HOMEWORK_TEST_RUNNER_FAILED", "Judge0 could not execute the project.");
    const decode = (value: unknown) => typeof value === "string" ? Buffer.from(value, "base64").toString("utf8") : "";
    const stdout = decode(job.stdout);
    const passed = status === 3 && matchesHomeworkOutput(test, stdout);
    return { passed, status: status === 3 ? "" : (job.status?.description ?? "").slice(0, 200),
      output: stdout.slice(0, 4000), compileOutput: decode(job.compile_output).slice(0, 4000), stderr: decode(job.stderr).slice(0, 4000) };
  };
  return Object.assign(execute, isolationTools(runner, project.id, executable, language, signal));
}
