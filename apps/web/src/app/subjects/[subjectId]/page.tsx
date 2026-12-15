"use client";

import { MarkdownRenderer } from "@cognelo/activity-ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AppIcon, type AppIconName } from "@/components/app-icon";
import { AppShell } from "@/components/app-shell";
import { CatalogHeader } from "@/components/catalog";
import { SubjectKnowledgeGraph } from "@/components/subject-knowledge-graph";
import { api, type Subject } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { subjectMultipleProgrammingLanguages, subjectProgrammingLanguageLabel } from "@/lib/subject-programming-language";

export default function SubjectDetailPage() {
  const { subjectId } = useParams<{ subjectId: string }>();
  const { locale, t } = useI18n();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    api.subject(subjectId)
      .then((result) => {
        if (!current) return;
        setSubject(result.subject);
        setError("");
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : t("subjectDetail.loadError"));
      });
    return () => { current = false; };
  }, [subjectId, t]);

  const currentSubject = subject?.id === subjectId ? subject : null;
  const language = currentSubject?.programmingLanguage;
  const numberFormat = new Intl.NumberFormat(locale);

  return (
    <AppShell>
      <main className="page catalog subject-workspace">
        <CatalogHeader
          title={currentSubject?.title ?? (error ? t("subjectDetail.eyebrow") : t("common.loading"))}
          icon="arrange"
          details={currentSubject ? (
            <div className="subject-workspace-meta">
              <span>
                <AppIcon name="course" size={16} />
                {t("subjects.teachingLanguageSummary", { language: t(`locale.${currentSubject.teachingLanguage}`) })}
              </span>
              {language ? (
                <span>
                  <AppIcon name="settings" size={16} />
                  {t("subjects.programmingLanguageSummary", {
                    language: language === subjectMultipleProgrammingLanguages
                      ? t("subjects.programmingLanguageMultiple")
                      : subjectProgrammingLanguageLabel(language)
                  })}
                </span>
              ) : null}
            </div>
          ) : null}
          action={
            <div className="section-actions">
              <Link className="button secondary" href="/subjects"><AppIcon name="back" /> {t("common.back")}</Link>
              {currentSubject ? (
                <Link className="button" href={`/subjects/${currentSubject.id}/edit`}><AppIcon name="edit" /> {t("common.edit")}</Link>
              ) : null}
            </div>
          }
        />
        {error ? <p className="error" role="alert">{error}</p> : null}

        {currentSubject ? (
          <>
            <div className={`subject-overview${currentSubject.description.trim() ? " has-description" : ""}`}>
              {currentSubject.description.trim() ? (
                <section className="section stack subject-description-section">
                  <h2>{t("subjectDetail.descriptionTitle")}</h2>
                  <MarkdownRenderer markdown={currentSubject.description} className="subject-description-text" />
                </section>
              ) : null}
              <SubjectKnowledgeGraph
                key={currentSubject.id}
                subjectId={currentSubject.id}
                initialConcepts={currentSubject.knowledgeConcepts ?? []}
                initialPrerequisites={currentSubject.knowledgePrerequisites ?? []}
                readOnly
              />
            </div>

            <section className="subject-resources" aria-labelledby="subject-resources-title" key={currentSubject.id}>
              <h2 id="subject-resources-title">{t("subjectDetail.linkedResources")}</h2>
              <div className="subject-resource-groups">
                <SubjectResourceGroup
                  title={t("subjectDetail.coursesTitle")}
                  icon="course"
                  baseHref="/courses"
                  empty={t("subjectDetail.emptyCourses")}
                  items={currentSubject.courses ?? []}
                  numberFormat={numberFormat}
                />
                <SubjectResourceGroup
                  title={t("subjectDetail.activityBanksTitle")}
                  icon="folder"
                  baseHref="/activity-banks"
                  empty={t("subjectDetail.emptyActivityBanks")}
                  items={currentSubject.activityBanks ?? []}
                  numberFormat={numberFormat}
                />
              </div>
            </section>
          </>
        ) : null}
      </main>
    </AppShell>
  );
}

function SubjectResourceGroup({ title, icon, baseHref, empty, items, numberFormat }: {
  title: string;
  icon: AppIconName;
  baseHref: string;
  empty: string;
  items: Array<{ id: string; title: string; description: string }>;
  numberFormat: Intl.NumberFormat;
}) {
  return (
    <details className="subject-resource-group">
      <summary className="subject-resource-toggle">
        <span className="catalog-icon"><AppIcon name={icon} /></span>
        <strong>{title}</strong>
        <span className="subject-resource-count">{numberFormat.format(items.length)}</span>
        <AppIcon name="chevronDown" size={17} />
      </summary>
      {items.length ? (
        <ul className="subject-resource-list" role="list">
          {items.map((item) => (
            <li key={item.id}>
              <Link className="subject-resource-link" href={`${baseHref}/${item.id}`}>
                <span>
                  <strong>{item.title}</strong>
                  {item.description ? <span className="subject-resource-description">{item.description}</span> : null}
                </span>
                <AppIcon name="next" size={16} />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="subject-resource-empty muted">{empty}</p>}
    </details>
  );
}
