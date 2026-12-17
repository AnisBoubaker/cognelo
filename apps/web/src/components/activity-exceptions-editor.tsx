"use client";

import { useRef, useState } from "react";
import { HelpLabel } from "@cognelo/activity-ui";
import { useI18n } from "@/lib/i18n";
import { AppIcon } from "./app-icon";
import { AssignmentOverrideFields } from "./activity-assignment-fields";
import { useStageSchedule } from "./activity-stage-schedule";
import {
  copyGeneralField, exceptionBaseline, settingLabels, summarizeSetting,
  type AssignmentValueDraft, type ExceptionDraft, type GroupAssignmentDraft
} from "./activity-settings-values";

type Kind = "student" | "team";
type Target = { id: string; title: string; detail: string };
type Props = {
  group: GroupAssignmentDraft;
  general: AssignmentValueDraft;
  disabled: boolean;
  selectedKey?: string;
  onSelect: (key: string) => void;
  onChange: (exceptions: ExceptionDraft[]) => void;
};

function TargetPicker({ kind, targets, disabled, onChoose, onClose }: {
  kind: Kind;
  targets: Target[];
  disabled: boolean;
  onChoose: (id: string) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState("");
  const normalize = (s: string) => s.toLocaleLowerCase(locale).normalize("NFD").replace(/\p{M}/gu, "");
  const words = normalize(search.trim()).split(/\s+/);
  const matches = targets.filter(target => {
    const text = normalize(target.title + " " + target.detail);
    return words.every(word => text.includes(word));
  });
  const title = t(kind === "student" ? "activityExceptions.chooseStudent" : "activityExceptions.chooseTeam");
  return (
    <section className="exception-picker" aria-label={title} onKeyDown={event => {
      if (event.key === "Escape") { event.stopPropagation(); onClose(); }
    }}>
      <div className="exception-picker-heading">
        <h4>{title}</h4>
        <button type="button" className="secondary icon-button" onClick={onClose} aria-label={t("common.back")}><AppIcon name="close" /></button>
      </div>
      <div className="exception-search">
        <AppIcon name="search" />
        <input autoFocus type="search" autoComplete="off" disabled={disabled} value={search} aria-label={title}
          placeholder={t(kind === "student" ? "activityExceptions.searchStudent" : "activityExceptions.searchTeam")}
          onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (matches.length === 1) onChoose(matches[0].id);
          }} />
      </div>
      <div className="exception-results">
        {!matches.length ? <p role="status" className="muted">{t("catalog.noMatches")}</p> : null}
        {matches.map(target => (
          <button type="button" key={target.id} disabled={disabled} onClick={() => onChoose(target.id)}>
            <span><strong>{target.title}</strong><small>{target.detail}</small></span>
            <AppIcon name="add" />
          </button>
        ))}
      </div>
    </section>
  );
}

