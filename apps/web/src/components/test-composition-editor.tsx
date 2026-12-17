"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { ConfirmationDialog } from "@cognelo/activity-ui";
import { resolveLocalizedText, type ContentTypeDefinition } from "@cognelo/content-type-sdk";
import type { TestLayoutContentElement, TestLayoutElement, TestLayoutMaterial } from "@cognelo/contracts";
import { api, type BankTestItem, type CourseTestItem } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { AppIcon, ContentTypeIcon } from "./app-icon";
import { ActivityPickerDialog, type ActivityPickerDialogProps } from "./activity-picker-dialog";
import { TestItemWeight } from "./test-item-weight";
import { TestMaterialForm } from "./test-material-form";

type Item = CourseTestItem | BankTestItem;
type Row = { element: TestLayoutContentElement; breakAfter: boolean };
type Props<T extends Item> = {
  scope: "course" | "bank";
  ownerId: string;
  activityId: string;
  layout?: TestLayoutElement[];
  items: T[];
  canManage: boolean;
  canCreate?: boolean;
  canDelete?: boolean;
  disabled: boolean;
  itemHref: (item: T) => string;
  updateItem: (item: T, patch: { pointsPossible?: number; isRequired?: boolean }) => Promise<unknown>;
  removeItem: (item: T) => void;
  saveLayout: (layout: TestLayoutElement[], expectedLayout: TestLayoutElement[]) => Promise<boolean>;
  picker: ActivityPickerDialogProps;
  pickerOpen: boolean;
  openPicker: () => void;
};

function layoutRows(layout: TestLayoutElement[]) {
  const rows: Row[] = [];
  for (const element of layout) {
    if (element.kind === "pageBreak") {
      const previous = rows.at(-1);
      if (previous) previous.breakAfter = true;
    } else {
      rows.push({ element, breakAfter: false });
    }
  }
  return rows;
}

