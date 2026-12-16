"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AppIcon } from "./app-icon";

export function SebExitLink({ url }: { url?: string | null }) {
  const { t } = useI18n();
  if (!url) return null;
  return (
    <div className="section section-heading seb-exit">
      <strong>{t("sebExit.submitted")}</strong>
      <a className="button" href={url} referrerPolicy="no-referrer">
        <AppIcon name="logout" /> {t("sebExit.quit")}
      </a>
    </div>
  );
}

export function SectionSebExit({ courseId, groupId }: { courseId: string; groupId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    async function refresh() {
      const result = await api.submittedSebExit(courseId, groupId).catch(() => null);
      if (current) setUrl(result?.quitUrl ?? null);
    }
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [courseId, groupId]);
  return <SebExitLink url={url} />;
}
