"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Building2, MapPin, UserCheck, Video } from "lucide-react";

import { useAuth } from "@/components/providers/auth-providers";
import MeetingHighlightBadge from "@/components/meetings-workspace/meeting-highlight-badge";
import MeetingRecurrenceBadge from "@/components/meetings-workspace/meeting-recurrence-badge";
import { Button, ErrorState, LinkButton } from "@/components/ui";
import { Skeleton } from "@/components/skeletons";
import { getUserFacingError } from "@/lib/api/errors";
import { getMeetingAgenda, getMeetings } from "@/lib/api/meetings";
import {
  buildMonthGrid,
  dayKey,
  formatClock,
  formatDayLong,
  formatMonthYear,
  formatTimeRange,
  groupByDay,
  isSameDay,
  monthVisibleRange,
  startOfDay,
} from "@/lib/meetings/calendar";
import {
  meetingModeAriaLabel,
  safeMeetingUrl,
} from "@/lib/meetings/mode";
import {
  clearViewedMonth,
  readViewedMonth,
  storeViewedMonth,
} from "@/lib/meetings/month-view-storage";
import { meetingToCalendarEvent } from "@/lib/meetings/calendar-event";
import { meetingPlaceSummary } from "@/lib/meetings/venue";
import { canCreateMeetings } from "@/lib/authz";
import { meetingStatusLabel } from "@/lib/meetings/status";
import type { MeetingCalendarEvent, MeetingMode } from "@/types/meetings";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type MeetingModeFilter = "ALL" | "ONLINE" | "OFFLINE";

/** Mode cue: emerald for online, amber for physical rooms, neutral otherwise. */
function modeDotTone(mode: MeetingMode | null | undefined) {
  if (mode === "ONLINE") return "bg-emerald-500";
  if (mode === "OFFLINE") return "bg-amber-500";
  return "bg-stone-400";
}

const metaChipClass =
  "inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-stone-200/70 bg-stone-50/80 px-1.5 py-0.5 text-[10px] leading-4 text-stone-600";

function CalendarIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
      aria-hidden="true"
    >
      <path d="m8 5 5 5-5 5" />
    </svg>
  );
}

function highlightStatus(meeting: MeetingCalendarEvent, now: number) {
  if (meeting.status) return meeting.status;
  if (now >= new Date(meeting.endAt).getTime()) return "PAST" as const;
  if (now >= new Date(meeting.startAt).getTime()) return "ONGOING" as const;
  return "UPCOMING" as const;
}

