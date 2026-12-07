import type { HomeworkGradingPolicy } from "./rubric";

export const homeworkComponents = ["tests", "code", "questions"] as const;
export type HomeworkComponent = typeof homeworkComponents[number];
export const componentWeight = { tests: "testWeightPercent", code: "codeWeightPercent", questions: "questionsWeightPercent" } as const;

export function selectedComponents(policy: HomeworkGradingPolicy, questionsAvailable: boolean) {
  return {
    tests: policy.enabled && (policy.testsEnabled ?? (policy.testWeightPercent > 0 || Boolean(policy.functionTests?.length))),
    code: policy.enabled && (policy.codeRubricEnabled ?? policy.codeWeightPercent > 0),
    questions: policy.enabled && questionsAvailable && policy.assessQuestions
  };
}

/** Preserve the relative shares of the remaining components, assigning whole points and an exact total. */
function distribute(policy: HomeworkGradingPolicy, components: HomeworkComponent[], points: number) {
  const weights = { testWeightPercent: 0, codeWeightPercent: 0, questionsWeightPercent: 0 };
  const previousTotal = components.reduce((sum, key) => sum + policy[componentWeight[key]], 0);
  let cumulative = 0, assigned = 0;
  for (const key of components) {
    cumulative += previousTotal ? policy[componentWeight[key]] : 1;
    const next = Math.round(points * cumulative / (previousTotal || components.length));
    weights[componentWeight[key]] = next - assigned;
    assigned = next;
  }
  return weights;
}

export function toggleHomeworkComponent(policy: HomeworkGradingPolicy, key: HomeworkComponent, on: boolean, questionsAvailable: boolean): HomeworkGradingPolicy {
  const selection = selectedComponents(policy, questionsAvailable);
  selection[key] = on && (key !== "questions" || questionsAvailable);
  const others = homeworkComponents.filter(component => component !== key && selection[component]);
  const share = selection[key] ? Math.round(100 / (others.length + 1)) : 0;
  return {
    ...policy, ...distribute(policy, others, 100 - share), [componentWeight[key]]: share,
    enabled: selection[key] || others.length > 0, testsEnabled: selection.tests,
    codeRubricEnabled: selection.code, assessQuestions: selection.questions
  };
}

export function setHomeworkComponentPoints(policy: HomeworkGradingPolicy, key: HomeworkComponent, points: number, questionsAvailable: boolean): HomeworkGradingPolicy {
  const selection = selectedComponents(policy, questionsAvailable);
  const others = homeworkComponents.filter(component => component !== key && selection[component]);
  if (!selection[key] || !others.length || !Number.isFinite(points)) return policy;
  const share = Math.max(0, Math.min(100, Math.round(points)));
  return { ...policy, ...distribute(policy, others, 100 - share), [componentWeight[key]]: share,
    testsEnabled: selection.tests, codeRubricEnabled: selection.code, assessQuestions: selection.questions };
}
