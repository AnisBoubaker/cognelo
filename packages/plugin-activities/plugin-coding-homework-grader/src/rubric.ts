import { selectedComponents } from "./grading-components";
import { functionSuiteSchema, homeworkFunctionTestScore, homeworkTestCounts, maxHomeworkCases, maxHomeworkSuites, type HomeworkFunctionResult, type HomeworkTestOverrides, type HomeworkTestResult } from "./function-tests";
import { z } from "zod";

export const HOMEWORK_CRITERION_FEEDBACK_MAX_LENGTH = 50_000;

export const homeworkCriterionSchema = z.object({
  id: z.string().min(1).max(80), title: z.string().trim().min(1).max(200),
  description: z.string().max(4000).default(""), weightPercent: z.number().int().min(1).max(100)
}).strict();
// Authoring can be saved between edits. Grading checks readiness separately.
const draftCriterion = homeworkCriterionSchema.extend({ title: z.string().trim().max(200), weightPercent: z.number().int().min(0).max(100) });
const rubricSchema = z.object({
  criteria: z.array(draftCriterion).max(20).default([]),
  instructions: z.string().max(8000).default("")
}).strict();
export const homeworkQuestionWarningSchema = z.object({
  enabled: z.boolean().default(false),
  thresholdPercent: z.number().min(0).max(100).default(50),
  mode: z.enum(["mean", "any"]).default("mean")
}).strict();
export type HomeworkQuestionWarningPolicy = z.infer<typeof homeworkQuestionWarningSchema>;
export const homeworkGradingSchema = z.object({
  enabled: z.boolean().default(false),
  assessQuestions: z.boolean().default(true),
  testsEnabled: z.boolean().optional(),
  codeRubricEnabled: z.boolean().optional(),
  codeWeightPercent: z.number().int().min(0).max(100).default(70),
  questionsWeightPercent: z.number().int().min(0).max(100).default(30),
  testWeightPercent: z.number().int().min(0).max(100).default(0),
  functionTests: z.array(functionSuiteSchema).max(maxHomeworkSuites).optional(),
  code: rubricSchema.default({ criteria: [], instructions: "" }),
  questions: rubricSchema.default({ criteria: [], instructions: "" }),
  questionWarning: homeworkQuestionWarningSchema.default({ enabled: false, thresholdPercent: 50, mode: "mean" })
}).strict().superRefine((policy, context) => {
  const suites = policy.functionTests ?? [];
  if (new Set(suites.map(suite => JSON.stringify([suite.filePath, suite.name]))).size !== suites.length || suites.reduce((sum, suite) => sum + suite.cases.length, 0) > maxHomeworkCases) context.addIssue({ code: "custom", message: "Use one suite per function and at most 48 cases.", path: ["functionTests"] });
  const total = policy.codeWeightPercent + policy.questionsWeightPercent + policy.testWeightPercent;
  if ((policy.testsEnabled === false && policy.testWeightPercent > 0) || (policy.codeRubricEnabled === false && policy.codeWeightPercent > 0)) context.addIssue({ code: "custom", message: "Disabled components must contribute zero points." });
  if (total !== 100 && !(total === 0 && !policy.enabled)) context.addIssue({ code: "custom", message: "Grading weights must total 100.", path: ["codeWeightPercent"] });
  if (!policy.assessQuestions && policy.questionsWeightPercent !== 0) context.addIssue({ code: "custom", message: "Question-answer points must be zero when challenge assessment is disabled.", path: ["questionsWeightPercent"] });
  for (const kind of ["code", "questions"] as const) {
    const criteria = policy[kind].criteria;
    if (new Set(criteria.map(item => item.id)).size !== criteria.length) context.addIssue({ code: "custom", message: "Rubric criterion IDs must be unique.", path: [kind] });
  }
});
export type HomeworkGradingPolicy = z.infer<typeof homeworkGradingSchema>;
export type HomeworkCriterion = z.infer<typeof homeworkCriterionSchema>;
export type HomeworkCriterionScore = HomeworkCriterion & { scorePercent: number | null; feedback: string };
export type HomeworkRubricScore = { summary: string; criteria: HomeworkCriterionScore[] };
export type HomeworkComponent = "tests" | "code" | "questions";
type HomeworkComponentOverrides = Partial<Record<HomeworkComponent, number>>;
export type HomeworkRubricFeedback = {
  kind: "homework_rubric"; gradingEnabled: boolean;
  reviewEnabled: boolean;
  privateCodePolicyHash?: string;
  codeWeightPercent: number; questionsWeightPercent: number; testWeightPercent: number;
  privateTestCases?: HomeworkTestResult[];
  privateGradedTestRunAt?: string;
  privateTestOverrides?: HomeworkTestOverrides;
  privateUnscoredTestOverrides?: { runKey: string; values: HomeworkTestOverrides };
  privateComponentOverrides?: HomeworkComponentOverrides;
  privateTestBaseScore?: number | null;
  testScore?: number | null; testResults?: HomeworkFunctionResult[];
  code: HomeworkRubricScore; questions: Array<HomeworkRubricScore & { id: string }>;
  privateSharedCodeRevision: string | null;
  summary: string; strengths: string[]; improvements: string[];
  codeScore: number | null; questionsScore: number | null; combinedScore: number | null;
};
export const objectRecord = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function defaultHomeworkGrading(questionsEnabled = true): HomeworkGradingPolicy {
  return { enabled: false, assessQuestions: true, codeWeightPercent: questionsEnabled ? 70 : 100, questionsWeightPercent: questionsEnabled ? 30 : 0,
    testWeightPercent: 0, code: { criteria: [], instructions: "" }, questions: { criteria: [], instructions: "" }, questionWarning: { enabled: false, thresholdPercent: 50, mode: "mean" } };
}
export function homeworkGradingPolicy(settings: unknown): HomeworkGradingPolicy {
  const saved = objectRecord(settings);
  return saved.grading === undefined ? defaultHomeworkGrading(saved.questionGenerationEnabled !== false) : homeworkGradingSchema.parse(saved.grading);
}
export function homeworkRubricReady(criteria: HomeworkCriterion[]) {
  return criteria.length > 0 && criteria.every(item => item.title.trim() && Number.isInteger(item.weightPercent) && item.weightPercent > 0)
    && criteria.reduce((sum, item) => sum + item.weightPercent, 0) === 100;
}
export function rubricScore(rubric: HomeworkRubricScore): number | null {
  if (!homeworkRubricReady(rubric.criteria) || rubric.criteria.some(item => typeof item.scorePercent !== "number" || !Number.isFinite(item.scorePercent))) return null;
  return round(rubric.criteria.reduce((sum, item) => sum + item.scorePercent! * item.weightPercent / 100, 0));
}
export function calculateHomeworkFeedback(feedback: HomeworkRubricFeedback): HomeworkRubricFeedback {
  const overrides = feedback.privateComponentOverrides;
  const codeScore = overrides?.code ?? rubricScore(feedback.code);
  const scores = feedback.questions.map(rubricScore);
  const questionsScore = overrides?.questions ?? (scores.length && scores.every(score => score !== null) ? round(scores.reduce<number>((sum, score) => sum + score!, 0) / scores.length) : null);
  const savedCases = feedback.privateTestCases;
  const testResults = feedback.privateTestOverrides && savedCases && feedback.testResults
    ? homeworkTestCounts(feedback.testResults, savedCases, feedback.privateTestOverrides)
    : feedback.testResults;
  const baseTestScore = testResults?.length ? homeworkFunctionTestScore(testResults)
    : feedback.privateTestBaseScore === undefined ? feedback.testScore : feedback.privateTestBaseScore;
  const testScore = overrides?.tests ?? baseTestScore;
  const complete = feedback.gradingEnabled && (!feedback.testWeightPercent || typeof testScore === "number") && (feedback.codeWeightPercent === 0 || codeScore !== null) && (feedback.questionsWeightPercent === 0 || questionsScore !== null);
  const calculated = { ...feedback, testResults, testScore, codeScore, questionsScore,
    ...(overrides?.tests !== undefined && !testResults?.length && { privateTestBaseScore: baseTestScore ?? null }) };
  return { ...calculated, combinedScore: complete ? homeworkPartialScore(calculated) : null };
}
export function homeworkFeedbackDraft(policy: HomeworkGradingPolicy, questionIds: string[], sharedCode?: HomeworkRubricScore, privateSharedCodeRevision: string | null = null): HomeworkRubricFeedback {
  const selected = selectedComponents(policy, true);
  const blank = (kind: "code" | "questions"): HomeworkRubricScore => ({ summary: "", criteria: (selected[kind] ? policy[kind].criteria : []).map(item => ({ ...item, scorePercent: null, feedback: "" })) });
  return calculateHomeworkFeedback({ kind: "homework_rubric", gradingEnabled: policy.enabled, reviewEnabled: policy.enabled, codeWeightPercent: policy.codeWeightPercent,
    questionsWeightPercent: policy.questionsWeightPercent, testWeightPercent: policy.testWeightPercent, testScore: null, code: selected.code && sharedCode ? sharedCode : blank("code"),
    questions: questionIds.map(id => ({ ...blank("questions"), id })), privateSharedCodeRevision, summary: "", strengths: [], improvements: [], codeScore: null, questionsScore: null, combinedScore: null });
}
const scoredCriterionSchema = z.object({ id: z.string(), scorePercent: z.number().min(0).max(100).nullable(), feedback: z.string().max(HOMEWORK_CRITERION_FEEDBACK_MAX_LENGTH) });
const scoreRevisionSchema = z.object({ summary: z.string().max(3000), criteria: z.array(scoredCriterionSchema).max(20) });
const testOverridesSchema = z.record(z.string().regex(/^(0|[1-9]\d?)$/), z.enum(["passed", "failed"]));
const revisionSchema = z.object({ summary: z.string().max(3000), strengths: z.array(z.string().max(10000)).max(10), improvements: z.array(z.string().max(10000)).max(10),
  code: scoreRevisionSchema, questions: z.array(scoreRevisionSchema.extend({ id: z.string() })).max(20),
  privateComponentOverrides: z.partialRecord(z.enum(["tests", "code", "questions"]), z.number().min(0).max(100)).optional(),
  privateTestOverrides: testOverridesSchema.optional(),
  privateUnscoredTestOverrides: z.object({ runKey: z.string().length(64), values: testOverridesSchema }).strict().optional() });
