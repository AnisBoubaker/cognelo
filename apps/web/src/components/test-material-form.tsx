"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ContentTypeDefinition } from "@cognelo/content-type-sdk";
import type { TestLayoutMaterial } from "@cognelo/contracts";
import { ActionIcon, RichTextEditor, useUnsavedChangesGuard } from "@cognelo/activity-ui";
import { useI18n } from "@/lib/i18n";

type Props = {
  definition: ContentTypeDefinition;
  initial: TestLayoutMaterial;
  creating: boolean;
  disabled: boolean;
  onSave: (element: TestLayoutMaterial) => Promise<boolean>;
  onUpload: (file: File) => Promise<{ metadata: Record<string, unknown> }>;
  onClose: () => void;
};

function metadataString(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function TestMaterialForm({ definition, initial, creating, disabled, onSave, onUpload, onClose }: Props) {
  const { locale, t } = useI18n();
  const id = useId();
  const titleInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState(initial.title);
  const [metadata, setMetadata] = useState(initial.metadata);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editor = definition.testMaterialEditor;
  const busy = disabled || saving;
  const bodyTooLong = editor === "markdown" && metadataString(metadata.body).length > 20_000;
  const fileTooLarge = Boolean(file && file.size > 25 * 1024 * 1024);
  const dirty = Boolean(file || title !== initial.title || metadata !== initial.metadata);
  useEffect(() => { titleInput.current?.focus(); }, []);

  async function save() {
    if (busy || bodyTooLong || fileTooLarge || !form.current?.reportValidity()) return false;
    setSaving(true);
    setError("");
    try {
      let finalMetadata = metadata;
      if (file) {
        finalMetadata = (await onUpload(file)).metadata;
        setMetadata(finalMetadata);
        setFile(null);
      }
      if (await onSave({ ...initial, title: title.trim(), metadata: finalMetadata })) {
        onClose();
        return true;
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("courseDetail.updateError"));
    } finally {
      setSaving(false);
    }
    return false;
  }

  useUnsavedChangesGuard({
    isDirty: dirty,
    onDiscard: onClose,
    onSave: async () => { if (!await save()) throw new Error(t("courseDetail.updateError")); }
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    void save();
  }

  return <form ref={form} className="form" onSubmit={submit} aria-labelledby={id}>
    <h3 id={id}>{t(creating ? "courseDetail.addMaterial" : "courseDetail.editMaterial", { title: initial.title })}</h3>
    <div className="field">
      <label htmlFor={id + "-title"}>{t("courseDetail.activityTitle")}</label>
      <input ref={titleInput} id={id + "-title"} required maxLength={180} disabled={busy} value={title} onChange={event => setTitle(event.target.value)} />
    </div>
    {editor === "markdown" ? <div className="field">
      <label htmlFor={id + "-body"}>{t("courseDetail.materialBody")}</label>
      <RichTextEditor id={id + "-body"} ariaLabel={t("courseDetail.materialBody")} locale={locale}
        value={metadataString(metadata.body)} disabled={busy} onChange={body => setMetadata(previous => ({ ...previous, body }))} />
    </div> : null}
    {editor === "url" || editor === "link" ? <div className="field">
      <label htmlFor={id + "-url"}>{t("testComposition.url")}</label>
      <input id={id + "-url"} type="url" maxLength={4000} required disabled={busy} value={metadataString(metadata.url)}
        onChange={event => setMetadata({ ...metadata, url: event.target.value })} />
    </div> : null}
    {editor === "link" ? <>
      <div className="field">
        <label htmlFor={id + "-description"}>{t("testComposition.linkDescription")}</label>
        <textarea id={id + "-description"} maxLength={2000} rows={3} disabled={busy} value={metadataString(metadata.description)}
          onChange={event => setMetadata({ ...metadata, description: event.target.value })} />
      </div>
      <label className="checkbox-row"><input type="checkbox" checked={metadata.openInNewTab !== false} disabled={busy}
        onChange={event => setMetadata({ ...metadata, openInNewTab: event.target.checked })} />{t("testComposition.newTab")}</label>
    </> : null}
    {editor === "file" ? <div className="field">
      <label htmlFor={id + "-file"}>{t("courseDetail.file")}</label>
      <input type="file" id={id + "-file"} required={!metadata.originalName} disabled={busy}
        onChange={event => {
          const selected = event.target.files?.[0] ?? null;
          setFile(selected);
          if (selected && creating && title === initial.title) setTitle(selected.name.slice(0, 180));
        }} />
      {metadata.originalName && !file ? <span className="muted">{metadataString(metadata.originalName)}</span> : null}
    </div> : null}
    {bodyTooLong ? <p className="error" role="alert">{t("testComposition.bodyLimit")}</p> : null}
    {fileTooLarge ? <p className="error" role="alert">{t("courseDetail.maxFileSize")}</p> : null}
    {error ? <p className="error" role="alert">{error}</p> : null}
    <div className="row wrap">
      <button type="submit" disabled={busy || !title.trim() || bodyTooLong || fileTooLarge}>
        <ActionIcon name="save" />{t(saving ? "common.saving" : "courseDetail.saveMaterial")}
      </button>
      <button className="secondary" type="button" disabled={saving} onClick={onClose}><ActionIcon name="close" />{t("common.cancel")}</button>
    </div>
  </form>;
}
