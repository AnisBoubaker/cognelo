"use client";

import { HelpLabel, ToggleSwitch } from "@cognelo/activity-ui";
import type { ActivityAssignmentOverrideField } from "@cognelo/contracts";
import { useI18n } from "@/lib/i18n";
import { ActivityOverrideField } from "./activity-override-field";
import { ActivityStageSchedule, useStageSchedule } from "./activity-stage-schedule";
import { AppIcon } from "./app-icon";
import { DateTimeMinuteInput } from "./date-time-minute-input";
import { type AssignmentValueDraft, type GradebookDraft, type OverrideBaseline, settingLabels, summarizeSetting } from "./activity-settings-values";

export function TimeLimitField({
  disabled,
  idPrefix,
  value,
  onChange
}: {
  disabled: boolean;
  idPrefix: string;
  value: Pick<AssignmentValueDraft, "timeLimitEnabled" | "timeLimitMinutes">;
  onChange: (update: Partial<AssignmentValueDraft>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="stack stack-tight">
      <HelpLabel help={<>{t("groupPage.timeLimitHelp")}</>}><label className="checkbox-row" htmlFor={`${idPrefix}-enabled`}>
        <input
          checked={value.timeLimitEnabled}
          disabled={disabled}
          id={`${idPrefix}-enabled`}
          type="checkbox"
          onChange={(event) => onChange({ timeLimitEnabled: event.target.checked })}
        />
        <span>{t("groupPage.timeLimitEnabled")}</span>
      </label></HelpLabel>
      {value.timeLimitEnabled ? (
        <div className="field">
          <label htmlFor={`${idPrefix}-minutes`}>{t("groupPage.timeLimitMinutes")}</label>
          <input
            disabled={disabled}
            id={`${idPrefix}-minutes`}
            max="1440"
            min="1"
            step="1"
            type="number"
            value={value.timeLimitMinutes}
            onChange={(event) => onChange({ timeLimitMinutes: event.target.value })}
          />
        </div>
      ) : null}
    </div>
  );
}

export function GradebookFields({
  disabled,
  fields = ["pointsPossible", "grading", "attempts", "gradeStrategy"],
  idPrefix,
  value,
  onChange
}: {
  disabled: boolean;
  fields?: ActivityAssignmentOverrideField[];
  idPrefix: string;
  value: GradebookDraft;
  onChange: (update: Partial<GradebookDraft>) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {fields.includes("pointsPossible") ? (
        <div className="field">
          <label htmlFor={`${idPrefix}-points`}>{t("groupPage.pointsPossible")}</label>
          <input
            disabled={disabled}
            id={`${idPrefix}-points`}
            min="0.01"
            step="0.01"
            type="number"
            value={value.pointsPossible}
            onChange={(event) => onChange({ pointsPossible: event.target.value })}
          />
        </div>
      ) : null}
      {fields.includes("grading") ? (
        <>
          <div className="field">
            <label htmlFor={`${idPrefix}-grading`}>{t("groupPage.gradingMode")}</label>
            <select
              disabled={disabled}
              id={`${idPrefix}-grading`}
              value={value.gradingMode}
              onChange={(event) => onChange({ gradingMode: event.target.value as "points" | "pass_fail" })}
            >
              <option value="points">{t("groupPage.gradingModePoints")}</option>
              <option value="pass_fail">{t("groupPage.gradingModePassFail")}</option>
            </select>
          </div>
          {value.gradingMode === "pass_fail" ? (
            <>
              <div className="field">
                <label htmlFor={`${idPrefix}-pass-points`}>{t("groupPage.passThresholdPoints")}</label>
                <input
                  disabled={disabled}
                  id={`${idPrefix}-pass-points`}
                  min="0"
                  step="0.01"
                  type="number"
                  value={value.passThresholdPoints}
                  onChange={(event) => onChange({ passThresholdPoints: event.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor={`${idPrefix}-pass-out-of`}>{t("groupPage.passThresholdOutOf")}</label>
                <input
                  disabled={disabled}
                  id={`${idPrefix}-pass-out-of`}
                  min="0.01"
                  step="0.01"
                  type="number"
                  value={value.passThresholdOutOf}
                  onChange={(event) => onChange({ passThresholdOutOf: event.target.value })}
                />
              </div>
            </>
          ) : null}
        </>
      ) : null}
      {fields.includes("attempts") ? (
        <>
          <div className="field">
            <label htmlFor={`${idPrefix}-attempts`}>{t("groupPage.attemptLimitMode")}</label>
            <select
              disabled={disabled}
              id={`${idPrefix}-attempts`}
              value={value.attemptLimitMode}
              onChange={(event) => onChange({ attemptLimitMode: event.target.value as GradebookDraft["attemptLimitMode"] })}
            >
              <option value="unlimited">{t("groupPage.attemptLimitUnlimited")}</option>
              <option value="max_attempts">{t("groupPage.attemptLimitMax")}</option>
              <option value="until_due">{t("groupPage.attemptLimitUntilDue")}</option>
            </select>
          </div>
          {value.attemptLimitMode === "max_attempts" ? (
            <div className="field">
              <label htmlFor={`${idPrefix}-max-attempts`}>{t("groupPage.maxAttempts")}</label>
              <input
                disabled={disabled}
                id={`${idPrefix}-max-attempts`}
                min="1"
                step="1"
                type="number"
                value={value.maxAttempts}
                onChange={(event) => onChange({ maxAttempts: event.target.value })}
              />
            </div>
          ) : null}
        </>
      ) : null}
      {fields.includes("gradeStrategy") ? (
        <>
          <div className="field">
            <label htmlFor={`${idPrefix}-grade-strategy`}>{t("groupPage.gradeStrategy")}</label>
            <select
              disabled={disabled}
              id={`${idPrefix}-grade-strategy`}
              value={value.gradeStrategy}
              onChange={(event) => onChange({ gradeStrategy: event.target.value as GradebookDraft["gradeStrategy"] })}
            >
              <option value="latest">{t("groupPage.gradeStrategyLatest")}</option>
              <option value="best">{t("groupPage.gradeStrategyBest")}</option>
              <option value="first">{t("groupPage.gradeStrategyFirst")}</option>
              <option value="weighted_average">{t("groupPage.gradeStrategyWeightedAverage")}</option>
            </select>
          </div>
          {value.gradeStrategy === "weighted_average" ? (
            <label className="checkbox-row" htmlFor={`${idPrefix}-drop-lowest`}>
              <input
                checked={value.dropLowestAttempt}
                disabled={disabled}
                id={`${idPrefix}-drop-lowest`}
                type="checkbox"
                onChange={(event) => onChange({ dropLowestAttempt: event.target.checked })}
              />
              <span>{t("groupPage.dropLowestAttempt")}</span>
            </label>
          ) : null}
        </>
      ) : null}
    </>
  );
}

type OverrideDraft = AssignmentValueDraft & { groupId: string; overrideFields: ActivityAssignmentOverrideField[] };
type OverrideProps = {
  group: OverrideDraft;
  baseline: OverrideBaseline;
  disabled: boolean;
  onChange: (update: Partial<AssignmentValueDraft>) => void;
  onToggle: (field: ActivityAssignmentOverrideField, checked: boolean) => void;
};

const fieldIds: Partial<Record<ActivityAssignmentOverrideField, string>> = { availableFrom: "from", availableUntil: "until", visibility: "visible", timeLimit: "time-limit" };

function OverrideControl({ field, group, disabled, onChange }: Pick<OverrideProps, "group" | "disabled" | "onChange"> & {
  field: ActivityAssignmentOverrideField;
}) {
  const { t, locale } = useI18n();
  const key = fieldIds[field] ?? field;
  const id = `activity-group-${key}-value-${group.groupId}`;
  if (field === "availableFrom" || field === "availableUntil") {
    return <>
      <label className="sr-only" htmlFor={id}>{t(settingLabels[field])}</label>
      <DateTimeMinuteInput id={id} disabled={disabled} value={group[field]} onChange={date => onChange({ [field]: date })} />
    </>;
  }
  if (field === "timeLimit") {
    return <div className="override-duration">
      <ToggleSwitch locale={locale} checked={group.timeLimitEnabled} disabled={disabled}
        label={t("groupPage.timeLimitEnabled")} help={t("groupPage.timeLimitHelp")}
        onChange={timeLimitEnabled => onChange({ timeLimitEnabled })} />
      {group.timeLimitEnabled ? <label className="field">
        {t("groupPage.timeLimitMinutes")}
        <input id={id + "-minutes"} type="number" min={1} max={1440} value={group.timeLimitMinutes}
          disabled={disabled} onChange={event => onChange({ timeLimitMinutes: event.target.value })} />
      </label> : null}
    </div>;
  }
  if (field === "visibility" || field === "requireSafeExamBrowser" || field === "gradeChallenges") {
    const flag = { visibility: "isVisible", requireSafeExamBrowser: "requireSafeExamBrowser", gradeChallenges: "gradeChallengesEnabled" } as const;
    const setting = flag[field];
    return <ToggleSwitch locale={locale} checked={group[setting]} disabled={disabled}
      label={<span className="sr-only">{t(settingLabels[field])}</span>}
      onChange={value => onChange({ [setting]: value })} />;
  }
  return <div className="settings-grid activity-group-gradebook-fields">
    <GradebookFields disabled={disabled} fields={[field]} idPrefix={`activity-group-${group.groupId}`} value={group} onChange={onChange} />
  </div>;
}

export function AssignmentOverrideFields(props: OverrideProps) {
  const { group, baseline, disabled, onToggle, onChange } = props;
  const { t, locale } = useI18n();
  const { stages, summative, supportsSafeExamBrowser } = useStageSchedule();
  const until = group.overrideFields.includes("availableUntil") ? group.availableUntil : baseline.values.availableUntil;
  function row(field: ActivityAssignmentOverrideField) {
    return (
      <ActivityOverrideField key={field} id={`activity-group-${fieldIds[field] ?? field}-${group.groupId}`}
        label={t(settingLabels[field])} checked={group.overrideFields.includes(field)} disabled={disabled}
        source={baseline.sources[field]} inherited={summarizeSetting(baseline.values, field, t, locale)}
        onToggle={checked => onToggle(field, checked)}>
        <OverrideControl field={field} group={group} disabled={disabled} onChange={onChange} />
      </ActivityOverrideField>
    );
  }
  return (
    <div className="settings-overrides">
      <section className="override-category">
        <h4><AppIcon name="schedule" />{t("activityExceptions.schedule")}</h4>
        {row("availableFrom")}
        {row("availableUntil")}
        {!stages.length && row("timeLimit")}
      </section>
      <ActivityStageSchedule value={group.submissionStages} inherited={baseline.values.submissionStages} sources={baseline.stageSources}
        onChange={submissionStages => onChange({ submissionStages })} availableUntil={until} disabled={disabled}
        legacyTimeLimit={baseline.values.timeLimitEnabled ? Number(baseline.values.timeLimitMinutes) : null} />
      <section className="override-category">
        <h4><AppIcon name="visible" />{t("activityExceptions.access")}</h4>
        {row("visibility")}
        {summative && !stages.length && supportsSafeExamBrowser !== false && row("requireSafeExamBrowser")}
      </section>
      {summative ? <section className="override-category override-grading">
        <h4><AppIcon name="review" />{t("activityExceptions.grading")}</h4>
        {row("attempts")}
        {row("pointsPossible")}
        {row("grading")}
        {row("gradeStrategy")}
        {row("gradeChallenges")}
      </section> : null}
    </div>
  );
}
