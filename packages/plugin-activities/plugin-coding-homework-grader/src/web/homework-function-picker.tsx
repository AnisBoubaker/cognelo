"use client";
import { ActionIcon } from "@cognelo/activity-ui";
import { Fragment, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

export type FunctionChoice = { id: string; name: string; filePath: string; count: number; weight: number | null };
type Copy = { label: string; search: string; empty: string; name: string; tests: string; weight: string; noWeight: string };

function FunctionName({ name }: { name: string }) {
  return <span dir="auto">{name.split("_").map((part, index) =>
    <Fragment key={index}>{index > 0 && <>_<wbr /></>}{part}</Fragment>)}</span>;
}

export function HomeworkFunctionPicker({ choices, current, onSelect, copy }: {
  choices: FunctionChoice[]; current: FunctionChoice; onSelect: (id: string) => void; copy: Copy;
}) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const groups = new Map<string, FunctionChoice[]>();
  for (const choice of choices) {
    if (!choice.name.toLocaleLowerCase().includes(needle) && !choice.filePath.toLocaleLowerCase().includes(needle)) continue;
    if (!groups.has(choice.filePath)) groups.set(choice.filePath, []);
    groups.get(choice.filePath)!.push(choice);
  }

  // Native popovers escape clipping panels and provide outside-click and Escape dismissal.
  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return;
    const popup = panel.current, button = trigger.current;
    const position = () => {
      const rect = button.getBoundingClientRect(), viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight;
      const below = top + height - rect.bottom - 12, above = rect.top - top - 12;
      const upward = below < Math.min(height * 0.5, 325) && above > below;
      const popupWidth = Math.min(Math.max(rect.width, 480), width - 16);
      const start = getComputedStyle(button).direction === "rtl" ? rect.right - popupWidth : rect.left;
      popup.style.width = popupWidth + "px";
      popup.style.left = Math.max(left + 8, Math.min(start, left + width - popupWidth - 8)) + "px";
      popup.style.maxHeight = Math.max(0, Math.min(410, upward ? above : below)) + "px";
      popup.style.top = (upward ? rect.top - 4 - popup.offsetHeight : rect.bottom + 4) + "px";
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(popup);
    observer.observe(button);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    (search.current ?? list.current?.querySelector<HTMLElement>('[aria-selected="true"]'))?.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
    };
  }, [open]);

  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    const rows = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? []);
    if (!rows.length) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    const index = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Enter" && event.target === search.current) {
      event.preventDefault();
      const currentRow = rows.find(row => row.getAttribute("aria-selected") === "true");
      (needle ? rows[0] : currentRow ?? rows[0]).click();
      return;
    }
    let next: number;
    if (event.key === "ArrowDown") next = Math.min(rows.length - 1, index + 1);
    else if (event.key === "ArrowUp") next = index <= 0 ? rows.length - 1 : index - 1;
    else if (index >= 0 && event.key === "Home") next = 0;
    else if (index >= 0 && event.key === "End") next = rows.length - 1;
    else return;
    event.preventDefault();
    rows[next].focus();
  }

  return <div className="field hw-function-picker">
    <span id={id + "-label"}>{copy.label}</span>
    <button className="hw-function-trigger" ref={trigger} type="button" popoverTarget={id} aria-haspopup="dialog"
      aria-expanded={open} aria-controls={id} aria-labelledby={id + "-label " + id + "-current"}
      onKeyDown={event => { if (event.key === "ArrowDown" && !open) { event.preventDefault(); trigger.current?.click(); } }}>
      <span id={id + "-current"}><FunctionName name={current.name} /></span><ActionIcon name="chevronDown" size={16} />
    </button>
    <div ref={panel} popover="auto" id={id} role="dialog" aria-label={copy.label} className="hw-function-popup" onKeyDown={navigate}
      onToggle={event => { const visible = event.currentTarget.matches(":popover-open"); setOpen(visible); if (!visible) setQuery(""); }}
      onBlur={event => { if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget) && event.relatedTarget !== trigger.current) panel.current?.hidePopover(); }}>
      {choices.length > 8 && <div className="hw-function-search"><input ref={search} type="search" aria-controls={id + "-list"} aria-label={copy.search} placeholder={copy.search}
        value={query} onChange={event => { setQuery(event.target.value); if (list.current) list.current.scrollTop = 0; }} /></div>}
      <div className="hw-function-list" id={id + "-list"} ref={list} role="listbox" aria-label={copy.label}>
        <div className="hw-function-head hw-function-cols" aria-hidden="true"><span>{copy.name}</span><span>{copy.tests}</span><span>{copy.weight}</span></div>
        {Array.from(groups, ([filePath, items]) => <div key={filePath} role="group" aria-label={filePath}>
          <div className="hw-function-file" aria-hidden="true"><ActionIcon name="extract" size={14} /><span dir="auto">{filePath}</span></div>
          {items.map(item => <button type="button" key={item.id} role="option" className="hw-function-option hw-function-cols"
            tabIndex={item.id === current.id ? 0 : -1} aria-selected={item.id === current.id}
            aria-label={`${item.name}, ${copy.tests} ${item.count}, ${item.weight === null ? copy.noWeight : copy.weight + " " + item.weight}`}
            onClick={() => { onSelect(item.id); close(); }}>
            <span className="hw-function-name"><span className="hw-function-tick">{item.id === current.id && <ActionIcon name="check" size={13} />}</span><FunctionName name={item.name} /></span>
            <span className="hw-function-count" data-empty={!item.count}>{item.count}</span><span className="hw-function-weight">{item.weight ?? "—"}</span>
          </button>)}
        </div>)}
      </div>
      {!groups.size && <p className="hw-function-empty" role="status">{copy.empty}</p>}
    </div>
  </div>;
}
