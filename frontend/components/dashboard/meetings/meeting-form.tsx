"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useAuth } from "@/components/providers/auth-providers";
import { useToast } from "@/components/providers/toast-providers";
import { Button, ErrorState, Field, inputClass } from "@/components/ui";
import CustomSelect from "@/components/ui/custom-select";
import { FormSkeleton } from "@/components/skeletons";
import { ApiError, getUserFacingError } from "@/lib/api/errors";
import { canEditMeeting } from "@/lib/authz";
import {
  checkMeetingConflicts,
  createMeeting,
  getMeeting,
  getUserDirectory,
  updateMeeting,
} from "@/lib/api/meetings";
import {
  combineDateTime,
  formatDurationCompact,
  formatTimeRange,
  toDateInput,
  toTimeInput,
} from "@/lib/meetings/calendar";
import {
  formatRecurrenceDate,
  previewRecurringMeetings,
  recurrenceFrequencyLabel,
} from "@/lib/meetings/recurrence";
import { safeMeetingUrl } from "@/lib/meetings/mode";
import { meetingCopy } from "@/lib/meeting-copy";
import type {
  Meeting,
  MeetingConflict,
  MeetingInput,
  MeetingMode,
  MeetingRecurrenceInput,
  MeetingSaveResult,
  MeetingUpdateInput,
  RecurrenceFrequencyInput,
  UserDirectoryEntry,
} from "@/types/meetings";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

type FormState = {
  title: string;
  description: string;
  clientName: string;
  mode: MeetingMode | "";
  location: string;
  date: string;
  startTime: string;
  endTime: string;
  meetingLink: string;
  primaryPicIds: string[];
  participantIds: string[];
  manualInternalParticipants: string[];
  recurrenceFrequency: RecurrenceFrequencyInput;
  repeatUntil: string;
};

function addDaysToDateInput(value: string, days: number) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + days);
  return toDateInput(date);
}

function addMonthsToDateInput(value: string, months: number) {
  const date = new Date(`${value}T00:00:00`);
  date.setMonth(date.getMonth() + months);
  return toDateInput(date);
}

function defaultRepeatUntil(
  date: string,
  frequency: RecurrenceFrequencyInput,
) {
  if (frequency === "WEEKLY") return addDaysToDateInput(date, 28);
  if (frequency === "MONTHLY") return addMonthsToDateInput(date, 3);
  return "";
}

function initialForm(date?: string): FormState {
  const validDate =
    date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : toDateInput(new Date());
  return {
    title: "",
    description: "",
    clientName: "",
    mode: "",
    location: "",
    date: validDate,
    startTime: "",
    endTime: "",
    meetingLink: "",
    primaryPicIds: [],
    participantIds: [],
    manualInternalParticipants: [],
    recurrenceFrequency: "NONE",
    repeatUntil: "",
  };
}

function meetingFormState(meeting: Meeting): FormState {
  return {
    title: meeting.title,
    description: meeting.description,
    clientName: meeting.clientName ?? "",
    mode: meeting.mode ?? "",
    location: meeting.location ?? "",
    date: toDateInput(new Date(meeting.startAt)),
    startTime: toTimeInput(new Date(meeting.startAt)),
    endTime: toTimeInput(new Date(meeting.endAt)),
    meetingLink: meeting.meetingLink ?? "",
    primaryPicIds:
      meeting.primaryPicIds && meeting.primaryPicIds.length > 0
        ? meeting.primaryPicIds
        : meeting.primaryPicId
          ? [meeting.primaryPicId]
          : [],
    participantIds: meeting.participantIds,
    manualInternalParticipants: meeting.manualInternalParticipants ?? [],
    recurrenceFrequency: "NONE",
    repeatUntil: "",
  };
}

function directoryDisplayName(entry: UserDirectoryEntry) {
  return (
    entry.displayName?.trim() || entry.email.split("@", 1)[0] || entry.email
  );
}

function SelectChevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--rams-gray)] transition-transform duration-200 ease-out ${
        open ? "rotate-180" : ""
      }`}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function directorySearchText(entry: UserDirectoryEntry) {
  return [
    directoryDisplayName(entry),
    entry.email,
    entry.role,
    entry.nip,
    entry.nidn,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--rams-gray)]"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

const MANUAL_EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function ParticipantMultiSelect({
  id,
  options,
  value,
  manualValue = [],
  onChange,
  onManualChange,
  placeholder = "Select internal participants",
  allowManual = true,
  groupLabel = "Internal participants",
  searchLabel = "Search internal participants",
  optionLabelPrefix = "Participant",
}: {
  id: string;
  options: UserDirectoryEntry[];
  value: string[];
  manualValue?: string[];
  onChange: (ids: string[]) => void;
  onManualChange?: (emails: string[]) => void;
  placeholder?: string;
  allowManual?: boolean;
  groupLabel?: string;
  searchLabel?: string;
  optionLabelPrefix?: string;
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [query, setQuery] = useState("");
  const [manualInput, setManualInput] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const scrollTopRef = useRef(0);
  const panelId = `${id}-panel`;
  const manualInputId = `${id}-manual`;
  const panelVisible = open || closing;

  const filteredOptions = options.filter((entry) =>
    directorySearchText(entry).includes(query.trim().toLowerCase()),
  );
  const visibleIds = filteredOptions.map((entry) => entry.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => value.includes(id));

  const openPanel = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setManualError(null);
    setClosing(false);
    setOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    setOpen(false);
    setClosing(true);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setClosing(false);
      closeTimerRef.current = null;
    }, 150);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function containsEvent(event: MouseEvent | TouchEvent) {
      const root = rootRef.current;
      if (!root) return false;
      const path =
        typeof event.composedPath === "function" ? event.composedPath() : [];
      if (path.includes(root)) return true;
      const target = event.target as Node | null;
      return target ? root.contains(target) : false;
    }
    function handlePointerDown(event: MouseEvent | TouchEvent) {
      if (!containsEvent(event)) closePanel();
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closePanel();
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, closePanel]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = scrollTopRef.current;
  }, [value]);

  useEffect(() => {
    scrollTopRef.current = 0;
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query]);

  function toggle(userId: string) {
    onChange(
      value.includes(userId)
        ? value.filter((entry) => entry !== userId)
        : [...value, userId],
    );
  }

  function toggleVisible() {
    if (visibleIds.length === 0) return;
    if (allVisibleSelected) {
      onChange(value.filter((id) => !visibleIds.includes(id)));
      return;
    }
    onChange([...new Set([...value, ...visibleIds])]);
  }

  function addManualParticipant() {
    if (!allowManual || !onManualChange) return;
    const email = manualInput.trim().toLowerCase();
    if (!email) {
      setManualError("Enter an email address.");
      return;
    }
    if (!MANUAL_EMAIL_PATTERN.test(email)) {
      setManualError("Enter a valid email address.");
      return;
    }

    const registered = options.find(
      (entry) => entry.email.trim().toLowerCase() === email,
    );
    if (registered) {
      if (value.includes(registered.id)) {
        setManualError("That registered account is already selected.");
        return;
      }
      // Auto-link registered accounts instead of creating a duplicate record.
      onChange([...value, registered.id]);
      setManualInput("");
      setManualError(null);
      return;
    }

    if (manualValue.some((entry) => entry.trim().toLowerCase() === email)) {
      setManualError("That participant is already added.");
      return;
    }

    onManualChange([...manualValue, email]);
    setManualInput("");
    setManualError(null);
  }

  const selectedInternal = value.map((id) => {
    const entry = options.find((option) => option.id === id);
    return {
      id,
      label: entry ? directoryDisplayName(entry) : id,
      email: entry?.email ?? id,
    };
  });
  const totalSelected =
    value.length + (allowManual ? manualValue.length : 0);
  const summary = totalSelected === 0 ? placeholder : `${totalSelected} selected`;

  return (
    <div ref={rootRef} className="relative">
      <div className="relative">
        <button
          type="button"
          id={id}
          ref={triggerRef}
          aria-labelledby={`${id}-label`}
          aria-expanded={open}
          aria-controls={panelVisible ? panelId : undefined}
          onClick={() => (open ? closePanel() : openPanel())}
          className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2.5 pr-9 text-left text-sm outline-none transition-[border-color,box-shadow,background-color] duration-150 ease-out focus-visible:border-[var(--rams-red)] focus-visible:ring-2 focus-visible:ring-red-100 ${
            open
              ? "border-[var(--rams-red)] text-[var(--rams-charcoal)] ring-2 ring-red-100"
              : "border-black/15 text-[var(--rams-charcoal)] hover:border-black/30"
          }`}
        >
          <span
            className={`block min-w-0 flex-1 truncate ${
              totalSelected === 0 ? "text-[var(--rams-gray)]" : ""
            }`}
          >
            {summary}
          </span>
        </button>
        <SelectChevron open={open} />
        {panelVisible && (
          <div
            id={panelId}
            ref={panelRef}
            role="group"
            aria-label={groupLabel}
            data-state={open ? "open" : "closing"}
            onMouseDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
            className="rams-select-panel absolute left-0 right-0 top-full z-50 mt-1.5 flex flex-col rounded-xl border border-black/10 bg-white shadow-lg"
          >
            <div className="shrink-0 space-y-2 border-b border-black/8 p-2.5">
              <div className="relative">
                <SearchIcon />
                <input
                  type="search"
                  aria-label={searchLabel}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.stopPropagation();
                      const first = filteredOptions[0];
                      if (first) toggle(first.id);
                    }
                  }}
                  placeholder="Search name, email, role, NIP, NIDN"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-md border border-black/10 bg-[var(--background-light)] py-1.5 pl-8 pr-2.5 text-sm text-[var(--rams-charcoal)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--rams-gray)] focus:border-[var(--rams-red)] focus:bg-white focus:ring-2 focus:ring-red-100"
                />
              </div>
              {filteredOptions.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#8A867D]">
                    {filteredOptions.length} available
                  </span>
                  <button
                    type="button"
                    onClick={toggleVisible}
                    className="rounded px-1.5 py-0.5 text-xs font-semibold text-[var(--rams-red)] transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-200"
                  >
                    {allVisibleSelected
                      ? `Deselect all (${filteredOptions.length})`
                      : `Select all (${filteredOptions.length})`}
                  </button>
                </div>
              )}
            </div>

            {options.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-[var(--rams-gray)]">
                No registered accounts available.
              </p>
            ) : filteredOptions.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-[var(--rams-gray)]">
                No participants match your search.
              </p>
            ) : (
              <ul
                ref={listRef}
                onScroll={(event) => {
                  scrollTopRef.current = event.currentTarget.scrollTop;
                }}
                className="max-h-56 overflow-y-auto divide-y divide-black/5 overscroll-contain [scrollbar-color:#C9C2B4_transparent] [scrollbar-width:thin] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#D9D3C7] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-2 [&:hover::-webkit-scrollbar-thumb]:bg-[#BFB7A7]"
              >
                {filteredOptions.map((entry) => {
                  const checked = value.includes(entry.id);
                  return (
                    <li key={entry.id}>
                      <label
                        onClick={(event) => event.stopPropagation()}
                        className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-150 ${
                          checked
                            ? "bg-red-50/60 hover:bg-red-50"
                            : "hover:bg-[#FBFAF7]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          aria-label={`${optionLabelPrefix}: ${entry.email}`}
                          checked={checked}
                          onChange={() => toggle(entry.id)}
                          className="peer sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-all duration-150 ease-out peer-focus-visible:ring-2 peer-focus-visible:ring-red-200 peer-focus-visible:ring-offset-1 ${
                            checked
                              ? "scale-105 border-[var(--rams-red)] bg-[var(--rams-red)] shadow-[0_1px_2px_rgba(196,30,42,0.3)]"
                              : "scale-100 border-black/25 bg-white"
                          }`}
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className={`h-3 w-3 text-white transition-all duration-150 ${
                              checked
                                ? "scale-100 opacity-100"
                                : "scale-50 opacity-0"
                            }`}
                          >
                            <path d="m3.5 8.5 3 3 6-6" />
                          </svg>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-[var(--rams-charcoal)]">
                            {directoryDisplayName(entry)}
                          </span>
                          <span className="block truncate text-xs text-[#6B6A64]">
                            {entry.email}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}

            {allowManual && onManualChange && (
              <div className="shrink-0 border-t border-black/8 bg-slate-50/70 p-2.5">
                <label
                  htmlFor={manualInputId}
                  className="block text-[11px] font-semibold text-[#6B6A64]"
                >
                  Add internal participant by email
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    id={manualInputId}
                    type="email"
                    aria-label="Manual participant email"
                    value={manualInput}
                    onChange={(event) => {
                      setManualInput(event.target.value);
                      if (manualError) setManualError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        event.stopPropagation();
                        addManualParticipant();
                      }
                    }}
                    placeholder="name@rams.test"
                    autoComplete="off"
                    spellCheck={false}
                    className="min-w-0 flex-1 rounded-md border border-black/10 bg-[var(--background-light)] px-2.5 py-1.5 text-sm text-[var(--rams-charcoal)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--rams-gray)] focus:border-[var(--rams-red)] focus:bg-white focus:ring-2 focus:ring-red-100"
                  />
                  <button
                    type="button"
                    onClick={addManualParticipant}
                    className="shrink-0 rounded-md border border-black/10 bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--rams-charcoal)] transition hover:border-[var(--rams-red)]/40 hover:text-[var(--rams-red)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-200"
                  >
                    Add
                  </button>
                </div>
                {manualError ? (
                  <p role="alert" className="mt-1 text-xs text-red-700">
                    {manualError}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] leading-4 text-[#8A867D]">
                    Not registered yet? The email still receives meeting
                    reminders.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {totalSelected > 0 && (
        <div className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pr-1">
          {selectedInternal.map((entry) => (
            <span
              key={entry.id}
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-red-200/70 bg-red-50/60 py-0.5 pl-2 pr-1 text-xs font-medium text-[var(--rams-charcoal)]"
              title={entry.email}
            >
              <span className="min-w-0 truncate">{entry.label}</span>
              <button
                type="button"
                aria-label={`Remove ${entry.label}`}
                onClick={(event) => {
                  event.stopPropagation();
                  toggle(entry.id);
                }}
                className="rounded p-0.5 text-[#8A867D] transition hover:bg-red-100 hover:text-[var(--rams-red)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--rams-red)]"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  className="h-3 w-3"
                >
                  <path d="m4 4 8 8M12 4l-8 8" />
                </svg>
              </button>
            </span>
          ))}
          {allowManual &&
            onManualChange &&
            manualValue.map((email) => (
              <span
                key={`manual-${email}`}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-dashed border-amber-300/80 bg-amber-50/70 py-0.5 pl-2 pr-1 text-xs font-medium text-amber-900"
                title={email}
              >
                <span className="text-[9px] font-bold uppercase tracking-[0.08em] text-amber-700">
                  Manual
                </span>
                <span className="min-w-0 truncate">{email}</span>
                <button
                  type="button"
                  aria-label={`Remove ${email}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onManualChange(
                      manualValue.filter((entry) => entry !== email),
                    );
                  }}
                  className="rounded p-0.5 text-amber-700 transition hover:bg-amber-100 hover:text-amber-900 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-700"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    className="h-3 w-3"
                  >
                    <path d="m4 4 8 8M12 4l-8 8" />
                  </svg>
                </button>
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

const TIME_ITEM_HEIGHT = 40;
const TIME_WHEEL_HEIGHT = 200;
const TIME_WHEEL_PAD = `calc(50% - ${TIME_ITEM_HEIGHT / 2}px)`;
const TIME_SETTLE_DELAY = 110;
const TIME_TYPE_RESET = 700;
const TIME_SCROLL_ANIMATION = 700;
const TIME_HOURS = Array.from({ length: 24 }, (_, index) =>
  String(index).padStart(2, "0"),
);
const TIME_MINUTES = Array.from({ length: 60 }, (_, index) =>
  String(index).padStart(2, "0"),
);

function resolveTypedTime(values: string[], typed: string) {
  const padded = typed.padStart(2, "0");
  if (values.includes(padded)) return padded;
  return values.find((item) => item.startsWith(typed)) ?? null;
}

function splitTimeValue(value: string, fallback: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (match) return { hour: match[1], minute: match[2] };
  return { hour: fallback.slice(0, 2), minute: fallback.slice(3, 5) };
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0 text-[#8A867D]"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function TimeWheel({
  label,
  values,
  value,
  onChange,
}: {
  label: string;
  values: string[];
  value: string;
  onChange: (next: string) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const initialIndexRef = useRef(Math.max(0, values.indexOf(value)));
  const initialIndex = Math.max(0, values.indexOf(value));
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const activeIndexRef = useRef(initialIndex);
  const latestValueRef = useRef(value);
  const frameRef = useRef<number | null>(null);
  const settleRef = useRef<number | null>(null);
  const programmaticRef = useRef(false);
  const programmaticTargetRef = useRef(initialIndex * TIME_ITEM_HEIGHT);
  const programmaticTimerRef = useRef<number | null>(null);
  const typedRef = useRef("");
  const typedTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = initialIndexRef.current * TIME_ITEM_HEIGHT;
  }, []);

  useEffect(() => {
    const index = Math.max(0, values.indexOf(value));
    latestValueRef.current = value;
    if (index !== activeIndexRef.current) {
      activeIndexRef.current = index;
      setActiveIndex(index);
    }
  }, [value, values]);

  useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
      for (const timer of [settleRef, programmaticTimerRef, typedTimerRef]) {
        if (timer.current !== null) window.clearTimeout(timer.current);
      }
    };
  }, []);

  function nearestIndex(scrollTop: number) {
    return Math.min(
      values.length - 1,
      Math.max(0, Math.round(scrollTop / TIME_ITEM_HEIGHT)),
    );
  }

  function syncIndex(index: number) {
    activeIndexRef.current = index;
    latestValueRef.current = values[index];
    setActiveIndex(index);
  }

  function scrollToIndex(index: number) {
    const list = listRef.current;
    if (!list) return;
    const top = index * TIME_ITEM_HEIGHT;
    if (Math.abs(list.scrollTop - top) <= 1) return;
    programmaticRef.current = true;
    programmaticTargetRef.current = top;
    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current);
    }
    if (typeof list.scrollTo === "function") {
      list.scrollTo({ top, behavior: "smooth" });
      programmaticTimerRef.current = window.setTimeout(() => {
        programmaticRef.current = false;
        programmaticTimerRef.current = null;
      }, TIME_SCROLL_ANIMATION);
    } else {
      list.scrollTop = top;
      programmaticRef.current = false;
    }
  }

  function select(next: string) {
    const index = values.indexOf(next);
    if (index < 0) return;
    syncIndex(index);
    onChange(next);
    scrollToIndex(index);
  }

  function scheduleSettle() {
    if (settleRef.current !== null) window.clearTimeout(settleRef.current);
    settleRef.current = window.setTimeout(() => {
      settleRef.current = null;
      if (programmaticRef.current) return;
      const list = listRef.current;
      if (!list) return;
      const index = nearestIndex(list.scrollTop);
      const next = values[index];
      if (next !== latestValueRef.current) {
        syncIndex(index);
        onChange(next);
      } else if (index !== activeIndexRef.current) {
        syncIndex(index);
      }
      scrollToIndex(index);
    }, TIME_SETTLE_DELAY);
  }

  function handleScroll() {
    const list = listRef.current;
    if (!list) return;
    if (programmaticRef.current) {
      if (Math.abs(list.scrollTop - programmaticTargetRef.current) <= 1) {
        programmaticRef.current = false;
      }
      return;
    }
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      if (programmaticRef.current) return;
      const nextIndex = nearestIndex(list.scrollTop);
      if (nextIndex !== activeIndexRef.current) {
        activeIndexRef.current = nextIndex;
        setActiveIndex(nextIndex);
      }
      scheduleSettle();
    });
  }

  function step(delta: number) {
    const nextIndex = Math.min(
      values.length - 1,
      Math.max(0, activeIndexRef.current + delta),
    );
    select(values[nextIndex]);
  }

  function handleTypedDigit(digit: string) {
    typedRef.current = `${typedRef.current}${digit}`.slice(-2);
    if (typedTimerRef.current !== null) {
      window.clearTimeout(typedTimerRef.current);
    }
    typedTimerRef.current = window.setTimeout(() => {
      typedRef.current = "";
      typedTimerRef.current = null;
    }, TIME_TYPE_RESET);
    const next = resolveTypedTime(values, typedRef.current);
    if (next) select(next);
  }

  return (
    <div
      className="relative w-16 select-none"
      style={{ height: TIME_WHEEL_HEIGHT }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1 top-1/2 h-10 -translate-y-1/2 rounded-md bg-red-50/60 ring-1 ring-inset ring-[#EAE4DA]"
      />
      <ul
        ref={listRef}
        role="listbox"
        aria-label={label}
        aria-orientation="vertical"
        tabIndex={0}
        onScroll={handleScroll}
        onWheel={() => {
          programmaticRef.current = false;
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            step(event.key === "ArrowUp" ? -1 : 1);
            return;
          }
          if (/^[0-9]$/.test(event.key)) {
            event.preventDefault();
            handleTypedDigit(event.key);
          }
        }}
        className="relative z-10 h-full snap-y snap-proximity overflow-y-auto overscroll-contain rounded-md text-center outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-200 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        <li
          role="presentation"
          aria-hidden="true"
          style={{ height: TIME_WHEEL_PAD }}
        />
        {values.map((item, index) => {
          const distance = Math.abs(index - activeIndex);
          return (
            <li
              key={item}
              role="option"
              aria-selected={index === activeIndex}
              onClick={() => select(item)}
              className={`flex h-10 snap-center cursor-pointer items-center justify-center tabular-nums transition-colors duration-150 ${
                distance === 0
                  ? "text-lg font-semibold text-[var(--rams-charcoal)]"
                  : distance === 1
                    ? "text-sm text-[#6B6A64]"
                    : "text-sm text-[#B8B1A8]"
              }`}
            >
              {item}
            </li>
          );
        })}
        <li
          role="presentation"
          aria-hidden="true"
          style={{ height: TIME_WHEEL_PAD }}
        />
      </ul>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-12 bg-gradient-to-b from-white via-white/70 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-12 bg-gradient-to-t from-white via-white/70 to-transparent"
      />
    </div>
  );
}