export function TestCompositionEditor<T extends Item>({ scope, ownerId, activityId, layout: storedLayout, items, canManage, canCreate = canManage, canDelete = canManage,
  disabled, itemHref, updateItem, removeItem, saveLayout, picker, pickerOpen, openPicker }: Props<T>) {
  const { locale, t } = useI18n();
  const [types, setTypes] = useState<{ enabled: ContentTypeDefinition[]; active: ContentTypeDefinition[] } | null>(null);
  const [typeLoadError, setTypeLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [materialEditor, setMaterialEditor] = useState<{ initial: TestLayoutMaterial; definition: ContentTypeDefinition; creating: boolean } | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<TestLayoutMaterial | null>(null);
  useEffect(() => {
    let current = true;
    setTypes(null);
    setTypeLoadError(false);
    const load = scope === "course" ? api.courseContentTypes(ownerId) : api.bankContentTypes(ownerId);
    load.then(({ contentTypes, activeContentTypes }) => {
      if (current) setTypes({ enabled: contentTypes.filter(type => type.testMaterialEditor), active: activeContentTypes ?? contentTypes });
    }).catch(() => { if (current) setTypeLoadError(true); });
    return () => { current = false; };
  }, [scope, ownerId, retry]);

  const layout = storedLayout ?? items.flatMap<TestLayoutElement>(item => [{ kind: "question", testItemId: item.id }, { kind: "pageBreak" }]);
  const rows = layoutRows(layout);
  const itemsById = new Map(items.map(item => [item.id, item]));
  const totalPoints = items.reduce((total, item) => total + item.pointsPossible, 0);

  function saveRows(next: Row[]) {
    return saveLayout(next.flatMap<TestLayoutElement>(row => row.breakAfter ? [row.element, { kind: "pageBreak" }] : [row.element]), layout);
  }

  function move(index: number, offset: number) {
    const next = rows.slice();
    const [row] = next.splice(index, 1);
    next.splice(index + offset, 0, row);
    return saveRows(next);
  }

  function changeBreak(index: number, breakAfter: boolean) {
    if (rows[index].breakAfter === breakAfter) return;
    void saveRows(rows.map((row, position) => position === index ? { ...row, breakAfter } : row));
  }

  function showNewMaterial(definition: ContentTypeDefinition) {
    picker.onClose();
    setMaterialEditor({
      creating: true,
      initial: { kind: "material", id: crypto.randomUUID(), title: resolveLocalizedText(definition.defaultTitle, locale), contentTypeKey: definition.key, metadata: {} },
      definition
    });
  }

  if (materialEditor) return <TestMaterialForm key={materialEditor.initial.id} {...materialEditor}
    disabled={disabled} onClose={() => setMaterialEditor(null)}
    onUpload={file => api.uploadTestMaterialFile(scope, ownerId, activityId, materialEditor.definition.key, file)}
    onSave={element => {
      const next = materialEditor.creating ? [...layout, element] : layout.map(previous =>
        previous.kind === "material" && previous.id === element.id ? element : previous);
      return saveLayout(next, layout);
    }} />;

  const materialPanel = <div className="activity-type-picker-grid">
    {typeLoadError ? <div role="alert">{t("testComposition.typesError")} <button type="button" className="secondary" onClick={() => setRetry(value => value + 1)}><AppIcon name="refresh" />{t("common.retry")}</button></div>
      : !types ? <p role="status">{t("common.loading")}</p>
      : !types.enabled.length ? <p className="muted">{t("testComposition.noTypes")}</p>
      : types.enabled.map(definition => <button className="activity-type-option" type="button" key={definition.key} disabled={disabled} onClick={() => showNewMaterial(definition)}>
        <ContentTypeIcon iconName={definition.icon} /><span><strong>{resolveLocalizedText(definition.label, locale)}</strong><small>{resolveLocalizedText(definition.description, locale)}</small></span>
      </button>)}
  </div>;

  let questionNumber = 0;
  return <>
    {rows.length === 0 ? <p className="muted">{t("testComposition.empty")}</p> : null}
    {rows.map(({ element, breakAfter }, index) => {
      const item = element.kind === "question" ? itemsById.get(element.testItemId) : undefined;
      const material = element.kind === "material" ? element : undefined;
      const definition = material && types?.active.find(type => type.key === material.contentTypeKey);
      const title = element.kind === "material" ? element.title : item?.activity.title;
      if (!title) return null;
      if (item) questionNumber += 1;
      return <Fragment key={element.kind === "question" ? "question-" + element.testItemId : "material-" + element.id}>
        <article className="card card-compact">
          <div className="stack">
            <div className="row row-between">
              <strong>{item ? questionNumber + ". " : ""}{title}</strong>
              {item ? <TestItemWeight points={item.pointsPossible} totalPoints={totalPoints} locale={locale} /> : null}
            </div>
            <span className="muted">{item?.activity.activityType.name ?? (definition ? resolveLocalizedText(definition.label, locale) : material?.contentTypeKey)}</span>
            {item ? <div className="form-grid-two">
              <label className="field">{t("testComposition.points")}
                <input min={0} step="0.5" type="number" defaultValue={item.pointsPossible} disabled={!canManage || disabled}
                  onBlur={event => {
                    const value = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(value) && value >= 0 && value !== item.pointsPossible) void updateItem(item, { pointsPossible: value });
                  }} />
              </label>
              <label className="checkbox-row"><input type="checkbox" checked={item.isRequired} disabled={!canManage || disabled}
                onChange={event => void updateItem(item, { isRequired: event.target.checked })} />{t("testComposition.required")}</label>
            </div> : null}
          </div>
          {canManage ? <div className="section-actions">
            {item ? <Link className="button secondary" href={itemHref(item)}><AppIcon name="edit" />{t("common.edit")}</Link>
              : <button type="button" className="button secondary" disabled={disabled || !definition?.testMaterialEditor}
                  onClick={() => { if (material && definition) setMaterialEditor({ initial: material, definition, creating: false }); }}><AppIcon name="edit" />{t("common.edit")}</button>}
            <button className="button secondary" type="button" disabled={disabled || index === 0} aria-label={t("courseDetail.moveUp")} onClick={() => void move(index, -1)}><AppIcon name="up" /></button>
            <button className="button secondary" type="button" disabled={disabled || index === rows.length - 1} aria-label={t("courseDetail.moveDown")} onClick={() => void move(index, 1)}><AppIcon name="down" /></button>
            <button className="button secondary" type="button" disabled={disabled} onClick={() => changeBreak(index, true)}><AppIcon name="newPage" />{t("testComposition.newPage")}</button>
            {canDelete ? <button className="button danger" type="button" disabled={disabled} onClick={() => { if (item) removeItem(item); else if (material) setPendingRemoval(material); }}><AppIcon name="remove" />{t("common.remove")}</button> : null}
          </div> : item ? <Link className="button secondary" href={itemHref(item)}><AppIcon name="visible" />{t("common.open")}</Link> : null}
        </article>
        {breakAfter ? <div className="test-page-break">
          <span>{t("testComposition.pageBreak")}</span>
          {canManage ? <button className="button secondary" disabled={disabled} type="button" onClick={() => changeBreak(index, false)} aria-label={t("testComposition.removeBreak", { title })}>
            <AppIcon name="remove" />{t("common.remove")}
          </button> : null}
        </div> : null}
      </Fragment>;
    })}
    {canCreate ? <button className="button" disabled={disabled} type="button" onClick={openPicker}><AppIcon name="add" />{t("testComposition.add")}</button> : null}
    {pickerOpen ? <ActivityPickerDialog {...picker} materialPanel={materialPanel} /> : null}
    <ConfirmationDialog open={Boolean(pendingRemoval)} title={t("testComposition.removeMaterialTitle")} message={pendingRemoval?.title}
      confirmLabel={t("common.remove")} cancelLabel={t("common.cancel")} isConfirming={disabled} confirmVariant="danger"
      onCancel={() => setPendingRemoval(null)} onConfirm={async () => {
        if (!pendingRemoval) return;
        const removed = await saveRows(rows.filter(({ element }) => element.kind !== "material" || element.id !== pendingRemoval.id));
        if (removed) setPendingRemoval(null);
      }} />
  </>;
}
