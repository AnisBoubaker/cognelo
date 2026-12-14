"use client";
import { HelpLabel, RichTextEditor, useDialogs } from "@cognelo/activity-ui";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ActionsMenu, type MenuAction } from "@/components/actions-menu";
import { AppIcon } from "@/components/app-icon";
import { AppShell } from "@/components/app-shell";
import { api, ApiError, type ProgrammingLanguageOption, type Subject, type SubjectProgrammingLanguage } from "@/lib/api";
import { locales, useI18n, type Locale } from "@/lib/i18n";
import { subjectMultipleProgrammingLanguages } from "@/lib/subject-programming-language";

export default function SubjectsPage() {
  const { locale, t } = useI18n();
  const dialogs = useDialogs();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [teachingLanguage, setTeachingLanguage] = useState<Locale>(locale);
  const [programmingLanguage, setProgrammingLanguage] = useState<SubjectProgrammingLanguage | "">("");
  const [programmingLanguages, setProgrammingLanguages] = useState<ProgrammingLanguageOption[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const sortedSubjects = useMemo(() => {
    const order = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
    return [...subjects].sort((left, right) => order.compare(left.title, right.title));
  }, [locale, subjects]);

  const loadSubjects = useCallback(() => {
    return api
      .subjects()
      .then((result) => setSubjects(result.subjects))
      .catch((err) => setError(err instanceof Error ? err.message : t("subjects.loadError")));
  }, [t]);

  useEffect(() => {
    loadSubjects();
    api.programmingLanguages()
      .then((result) => setProgrammingLanguages(result.languages))
      .catch((err) => setError(err instanceof Error ? err.message : t("subjects.programmingLanguagesLoadError")));
  }, [loadSubjects, t]);

  async function createSubject(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.createSubject({ title, description, teachingLanguage, programmingLanguage: programmingLanguage || null, metadata: {} });
      setTitle("");
      setDescription("");
      setTeachingLanguage(locale);
      setProgrammingLanguage("");
      setShowCreateForm(false);
      loadSubjects();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("subjects.createError"));
    } finally {
      setSaving(false);
    }
  }

  async function deleteSubject(subject: Subject) {
    const confirmed = await dialogs.confirm({
      title: t("subjects.deleteTitle", { title: subject.title }),
      message: t("subjects.deleteMessage"),
      confirmLabel: t("subjects.delete"),
      confirmVariant: "danger"
    });
    if (!confirmed) return;
    setDeletingId(subject.id);
    setError("");
    try {
      await api.deleteSubject(subject.id);
      setSubjects((current) => current.filter((item) => item.id !== subject.id));
    } catch (err) {
      const inUse = err instanceof ApiError && err.code === "SUBJECT_IN_USE";
      setError(inUse ? t("subjects.inUse") : err instanceof Error ? err.message : t("subjects.deleteError"));
      await loadSubjects();
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <AppShell>
      <main className="page stack">
        {error ? <p className="error" role="alert">{error}</p> : null}

        <section className="section stack">
          <div className="section-heading">
            <div>
              <p className="eyebrow">{t("subjects.listEyebrow")}</p>
              <h1 className="content-title">{t("subjects.listTitle")}</h1>
            </div>
            <button className="secondary" type="button" onClick={() => {
              setShowCreateForm((current) => {
                if (!current) setTeachingLanguage(locale);
                return !current;
              });
            }}>
              <AppIcon name={showCreateForm ? "close" : "add"} />
              {showCreateForm ? t("common.cancel") : t("common.add")}
            </button>
          </div>
          {showCreateForm ? (
            <form className="form" onSubmit={createSubject}>
              <div className="field">
                <label htmlFor="subject-title">{t("subjects.titleLabel")}</label>
                <input id="subject-title" value={title} minLength={2} required onChange={(event) => setTitle(event.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="subject-description">{t("subjects.descriptionLabel")}</label>
                <RichTextEditor
                  id="subject-description"
                  value={description}
                  locale={locale}
                  minHeight={180}
                  ariaLabel={t("subjects.descriptionLabel")}
                  onChange={setDescription}
                />
              </div>
              <div className="field">
                <HelpLabel help={<>{t("subjects.teachingLanguageHelp")}</>}><label htmlFor="subject-teaching-language">{t("subjects.teachingLanguageLabel")}</label></HelpLabel>
                <select
                  id="subject-teaching-language"
                  value={teachingLanguage}
                  onChange={(event) => setTeachingLanguage(event.target.value as Locale)}
                >
                  {locales.map((language) => <option key={language} value={language}>{t(`locale.${language}`)}</option>)}
                </select>

              </div>
              <div className="field">
                <HelpLabel help={<>{t("subjects.programmingLanguageHelp")}</>}><label htmlFor="subject-programming-language">{t("subjects.programmingLanguageLabel")}</label></HelpLabel>
                <select
                  id="subject-programming-language"
                  value={programmingLanguage}
                  onChange={(event) => setProgrammingLanguage(event.target.value as SubjectProgrammingLanguage | "")}
                >
                  <option value="">{t("subjects.programmingLanguageNone")}</option>
                  <option value={subjectMultipleProgrammingLanguages}>{t("subjects.programmingLanguageMultiple")}</option>
                  {programmingLanguages.map((language) => <option key={language.key} value={language.key}>{language.label}</option>)}
                </select>

              </div>
              <div className="row">
                <button type="submit" disabled={saving}>
                  <AppIcon name="add" />
                  {saving ? t("common.saving") : t("common.create")}
                </button>
                <button
                  className="secondary"
                  type="button"
                  onClick={() => {
                    setShowCreateForm(false);
                    setTitle("");
                    setDescription("");
                    setTeachingLanguage(locale);
                    setProgrammingLanguage("");
                  }}
                >
                  <AppIcon name="close" />
                  {t("common.cancel")}
                </button>
              </div>
            </form>
          ) : null}
          {subjects.length ? (
            <div className="table-list">
              {sortedSubjects.map((subject) => {
                const href = `/subjects/${subject.id}`;
                const banks = subject.activityBanks?.length;
                const courses = subject.courses?.length;
                const actions: MenuAction[] = [
                  { id: "view", label: t("subjects.view"), icon: "visible", href },
                  { id: "edit", label: t("common.edit"), icon: "edit", href: `${href}/edit` }
                ];
                if (banks === 0 && courses === 0) {
                  actions.push({
                    id: "delete",
                    label: t("subjects.delete"),
                    icon: "remove",
                    danger: true,
                    disabled: deletingId !== null,
                    onSelect: () => void deleteSubject(subject)
                  });
                }
                return (
                  <div className="table-row table-row-link table-row-subject" key={subject.id}>
                    <Link className="subject-row-link" href={href}>
                      <strong>{subject.title}</strong>
                      <span className="table-meta muted">{t("subjects.summary", { banks: banks ?? 0, courses: courses ?? 0 })}</span>
                    </Link>
                    <ActionsMenu label={t("subjects.actions", { title: subject.title })} actions={actions} />
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="muted">{t("subjects.empty")}</p>
          )}
        </section>
      </main>
    </AppShell>
  );
}
