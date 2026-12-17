"use client";

import { useEffect, useState } from "react";
import { AppIcon } from "./app-icon";
import { AuthoringSection, CodeRenderer, MarkdownRenderer } from "@cognelo/activity-ui";
import { MarkdownBlocksView, parseMcqSource } from "@cognelo/plugin-mcq";
import { parseParsonsConfig } from "@cognelo/plugin-parsons";
import { createCodingHomeworkGraderClient, type CodingHomeworkParsedFunction, type HomeworkGradingPolicy } from "@cognelo/plugin-coding-homework-grader";
import { api, apiAbsoluteUrl, apiRequest, type BankActivity } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

type Inspection = {
  prompt?: string;
  files?: { path: string; code: string; language?: string }[];
  tests?: { name: string; code: string; input?: string; output?: string }[];
  rubrics?: { criteria: { id: string; title: string; description: string; weightPercent: number }[]; instructions: string }[];
  links?: { title: string; href: string }[];
};

async function loadInspection(activity: BankActivity): Promise<Inspection> {
  const { bankId, id } = activity;
  switch (activity.activityType.key) {
    case "coding-exercise": {
      const { tests, referenceSolution } = await api.bankCodingExerciseHiddenTests(bankId, id);
      const grading = referenceSolution?.privateConfig.aiFeedback;
      return {
        files: referenceSolution?.sourceCode ? [{ path: "", code: referenceSolution.sourceCode }] : [],
        tests: tests.map(test => ({ name: test.name, code: test.testCode, input: test.stdin, output: test.expectedOutput })),
        rubrics: grading ? [grading] : []
      };
    }
    case "web-design-coding-exercise": {
      const { tests, referenceBundle } = await api.bankWebDesignExerciseTests(bankId, id);
      return {
        files: referenceBundle?.files.map(file => ({ path: file.path, code: file.starterCode, language: file.language })),
        tests: tests.map(test => ({ name: test.name, code: test.testCode }))
      };
    }
    case "coding-homework-grader": {
      const base = `/activity-banks/${bankId}/activities/${id}/coding-homework-grader`;
      const [authoring, solution] = await Promise.all([
        createCodingHomeworkGraderClient(apiRequest).getBankAuthoring(bankId, id),
        apiRequest<{ functions: CodingHomeworkParsedFunction[] }>(`${base}/teacher-solution`)
      ]);
      const grading = authoring.assignment.settings.grading as HomeworkGradingPolicy | undefined;
      const links = [...authoring.providedFiles, ...(authoring.assignmentPdf ? [authoring.assignmentPdf] : [])];
      return {
        prompt: authoring.assignment.promptMarkdown,
        links: links.map(file => ({ title: file.originalName, href: apiAbsoluteUrl(`${base}/activity-file?attachmentId=${encodeURIComponent(file.id)}`) })),
        files: solution.functions.map(fn => ({ path: fn.sourcePath, language: fn.languageKey, code: fn.functionCode })),
        rubrics: grading ? [grading.code, grading.questions] : [],
        tests: grading?.functionTests?.flatMap(suite => suite.cases.map(test => ({
          name: `${suite.name} · ${test.title}`, code: test.code, input: test.stdin, output: test.expectedOutput
        })))
      };
    }
    case "parsons-problem": {
      const config = parseParsonsConfig(activity.config ?? {});
      return { prompt: config.prompt, files: [{ path: "", code: config.solution, language: config.language }] };
    }
    default: return {};
  }
}