function WheelTimePicker({
  id,
  label,
  value,
  onChange,
  fallback,
  placeholder = "Select time",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  fallback: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const initial = splitTimeValue(value, fallback);
  const [draftHour, setDraftHour] = useState(initial.hour);
  const [draftMinute, setDraftMinute] = useState(initial.minute);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const panelId = `${id}-picker`;
  const panelVisible = open || closing;

  const openPicker = useCallback(() => {
    const next = splitTimeValue(value, fallback);
    setDraftHour(next.hour);
    setDraftMinute(next.minute);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setOpen(true);
  }, [fallback, value]);

  const closePicker = useCallback((restoreFocus = false) => {
    setOpen(false);
    setClosing(true);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setClosing(false);
      closeTimerRef.current = null;
    }, 150);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent | TouchEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        closePicker();
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closePicker(true);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, closePicker]);

  function commit() {
    onChange(`${draftHour}:${draftMinute}`);
    closePicker(true);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        id={id}
        ref={triggerRef}
        aria-expanded={open}
        aria-controls={panelVisible ? panelId : undefined}
        aria-haspopup="dialog"
        onClick={() => (open ? closePicker(true) : openPicker())}
        className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-md border bg-white px-3 py-2.5 text-left text-sm outline-none transition-[border-color,box-shadow,background-color] duration-150 ease-out focus-visible:border-[var(--rams-red)] focus-visible:ring-2 focus-visible:ring-red-100 ${
          open
            ? "border-[var(--rams-red)] ring-2 ring-red-100"
            : "border-black/15 hover:border-black/30"
        }`}
      >
        <span
          className={
            value
              ? "font-medium tabular-nums text-[var(--rams-charcoal)]"
              : "text-[var(--rams-gray)]"
          }
        >
          {value || placeholder}
        </span>
        <ClockIcon />
      </button>

      {panelVisible && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`${label} picker`}
          data-state={open ? "open" : "closing"}
          className="rams-select-panel absolute left-0 top-full z-40 mt-1 w-60 origin-top overflow-hidden rounded-lg border border-black/10 bg-white shadow-[0_12px_32px_rgba(15,23,42,0.14),0_2px_8px_rgba(15,23,42,0.06)]"
        >
          <div className="flex items-center justify-center gap-1.5 px-3 pb-1 pt-3">
            <TimeWheel
              label="Hour"
              values={TIME_HOURS}
              value={draftHour}
              onChange={setDraftHour}
            />
            <span
              aria-hidden="true"
              className="pb-1 text-base font-semibold text-[#8A867D]"
            >
              :
            </span>
            <TimeWheel
              label="Minute"
              values={TIME_MINUTES}
              value={draftMinute}
              onChange={setDraftMinute}
            />
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-[#F0ECE4] px-3 py-2">
            <button
              type="button"
              onClick={() => closePicker(true)}
              className="rounded-md px-3 py-1.5 text-xs font-semibold text-[#6B6A64] transition hover:bg-[#F4F1EA] hover:text-[var(--rams-charcoal)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={commit}
              className="rounded-md bg-[var(--rams-red)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#A81622]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const WEEKDAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function parseDateValue(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function calendarDays(year: number, month: number) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + index,
    );
    return {
      key: toDateInput(date),
      day: date.getDate(),
      date,
      inMonth: date.getMonth() === month,
    };
  });
}

function CalendarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0 text-[#8A867D]"
    >
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 9.5h17M8 3.5V7M16 3.5V7" />
    </svg>
  );
}

function CustomDatePicker({
  id,
  label,
  value,
  onChange,
  min,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  min?: string;
}) {
  const todayKey = toDateInput(new Date());
  const selectedDate = parseDateValue(value);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [viewDate, setViewDate] = useState(() => {
    const base = selectedDate ?? new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const panelId = `${id}-calendar`;
  const panelVisible = open || closing;
  const monthLabel = viewDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const days = calendarDays(viewDate.getFullYear(), viewDate.getMonth());
  const formattedDate = selectedDate?.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const displayValue =
    !value || !formattedDate
      ? "Select date"
      : value === todayKey
        ? `Today, ${formattedDate}`
        : formattedDate;

  const openPicker = useCallback(() => {
    const base = parseDateValue(value) ?? new Date();
    setViewDate(new Date(base.getFullYear(), base.getMonth(), 1));
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setOpen(true);
  }, [value]);

  const closePicker = useCallback((restoreFocus = false) => {
    setOpen(false);
    setClosing(true);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setClosing(false);
      closeTimerRef.current = null;
    }, 150);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent | TouchEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        closePicker();
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closePicker(true);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, closePicker]);

  function shiftMonth(delta: number) {
    setViewDate(
      (current) =>
        new Date(current.getFullYear(), current.getMonth() + delta, 1),
    );
  }

  function selectDay(next: string) {
    if (min && next < min) return;
    onChange(next);
    closePicker(true);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        id={id}
        ref={triggerRef}
        aria-labelledby={`${id}-label`}
        aria-expanded={open}
        aria-controls={panelVisible ? panelId : undefined}
        aria-haspopup="dialog"
        onClick={() => (open ? closePicker(true) : openPicker())}
        className={`flex min-h-[42px] w-full items-center justify-between gap-2 rounded-md border bg-white px-3 py-2.5 text-left text-sm outline-none transition-[border-color,box-shadow,background-color] duration-150 ease-out focus-visible:border-[var(--rams-red)] focus-visible:ring-2 focus-visible:ring-red-100 ${
          open
            ? "border-[var(--rams-red)] ring-2 ring-red-100"
            : "border-black/15 hover:border-black/30"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <CalendarIcon />
          <span
            className={
              value
                ? "truncate font-medium text-[var(--rams-charcoal)]"
                : "truncate text-[var(--rams-gray)]"
            }
          >
            {displayValue}
          </span>
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-4 w-4 shrink-0 text-[var(--rams-gray)] transition-transform duration-200 ease-out ${
            open ? "rotate-180" : ""
          }`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {panelVisible && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`${label} calendar`}
          data-state={open ? "open" : "closing"}
          className="rams-select-panel absolute left-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-2rem)] origin-top rounded-lg border border-black/10 bg-white p-3 shadow-[0_12px_32px_rgba(15,23,42,0.14),0_2px_8px_rgba(15,23,42,0.06)]"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
              className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B6A64] transition hover:bg-[#F4F1EA] hover:text-[var(--rams-charcoal)]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
            <p
              aria-live="polite"
              className="text-sm font-semibold text-[var(--rams-charcoal)]"
            >
              {monthLabel}
            </p>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
              className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B6A64] transition hover:bg-[#F4F1EA] hover:text-[var(--rams-charcoal)]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="m9 6 6 6-6 6" />
              </svg>
            </button>
          </div>

          <div className="mt-3 grid grid-cols-7 justify-items-center text-[11px] font-semibold uppercase tracking-wide text-[#8A867D]">
            {WEEKDAY_LABELS.map((weekday) => (
              <span key={weekday} aria-hidden="true">
                {weekday}
              </span>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 justify-items-center gap-y-1">
            {days.map((day) => {
              const isSelected = day.key === value;
              const isToday = day.key === todayKey;
              const isDisabled = Boolean(min && day.key < min);
              return (
                <button
                  key={day.key}
                  type="button"
                  disabled={isDisabled}
                  aria-label={day.date.toLocaleDateString("en-US", {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => selectDay(day.key)}
                  className={`flex h-9 w-9 items-center justify-center rounded-full text-sm tabular-nums transition-colors duration-150 ${
                    isDisabled
                      ? "cursor-not-allowed text-[#CFC9BF]"
                      : isSelected
                        ? "bg-[var(--rams-red)] font-semibold text-white"
                        : isToday
                          ? "font-semibold text-[var(--rams-red)] ring-1 ring-inset ring-[var(--rams-red)] hover:bg-red-50"
                          : day.inMonth
                            ? "text-[var(--rams-charcoal)] hover:bg-[#F4F1EA]"
                            : "text-[#B8B1A8] hover:bg-[#F7F5F0]"
                  }`}
                >
                  {day.day}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const PANEL = "rounded-lg border border-[#E7E2D8] bg-white";

export default function MeetingForm({
  id,
  initialDate,
  basePath = "/dashboard/meetings",
}: {
  id?: string;
  initialDate?: string;
  basePath?: string;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const copy = meetingCopy();
  const { success, error: notifyError } = useToast();

  const [form, setForm] = useState<FormState>(() => initialForm(initialDate));
  const [initialFormState, setInitialFormState] = useState<FormState | null>(
    null,
  );
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [users, setUsers] = useState<UserDirectoryEntry[]>([]);
  const [conflicts, setConflicts] = useState<MeetingConflict[]>([]);
  const [checkingConflicts, setCheckingConflicts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);

      Promise.all([
        getUserDirectory(),
        id ? getMeeting(id) : Promise.resolve(null),
      ])
        .then(([directory, existing]) => {
          if (cancelled) return;
          setUsers(directory);
          if (existing) {
            const nextForm = meetingFormState(existing);
            setMeeting(existing);
            setInitialFormState(nextForm);
            setForm(nextForm);
          }
        })
        .catch((reason) => {
          if (!cancelled) setError(getUserFacingError(reason));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [id]);

  const start = combineDateTime(form.date, form.startTime);
  const end = combineDateTime(form.date, form.endTime);
  const startIso = start?.toISOString() ?? "";
  const endIso = end?.toISOString() ?? "";
  const timesComplete =
    TIME_PATTERN.test(form.startTime) && TIME_PATTERN.test(form.endTime);
  const timeRangeError =
    timesComplete && start && end && end.getTime() <= start.getTime()
      ? "End time must be after start time."
      : null;
  const timeRangeDuration =
    timesComplete && start && end && end.getTime() > start.getTime()
      ? formatDurationCompact(start, end)
      : "";
  const recurrencePreview =
    !id &&
    form.recurrenceFrequency !== "NONE" &&
    start &&
    end &&
    end.getTime() > start.getTime()
      ? previewRecurringMeetings(
          start,
          end,
          form.recurrenceFrequency,
          form.repeatUntil,
        )
      : null;
  const participantKey = form.participantIds.join(",");
  const picKey = form.primaryPicIds.join(",");
  const conflictRecurrence =
    !id && form.recurrenceFrequency !== "NONE" && form.repeatUntil
      ? {
          frequency: form.recurrenceFrequency,
          until: form.repeatUntil,
        }
      : null;

  useEffect(() => {
    let cancelled = false;
    let debounceTimer: number | undefined;
    const conflictPicIds = picKey ? picKey.split(",").filter(Boolean) : [];

    const kickoff = window.setTimeout(() => {
      if (cancelled) return;
      if (!startIso || !endIso || new Date(endIso) <= new Date(startIso)) {
        setConflicts([]);
        setCheckingConflicts(false);
        return;
      }

      setCheckingConflicts(true);
      debounceTimer = window.setTimeout(() => {
        checkMeetingConflicts({
          startAt: startIso,
          endAt: endIso,
          picIds: conflictPicIds,
          participantIds: participantKey ? participantKey.split(",") : [],
          ...(conflictRecurrence
            ? { recurrence: conflictRecurrence }
            : {}),
          ...(id ? { excludeId: id } : {}),
        })
          .then((result) => {
            if (!cancelled) setConflicts(result);
          })
          .catch(() => {
            if (!cancelled) setConflicts([]);
          })
          .finally(() => {
            if (!cancelled) setCheckingConflicts(false);
          });
      }, 400);
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(kickoff);
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
    };
  }, [
    startIso,
    endIso,
    participantKey,
    picKey,
    id,
    conflictRecurrence?.frequency,
    conflictRecurrence?.until,
  ]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateRecurrenceFrequency(frequency: RecurrenceFrequencyInput) {
    setForm((current) => ({
      ...current,
      recurrenceFrequency: frequency,
      repeatUntil:
        frequency === "NONE"
          ? ""
          : current.repeatUntil ||
            defaultRepeatUntil(current.date, frequency),
    }));
  }

  function updateDate(date: string) {
    setForm((current) => ({
      ...current,
      date,
      repeatUntil:
        current.recurrenceFrequency !== "NONE" && !current.repeatUntil
          ? defaultRepeatUntil(date, current.recurrenceFrequency)
          : current.repeatUntil,
    }));
  }

  // Plain alumni never join meetings; alumni with the Research Associate add-on do.
  const internalUsers = users.filter(
    (entry) => entry.role !== "ALUMNI" || entry.researchAssociate === true,
  );
  const picDirectory = internalUsers;
  const participantDirectory = internalUsers.filter(
    (entry) => entry.id !== user?.id,
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form.title.trim()) {
      notifyError("Meeting title is required.");
      return;
    }
    const clientName = form.clientName.trim();

    const mode = form.mode || null;
    if (!id && !mode) {
      notifyError("Select whether the meeting is offline or online.");
      return;
    }
    if (id && initialFormState?.mode && !mode) {
      notifyError("Select whether the meeting is offline or online.");
      return;
    }

    const location = form.location.trim();
    const meetingLink = form.meetingLink.trim();
    if (mode === "OFFLINE" && !location) {
      notifyError("A physical location is required for offline meetings.");
      return;
    }
    if (meetingLink && !safeMeetingUrl(meetingLink)) {
      notifyError("Enter a valid HTTP(S) meeting link.");
      return;
    }
    if (mode === "ONLINE" && !meetingLink) {
      notifyError("A meeting link is required for online meetings.");
      return;
    }

    if (
      (form.startTime && !TIME_PATTERN.test(form.startTime)) ||
      (form.endTime && !TIME_PATTERN.test(form.endTime))
    ) {
      notifyError("Enter times in 24-hour HH:mm format.");
      return;
    }

    const startAt = combineDateTime(form.date, form.startTime);
    const endAt = combineDateTime(form.date, form.endTime);
    if (!startAt || !endAt) {
      notifyError("Choose a date, a start time, and an end time.");
      return;
    }
    if (endAt.getTime() <= startAt.getTime()) {
      notifyError("End time must be after start time.");
      return;
    }

    let recurrenceInput: MeetingRecurrenceInput | undefined;
    if (!id && form.recurrenceFrequency !== "NONE") {
      const preview = previewRecurringMeetings(
        startAt,
        endAt,
        form.recurrenceFrequency,
        form.repeatUntil,
      );
      if (preview.error) {
        notifyError(preview.error);
        return;
      }
      recurrenceInput = {
        frequency: form.recurrenceFrequency,
        until: form.repeatUntil,
      };
    }

    const picIds = [...form.primaryPicIds];
    const initialPicIds = initialFormState?.primaryPicIds ?? [];
    const hasExistingPicAssignment = initialPicIds.length > 0;
    const picAssignmentChanged =
      !id ||
      picIds.length !== initialPicIds.length ||
      picIds.some((picId, index) => picId !== initialPicIds[index]);
    if (
      (!id || hasExistingPicAssignment || picAssignmentChanged) &&
      picIds.length === 0
    ) {
      notifyError("Select at least one primary PIC.");
      return;
    }

    setSaving(true);
    try {
      const commonInput = {
        title: form.title.trim(),
        description: form.description.trim(),
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        participantIds: form.participantIds,
        manualInternalParticipants: form.manualInternalParticipants,
      };

      let result: MeetingSaveResult;
      if (!id) {
        const input: MeetingInput = {
          ...commonInput,
          clientName: clientName || null,
          mode: mode!,
          location: mode === "OFFLINE" ? location : null,
          meetingLink: meetingLink || null,
          primaryPicIds: picIds,
          primaryPicId: picIds[0],
          picIds,
          ...(recurrenceInput ? { recurrence: recurrenceInput } : {}),
        };
        result = await createMeeting(input);
      } else {
        const legacyModePreserved = !initialFormState?.mode && !mode;
        const clientChanged =
          clientName !== (initialFormState?.clientName ?? "").trim();
        const input: MeetingUpdateInput = {
          ...commonInput,
          ...(clientName || clientChanged
            ? { clientName: clientName || null }
            : {}),
          meetingLink: meetingLink || null,
          ...(legacyModePreserved
            ? {}
            : {
                mode: mode!,
                location: mode === "OFFLINE" ? location : null,
              }),
          ...(picAssignmentChanged
            ? { primaryPicIds: picIds, primaryPicId: picIds[0], picIds }
            : {}),
          expectedUpdatedAt: meeting?.updatedAt,
        };
        result = await updateMeeting(id, input);
      }
      const savedId = result.meeting._id;

      success(id ? copy.updated : copy.created);
      router.push(`${basePath}/${savedId}`);
      router.refresh();
    } catch (reason) {
      notifyError(getUserFacingError(reason));
      if (reason instanceof ApiError && reason.status === 403 && id) {
        router.replace(`${basePath}/${id}`);
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <FormSkeleton fields={8} actionCount={2} />;
  }

  if (error) {
    return (
      <div className="p-5 sm:p-7 lg:p-9">
        <div className="mx-auto max-w-3xl space-y-5">
          <Link
            href={basePath}
            className="text-sm font-bold text-[var(--rams-red)]"
          >
            ← Meetings
          </Link>
          <ErrorState message={error} />
        </div>
      </div>
    );
  }

  if (id && meeting && !canEditMeeting(user, meeting)) {
    return (
      <div className="p-5 sm:p-7 lg:p-9">
        <div className="mx-auto max-w-3xl space-y-5">
          <Link
            href={`${basePath}/${id}`}
            className="text-sm font-bold text-[var(--rams-red)]"
          >
            ← Back to meeting
          </Link>
          <ErrorState message="You do not have permission to edit this meeting." />
        </div>
      </div>
    );
  }

  const backHref = id ? `${basePath}/${id}` : basePath;
  const allowLegacyMode = Boolean(
    id && initialFormState && !initialFormState.mode,
  );

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-[1100px]">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B6A64] transition hover:text-[var(--rams-red)]"
        >
          {id ? "← Back to meeting" : "← Meetings"}
        </Link>

        <div className="mt-4">
          <h1 className="font-display text-[1.75rem] font-semibold tracking-tight text-[var(--rams-charcoal)] sm:text-[2rem]">
            {id ? "Edit meeting" : "Schedule meeting"}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#6B6A64]">
            Set the agenda, invite registered accounts, and choose the time.
          </p>
        </div>

        {id && meeting?.recurrenceGroupId && (
          <div className="mt-5 rounded-lg border border-[#DDD6C9] bg-[#FBFAF7] px-4 py-3 text-xs leading-5 text-[#6B6A64]">
            Part of a recurring series. Changes apply to this meeting only.
          </div>
        )}

        <form onSubmit={submit} noValidate className="mt-7 space-y-5">
          <section className={`${PANEL} px-6 py-6`}>
            <div className="border-b border-[#F0ECE4] pb-4">
              <h2 className="text-sm font-semibold text-[var(--rams-charcoal)]">
                PIC & Internal participants
              </h2>
              <p className="mt-1 text-xs leading-5 text-[#6B6A64]">
                Choose one or more primary PICs and add the registered staff
                accounts who should attend this meeting.
              </p>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Field
                label="Primary PIC"
                htmlFor="meeting-primary-pic"
                className="min-w-0"
              >
                <ParticipantMultiSelect
                  id="meeting-primary-pic"
                  options={picDirectory}
                  value={form.primaryPicIds}
                  onChange={(primaryPicIds) =>
                    update("primaryPicIds", primaryPicIds)
                  }
                  allowManual={false}
                  placeholder="Select primary PICs"
                  groupLabel="Primary PIC"
                  searchLabel="Search primary PIC"
                  optionLabelPrefix="Primary PIC"
                />
              </Field>

              <Field
                label="Internal participants"
                htmlFor="meeting-participants"
                className="min-w-0"
              >
                <ParticipantMultiSelect
                  id="meeting-participants"
                  options={participantDirectory}
                  value={form.participantIds}
                  onChange={(participantIds) =>
                    update("participantIds", participantIds)
                  }
                  manualValue={form.manualInternalParticipants}
                  onManualChange={(emails) =>
                    update("manualInternalParticipants", emails)
                  }
                />
              </Field>
            </div>
          </section>

          <section className={`${PANEL} px-6 py-6`}>
            <div className="border-b border-[#F0ECE4] pb-4">
              <h2 className="text-sm font-semibold text-[var(--rams-charcoal)]">
                Meeting details
              </h2>
              <p className="mt-1 text-xs text-[#6B6A64]">
                Client, schedule, and whether this session is physical or
                online.
              </p>
            </div>

            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label={copy.titleLabel} htmlFor="meeting-title">
                  <input
                    id="meeting-title"
                    required
                    maxLength={200}
                    className={inputClass}
                    value={form.title}
                    onChange={(event) => update("title", event.target.value)}
                  />
                </Field>

                <Field
                  label="Client or organization (optional)"
                  htmlFor="meeting-client-name"
                >
                  <input
                    id="meeting-client-name"
                    maxLength={200}
                    className={inputClass}
                    value={form.clientName}
                    onChange={(event) =>
                      update("clientName", event.target.value)
                    }
                  />
                </Field>
              </div>

              <div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <Field label="Date" htmlFor="meeting-date">
                    <CustomDatePicker
                      id="meeting-date"
                      label="Date"
                      value={form.date}
                      onChange={updateDate}
                    />
                  </Field>

                  <Field label="Start time" htmlFor="meeting-start">
                    <WheelTimePicker
                      id="meeting-start"
                      label="Start time"
                      placeholder="Select start time"
                      value={form.startTime}
                      fallback="09:00"
                      onChange={(startTime) => update("startTime", startTime)}
                    />
                  </Field>

                  <Field label="End time" htmlFor="meeting-end">
                    <WheelTimePicker
                      id="meeting-end"
                      label="End time"
                      placeholder="Select end time"
                      value={form.endTime}
                      fallback="10:00"
                      onChange={(endTime) => update("endTime", endTime)}
                    />
                  </Field>
                </div>

                {(timeRangeError || timeRangeDuration) && (
                  <p
                    className="mt-2 text-xs leading-5 text-[#6B6A64]"
                    aria-live="polite"
                  >
                    {timeRangeError ? (
                      <span className="font-semibold text-red-700" role="alert">
                        {timeRangeError}
                      </span>
                    ) : (
                      <>
                        Duration:{" "}
                        <span className="font-semibold tabular-nums text-[var(--rams-charcoal)]">
                          {timeRangeDuration}
                        </span>
                      </>
                    )}
                  </p>
                )}
              </div>

              {!id && (
                <div className="rounded-lg border border-[#EDE8DE] bg-[#FBFAF7] px-4 py-4">
                  <div
                    className={`grid grid-cols-1 gap-4 ${
                      form.recurrenceFrequency === "NONE"
                        ? ""
                        : "md:grid-cols-2"
                    }`}
                  >
                    <Field label="Repeat" htmlFor="meeting-repeat">
                      <CustomSelect
                        id="meeting-repeat"
                        value={form.recurrenceFrequency}
                        onChange={(next) =>
                          updateRecurrenceFrequency(
                            next as RecurrenceFrequencyInput,
                          )
                        }
                        options={[
                          { value: "NONE", label: "Does not repeat" },
                          { value: "WEEKLY", label: "Weekly" },
                          { value: "MONTHLY", label: "Monthly" },
                        ]}
                      />
                    </Field>

                    {form.recurrenceFrequency !== "NONE" && (
                      <Field
                        label="Repeat until"
                        htmlFor="meeting-repeat-until"
                      >
                        <CustomDatePicker
                          id="meeting-repeat-until"
                          label="Repeat until"
                          value={form.repeatUntil}
                          onChange={(next) => update("repeatUntil", next)}
                          min={form.date}
                        />
                      </Field>
                    )}
                  </div>

                  {recurrencePreview &&
                    (recurrencePreview.error ? (
                      <p
                        className="mt-3 text-xs font-semibold text-red-700"
                        role="alert"
                      >
                        {recurrencePreview.error}
                      </p>
                    ) : recurrencePreview.count > 0 ? (
                      <p
                        className="mt-3 text-xs leading-5 text-[#6B6A64]"
                        aria-live="polite"
                      >
                        Creates{" "}
                        <span className="font-semibold text-[var(--rams-charcoal)]">
                          {recurrencePreview.count}
                        </span>{" "}
                        {recurrenceFrequencyLabel(
                          form.recurrenceFrequency,
                        ).toLowerCase()}{" "}
                        meeting
                        {recurrencePreview.count === 1 ? "" : "s"} from{" "}
                        <span className="font-semibold text-[var(--rams-charcoal)]">
                          {formatRecurrenceDate(
                            recurrencePreview.occurrences[0].startAt,
                          )}
                        </span>{" "}
                        to{" "}
                        <span className="font-semibold text-[var(--rams-charcoal)]">
                          {formatRecurrenceDate(
                            recurrencePreview.occurrences[
                              recurrencePreview.occurrences.length - 1
                            ].startAt,
                          )}
                        </span>
                        .
                      </p>
                    ) : null)}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label="Mode" htmlFor="meeting-mode">
                  <CustomSelect
                    id="meeting-mode"
                    value={form.mode}
                    onChange={(next) =>
                      update("mode", next as MeetingMode | "")
                    }
                    options={[
                      ...(!id || allowLegacyMode
                        ? [
                            {
                              value: "",
                              label: id
                                ? "Not specified (legacy)"
                                : "Select mode",
                            },
                          ]
                        : []),
                      { value: "OFFLINE", label: "Offline" },
                      { value: "ONLINE", label: "Online" },
                    ]}
                  />
                </Field>

                <div className="min-w-0 space-y-4">
                  {form.mode === "OFFLINE" && (
                    <Field label="Physical location" htmlFor="meeting-location">
                      <input
                        id="meeting-location"
                        required
                        maxLength={300}
                        className={inputClass}
                        value={form.location}
                        onChange={(event) =>
                          update("location", event.target.value)
                        }
                      />
                    </Field>
                  )}

                  <Field
                    label={
                      form.mode === "ONLINE"
                        ? "Meeting Link"
                        : "Meeting Link (optional)"
                    }
                    htmlFor="meeting-link"
                  >
                    <input
                      id="meeting-link"
                      type="url"
                      inputMode="url"
                      required={form.mode === "ONLINE"}
                      placeholder="https://meet.google.com/..."
                      className={inputClass}
                      value={form.meetingLink}
                      onChange={(event) =>
                        update("meetingLink", event.target.value)
                      }
                    />
                  </Field>
                </div>
              </div>

              {!form.mode && allowLegacyMode && (
                <div className="rounded-lg border border-dashed border-[#DDD6C9] bg-[#FBFAF7] px-4 py-3 text-xs leading-5 text-[#6B6A64]">
                  This legacy meeting has no stored mode. Existing location and
                  link values are preserved unless you select a mode.
                </div>
              )}

              {(checkingConflicts || conflicts.length > 0) && (
                <section
                  className="rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-3.5"
                  aria-live="polite"
                >
                  <h2 className="text-sm font-semibold text-amber-900">
                    {checkingConflicts
                      ? "Checking for conflicts..."
                      : "Possible scheduling conflict"}
                  </h2>
                  {conflicts.length > 0 && (
                    <>
                      <p className="mt-1 text-xs leading-5 text-amber-900">
                        Another meeting overlaps this time or shares a
                        participant. You can still save if this is intentional.
                      </p>
                      <ul className="mt-2 space-y-1">
                        {conflicts.map((conflict, index) => (
                          <li
                            key={`${conflict._id ?? "busy"}-${index}`}
                            className="text-xs text-amber-900"
                          >
                            <span className="font-semibold">
                              {conflict.busy
                                ? "Busy"
                                : (conflict.title ?? "Meeting conflict")}
                            </span>
                            {!conflict.busy &&
                              conflict.startAt &&
                              conflict.endAt &&
                              `: ${formatTimeRange(conflict.startAt, conflict.endAt)}`}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              )}

              <Field
                label="Description (optional)"
                htmlFor="meeting-description"
              >
                <textarea
                  id="meeting-description"
                  rows={2}
                  maxLength={5000}
                  className={inputClass}
                  value={form.description}
                  onChange={(event) =>
                    update("description", event.target.value)
                  }
                />
              </Field>

              <div className="mt-2 flex flex-wrap items-center justify-end gap-3 border-t border-[#F0ECE4] pt-4">
                <Link
                  href={backHref}
                  className="px-3 py-2 text-sm font-semibold text-[#6B6A64] transition hover:text-[var(--rams-charcoal)]"
                >
                  Cancel
                </Link>
                <Button disabled={saving}>
                  {saving
                    ? "Saving..."
                    : id
                      ? "Save changes"
                      : "Schedule meeting"}
                </Button>
              </div>
            </div>
          </section>
        </form>
      </div>
    </div>
  );
}
