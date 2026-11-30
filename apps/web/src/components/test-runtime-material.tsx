import { useCallback } from "react";
import { testMaterialImageUrl } from "@/lib/test-material-image";
import { MarkdownRenderer } from "@cognelo/activity-ui";
import { getContentTypeDefinition } from "@cognelo/content-type-sdk";
import "@cognelo/plugin-registry/content";
import type { TestLayoutMaterial } from "@cognelo/contracts";
import { apiAbsoluteUrl } from "@/lib/api";
import { AppIcon } from "./app-icon";

type Props = {
  material: TestLayoutMaterial;
  testPath: string;
  search: string;
  t: (key: string, vars?: Record<string, string | number>) => string;
};

function externalUrl(value: unknown) {
  if (typeof value !== "string") return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
}

export function TestRuntimeMaterial({ material, testPath, search, t }: Props) {
  const { title, metadata } = material;
  const format = getContentTypeDefinition(material.contentTypeKey)?.testMaterialEditor;
  const params = new URLSearchParams(search);
  const testSessionId = params.get("sessionId");
  const previous = params.get("view") === "previous";
  const imageUrl = useCallback((source: string) => testSessionId && typeof window !== "undefined"
    ? testMaterialImageUrl(source, window.location.origin, testSessionId, previous) : source, [testSessionId, previous]);

  if (format === "markdown") {
    return <><h2>{title}</h2><MarkdownRenderer imageUrl={imageUrl} markdown={typeof metadata.body === "string" ? metadata.body : ""} /></>;
  }
  if (format === "link" || format === "url") {
    const href = externalUrl(metadata.url);
    if (href) return (
      <>
        <h2><a href={href} target={metadata.openInNewTab !== false ? "_blank" : undefined} rel="noopener noreferrer">{title}</a></h2>
        {typeof metadata.description === "string" && metadata.description ? <p>{metadata.description}</p> : null}
      </>
    );
  }
  if (format === "file" && typeof metadata.fileId === "string" && metadata.fileId) {
    const href = apiAbsoluteUrl(`${testPath}/material-files/${encodeURIComponent(material.id)}${search}`);
    return (
      <>
        <h2>{title}</h2>
        <div>
          <a className="button secondary" href={href}>
            <AppIcon name="download" />
            {t("courseDetail.downloadMaterial", { title: typeof metadata.originalName === "string" ? metadata.originalName : title })}
          </a>
        </div>
      </>
    );
  }
  return <><h2>{title}</h2><p className="muted">{t("courseDetail.testMaterialUnavailable")}</p></>;
}
