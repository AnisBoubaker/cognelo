"use client";

import { DialogHeader, getDialogCloseLabel, useBodyScrollLock } from "@cognelo/activity-ui";
import { useLayoutEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** A native modal keeps keyboard focus within the standard application dialog. */
export function HomeworkTestDialog({ title, context, locale, wide, onDismiss, children }: {
  title: string; context: string; locale: string; wide?: boolean; onDismiss: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useBodyScrollLock(true);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => {
      dialog.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={ref} aria-labelledby={id} className={`dialog-panel hw-test-dialog${wide ? " hw-test-dialog-wide" : ""}`}
    onCancel={event => { event.preventDefault(); onDismiss(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onDismiss();
    }}>
    <DialogHeader closeLabel={getDialogCloseLabel(locale)} onClose={onDismiss}>
      <small>{context}</small><h2 id={id}>{title}</h2>
    </DialogHeader>
    {children}
  </dialog>, document.body);
}
