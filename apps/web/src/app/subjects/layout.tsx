"use client";

import { isCourseManager } from "@cognelo/contracts";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { useAuth } from "@/components/auth-provider";
import { useI18n } from "@/lib/i18n";

export default function SubjectsLayout({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { t } = useI18n();
  if (user && isCourseManager(user)) return children;
  return (
    <AppShell>
      <main className="page">{t("subjects.accessDenied")}</main>
    </AppShell>
  );
}