/** Keep immutable criterion identities, descriptions, weights and component policy server-owned. */
export function reviseHomeworkFeedback(current: HomeworkRubricFeedback, value: unknown, unscoredRun?: { key: string; cases: HomeworkTestResult[] }): HomeworkRubricFeedback {
  const revision = revisionSchema.parse(value);
  const revise = (rubric: HomeworkRubricScore, edited: z.infer<typeof scoreRevisionSchema>): HomeworkRubricScore => {
    if (edited.criteria.length !== rubric.criteria.length || new Set(edited.criteria.map(item => item.id)).size !== rubric.criteria.length || rubric.criteria.some(item => !edited.criteria.some(next => next.id === item.id))) throw new Error("The revised rubric must contain exactly the original criteria.");
    return { summary: edited.summary, criteria: rubric.criteria.map(item => ({ ...item, ...edited.criteria.find(next => next.id === item.id)! })) };
  };
  if (revision.questions.length !== current.questions.length || new Set(revision.questions.map(item => item.id)).size !== current.questions.length || current.questions.some(item => !revision.questions.some(next => next.id === item.id))) throw new Error("The revised feedback must contain exactly the submitted questions.");
  const componentOverrides = revision.privateComponentOverrides ?? current.privateComponentOverrides;
  const weights = { tests: current.testWeightPercent, code: current.codeWeightPercent, questions: current.questionsWeightPercent };
  if (Object.keys(componentOverrides ?? {}).some(key => !current.gradingEnabled || !weights[key as HomeworkComponent])) throw new Error("Only contributing components can be adjusted.");
  const testOverrides = revision.privateTestOverrides ?? current.privateTestOverrides;
  if (Object.keys(testOverrides ?? {}).some(index => !current.privateTestCases?.[Number(index)])) throw new Error("Only saved test results can be adjusted.");
  const unscoredOverrides = revision.privateUnscoredTestOverrides ?? current.privateUnscoredTestOverrides;
  if (unscoredOverrides && JSON.stringify(unscoredOverrides) !== JSON.stringify(current.privateUnscoredTestOverrides) &&
      (unscoredOverrides.runKey !== unscoredRun?.key || Object.keys(unscoredOverrides.values).some(index => !unscoredRun.cases[Number(index)]))) {
    throw new Error("Only cases in the current unscored run can be adjusted.");
  }
  return calculateHomeworkFeedback({ ...current, summary: revision.summary, strengths: revision.strengths, improvements: revision.improvements,
    privateComponentOverrides: componentOverrides, privateTestOverrides: testOverrides, privateUnscoredTestOverrides: unscoredOverrides,
    code: revise(current.code, revision.code), questions: current.questions.map(item => ({ ...revise(item, revision.questions.find(next => next.id === item.id)!), id: item.id })) });
}
export function homeworkPartialScore(feedback: HomeworkRubricFeedback) {
  return round((feedback.codeScore ?? 0) * feedback.codeWeightPercent / 100 + (feedback.questionsScore ?? 0) * feedback.questionsWeightPercent / 100 + (feedback.testScore ?? 0) * (feedback.testWeightPercent ?? 0) / 100);
}
export function isHomeworkFeedback(value: unknown): value is HomeworkRubricFeedback {
  const feedback = objectRecord(value);
  return feedback.kind === "homework_rubric" && Array.isArray(objectRecord(feedback.code).criteria) && Array.isArray(feedback.questions)
    && typeof feedback.codeWeightPercent === "number" && typeof feedback.questionsWeightPercent === "number";
}
function round(value: number) { return Math.round(value * 10000) / 10000; }
