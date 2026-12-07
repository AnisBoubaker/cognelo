"use client";

import type { ReactNode } from "react";
import { ActionIcon, type ActionIconName } from "./action-icon";
import { HelpLabel } from "./help-tooltip";

export function AuthoringSection({ title, icon, help, actions, children, tone = "teal", className = "", headingLevel = 3 }: {
  title: ReactNode;
  icon: ActionIconName;
  help?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  tone?: "teal" | "violet";
  className?: string;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return <section className={`authoring-section is-${tone} ${className}`}>
    <header className="authoring-section-header">
      <div className="authoring-section-heading">
        <span className="authoring-section-icon"><ActionIcon name={icon} /></span>
        <HelpLabel help={help}><Heading>{title}</Heading></HelpLabel>
      </div>
      {actions && <div className="authoring-section-actions">{actions}</div>}
    </header>
    <div className="authoring-section-body">{children}</div>
  </section>;
}

const authoringCopy = {
  en: { details: "Activity details", settings: "Settings", assessmentDetails: "Assessment details" },
  fr: { details: "Détails de l’activité", settings: "Paramètres", assessmentDetails: "Détails de l’évaluation" },
  zh: { details: "活动详情", settings: "设置", assessmentDetails: "测评详情" },
  ar: { details: "تفاصيل النشاط", settings: "الإعدادات", assessmentDetails: "تفاصيل التقييم" }
};
export function getAuthoringCopy(locale = "en") {
  return authoringCopy[locale as keyof typeof authoringCopy] ?? authoringCopy.en;
}
