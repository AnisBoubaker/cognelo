"use client";

import { MarkdownRenderer } from "@cognelo/activity-ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AppIcon } from "@/components/app-icon";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { CatalogHeader, CatalogResults, matchesCatalogQuery } from "@/components/catalog";
import { api, type Course } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function CoursesPage() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const [courses, setCourses] = useState<Course[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const canCreateCourses =
    user?.roles.includes("admin") || user?.roles.includes("course_manager") || user?.roles.includes("teacher");

  useEffect(() => {
    api
      .courses()
      .then((result) => setCourses(result.courses))
      .catch((err) => setError(err instanceof Error ? err.message : t("courses.loadError")))
      .finally(() => setLoading(false));
  }, [t]);

  const visibleCourses = courses.filter((course) => matchesCatalogQuery(query, locale, course.title, course.subject?.title));

  return (
    <AppShell>
      <main className="page catalog catalog-courses">
        <CatalogHeader title={t("courses.title")} icon="course" action={canCreateCourses ? (
          <Link className="button" href="/courses/new"><AppIcon name="add" /> {t("courses.create")}</Link>
        ) : null} />
        {error ? <p className="error" role="alert">{error}</p> : null}
        <CatalogResults query={query} onQueryChange={setQuery} count={visibleCourses.length} loading={loading}
          error={error} empty={t("catalog.noCourses")} icon="course">
          <ul className="catalog-course-grid" role="list">
            {visibleCourses.map((course) => {
              const section = course.groups?.length === 1 ? course.groups[0] : null;
              const href = !canCreateCourses && section ? `/courses/${course.id}/groups/${section.id}` : `/courses/${course.id}`;
              const showStatus = user?.roles.includes("admin") ||
                course.memberships?.some((membership) => membership.userId === user?.id && membership.role !== "student");

              return (
                <li className="catalog-course-card" key={course.id}>
                  <Link className="catalog-course-cover" href={href}>
                    <div className="catalog-course-cover-top">
                      <span className="catalog-icon"><AppIcon name="course" /></span>
                      {showStatus ? <span className="catalog-course-status" data-state={course.status}>{t(`status.${course.status}`)}</span> : null}
                    </div>
                    <div className="catalog-course-heading">
                      {course.subject ? <p>{course.subject.title}</p> : null}
                      <h2>{course.title}</h2>
                    </div>
                  </Link>
                  {course.description ? <MarkdownRenderer markdown={course.description} className="catalog-course-description muted" compact /> : null}
                  <div className="catalog-course-footer">
                    <span><AppIcon name="review" size={17} /> {t("courses.activityCount", { count: course.activities?.length ?? 0 })}</span>
                    <span className="catalog-row-arrow"><AppIcon name="next" /></span>
                  </div>
                </li>
              );
            })}
          </ul>
        </CatalogResults>
      </main>
    </AppShell>
  );
}
