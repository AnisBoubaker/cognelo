import { homeworkGradebookActions } from "./gradebook-action-definitions";
import { homeworkSubmissionStages } from "./submission-stages";
import { z } from "zod";
import type { ActivityPlugin } from "@cognelo/activity-sdk";
import { codingHomeworkGraderDatabaseModule } from "./db";
export * from "./algorithm";
export * from "./parsers";
export type { HomeworkTestGenerationProgress } from "./function-tests";
export * from "./web/client";
export * from "./web/coding-homework-grader-activity-view";
export * from "./web/coding-homework-manual-grading-panel";
export * from "./web/homework-rubric-review";
export { isHomeworkFeedback, calculateHomeworkFeedback, type HomeworkGradingPolicy } from "./rubric";

export const codingHomeworkGraderPlugin: ActivityPlugin = {
  key: "coding-homework-grader",
  packageName: "@cognelo/plugin-coding-homework-grader",
  name: "Programming Homework",
  db: codingHomeworkGraderDatabaseModule,
  activities: [
    {
      key: "coding-homework-grader",
      assessmentFlow: "deferred",
      gradebookActions: homeworkGradebookActions,
      submissionStages: homeworkSubmissionStages,
      preparationMediaFields: ["assignmentMarkdown"],
      supportsTeamwork: true,
      usesMaterialEmbeddings: true,
      authoring: { gradingTab: true },
      name: "Programming Homework",
      description: "Programming assignment submission and grading workflow.",
      defaultCategoryIds: ["programming"],
      icon: "file-code",
      supportsWorkInspection: true,
      studentConfig: (config) => ({ gradingMode: config.gradingMode, maxAttempts: config.maxAttempts, repositoryTemplateUrl: config.repositoryTemplateUrl }),
      studentView: { mode: "read_only" },
      grading: {
        supportsAttempts: true,
        supportsRegrading: true,
        supportsAnswerExport: true,
        supportsGradingReport: true,
        supportsManualGrading: true,
        supportsAiFeedback: true,
        supportsAiFeedbackGrading: true,
        supportsFeedbackRenderer: true,
        supportsAnalyticsPayloads: true,
        defaultMaxAttempts: 3
      },
      manualGrading: {
        rendererKey: "coding-homework-grader-manual-grading"
      },
      aiFeedback: { rendererKey: "homework-rubric-review", calculatedGradeOnly: true },
      i18n: {
        en: {
          name: "Programming Homework",
          description: "Programming assignment submission and grading workflow.",
          defaultTitle: "Programming Homework"
        },
        fr: {
          name: "Devoir de programmation",
          description: "Remise et évaluation des devoirs de programmation.",
          defaultTitle: "Devoir de programmation"
        },
        zh: {
          name: "编程作业",
          description: "编程作业提交与评分流程。",
          defaultTitle: "编程作业"
        },
        ar: {
          name: "واجب البرمجة",
          description: "سير عمل لتسليم واجبات البرمجة وتصحيحها.",
          defaultTitle: "واجب البرمجة"
        }
      },
      defaultConfig: {
        gradingMode: "manual",
        maxAttempts: 3
      },
      configSchema: z.object({
        gradingMode: z.enum(["manual", "automated", "hybrid"]).default("manual"),
        maxAttempts: z.number().int().min(1).max(100).default(3),
        repositoryTemplateUrl: z.string().url().optional(),
        assignmentMarkdown: z.string().max(50000).optional()
      })
    }
  ]
};
