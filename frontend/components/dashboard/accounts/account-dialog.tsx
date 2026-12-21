"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Shared modal shell for account actions. Escape and the backdrop close it
 * unless an action is running, focus moves into the dialog on open and returns
 * to the control that opened it on close.
 */
export default function AccountDialog({
  title,
  busy,
  onClose,
  children,
  footer,
}: {
  title: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const first = panelRef.current?.querySelector<HTMLElement>(
      "input, button:not([disabled])",
    );
    first?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center sm:p-5"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto border border-black/8 bg-white p-5 shadow-2xl sm:p-6"
      >
        <h2
          id={titleId}
          className="break-words text-xl font-bold text-[var(--rams-charcoal)]"
        >
          {title}
        </h2>
        <div className="mt-4 space-y-3 text-sm leading-6 text-[var(--rams-gray)]">
          {children}
        </div>
        <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          {footer}
        </div>
      </section>
    </div>
  );
}