export function BankActivityInspection({ activity }: { activity: BankActivity }) {
  const { t } = useI18n();
  const [details, setDetails] = useState<Inspection | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    loadInspection(activity).then(result => { if (current) setDetails(result); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [activity]);
  if (failed) return <p role="alert" className="error">{t("bankActivityPage.loadError")}</p>;
  if (!details) return <p role="status">{t("common.loading")}</p>;
  const config = activity.config ?? {};
  const mcq = activity.activityType.key === "mcq" ? parseMcqSource(String(config.source ?? ""), String(config.defaultCodeLanguage ?? "none")) : null;
  const prompt = details.prompt || String(config.prompt ?? "");
  return (
    <div className="stack bank-inspection">
      <AuthoringSection title={t("bankAccess.preview")} icon="visible" headingLevel={2}>
        {activity.description ? <MarkdownRenderer markdown={activity.description} /> : null}
        {prompt && prompt !== activity.description ? <MarkdownRenderer markdown={prompt} /> : null}
        {details.links?.map(link => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{link.title}</a>)}
        {mcq ? <>
          <MarkdownBlocksView blocks={mcq.introBlocks} />
          {mcq.questions.map(question => <article className="preview-panel stack" key={question.id}>
            <MarkdownBlocksView blocks={question.leadingBlocks} />
            <h3>{question.title}</h3>
            <MarkdownBlocksView blocks={question.promptBlocks} />
            {question.choices.map(choice => <div key={choice.id} className="row">
              <input type={question.mode === "single" ? "radio" : "checkbox"} checked={choice.isCorrect === true}
                aria-label={t(choice.isCorrect ? "bankAccess.correct" : "bankAccess.incorrect")} disabled />
              <MarkdownBlocksView blocks={choice.blocks} compact />
            </div>)}
          </article>)}
          {mcq.errors.length ? <CodeRenderer code={String(config.source ?? "")} /> : null}
        </> : null}
        {typeof config.starterCode === "string" && config.starterCode ? <CodeRenderer code={config.starterCode} /> : null}
        {Array.isArray(config.files) ? config.files.map(file => <div key={file.id} className="stack">
          <strong>{file.path}</strong><CodeRenderer code={file.starterCode ?? file.blankTemplate ?? ""} language={file.language} />
        </div>) : null}
      </AuthoringSection>
      {details.files?.length ? <AuthoringSection title={t("bankAccess.solution")} icon="hidden" headingLevel={2}>
        {details.files.map((file, index) => <div key={index} className="stack">
          {file.path ? <strong>{file.path}</strong> : null}
          <CodeRenderer code={file.code} language={file.language} />
        </div>)}
      </AuthoringSection> : null}
      {details.rubrics?.map((rubric, index) => rubric?.criteria?.length || rubric?.instructions ?
        <AuthoringSection key={index} title={t(details.rubrics?.length === 2 ? (index ? "bankAccess.answers" : "bankAccess.code") : "bankAccess.rubric")} icon="check" headingLevel={2}>
          {rubric.criteria?.map(criterion => <div key={criterion.id}>
            <strong>{criterion.title} · {criterion.weightPercent}%</strong><p>{criterion.description}</p>
          </div>)}
          {rubric.instructions ? <MarkdownRenderer markdown={rubric.instructions} /> : null}
        </AuthoringSection> : null)}
      {details.tests?.length ? <AuthoringSection title={t("bankAccess.tests")} icon="check" headingLevel={2}>
        {details.tests.map((test, index) => <details key={index} className="preview-panel">
          <summary>{test.name}</summary>
          {test.code ? <CodeRenderer code={test.code} /> : null}
          {test.input ? <><strong>{t("bankAccess.input")}</strong><CodeRenderer code={test.input} /></> : null}
          {test.output !== undefined ? <><strong>{t("bankAccess.output")}</strong><CodeRenderer code={test.output} /></> : null}
        </details>)}
      </AuthoringSection> : null}
      {activity.knowledgeConcepts?.length ? <AuthoringSection title={t("activityConcepts.conceptsTab")} icon="arrange" headingLevel={2}>
        {activity.knowledgeConcepts.map(link => <div key={link.conceptId}>
          <AppIcon name="arrange" /> <strong>{link.concept.title}</strong>
          <p className="muted">{[...link.selectedSkills, ...link.selectedMisconceptions].join(" · ")}</p>
        </div>)}
      </AuthoringSection> : null}
    </div>
  );
}
