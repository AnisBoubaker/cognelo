"use client";
import { AuthoringSection } from "@cognelo/activity-ui";
import { HelpLabel } from "@cognelo/activity-ui";

import { AppIcon } from "@/components/app-icon";

import { useNotifications } from "@cognelo/activity-ui";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBankAccess } from "@/lib/use-bank-access";
import { AppShell } from "@/components/app-shell";
import { ActivityEditorTabs } from "@/components/activity-editor-tabs";
import { BankActivityInspection } from "@/components/bank-activity-inspection";
import { BankTestActivityView } from "@/components/bank-test-activity-view";
import type { ActivityKnowledgeConceptSelection } from "@cognelo/contracts";
import { api, type ActivityBank, type ActivityDefinition, type ActivityType, type BankActivity } from "@/lib/api";
import { bankActivityRenderers } from "@/lib/activity-renderers";
import { useI18n } from "@/lib/i18n";

type ActivityLike = {
  id: string;
  title: string;
  description: string;
  lifecycle: string;
  config?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  activityType: ActivityType;
};

type ActivityLifecycle = "draft" | "published" | "paused" | "archived";

export default function BankActivityAuthoringPage() {
  const params = useParams<{ activityBankId: string; bankActivityId: string }>();
  const searchParams = useSearchParams();
  const { activityBankId, bankActivityId } = params;
  const { locale, t } = useI18n();
  const notifications = useNotifications();
  const [bank, setBank] = useState<ActivityBank | null>(null);
  useBankAccess(activityBankId, setBank);
  const [activity, setActivity] = useState<BankActivity | null>(null);
  const [activityDefinitions, setActivityDefinitions] = useState<ActivityDefinition[]>([]);
  const [hasQuestionAuthoringAgent, setHasQuestionAuthoringAgent] = useState(false);
  const [lifecycleDraft, setLifecycleDraft] = useState<ActivityLifecycle>("draft");
  const [savingLifecycle, setSavingLifecycle] = useState(false);
  const [error, setError] = useState("");
  const conceptDraftRef = useRef<ActivityKnowledgeConceptSelection[]>([]);
  const updateConceptDraft = useCallback((selections: ActivityKnowledgeConceptSelection[]) => { conceptDraftRef.current = selections; }, []);
  const updateLoadedActivity = useCallback((updated: BankActivity) => {
    setActivity(updated);
    setLifecycleDraft(updated.lifecycle as ActivityLifecycle);
  }, []);

  async function loadPage() {
    const [bankResult, activityResult, typeResult, aiAgentResult] = await Promise.all([
      api.activityBank(activityBankId),
      api.bankActivity(activityBankId, bankActivityId),
      api.activityTypes(),
      api.aiAgentConnections()
    ]);
    const nextActivity = activityResult.activity;
    setBank(bankResult.activityBank);
    setActivityDefinitions(typeResult.registeredDefinitions);
    setHasQuestionAuthoringAgent(
      aiAgentResult.connections.some((connection) => connection.id === aiAgentResult.preferences.questionAuthoringAiAgentConnectionId && connection.isEnabled)
    );
    setActivity(nextActivity);
    conceptDraftRef.current = nextActivity?.knowledgeConcepts?.map((link) => ({ conceptId: link.conceptId, selectsAllSkills: link.selectsAllSkills, selectedSkills: link.selectedSkills, selectedSkillIds: link.selectedSkillIds, selectedMisconceptions: link.selectedMisconceptions, selectedMisconceptionIds: link.selectedMisconceptionIds })) ?? [];
    setLifecycleDraft((nextActivity?.lifecycle ?? "draft") as ActivityLifecycle);
  }

  useEffect(() => {
    loadPage().catch((err) => setError(err instanceof Error ? err.message : t("bankActivityPage.loadError")));
  }, [activityBankId, bankActivityId]);

  const renderedActivity = useMemo<ActivityLike | null>(() => {
    if (!activity) {
      return null;
    }
    return {
      id: activity.id,
      title: activity.title,
      description: activity.description,
      lifecycle: activity.lifecycle,
      config: activity.config,
      metadata: activity.metadata,
      activityType: activity.activityType
    };
  }, [activity]);

  async function saveActivity(input: { title: string; description: string; config: Record<string, unknown> }) {
    if (!activity) {
      throw new Error(t("bankActivityPage.activityNotLoaded"));
    }
    const result = await api.updateBankActivity(activityBankId, activity.id, {
      title: input.title,
      description: input.description,
      config: input.config,
      lifecycle: lifecycleDraft,
      activityTypeKey: activity.activityType.key,
      knowledgeConceptSelections: conceptDraftRef.current
    });
    setActivity(result.activity);
    setLifecycleDraft(result.activity.lifecycle as ActivityLifecycle);
    return {
      id: result.activity.id,
      title: result.activity.title,
      description: result.activity.description,
      lifecycle: result.activity.lifecycle,
      config: result.activity.config,
      metadata: result.activity.metadata,
      activityType: result.activity.activityType
    };
  }

  async function updateLifecycle(nextLifecycle: ActivityLifecycle) {
    if (!activity || savingLifecycle) {
      return;
    }

    const previousLifecycle = lifecycleDraft;
    setLifecycleDraft(nextLifecycle);
    setSavingLifecycle(true);
    setError("");

    try {
      const nextActivity = activity.activityType.key === "test"
        ? (await api.updateBankTest(activityBankId, activity.id, { lifecycle: nextLifecycle })).test.activity
        : (await api.updateBankActivity(activityBankId, activity.id, { lifecycle: nextLifecycle })).activity;
      setActivity(nextActivity);
      setLifecycleDraft(nextActivity.lifecycle as ActivityLifecycle);
      notifications.success(t("bankActivityPage.statusSaved"));
    } catch (err) {
      setLifecycleDraft(previousLifecycle);
      notifications.error(err instanceof Error ? err.message : t("bankActivityPage.statusSaveError"));
    } finally {
      setSavingLifecycle(false);
    }
  }

  function renderAuthoring() {
    if (!renderedActivity || !bank) {
      return <p>{t("common.loading")}</p>;
    }

    if (renderedActivity.activityType.key === "test" && activity && bank) {
      return <BankTestActivityView activity={activity} bank={bank} locale={locale} onActivityUpdated={updateLoadedActivity} />;
    }

    const BankActivityRenderer = activityDefinitions.some((definition) => definition.key === renderedActivity.activityType.key)
      ? bankActivityRenderers[renderedActivity.activityType.key]
      : null;
    if (BankActivityRenderer) {
      return (
        <BankActivityRenderer
          activity={renderedActivity}
          activityBankId={activityBankId}
          bankActivityId={bankActivityId}
          bankTitle={bank?.title ?? ""}
          hasQuestionAuthoringAgent={hasQuestionAuthoringAgent}
          locale={locale}
          onSave={saveActivity}
          t={t}
        />
      );
    }

    return (
      <AuthoringSection title={t("bankActivityPage.unsupportedTitle")} icon="help" headingLevel={2}>
        <p className="muted">{t("bankActivityPage.unsupportedText")}</p>
      </AuthoringSection>
    );
  }

  async function saveConcepts(knowledgeConceptSelections: ActivityKnowledgeConceptSelection[]) {
    if (!activity) return;
    conceptDraftRef.current = knowledgeConceptSelections;
    const result = await api.updateBankActivity(activityBankId, activity.id, { knowledgeConceptSelections, lifecycle: lifecycleDraft });
    setActivity(result.activity);
  }

  return (
    <AppShell>
      <main className="page stack">
        {error ? <p className="error">{error}</p> : null}

        <section className="section stack">
          <div className="section-heading">
            <div className="content-context">
              <p className="eyebrow">{bank?.title ?? t("nav.activityBanks")}</p>
              <h1 className="content-title">{activity?.title ?? t("common.loading")}</h1>
              <p className="muted">
                {activity ? activityTypeLabel(activity.activityType.key) : ""}
                {activity ? ` · ${t(`activityLifecycle.${activity.lifecycle}`)}` : ""}
                {activity?.currentVersion ? ` · v${activity.currentVersion.versionNumber}` : ""}
              </p>
              {activity?.lifecycle === "draft" && activity.currentVersion ? <p className="muted">{t("bankActivityPage.unpublishedChanges", { version: activity.currentVersion.versionNumber })}</p> : null}
            </div>
            <div className="section-actions">
              <Link className="button secondary" href={searchParams.get("testBankActivityId")
                ? `/activity-banks/${activityBankId}/activities/${searchParams.get("testBankActivityId")}`
                : `/activity-banks/${activityBankId}`}>
                <AppIcon name="back" />
                {t("bankActivityPage.backToBank")}
              </Link>
            </div>
          </div>

          {bank && !bank.canEdit ? <span className="metadata-badge">{t("bankAccess.readOnly")}</span> : null}
          {activity && bank?.canEdit ? (
            <div className="field" style={{ maxWidth: 360 }}>
              <HelpLabel help={<>
            {t("bankActivityPage.versionNote")}
          </>}><label htmlFor="bank-activity-lifecycle">{t("bankActivityPage.statusLabel")}</label></HelpLabel>
              <select
                id="bank-activity-lifecycle"
                value={lifecycleDraft}
                disabled={savingLifecycle}
                onChange={(event) => void updateLifecycle(event.target.value as ActivityLifecycle)}
              >
                <option value="draft">{t("activityLifecycle.draft")}</option>
                <option value="published">{t("activityLifecycle.published")}</option>
                <option value="paused">{t("activityLifecycle.paused")}</option>
                <option value="archived">{t("activityLifecycle.archived")}</option>
              </select>
            </div>
          ) : null}
        </section>

        {activity && bank && !bank.canEdit && activity.activityType.key !== "test" ? (
          <BankActivityInspection key={activity.id} activity={activity} />
        ) : bank && activity && activity.activityType.key !== "test" ? (
          <ActivityEditorTabs
            concepts={bank?.subject?.knowledgeConcepts ?? []}
            prerequisites={bank?.subject?.knowledgePrerequisites ?? []}
            selectedConcepts={activity.knowledgeConcepts?.map((link) => ({ conceptId: link.conceptId, selectsAllSkills: link.selectsAllSkills, selectedSkills: link.selectedSkills, selectedSkillIds: link.selectedSkillIds, selectedMisconceptions: link.selectedMisconceptions, selectedMisconceptionIds: link.selectedMisconceptionIds })) ?? []}
            onSaveConcepts={saveConcepts}
            onConceptDraftChange={updateConceptDraft}
            canSuggestConcepts={hasQuestionAuthoringAgent}
            onSuggestConcepts={signal => api.suggestActivityKnowledge("bank", activityBankId, bankActivityId, signal).then(result => result.knowledgeConceptSelections)}
            t={t}
            locale={locale}
            showGradingTab={activityDefinitions.find((definition) => definition.key === activity.activityType.key)?.authoring?.gradingTab === true}
            showPreviewTab={activityDefinitions.find((definition) => definition.key === activity.activityType.key)?.authoring?.previewTab === true}
            showSolutionTab={activityDefinitions.find((definition) => definition.key === activity.activityType.key)?.authoring?.solutionTab === true}
          >
            {renderAuthoring()}
          </ActivityEditorTabs>
        ) : renderAuthoring()}
      </main>
    </AppShell>
  );

  function activityTypeLabel(activityTypeKey: string) {
    const definition = activityDefinitions.find((candidate) => candidate.key === activityTypeKey);
    const localized = definition?.i18n?.[locale];
    return localized?.name ?? definition?.name ?? activity?.activityType.name ?? activityTypeKey;
  }
}
