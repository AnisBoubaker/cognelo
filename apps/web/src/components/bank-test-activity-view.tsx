"use client";
import { AuthoringSection, getAuthoringCopy, ToggleSwitch } from "@cognelo/activity-ui";
import { HelpLabel } from "@cognelo/activity-ui";

import { TestAiGradingInstructionsAction } from "./test-ai-grading-instructions";
import { AppIcon } from "@/components/app-icon";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConfirmationDialog, EditActionBar, ProgressDialog, RichTextEditor, useNotifications, useUnsavedChangesGuard } from "@cognelo/activity-ui";
import { TestCompositionEditor } from "@/components/test-composition-editor";
import {
  api,
  type ActivityBank,
  type ActivityDefinition,
  type ActivityType,
  type BankActivity,
  type BankTest,
  type BankTestItem
} from "@/lib/api";
import { activityCreationConfig } from "@/lib/activity-creation-defaults";
import { type Locale, useI18n } from "@/lib/i18n";

type Props = {
  activity: BankActivity;
  bank: ActivityBank;
  locale: Locale;
  onActivityUpdated?: (activity: BankActivity) => void;
};

const excludedNestedTypes = new Set(["test"]);

export function BankTestActivityView({ activity, bank, locale, onActivityUpdated }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const notifications = useNotifications();
  const [test, setTest] = useState<BankTest | null>(null);
  const [definitions, setDefinitions] = useState<ActivityDefinition[]>([]);
  const [activityTypes, setActivityTypes] = useState<ActivityType[]>([]);
  const [banks, setBanks] = useState<ActivityBank[]>([]);
  const [title, setTitle] = useState(activity.title);
  const [description, setDescription] = useState(activity.description);
  const [savedSettings, setSavedSettings] = useState("");
  const [busy, setBusy] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [itemPendingRemoval, setItemPendingRemoval] = useState<BankTestItem | null>(null);
  const [showActivityPicker, setShowActivityPicker] = useState(false);
  const hasUnsavedSettings = Boolean(test && (
    title !== test.activity.title || description !== test.activity.description || JSON.stringify(test.settings) !== savedSettings
  ));

  const refresh = useCallback(async () => {
    const [testResult, typeResult, bankResult] = await Promise.all([
      api.bankTest(bank.id, activity.id),
      api.activityTypes(),
      bank.subjectId ? api.activityBanks(bank.subjectId) : Promise.resolve({ activityBanks: [] })
    ]);
    setTest(testResult.test);
    setLoadFailed(false);
    setTitle(testResult.test.activity.title);
    setDescription(testResult.test.activity.description);
    setSavedSettings(JSON.stringify(testResult.test.settings));
    setDefinitions(typeResult.registeredDefinitions);
    setActivityTypes(typeResult.activityTypes);
    setBanks(bankResult.activityBanks);
    onActivityUpdated?.(testResult.test.activity);
  }, [activity.id, bank.id, bank.subjectId, onActivityUpdated]);

  useEffect(() => {
    refresh().catch((reason) => {
      setLoadFailed(true);
      notifications.error(reason instanceof Error ? reason.message : "Could not load the reusable Test.");
    });
  }, [notifications, refresh]);

  async function perform(action: () => Promise<unknown>, successMessage?: string) {
    setBusy(true);
    try {
      await action();
      await refresh();
      if (successMessage) notifications.success(successMessage);
      return true;
    } catch (reason) {
      notifications.error(reason instanceof Error ? reason.message : "The reusable Test could not be updated.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addItem(input: Record<string, unknown>) {
    setBusy(true);
    try {
      await api.createBankTestItem(bank.id, activity.id, input);
      await refresh();
      setShowActivityPicker(false);
      notifications.success("Activity copied into the reusable Test.");
      return true;
    } catch (reason) {
      notifications.error(reason instanceof Error ? reason.message : "The activity could not be added to this Test.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createTestActivity(activityType: ActivityType) {
    if (!test) return;
    const definition = definitions.find((candidate) => candidate.key === activityType.key);
    await addItem({
      source: "local",
      activityTypeKey: activityType.key,
      title: definition?.i18n?.[locale]?.defaultTitle ?? definition?.name ?? activityType.name,
      description: "",
      config: activityCreationConfig(activityType.key, definition, bank.subject?.programmingLanguage),
      position: test.items.length
    });
  }

  async function addBankActivityToTest(bankActivity: BankActivity) {
    if (!test) return;
    await addItem({
      source: "bank",
      bankActivityId: bankActivity.id,
      activityVersionId: bankActivity.currentVersionId ?? undefined,
      position: test.items.length
    });
  }

  const saveSettings = useCallback(async () => {
    if (!test) return;
    await perform(
      () => api.updateBankTest(bank.id, activity.id, { title: title.trim(), description, settings: { ...test.settings, layout: undefined } }),
      "Reusable Test settings saved."
    );
  }, [activity.id, bank.id, description, test, title]);

  useUnsavedChangesGuard(useMemo(() => ({
    isDirty: hasUnsavedSettings,
    onSave: saveSettings,
    onDiscard: () => {
      if (!test) return;
      setTitle(test.activity.title);
      setDescription(test.activity.description);
      setTest({ ...test, settings: JSON.parse(savedSettings) });
    }
  }), [hasUnsavedSettings, saveSettings, savedSettings, test]));

  if (!test) {
    return <section className="section"><p className="muted">{loadFailed ? "Reusable Test unavailable." : "Loading Test…"}</p></section>;
  }

  const settings = test.settings;
  return (
    <div className="stack">
      <AuthoringSection title={getAuthoringCopy(locale).assessmentDetails} icon="settings" headingLevel={2}>
        <div className="field">
          <label htmlFor="bank-test-title">Title</label>
          <input id="bank-test-title" value={title} disabled={busy || !bank.canEdit} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="bank-test-description">Instructions shown to students</label>
          <RichTextEditor id="bank-test-description" value={description} disabled={busy || !bank.canEdit} locale={locale} onChange={setDescription} />
        </div>
        <div className="form-grid-two">
          <div className="field">
            <HelpLabel help={<>Copied when this Test is added to a course. Existing course settings stay independent.</>}><label htmlFor="bank-test-time-limit">Default course time limit in minutes (optional)</label></HelpLabel>
            <input id="bank-test-time-limit" min={1} type="number" value={settings.timeLimitMinutes ?? ""} disabled={busy || !bank.canEdit} onChange={(event) => setTest({ ...test, settings: { ...settings, timeLimitMinutes: event.target.value ? Number(event.target.value) : null } })} />

          </div>
          <div className="field">
            <label htmlFor="bank-test-navigation">Navigation</label>
            <select id="bank-test-navigation" value={settings.navigationMode} disabled={busy || !bank.canEdit} onChange={(event) => setTest({ ...test, settings: { ...settings, navigationMode: event.target.value as "free" | "sequential" } })}>
              <option value="free">Students may move freely</option>
              <option value="sequential">Sequential</option>
            </select>
          </div>
        </div>
        <ToggleSwitch locale={locale} label={t("testComposition.randomize")} checked={settings.randomizeItems} disabled={busy || !bank.canEdit} onChange={randomizeItems => setTest({ ...test, settings: { ...settings, randomizeItems } })} />
        <ToggleSwitch locale={locale} label={"Allow students to resume an unfinished attempt"} checked={settings.allowResume} disabled={busy || !bank.canEdit} onChange={allowResume => setTest({ ...test, settings: { ...settings, allowResume } })} />
        {bank.canEdit ? <EditActionBar
          isDirty={hasUnsavedSettings}
          isSaving={busy}
          savedLabel="Everything is saved."
          unsavedLabel="You have unsaved changes."
          saveLabel="Save Test settings"
          savingLabel="Saving..."
          cancelLabel="Cancel"
          onCancel={() => {
            setTitle(test.activity.title);
            setDescription(test.activity.description);
            setTest({ ...test, settings: JSON.parse(savedSettings) });
          }}
          onSave={saveSettings}
          saveDisabled={!title.trim()}
          secondaryActions={bank.canCreate && (
            <button className="button secondary" disabled={busy || hasUnsavedSettings} type="button" onClick={async () => {
              setBusy(true);
              setDuplicating(true);
              try {
                const result = await api.duplicateBankActivity(bank.id, activity.id, `${test.activity.title} (copy)`);
                notifications.success("Reusable Test duplicated as a draft.");
                router.push(`/activity-banks/${bank.id}/activities/${result.activity.id}`);
              } catch (reason) {
                notifications.error(reason instanceof Error ? reason.message : "The Test could not be duplicated.");
              } finally {
                setBusy(false);
                setDuplicating(false);
              }
            }}><AppIcon name="duplicate" /> Duplicate Test</button>
          )}
        /> : null}
      </AuthoringSection>

      <AuthoringSection title={t("testComposition.heading")} icon="assign" tone="violet" headingLevel={2}>
        {bank.canEdit ? <div className="row wrap"><TestAiGradingInstructionsAction scope="bank" ownerId={bank.id}
          activityId={activity.id} disabled={busy || hasUnsavedSettings} onApplied={refresh} /></div> : null}
        <TestCompositionEditor scope="bank" ownerId={bank.id} activityId={activity.id} items={test.items}
          layout={test.settings.layout} canManage={bank.canEdit === true} canCreate={bank.canCreate === true} canDelete={bank.canDelete === true} disabled={busy || hasUnsavedSettings}
          itemHref={item => `/activity-banks/${bank.id}/activities/${item.bankActivityId}?testBankActivityId=${activity.id}`} removeItem={setItemPendingRemoval}
          updateItem={(item, patch) => perform(() => api.updateBankTestItem(bank.id, activity.id, item.id, patch))}
          saveLayout={(layout, expectedLayout) => perform(() => api.updateBankTest(bank.id, activity.id, { settings: { layout }, expectedLayout }))}
          pickerOpen={showActivityPicker} openPicker={() => setShowActivityPicker(true)}
          picker={{ activityTypes, activityDefinitions: definitions, activityBanks: banks, disabled: busy, creationScope: "bank", excludedBankActivityTypeKeys: excludedNestedTypes,
            eyebrow: t("testComposition.composition"), title: t("testComposition.picker"),
            onClose: () => setShowActivityPicker(false), onSelectActivityType: createTestActivity, onSelectBankActivity: addBankActivityToTest }} />
      </AuthoringSection>
      <ConfirmationDialog
        open={Boolean(itemPendingRemoval)}
        eyebrow="Remove Test activity"
        title="Remove this activity from the reusable Test?"
        message={itemPendingRemoval ? <><strong>{itemPendingRemoval.activity.title}</strong> will be removed from the current Test draft. Published Test versions and existing course copies remain intact.</> : null}
        confirmLabel={busy ? "Removing…" : "Remove activity"}
        cancelLabel="Keep activity"
        confirmVariant="danger"
        isConfirming={busy}
        onCancel={() => setItemPendingRemoval(null)}
        onConfirm={async () => {
          if (!itemPendingRemoval) return;
          const removed = await perform(() => api.deleteBankTestItem(bank.id, activity.id, itemPendingRemoval.id), "Activity removed from the reusable Test.");
          if (removed) setItemPendingRemoval(null);
        }}
      />
      <ProgressDialog
        open={duplicating}
        eyebrow={test.activity.title}
        title="Duplicate reusable Test"
        progressLabel="Duplication progress"
      />
    </div>
  );
}
