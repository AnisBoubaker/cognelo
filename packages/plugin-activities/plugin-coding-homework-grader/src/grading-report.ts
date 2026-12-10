import { exportRecord, type GradingReportBlock, type GradingReportExportHandler } from "@cognelo/activity-sdk/server";
import { AppError } from "@cognelo/core";
import { prisma } from "./db-client";
import { homeworkTestPassed, type HomeworkFunctionResult, type HomeworkTestResult } from "./function-tests";
import { homeworkUnscoredTestResults } from "./function-test-run-history";
import { currentHomeworkReportTargets } from "./gradebook-actions";
import { homeworkGradingPolicy, isHomeworkFeedback, rubricScore, type HomeworkRubricFeedback, type HomeworkRubricScore } from "./rubric";
import { readHomeworkSubmissionTiming } from "./submission-policy";

const reportCopy = {
  en: { component: "Component", possible: "Points available", contribution: "Contribution to total", code: "Code rubric", questions: "Questions and answers", pending: "Pending", unscored: "Unscored", unscoredRun: "Additional unscored tests" },
  fr: { component: "Composante", possible: "Points possibles", contribution: "Contribution à la note", code: "Grille du code", questions: "Questions et réponses", pending: "En attente", unscored: "Non noté", unscoredRun: "Tests supplémentaires non notés" },
  zh: { component: "评分项目", possible: "可得分", contribution: "计入总成绩", code: "代码评分标准", questions: "问题与回答", pending: "待评分", unscored: "不计分", unscoredRun: "其他不计分测试" },
  ar: { component: "المكوّن", possible: "النقاط الممكنة", contribution: "المساهمة في الدرجة الكلية", code: "معايير تقييم الشفرة", questions: "الأسئلة والإجابات", pending: "بانتظار التقييم", unscored: "بلا درجة", unscoredRun: "اختبارات إضافية غير محتسبة" }
};

type Input = Parameters<GradingReportExportHandler>[0];
type PlannedFunction = Pick<HomeworkFunctionResult, "filePath" | "name" | "weight">;
type ReportCase = Pick<HomeworkTestResult, "filePath" | "name" | "title"> & { passed: boolean | null };
type ReportQuestion = { id: string; questionText: string; studentAnswer: string | null };

function rubricBlocks(rubric: HomeworkRubricScore, input: Input): GradingReportBlock[] {
  const { labels } = input;
  const pending = reportCopy[input.locale].pending;
  return [
    ...(rubric.summary ? [{ kind: "text" as const, title: labels.summary, text: rubric.summary }] : []),
    ...rubric.criteria.map(criterion => ({ kind: "text" as const, title: criterion.title,
      text: [`${labels.score} ${criterion.scorePercent === null ? pending : criterion.scorePercent + "%"} · ${labels.weight} ${criterion.weightPercent}%`, criterion.feedback].filter(Boolean).join("\n") }))
  ];
}

function functionBlocks(functions: PlannedFunction[], outcomes: HomeworkFunctionResult[], cases: ReportCase[], points: number, input: Input): GradingReportBlock[] {
  const { labels } = input, copy = reportCopy[input.locale];
  const weight = outcomes.reduce((total, fn) => total + fn.weight, 0);
  const number = new Intl.NumberFormat(input.locale, { maximumFractionDigits: 2 });
  return functions.flatMap((fn): GradingReportBlock[] => {
    const matches = (record: Pick<PlannedFunction, "filePath" | "name">) => record.filePath === fn.filePath && record.name === fn.name;
    const result = outcomes.find(matches);
    const possible = weight ? points * fn.weight / weight : 0;
    const earned = result && result.total > 0 ? possible * result.passed / result.total : null;
    const contribution = !points || fn.weight === 0 ? `${copy.unscored} (${number.format(0)})` : earned === null ? copy.pending : `${number.format(earned)} / ${number.format(possible)}`;
    const named = cases.filter(matches);
    return [{ kind: "text", title: fn.name, text: `${fn.filePath}\n${copy.contribution} ${contribution}` },
      ...(named.length ? [{ kind: "table" as const, headers: [labels.test, labels.result], rows: named.map(test => [test.title, test.passed === null ? copy.pending : test.passed ? labels.passed : labels.failed]) }]
        : result ? [{ kind: "text" as const, text: `${labels.passed} ${result.passed} · ${labels.failed} ${result.total - result.passed}` }] : [])];
  });
}