export function ExceptionsEditor({ group, general, disabled, selectedKey, onSelect, onChange }: Props) {
  const { t, locale } = useI18n();
  const { stages } = useStageSchedule();
  const [picker, setPicker] = useState<Kind | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const editor = useRef<HTMLElement>(null);
  const sidebar = useRef<HTMLDivElement>(null);
  const selected = group.exceptions.find(rule => rule.key === selectedKey) ?? group.exceptions[0];
  const baseline = exceptionBaseline(general, group, selected?.participantId);
  const targets = {
    student: group.students.map(student => ({
      id: student.id, title: [student.firstName, student.lastName].filter(Boolean).join(" ") || student.email, detail: student.email
    })),
    team: group.teams.map(team => ({ id: team.id, title: team.title, detail: team.groupingTitle }))
  };
  const nameCounts = new Map<string, number>();
  for (const student of targets.student) nameCounts.set(student.title, (nameCounts.get(student.title) ?? 0) + 1);
  const studentsById = new Map(targets.student.map(student => [student.id, student]));
  const teamsById = new Map(targets.team.map(team => [team.id, team]));
  const rules = {
    student: group.exceptions.filter(rule => rule.participantId),
    team: group.exceptions.filter(rule => rule.teamId)
  };
  const used = new Set(group.exceptions.map(rule => rule.teamId ?? rule.participantId));
  const available = {
    student: targets.student.filter(target => !used.has(target.id)),
    team: targets.team.filter(target => !used.has(target.id))
  };
  function identify(rule: ExceptionDraft) {
    const target = rule.teamId ? teamsById.get(rule.teamId) : studentsById.get(rule.participantId!);
    const title = target?.title ?? t("activityExceptions.removedTarget");
    const detail = target?.detail === title ? "" : target?.detail ?? "";
    return { title, detail, label: rule.teamId ? `${detail} · ${title}` : `${title} (${detail})` };
  }
  function summary(rule: ExceptionDraft) {
    const fields = rule.overrideFields.map(field =>
      `${t(settingLabels[field])} · ${summarizeSetting(rule, field, t, locale)}`
    );
    for (const stage of stages) {
      const changes = rule.submissionStages[stage.id];
      if (stage.active !== false && changes && Object.values(changes).some(value => value !== undefined)) {
        fields.push(stage.names[locale] ?? stage.names.en);
      }
    }
    return {
      primary: fields[0] ?? t("activityExceptions.noChanges"),
      all: fields.join(" · "),
      more: fields.length - 1
    };
  }
  function open(key: string) {
    onSelect(key);
    setShowDetail(true);
    setPicker(null);
    requestAnimationFrame(() => {
      editor.current?.scrollTo(0, 0);
      editor.current?.focus({ preventScroll: true });
      sidebar.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    });
  }
  function add(kind: Kind, id: string) {
    const key = `${kind}-${id}`;
    const participantId = kind === "student" ? id : null;
    const { values } = exceptionBaseline(general, group, participantId);
    onChange([...group.exceptions, {
      ...values, submissionStages: {}, key, teamId: kind === "team" ? id : null, participantId, overrideFields: []
    }]);
    open(key);
  }
  function edit(update: Partial<ExceptionDraft>) {
    if (selected) onChange(group.exceptions.map(rule => rule.key === selected.key ? { ...rule, ...update } : rule));
  }
  function move(rule: ExceptionDraft, direction: number) {
    const destination = rules.team[rules.team.indexOf(rule) + direction];
    if (!destination) return;
    const next = [...group.exceptions];
    const from = next.indexOf(rule), to = next.indexOf(destination);
    [next[from], next[to]] = [next[to]!, next[from]!];
    onChange(next);
  }
  function back() {
    setPicker(null);
    setShowDetail(false);
    requestAnimationFrame(() => {
      const active = sidebar.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      (active ?? sidebar.current?.querySelector("button:enabled"))?.focus();
    });
  }
  const current = selected && identify(selected);
  return (
    <div className={`activity-exceptions${showDetail ? " show-detail" : ""}`}>
      <div className="exceptions-sidebar" ref={sidebar}>
        {(["student", "team"] as const).map(kind => {
          const isTeam = kind === "team";
          const heading = t(isTeam ? "activityExceptions.teamExceptions" : "activityExceptions.studentExceptions");
          const choose = t(isTeam ? "activityExceptions.chooseTeam" : "activityExceptions.chooseStudent");
          return (
            <section className="activity-exception-list" key={kind} aria-label={heading}>
              <div className="exception-list-heading">
                <HelpLabel help={t(isTeam ? "activityExceptions.priorityHelp" : "activityExceptions.precedence")}>
                  <h4><AppIcon name={isTeam ? "participants" : "student"} />{heading} <span className="settings-count">{rules[kind].length}</span></h4>
                </HelpLabel>
                <button type="button" className="secondary icon-button" title={choose} aria-label={choose}
                  disabled={disabled || !available[kind].length} onClick={() => { setPicker(kind); setShowDetail(true); }}>
                  <AppIcon name="add" />
                </button>
              </div>
              {isTeam && rules.team.length > 1 ? <p className="exception-priority-hint">{t("activityExceptions.highestFirst")}</p> : null}
              {!rules[kind].length ? <p className="exception-list-empty">
                {t(targets[kind].length ? "activityExceptions.none" : isTeam ? "activityExceptions.noTeams" : "activityExceptions.noStudents")}
              </p> : null}
              {rules[kind].map((rule, index, entries) => {
                const target = identify(rule);
                const active = !picker && selected?.key === rule.key;
                const description = summary(rule);
                return (
                  <div className={`activity-exception-row${active ? " is-active" : ""}`} key={rule.key}>
                    <button type="button" className="activity-exception-select" aria-pressed={active} disabled={disabled}
                      title={target.label} onClick={() => open(rule.key)}>
                      {isTeam ? <span className="exception-rank">{index + 1}</span> : null}
                      <span className="exception-row-text">
                        <strong>{target.title}</strong>
                        {isTeam || (nameCounts.get(target.title) ?? 0) > 1 ? <small>{target.detail}</small> : null}
                        <small className="exception-summary" title={description.all}>
                          <span>{description.primary}</span>
                          {description.more > 0 ? <b>+{description.more}</b> : null}
                        </small>
                      </span>
                    </button>
                    <div className="activity-exception-row-actions">
                      {isTeam && entries.length > 1 ? ([-1, 1] as const).map(direction => {
                        const text = t(direction < 0 ? "activityExceptions.higherPriority" : "activityExceptions.lowerPriority", { name: target.label });
                        return <button type="button" key={direction} aria-label={text} title={text}
                          disabled={disabled || !entries[index + direction]} onClick={() => move(rule, direction)}>
                          <AppIcon name={direction < 0 ? "up" : "down"} />
                        </button>;
                      }) : null}
                      <button type="button" className="exception-remove" title={t("common.remove")}
                        aria-label={t("activityExceptions.remove", { name: target.label })} disabled={disabled}
                        onClick={() => {
                          if (active) { onSelect(""); setShowDetail(false); }
                          onChange(group.exceptions.filter(item => item.key !== rule.key));
                        }}><AppIcon name="remove" /></button>
                    </div>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      {picker ? (
        <TargetPicker key={picker} kind={picker} targets={available[picker]} disabled={disabled}
          onChoose={id => add(picker, id)} onClose={back} />
      ) : selected && current ? (
        <section className="activity-exception-editor" key={selected.key} ref={editor} tabIndex={-1} aria-label={t("activityExceptions.edit")}>
          <div className="exception-editor-heading">
            <button type="button" className="exception-back secondary" onClick={back}>
              <AppIcon name="back" />{t("courseDetail.activitySettingsExceptionsTab")}
            </button>
            <div className="exception-person">
              <span className="settings-symbol"><AppIcon name={selected.teamId ? "participants" : "student"} size={22} /></span>
              <div><h4>{current.title}</h4><small>{current.detail}</small></div>
            </div>
            <p>{t(selected.teamId ? "activityExceptions.teamHint" : "activityExceptions.studentHint")}</p>
          </div>
          <AssignmentOverrideFields group={{ ...selected, groupId: selected.key }} baseline={baseline}
            disabled={disabled} onChange={edit} onToggle={(field, checked) => edit({
              ...(checked ? copyGeneralField(baseline.values, field) : {}),
              overrideFields: checked ? [...new Set([...selected.overrideFields, field])] : selected.overrideFields.filter(value => value !== field)
            })} />
        </section>
      ) : (
        <div className="exceptions-empty">
          <span className="settings-symbol"><AppIcon name="participants" size={30} /></span>
          <h4>{t(available.student.length || available.team.length ? "activityExceptions.start" : "activityExceptions.noTargets")}</h4>
          {available.student.length || available.team.length ? <p>{t("activityExceptions.empty")}</p> : null}
          <div className="row wrap">
            {available.student.length ? <button type="button" disabled={disabled} onClick={() => { setPicker("student"); setShowDetail(true); }}>
              <AppIcon name="add" />{t("activityExceptions.addStudent")}
            </button> : null}
            {available.team.length ? <button type="button" disabled={disabled} onClick={() => { setPicker("team"); setShowDetail(true); }}>
              <AppIcon name="add" />{t("activityExceptions.addTeam")}
            </button> : null}
          </div>
        </div>
      )}
    </div>
  );
}
