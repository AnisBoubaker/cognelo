import type { ActivityAssignmentOverrideField, SubmissionStagePolicies, SubmissionStagePolicy } from "@cognelo/contracts";
import { mergeSubmissionStagePolicies } from "@cognelo/contracts";
import type { CourseActivityAssignmentSettings } from "@/lib/api";

export type GradebookDraft = {
  pointsPossible: string;
  gradingMode: "points" | "pass_fail";
  passThresholdPoints: string;
  passThresholdOutOf: string;
  attemptLimitMode: "unlimited" | "max_attempts" | "until_due";
  maxAttempts: string;
  gradeStrategy: "latest" | "best" | "first" | "weighted_average";
  dropLowestAttempt: boolean;
};
export type AssignmentValueDraft = GradebookDraft & {
  submissionStages: SubmissionStagePolicies;
  availableFrom: string;
  availableUntil: string;
  timeLimitEnabled: boolean;
  timeLimitMinutes: string;
  isVisible: boolean;
  requireSafeExamBrowser: boolean;
  gradeChallengesEnabled: boolean;
};
export type GroupAssignmentDraft = AssignmentValueDraft & {
  groupings: Array<{ id: string; title: string }>;
  teamGroupingId: string;
  allowIndividualSubmission: boolean;
  teamworkLocked: boolean;
  groupId: string;
  title: string;
  assigned: boolean;
  overrideFields: ActivityAssignmentOverrideField[];
  students: CourseActivityAssignmentSettings["groups"][number]["students"];
  teams: CourseActivityAssignmentSettings["groups"][number]["teams"];
  exceptions: ExceptionDraft[];
};
export type ExceptionDraft = AssignmentValueDraft & { key: string; teamId: string | null; participantId: string | null; overrideFields: ActivityAssignmentOverrideField[] };

export function copyGeneralField(general: AssignmentValueDraft, field: ActivityAssignmentOverrideField): Partial<AssignmentValueDraft> {
  switch (field) {
    case "availableFrom": return { availableFrom: general.availableFrom };
    case "availableUntil": return { availableUntil: general.availableUntil };
    case "timeLimit": return {
      timeLimitEnabled: general.timeLimitEnabled,
      timeLimitMinutes: general.timeLimitMinutes
    };
    case "visibility": return { isVisible: general.isVisible };
    case "requireSafeExamBrowser": return { requireSafeExamBrowser: general.requireSafeExamBrowser };
    case "gradeChallenges": return { gradeChallengesEnabled: general.gradeChallengesEnabled };
    case "pointsPossible": return { pointsPossible: general.pointsPossible };
    case "grading": return {
      gradingMode: general.gradingMode,
      passThresholdPoints: general.passThresholdPoints,
      passThresholdOutOf: general.passThresholdOutOf
    };
    case "attempts": return { attemptLimitMode: general.attemptLimitMode, maxAttempts: general.maxAttempts };
    case "gradeStrategy": return {
      gradeStrategy: general.gradeStrategy,
      dropLowestAttempt: general.dropLowestAttempt
    };
  }
}

export type OverrideBaseline = {
  values: AssignmentValueDraft;
  sources: Partial<Record<ActivityAssignmentOverrideField, string>>;
  stageSources?: Record<string, Partial<Record<keyof SubmissionStagePolicy, string>>>;
};

// Resolve each field independently, just as the learner policy does. For an entire
// team only the section is common to all members. An individual can inherit multiple team rules.
export function exceptionBaseline(general: AssignmentValueDraft, group: GroupAssignmentDraft, participantId?: string | null) {
  const values = { ...general };
  const sources: OverrideBaseline["sources"] = {};
  const stageSources: NonNullable<OverrideBaseline["stageSources"]> = {};
  function apply(rule: GroupAssignmentDraft | ExceptionDraft, source: string) {
    for (const field of rule.overrideFields) {
      Object.assign(values, copyGeneralField(rule, field));
      sources[field] = source;
    }
    for (const [stageId, policy] of Object.entries(rule.submissionStages)) {
      const fields = stageSources[stageId] ??= {};
      for (const key of Object.keys(policy) as (keyof SubmissionStagePolicy)[]) {
        if (policy[key] !== undefined) fields[key] = source;
      }
    }
    values.submissionStages = mergeSubmissionStagePolicies(values.submissionStages, rule.submissionStages);
  }
  apply(group, group.title);
  if (participantId) {
    const memberships = new Map(group.teams.filter(team => team.participantIds.includes(participantId)).map(team => [team.id, team]));
    for (const rule of [...group.exceptions].reverse()) {
      const team = rule.teamId && memberships.get(rule.teamId);
      if (team) apply(rule, `${team.groupingTitle} · ${team.title}`);
    }
  }
  return { values, sources, stageSources };
}

export const settingLabels = {
  availableFrom: "groupPage.availableFrom",
  availableUntil: "groupPage.availableUntil",
  timeLimit: "groupPage.timeLimit",
  visibility: "courseDetail.contentVisibleLabel",
  requireSafeExamBrowser: "groupPage.requireSafeExamBrowser",
  gradeChallenges: "groupPage.gradeChallengesEnabled",
  pointsPossible: "groupPage.pointsPossible",
  grading: "groupPage.gradingMode",
  attempts: "groupPage.attemptLimitMode",
  gradeStrategy: "groupPage.gradeStrategy"
} satisfies Record<ActivityAssignmentOverrideField, string>;

// Draft dates are already in course-local wall time. Do not shift them into the browser's zone.
export function formatDraftDate(date: string, locale: string) {
  const parsed = new Date(date + "Z");
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }).format(parsed);
}

export function summarizeSetting(
  value: AssignmentValueDraft,
  field: ActivityAssignmentOverrideField,
  t: (key: string, vars?: Record<string, string | number>) => string,
  locale: string
) {
  const onOff = (flag: boolean) => t(flag ? "activityExceptions.on" : "activityExceptions.off");
  switch (field) {
    case "availableFrom":
    case "availableUntil": {
      const date = value[field];
      return date ? formatDraftDate(date, locale) : t(field === "availableFrom" ? "activityExceptions.noStart" : "activityExceptions.noEnd");
    }
    case "timeLimit": return value.timeLimitEnabled ? t("activityExceptions.minutes", { count: value.timeLimitMinutes }) : t("activityExceptions.noLimit");
    case "visibility": return onOff(value.isVisible);
    case "requireSafeExamBrowser": return onOff(value.requireSafeExamBrowser);
    case "gradeChallenges": return onOff(value.gradeChallengesEnabled);
    case "pointsPossible": return value.pointsPossible;
    case "grading": return value.gradingMode === "points" ? t("groupPage.gradingModePoints")
      : `${t("groupPage.gradingModePassFail")} · ${value.passThresholdPoints}/${value.passThresholdOutOf}`;
    case "attempts": return value.attemptLimitMode === "max_attempts" ? value.maxAttempts
      : t(value.attemptLimitMode === "until_due" ? "groupPage.attemptLimitUntilDue" : "groupPage.attemptLimitUnlimited");
    case "gradeStrategy": {
      const strategy = { latest: "Latest", first: "First", best: "Best", weighted_average: "WeightedAverage" };
      const label = t(`groupPage.gradeStrategy${strategy[value.gradeStrategy]}`);
      return value.gradeStrategy === "weighted_average" && value.dropLowestAttempt ? `${label} · ${t("groupPage.dropLowestAttempt")}` : label;
    }
  }
}
