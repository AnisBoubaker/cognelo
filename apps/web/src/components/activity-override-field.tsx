"use client";

import { type ReactNode, useId } from "react";
import { useI18n } from "@/lib/i18n";

type Props = {
  id?: string;
  label: string;
  accessibleLabel?: string;
  checked: boolean;
  disabled: boolean;
  source?: string;
  inherited: string;
  onToggle: (checked: boolean) => void;
  children: ReactNode;
};

export function ActivityOverrideField({ id, label, accessibleLabel, checked, disabled, source, inherited, onToggle, children }: Props) {
  const { t } = useI18n();
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <div className={`activity-override-field${checked ? " is-enabled" : ""}`}>
      <label className="activity-override-toggle" htmlFor={fieldId}>
        <input checked={checked} disabled={disabled} id={fieldId} type="checkbox" aria-label={accessibleLabel}
          aria-describedby={fieldId + "-source"} onChange={event => onToggle(event.target.checked)} />
        <span>{label}</span>
      </label>
      <span className="override-inherited" id={fieldId + "-source"}>
        <span>{source ?? t("courseDetail.activitySettingsGeneralTab")}</span>
        <strong>{checked ? t("activityExceptions.replaces", { value: inherited }) : inherited}</strong>
      </span>
      {checked ? <div className="activity-override-control">{children}</div> : null}
    </div>
  );
}