export function homeworkGradingReportContent(input: Input, feedback: HomeworkRubricFeedback | null,
  policy: ReturnType<typeof homeworkGradingPolicy>, questions: ReportQuestion[], unscored: Record<string, unknown> = {}) {
  const { labels, locale, maxScore } = input, copy = reportCopy[locale];
  const points = (percent: number) => percent * maxScore / 100;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const testPoints = points(feedback?.testWeightPercent ?? policy.testWeightPercent);
  const codePoints = points(feedback?.codeWeightPercent ?? policy.codeWeightPercent);
  const questionPoints = points(feedback?.questionsWeightPercent ?? policy.questionsWeightPercent);
  const summaryRows: string[][] = [];
  const addSummary = (title: string, available: number, percent: number | null) => {
    if (available > 0) summaryRows.push([title, number.format(available), percent === null ? copy.pending : number.format(available * percent / 100)]);
  };
  addSummary(labels.tests, testPoints, feedback?.testScore ?? null);
  addSummary(copy.code, codePoints, feedback?.codeScore ?? null);
  addSummary(copy.questions, questionPoints, feedback?.questionsScore ?? null);

  const sections: Awaited<ReturnType<GradingReportExportHandler>>["sections"] = [];
  const results = feedback?.testResults ?? [];
  const planned = input.audience === "teacher" && !results.length ? policy.functionTests ?? [] : [];
  const cases = feedback?.privateTestCases?.map((test, index) => ({
    ...test, passed: homeworkTestPassed(test, feedback.privateTestOverrides?.[index])
  })) ?? planned.flatMap(fn => fn.cases.map(test => ({ name: fn.name, filePath: fn.filePath, title: test.title, passed: null })));
  if (results.length || planned.length) sections.push({ title: labels.tests,
    blocks: functionBlocks(results.length ? results : planned, results, cases, testPoints, input) });
  const { results: unscoredResults, cases: unscoredCases } = homeworkUnscoredTestResults(unscored, feedback);
  if (unscoredResults.length) sections.push({ title: copy.unscoredRun, blocks: functionBlocks(unscoredResults, unscoredResults, unscoredCases, 0, input) });

  const code = feedback?.code ?? { summary: "", criteria: input.audience === "teacher" && codePoints > 0
    ? policy.code.criteria.map(criterion => ({ ...criterion, scorePercent: null, feedback: "" })) : [] };
  if (code.criteria.length || code.summary) sections.push({ title: copy.code, blocks: rubricBlocks(code, input) });
  if (questions.length) sections.push({ title: copy.questions, blocks: questions.flatMap((question, index): GradingReportBlock[] => {
    const rubric = feedback?.questions.find(item => item.id === question.id);
    const score = rubric ? rubricScore(rubric) : null;
    const evaluated = rubric && (rubric.summary || rubric.criteria.some(criterion => criterion.scorePercent !== null || criterion.feedback));
    return [
      { kind: "text", title: `${labels.question} ${index + 1}`, text: question.questionText },
      { kind: "text", title: labels.answer, text: question.studentAnswer?.trim() || labels.noAnswer },
      ...(score === null ? [] : [{ kind: "text" as const, title: labels.score, text: `${number.format(score)}%` }]),
      ...(evaluated ? rubricBlocks(rubric, input) : [])
    ];
  }) });
  return { summary: summaryRows.length ? [{ kind: "table" as const, headers: [copy.component, copy.possible, copy.contribution], rows: summaryRows }] : [],
    sections, calculatedScore: typeof feedback?.combinedScore === "number" ? points(feedback.combinedScore) : undefined, comment: feedback?.summary };
}

export const exportHomeworkGradingReport: GradingReportExportHandler = async input => {
  const explicitSubmission = input.submissionId ?? input.pluginAttemptRef;
  const inferred = !explicitSubmission && !input.coreAttemptId && input.audience === "teacher" && input.studentUserId
    ? (await currentHomeworkReportTargets({ user: input.user, courseId: input.courseId, activity: input.activity,
      participants: [{ participantId: input.participantId, userId: input.studentUserId, groupId: input.groupId, name: "", groupTitle: "" }] }))[0]
    : undefined;
  const submissionId = explicitSubmission ?? inferred?.submissionId;
  const submission = submissionId && input.studentUserId ? await prisma.pluginCodingHomeworkSubmission.findFirst({ where: {
    id: submissionId, activityId: input.activity.id, groupId: input.groupId, userId: input.studentUserId,
    kind: "final", status: { not: "cancelled" }, ...(input.coreAttemptId ? { coreAttemptId: input.coreAttemptId } : {})
  }, select: { id: true, createdAt: true, metadata: true, workspace: { select: { currentSubmissionId: true } },
    workspaceMember: { select: { currentSubmissionId: true, participantId: true } }, sharedSourceId: true, workspaceId: true,
    questions: { orderBy: [{ orderIndex: "asc" }, { id: "asc" }], select: { id: true, questionText: true, studentAnswer: true } } } }) : null;
  const metadata = exportRecord(submission?.metadata);
  if (submissionId && (!submission || metadata.deletion || submission.workspaceId && (
      !submission.workspace || submission.workspace.currentSubmissionId !== submission.sharedSourceId
      || submission.workspaceMember?.currentSubmissionId !== submission.id || submission.workspaceMember?.participantId !== input.participantId))) {
    throw new AppError(409, "HOMEWORK_SUBMISSION_CHANGED", "The submitted work changed. Refresh and try again.");
  }
  const assignment = await prisma.pluginCodingHomeworkAssignment.findUnique({ where: { activityId: input.activity.id }, select: { settings: true } });
  const policy = homeworkGradingPolicy(assignment?.settings);
  const feedback = isHomeworkFeedback(input.feedback) ? input.feedback : null;
  const content = homeworkGradingReportContent(input, feedback, policy.enabled || feedback ? policy : { ...policy, testWeightPercent: 0, codeWeightPercent: 0, questionsWeightPercent: 0, functionTests: [] },
    submission?.questions ?? [], exportRecord(metadata.unscoredTestRun));
  return { ...content, submittedAt: readHomeworkSubmissionTiming(metadata)?.submittedAt ?? submission?.createdAt.toISOString() };
};
