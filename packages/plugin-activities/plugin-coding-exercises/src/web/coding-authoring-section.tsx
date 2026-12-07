"use client";

import { useId, type ReactNode } from "react";
import { ActionIcon, HelpLabel, type ActionIconName } from "@cognelo/activity-ui";

export function CodingAuthoringSection({ title, icon, help, actions, children, tone = "teal", className = "" }: {
  title: string;
  icon: ActionIconName;
  help?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  tone?: "teal" | "violet";
  className?: string;
}) {
  const titleId = useId();
  return <section className={`coding-authoring-card is-${tone} ${className}`} aria-labelledby={titleId}>
    <header className="coding-authoring-card-header">
      <div className="coding-authoring-card-heading">
        <span className="coding-authoring-card-icon"><ActionIcon name={icon} /></span>
        <HelpLabel help={help}><h3 id={titleId}>{title}</h3></HelpLabel>
      </div>
      {actions && <div className="coding-authoring-card-actions">{actions}</div>}
    </header>
    <div className="coding-authoring-card-body">{children}</div>
  </section>;
}