function formatSelectedDayHeading(date: Date) {
  if (isSameDay(date, new Date())) {
    return `Today · ${date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    })}`;
  }

  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function SelectedDayAgenda({
  meetings,
  selectedDate,
  basePath,
  canCreate,
  nowMs,
  filtered = false,
}: {
  meetings: MeetingCalendarEvent[];
  selectedDate: Date;
  basePath: string;
  canCreate: boolean;
  nowMs: number;
  filtered?: boolean;
}) {
  const count = meetings.length;

  return (
    <div className="flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-sm lg:max-h-[500px]">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-stone-200/60 px-5 py-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
            <CalendarIcon className="h-3.5 w-3.5" />
            Selected day
          </p>
          <h2 className="mt-1 truncate font-display text-sm font-semibold tracking-tight text-stone-900">
            {formatSelectedDayHeading(selectedDate)}
          </h2>
          <p className="mt-0.5 text-[11px] tabular-nums text-stone-500">
            {count} meeting{count === 1 ? "" : "s"}
          </p>
        </div>
        <span className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-stone-500">
          {count}
        </span>
      </div>

      {count === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-5 py-8 text-center">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-100 text-stone-400">
            <CalendarIcon className="h-4 w-4" />
          </span>
          <p className="mt-3 text-sm font-semibold text-stone-800">
            {filtered
              ? "No meetings match the current filters"
              : "No meetings scheduled on this date"}
          </p>
          {filtered ? (
            <p className="mt-1 text-xs text-stone-500">
              Try another mode or clear the search.
            </p>
          ) : (
            canCreate && (
              <div className="mt-3">
                <LinkButton
                  href={`${basePath}/new?date=${dayKey(selectedDate)}`}
                  variant="secondary"
                >
                  + Schedule on this day
                </LinkButton>
              </div>
            )
          )}
        </div>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-4">
          {meetings.map((meeting) => {
            const status = meeting.status ?? highlightStatus(meeting, nowMs);
            const cancelled = status === "CANCELLED";
            const link = safeMeetingUrl(meeting.meetingLink);
            const client = meeting.clientName?.trim() || "Internal meeting";
            const primaryPicNames =
              meeting.primaryPicNames?.filter(Boolean) ??
              (meeting.primaryPicName ? [meeting.primaryPicName] : []);
            const ModeIcon =
              meeting.mode === "OFFLINE"
                ? MapPin
                : meeting.mode === "ONLINE"
                  ? Video
                  : null;
            const accentTone =
              status === "ONGOING"
                ? "border-l-emerald-500"
                : status === "PAST"
                  ? "border-l-slate-300"
                  : status === "CANCELLED"
                    ? "border-l-stone-300"
                    : "border-l-red-500";
            const statusTone =
              status === "ONGOING"
                ? "bg-emerald-50 text-emerald-700"
                : status === "UPCOMING"
                  ? "bg-red-50 text-red-700"
                  : "bg-stone-100 text-stone-500";
            const statusDot =
              status === "ONGOING"
                ? "bg-emerald-500"
                : status === "UPCOMING"
                  ? "bg-red-500"
                  : "bg-stone-400";

            return (
              <li
                key={meeting._id}
                className={`min-w-0 max-w-full border-l-2 py-3 pl-3 ${accentTone}`}
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <p className="min-w-0 truncate whitespace-nowrap text-xs font-semibold leading-tight tabular-nums text-stone-900">
                    {formatTimeRange(meeting.startAt, meeting.endAt)}
                  </p>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] ${statusTone}`}
                  >
                    <span
                      className={`h-1 w-1 rounded-full ${statusDot}`}
                      aria-hidden="true"
                    />
                    {meetingStatusLabel(status)}
                  </span>
                </div>

                <p
                  className={`mt-1.5 min-w-0 line-clamp-2 break-words text-sm font-semibold leading-snug ${
                    cancelled
                      ? "text-stone-400 line-through"
                      : meeting.involvesHighlightedUser
                        ? "text-[var(--rams-red)]"
                        : "text-stone-900"
                  }`}
                >
                  {meeting.title}
                </p>

                {meeting.recurrenceRule && (
                  <div className="mt-1.5">
                    <MeetingRecurrenceBadge rule={meeting.recurrenceRule} />
                  </div>
                )}

                <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className={metaChipClass}>
                    <Building2
                      className="h-3 w-3 shrink-0 text-stone-400"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 truncate">{client}</span>
                  </span>
                  <span
                    className={metaChipClass}
                    aria-label={meetingModeAriaLabel(meeting.mode)}
                  >
                    {ModeIcon && (
                      <ModeIcon
                        className="h-3 w-3 shrink-0 text-stone-400"
                        aria-hidden="true"
                      />
                    )}
                    <span className="min-w-0 truncate">
                      {meetingPlaceSummary(meeting)}
                    </span>
                  </span>
                  {primaryPicNames.length > 0 && (
                    <span
                      className={metaChipClass}
                      aria-label={`PIC ${primaryPicNames.join(", ")}`}
                    >
                      <UserCheck
                        className="h-3 w-3 shrink-0 text-stone-400"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 truncate">
                        {primaryPicNames.join(", ")}
                      </span>
                    </span>
                  )}
                </div>

                {meeting.involvesHighlightedUser && (
                  <div className="mt-2">
                    <MeetingHighlightBadge
                      involvesHighlightedUser={meeting.involvesHighlightedUser}
                    />
                  </div>
                )}

                {link && (
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={link}
                    className="mt-1.5 flex w-full min-w-0 max-w-full items-center gap-1 overflow-hidden rounded text-xs font-medium text-red-700 transition hover:text-red-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-2"
                  >
                    <span className="min-w-0 truncate">
                      {link.replace(/^https?:\/\//i, "")}
                    </span>
                  </a>
                )}

                <div className="mt-1.5 flex min-w-0 items-center justify-end">
                  {meeting.canViewDetails ? (
                    <Link
                      href={`${basePath}/${meeting._id}`}
                      className="group inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-semibold text-stone-600 transition hover:bg-stone-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)]"
                    >
                      View Details
                      <ChevronIcon />
                    </Link>
                  ) : (
                    <span className="shrink-0 px-1.5 text-[11px] font-medium text-stone-400">
                      Private
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CalendarSkeleton() {
  return (
    <div className="self-start rounded-2xl border border-stone-200/80 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-16" />
      </div>
      <div className="mt-4 grid grid-cols-7 gap-1">
        {Array.from({ length: 35 }).map((_, index) => (
          <Skeleton key={index} className="h-[64px] rounded-xl xl:h-[76px]" />
        ))}
      </div>
    </div>
  );
}

export default function MeetingsPage({
  basePath = "/dashboard/meetings",
  title = "Meetings",
  description = "Schedule and review internal lab meetings. Select a day to see its agenda.",
  source = "agenda",
  canCreateOverride,
  embedded = false,
  showError = true,
  modeFilter = "ALL",
  searchQuery = "",
}: {
  basePath?: string;
  title?: string;
  description?: string;
  source?: "agenda" | "accessibles";
  canCreateOverride?: boolean;
  embedded?: boolean;
  showError?: boolean;
  modeFilter?: MeetingModeFilter;
  searchQuery?: string;
}) {
  const { user } = useAuth();
  const canCreate = canCreateOverride ?? canCreateMeetings(user?.role, user?.permissions ?? []);
  const [cursor, setCursor] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [selectedDate, setSelectedDate] = useState(() =>
    startOfDay(new Date()),
  );
  const [meetings, setMeetings] = useState<MeetingCalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [nowMs] = useState(() => Date.now());

  // Restore the month the user was viewing before they opened a meeting, so a
  // delete returns them to that month instead of the real-world current month.
  useEffect(() => {
    const stored = readViewedMonth(basePath);
    if (!stored) return;
    const restored = new Date(stored.year, stored.month, 1);
    setCursor(restored);
    setSelectedDate(restored);
  }, [basePath]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const { from, to } = monthVisibleRange(
        cursor.getFullYear(),
        cursor.getMonth(),
      );
      setLoading(true);
      setError(null);

      const loadMeetings =
        source === "agenda"
          ? getMeetingAgenda({
              from: from.toISOString(),
              to: to.toISOString(),
            }).then((data) => data.items)
          : getMeetings({
              from: from.toISOString(),
              to: to.toISOString(),
            }).then((items) => items.map(meetingToCalendarEvent));

      loadMeetings
        .then((items) => {
          if (!cancelled) setMeetings(items);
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
  }, [cursor, reloadKey, source]);

  const days = useMemo(
    () => buildMonthGrid(cursor.getFullYear(), cursor.getMonth()),
    [cursor],
  );
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredMeetings = useMemo(
    () =>
      meetings.filter((meeting) => {
        if (modeFilter !== "ALL" && meeting.mode !== modeFilter) return false;
        if (!normalizedSearch) return true;
        return (
          meeting.title.toLowerCase().includes(normalizedSearch) ||
          (meeting.clientName ?? "").toLowerCase().includes(normalizedSearch)
        );
      }),
    [meetings, modeFilter, normalizedSearch],
  );
  const byDay = useMemo(
    () => groupByDay(filteredMeetings),
    [filteredMeetings],
  );
  const selectedMeetings = useMemo(
    () =>
      (byDay.get(dayKey(selectedDate)) ?? [])
        .slice()
        .sort(
          (a, b) =>
            new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
        ),
    [byDay, selectedDate],
  );
  const today = startOfDay(new Date());
  const meetingCountLabel =
    filteredMeetings.length === meetings.length
      ? `${meetings.length} meeting${meetings.length === 1 ? "" : "s"}`
      : `${filteredMeetings.length} of ${meetings.length} meetings`;

  function shiftMonth(delta: number) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
    setCursor(next);
    setSelectedDate(next);
    storeViewedMonth(basePath, next.getFullYear(), next.getMonth());
  }

  function goToToday() {
    const now = startOfDay(new Date());
    setCursor(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(now);
    clearViewedMonth(basePath);
  }

  return (
    <div className={embedded ? "min-w-0" : "px-4 py-6 sm:px-6 lg:px-8 lg:py-8"}>
      <div className={embedded ? "min-w-0" : "mx-auto w-full max-w-[1560px]"}>
        {!embedded && (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h1 className="font-display text-[1.75rem] font-semibold tracking-tight text-[var(--rams-charcoal)] sm:text-[2rem]">
                {title}
              </h1>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-[#6B6A64]">
                {description}
              </p>
            </div>
            {canCreate && (
              <div className="shrink-0 sm:pb-1">
                <LinkButton
                  href={`${basePath}/new?date=${dayKey(selectedDate)}`}
                >
                  Schedule meeting
                </LinkButton>
              </div>
            )}
          </div>
        )}

        {error && showError && (
          <div className={embedded ? "mb-4" : "mt-6"}>
            <ErrorState
              message={error}
              onRetry={() => setReloadKey((value) => value + 1)}
            />
          </div>
        )}

        {loading ? (
          <div
            className={
              embedded
                ? "grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]"
                : "mt-6 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]"
            }
          >
            <CalendarSkeleton />
            <div className="rounded-2xl border border-stone-200/80 bg-white p-4">
              <Skeleton className="h-3 w-28" />
              <div className="mt-4 space-y-3">
                <Skeleton className="h-10 w-full rounded-lg" />
                <Skeleton className="h-10 w-full rounded-lg" />
              </div>
            </div>
          </div>
        ) : (
          <div
            className={
              embedded
                ? "grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]"
                : "mt-6 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]"
            }
          >
            <section
              aria-label="Month calendar"
              className="min-w-0 self-start rounded-2xl border border-stone-200/80 bg-white p-4"
            >
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pb-3">
                <p className="min-w-0 truncate text-xs font-medium text-stone-400">
                  {meetingCountLabel}
                </p>

                <div className="flex items-center justify-center gap-1">
                  <button
                    type="button"
                    aria-label="Show previous month"
                    onClick={() => shiftMonth(-1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-50 hover:text-stone-700"
                  >
                    <svg
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-4 w-4"
                      aria-hidden="true"
                    >
                      <path d="M12 5l-5 5 5 5" />
                    </svg>
                  </button>
                  <h2 className="min-w-[9rem] text-center font-display text-sm font-semibold tracking-tight text-stone-900 sm:text-base">
                    {formatMonthYear(cursor)}
                  </h2>
                  <button
                    type="button"
                    aria-label="Show next month"
                    onClick={() => shiftMonth(1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-stone-400 transition hover:bg-stone-50 hover:text-stone-700"
                  >
                    <svg
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-4 w-4"
                      aria-hidden="true"
                    >
                      <path d="M8 5l5 5-5 5" />
                    </svg>
                  </button>
                </div>

                <div className="justify-self-end">
                  <Button
                    variant="secondary"
                    className="min-h-7 px-2.5 py-0.5 text-[11px]"
                    onClick={goToToday}
                  >
                    Today
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 pb-1.5">
                {WEEKDAYS.map((weekday) => (
                  <div
                    key={weekday}
                    className="py-0.5 text-center text-[0.58rem] font-semibold uppercase tracking-[0.14em] text-stone-400"
                  >
                    <span className="hidden sm:inline">{weekday}</span>
                    <span className="sm:hidden">{weekday.slice(0, 1)}</span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {days.map((day) => {
                  const items = byDay.get(day.key) ?? [];
                  const selected = isSameDay(day.date, selectedDate);
                  const isToday = isSameDay(day.date, today);
                  const first = items[0];
                  const firstMuted =
                    first !== undefined &&
                    (!first.canViewDetails ||
                      first.status === "PAST" ||
                      first.status === "CANCELLED");

                  return (
                    <button
                      key={day.key}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`${formatDayLong(day.date)}, ${items.length} meeting${
                        items.length === 1 ? "" : "s"
                      }`}
                      onClick={() => setSelectedDate(startOfDay(day.date))}
                      className={`rounded-xl border text-left align-top transition ${
                        embedded
                          ? "min-h-[64px] p-2 xl:min-h-[76px]"
                          : "min-h-[5.5rem] p-2 sm:min-h-[6.5rem]"
                      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-1 ${
                        selected
                          ? "border-red-200 bg-red-50/70"
                          : day.inMonth
                            ? "border-stone-100 bg-white hover:border-stone-200 hover:bg-stone-50/60"
                            : "border-stone-100/70 bg-stone-50/40 hover:bg-stone-50/70"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[0.72rem] font-semibold leading-none ${
                            selected
                              ? "bg-red-600 text-white"
                              : isToday
                                ? "text-red-600 ring-1 ring-red-200"
                                : day.inMonth
                                  ? "text-stone-800"
                                  : "text-stone-400"
                          }`}
                        >
                          {day.date.getDate()}
                        </span>
                        {embedded && items.length > 1 && (
                          <span className="hidden shrink-0 items-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums text-slate-700 xl:inline-flex">
                            +{items.length - 1}
                          </span>
                        )}
                      </span>

                      {embedded ? (
                        first && (
                          <span className="mt-1 hidden min-w-0 items-center gap-1 sm:flex">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                firstMuted ? "bg-stone-300" : modeDotTone(first.mode)
                              }`}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1 truncate text-[10px] leading-4 text-stone-600">
                              <span className="tabular-nums text-stone-500">
                                {formatClock(first.startAt)}
                              </span>
                              <span
                                className="mx-1 text-stone-300"
                                aria-hidden="true"
                              >
                                ·
                              </span>
                              <span
                                className={`font-medium ${
                                  first.involvesHighlightedUser
                                    ? "text-[var(--rams-red)]"
                                    : firstMuted
                                      ? "text-stone-500"
                                      : "text-stone-700"
                                }`}
                              >
                                {first.title}
                              </span>
                            </span>
                          </span>
                        )
                      ) : (
                        <span className="mt-1.5 hidden space-y-1 sm:block">
                          {items.slice(0, 2).map((meeting) => {
                            const muted =
                              !meeting.canViewDetails ||
                              meeting.status === "PAST" ||
                              meeting.status === "CANCELLED";
                            return (
                              <span
                                key={meeting._id}
                                className={`flex min-w-0 items-center gap-1.5 rounded-[3px] border-l-2 px-1.5 py-1 ${
                                  muted
                                    ? "border-stone-400 bg-stone-100/80 text-stone-600"
                                    : "border-red-600 bg-red-50/80 text-stone-900"
                                }`}
                              >
                                <span
                                  className={`h-1 w-1 shrink-0 rounded-full ${
                                    muted ? "bg-stone-400" : modeDotTone(meeting.mode)
                                  }`}
                                  aria-hidden="true"
                                />
                                <span
                                  className={`min-w-0 truncate text-[0.64rem] font-medium leading-4 tabular-nums ${
                                    meeting.involvesHighlightedUser
                                      ? "text-[var(--rams-red)]"
                                      : ""
                                  }`}
                                >
                                  {formatClock(meeting.startAt)} · {meeting.title}
                                </span>
                              </span>
                            );
                          })}
                          {items.length > 2 && (
                            <span className="block px-1 text-[0.58rem] font-medium leading-3 text-stone-400">
                              +{items.length - 2} more
                            </span>
                          )}
                        </span>
                      )}

                      {items.length > 0 && (
                        <span className="mt-1 flex gap-0.5 sm:hidden">
                          {items.slice(0, 3).map((meeting) => (
                            <span
                              key={meeting._id}
                              className="h-1 w-1 rounded-full bg-[var(--rams-red)]"
                              aria-hidden="true"
                            />
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            <aside
              aria-label={embedded ? "Selected day agenda" : undefined}
              className={`min-w-0 max-w-full ${
                embedded ? "" : "lg:sticky lg:top-4 lg:self-start"
              }`}
            >
              <SelectedDayAgenda
                meetings={selectedMeetings}
                selectedDate={selectedDate}
                basePath={basePath}
                canCreate={canCreate}
                nowMs={nowMs}
                filtered={modeFilter !== "ALL" || normalizedSearch !== ""}
              />
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
