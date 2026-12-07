"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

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
  formatDayLong,
  formatDurationCompact,
  formatMonthYear,
  formatTime,
  formatTimeRange,
  groupByDay,
  isSameDay,
  monthVisibleRange,
  startOfDay,
} from "@/lib/meetings/calendar";
import { meetingModeAriaLabel, meetingModeLabel } from "@/lib/meetings/mode";
import {
  clearViewedMonth,
  readViewedMonth,
  storeViewedMonth,
} from "@/lib/meetings/month-view-storage";
import { meetingPlaceSummary } from "@/lib/meetings/venue";
import { meetingToCalendarEvent } from "@/lib/meetings/calendar-event";
import { canCreateMeetings } from "@/lib/authz";
import { meetingPlanLabel, meetingStatusLabel } from "@/lib/meetings/status";
import type { MeetingCalendarEvent } from "@/types/meetings";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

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

function formatHighlightDay(value: string) {
  const date = new Date(value);
  const dayDiff = Math.round(
    (startOfDay(date).getTime() - startOfDay(new Date()).getTime()) /
      86_400_000,
  );
  const monthDay = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

  if (dayDiff === 0) return `Today, ${monthDay}`;
  if (dayDiff === 1) return `Tomorrow, ${monthDay}`;
  if (dayDiff === -1) return `Yesterday, ${monthDay}`;

  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function statusDotTone(status: ReturnType<typeof highlightStatus>) {
  if (status === "ONGOING") return "bg-emerald-500";
  if (status === "UPCOMING") return "bg-red-600";
  return "bg-stone-400";
}

function UpcomingMeetingsCard({
  meetings,
  selectedDate,
  basePath,
  canCreate,
  nowMs,
}: {
  meetings: MeetingCalendarEvent[];
  selectedDate: Date;
  basePath: string;
  canCreate: boolean;
  nowMs: number;
}) {
  return (
    <div className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-stone-400">
          <CalendarIcon className="h-3.5 w-3.5" />
          Upcoming meetings
        </p>
        <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-stone-500">
          {meetings.length}
        </span>
      </div>

      {meetings.length === 0 ? (
        <div className="flex flex-col items-center px-2 pb-1 pt-5 text-center">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-100 text-stone-400">
            <CalendarIcon className="h-4 w-4" />
          </span>
          <p className="mt-2.5 text-sm font-semibold text-stone-800">
            No meetings on this day
          </p>
          <p className="mt-0.5 text-xs leading-5 text-stone-500">
            {formatDayLong(selectedDate)}
          </p>
          {canCreate && (
            <div className="mt-3">
              <LinkButton href={`${basePath}/new?date=${dayKey(selectedDate)}`}>
                Schedule for this day
              </LinkButton>
            </div>
          )}
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-red-200/80">
          {meetings.map((meeting) => {
            const status = highlightStatus(meeting, nowMs);

            return (
              <li
                key={meeting._id}
                className="flex flex-col gap-2 py-3 first:pt-2 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <p
                    className={`line-clamp-2 text-sm font-semibold leading-snug ${
                      meeting.involvesHighlightedUser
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
                  <p className="mt-1 text-xs leading-5 text-stone-500">
                    <span className="tabular-nums">
                      {formatHighlightDay(meeting.startAt)} ·{" "}
                      {formatTimeRange(meeting.startAt, meeting.endAt)}
                    </span>
                    <span className="mx-1.5 text-stone-300" aria-hidden="true">
                      ·
                    </span>
                    <span>{meetingPlaceSummary(meeting)}</span>
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-stone-50 px-2 py-0.5 text-[10px] font-semibold text-stone-600 ring-1 ring-stone-200/70">
                    <span
                      className={`h-1 w-1 rounded-full ${statusDotTone(status)}`}
                      aria-hidden="true"
                    />
                    {meetingPlanLabel(status)}
                  </span>

                  {meeting.canViewDetails ? (
                    <Link
                      href={`${basePath}/${meeting._id}`}
                      className="group inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-xs font-semibold text-stone-600 transition hover:bg-stone-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)]"
                    >
                      View Details
                      <ChevronIcon />
                    </Link>
                  ) : (
                    <span className="px-1.5 text-[11px] font-medium text-stone-400">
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
}: {
  basePath?: string;
  title?: string;
  description?: string;
  source?: "agenda" | "accessibles";
  canCreateOverride?: boolean;
  embedded?: boolean;
  showError?: boolean;
}) {
  const { user } = useAuth();
  const canCreate = canCreateOverride ?? canCreateMeetings(user?.role);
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
  const byDay = useMemo(() => groupByDay(meetings), [meetings]);
  const selectedMeetings = byDay.get(dayKey(selectedDate)) ?? [];
  const today = startOfDay(new Date());
  const highlightMeetings = embedded
    ? isSameDay(selectedDate, today)
      ? meetings
          .filter((meeting) => new Date(meeting.endAt).getTime() >= nowMs)
          .sort(
            (a, b) =>
              new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
          )
          .slice(0, 2)
      : selectedMeetings
    : [];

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
                ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]"
                : "mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_350px]"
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
                ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]"
                : "mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_350px]"
            }
          >
            <section
              aria-label="Month calendar"
              className="min-w-0 self-start rounded-2xl border border-stone-200/80 bg-white p-4"
            >
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 pb-3">
                <p className="min-w-0 truncate text-xs font-medium text-stone-400">
                  {meetings.length} meeting
                  {meetings.length === 1 ? "" : "s"}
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
                          <span className="hidden text-[9px] font-semibold leading-none tabular-nums text-stone-400 xl:inline">
                            +{items.length - 1}
                          </span>
                        )}
                      </span>

                      {embedded ? (
                        first && (
                          <span className="mt-1 hidden min-w-0 items-center gap-1 sm:flex">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                firstMuted ? "bg-stone-300" : "bg-red-600"
                              }`}
                              aria-hidden="true"
                            />
                            <span className="hidden truncate text-[10px] font-medium leading-4 tabular-nums text-stone-600 xl:inline">
                              {formatTime(first.startAt)}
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
                                className={`flex min-w-0 items-center rounded-[3px] border-l-2 px-1.5 py-1 ${
                                  muted
                                    ? "border-stone-400 bg-stone-100/80 text-stone-600"
                                    : "border-red-600 bg-red-50/80 text-stone-900"
                                }`}
                              >
                                <span
                                  className={`truncate text-[0.64rem] font-medium leading-4 ${
                                    meeting.involvesHighlightedUser
                                      ? "text-[var(--rams-red)]"
                                      : ""
                                  }`}
                                >
                                  {formatTime(meeting.startAt)} {meeting.title}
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
              aria-label={embedded ? "Upcoming meeting highlights" : undefined}
              className={`min-w-0 ${
                embedded ? "" : "lg:sticky lg:top-4 lg:self-start"
              }`}
            >
              {embedded ? (
                <UpcomingMeetingsCard
                  meetings={highlightMeetings}
                  selectedDate={selectedDate}
                  basePath={basePath}
                  canCreate={canCreate}
                  nowMs={nowMs}
                />
              ) : (
                <div className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
                  <div className="flex shrink-0 items-start justify-between gap-3 border-b border-stone-200/60 px-5 py-4">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                        Selected day
                      </p>
                      <h2 className="mt-1 text-sm font-semibold tracking-tight text-stone-900">
                        {formatDayLong(selectedDate)}
                      </h2>
                    </div>
                    <span className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-stone-500">
                      {selectedMeetings.length}
                    </span>
                  </div>

                  {selectedMeetings.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-5 py-12 text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400">
                        <CalendarIcon className="h-5 w-5" />
                      </span>
                      <p className="mt-3 text-sm font-semibold text-stone-800">
                        No meetings on this day
                      </p>
                      <p className="mt-1 max-w-[15rem] text-xs leading-5 text-stone-500">
                        Pick another day or schedule a new session for this
                        date.
                      </p>
                      {canCreate && (
                        <div className="mt-4">
                          <LinkButton
                            href={`${basePath}/new?date=${dayKey(selectedDate)}`}
                          >
                            Schedule for this day
                          </LinkButton>
                        </div>
                      )}
                    </div>
                  ) : (
                    <ul className="space-y-2 p-3">
                      {selectedMeetings.map((meeting) => {
                        const inactive =
                          meeting.status === "PAST" ||
                          meeting.status === "CANCELLED";
                        const statusTone = inactive
                          ? "bg-stone-100 text-stone-500"
                          : "bg-red-50 text-red-700";
                        const statusDot = inactive
                          ? "bg-stone-400"
                          : "bg-red-600";
                        const duration = formatDurationCompact(
                          meeting.startAt,
                          meeting.endAt,
                        );

                        const timeLabel = (
                          <p className="whitespace-nowrap text-xs font-semibold leading-tight tabular-nums text-stone-900">
                            {formatTime(meeting.startAt)}
                            <span className="mx-1 font-normal text-stone-400">
                              –
                            </span>
                            {formatTime(meeting.endAt)}
                            {duration && (
                              <span className="ml-1.5 text-[10px] font-medium uppercase tracking-wider text-stone-400">
                                {duration}
                              </span>
                            )}
                          </p>
                        );

                        const statusBadge = meeting.status ? (
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] ${statusTone}`}
                          >
                            <span
                              className={`h-1 w-1 rounded-full ${statusDot}`}
                              aria-hidden="true"
                            />
                            <span>{meetingStatusLabel(meeting.status)}</span>
                          </span>
                        ) : null;

                        return (
                          <li key={meeting._id}>
                            {meeting.canViewDetails ? (
                              <Link
                                href={`${basePath}/${meeting._id}`}
                                className="group block rounded-lg border border-stone-200/60 bg-white px-3 py-2.5 transition hover:border-stone-300 hover:bg-stone-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--rams-red)]"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  {timeLabel}
                                  {statusBadge}
                                </div>

                                <p
                                  className={`mt-1.5 text-[15px] font-semibold leading-snug transition-colors ${
                                    meeting.involvesHighlightedUser
                                      ? "text-[var(--rams-red)]"
                                      : "text-stone-900 group-hover:text-red-700"
                                  }`}
                                >
                                  {meeting.title}
                                </p>

                                {meeting.recurrenceRule && (
                                  <div className="mt-1.5">
                                    <MeetingRecurrenceBadge
                                      rule={meeting.recurrenceRule}
                                    />
                                  </div>
                                )}

                                <p className="mt-1.5 flex min-w-0 items-center gap-1.5 overflow-hidden text-xs leading-5 text-stone-500">
                                  <span className="min-w-0 truncate font-medium text-stone-700">
                                    {meeting.clientName?.trim() ||
                                      "Internal meeting"}
                                  </span>
                                  <span
                                    className="shrink-0 text-stone-300"
                                    aria-hidden="true"
                                  >
                                    ·
                                  </span>
                                  <span
                                    className="shrink-0 whitespace-nowrap"
                                    aria-label={meetingModeAriaLabel(
                                      meeting.mode,
                                    )}
                                  >
                                    {meetingModeLabel(meeting.mode)}
                                  </span>
                                  {meeting.mode === "OFFLINE" &&
                                    meeting.location?.trim() && (
                                      <>
                                        <span
                                          className="shrink-0 text-stone-300"
                                          aria-hidden="true"
                                        >
                                          ·
                                        </span>
                                        <span className="min-w-0 truncate">
                                          {meeting.location}
                                        </span>
                                      </>
                                    )}
                                  {meeting.primaryPicName && (
                                    <>
                                      <span
                                        className="shrink-0 text-stone-300"
                                        aria-hidden="true"
                                      >
                                        ·
                                      </span>
                                      <span className="shrink-0 whitespace-nowrap">
                                        PIC {meeting.primaryPicName}
                                      </span>
                                    </>
                                  )}
                                </p>

                                {meeting.involvesHighlightedUser && (
                                  <div className="mt-2">
                                    <MeetingHighlightBadge
                                      involvesHighlightedUser={
                                        meeting.involvesHighlightedUser
                                      }
                                    />
                                  </div>
                                )}
                              </Link>
                            ) : (
                              <div className="rounded-lg border border-stone-200/60 bg-white px-3 py-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  {timeLabel}
                                  {statusBadge}
                                </div>
                                <p className="mt-1.5 text-sm font-semibold leading-snug text-stone-900">
                                  {meeting.title}
                                </p>
                                {meeting.recurrenceRule && (
                                  <div className="mt-1.5">
                                    <MeetingRecurrenceBadge
                                      rule={meeting.recurrenceRule}
                                    />
                                  </div>
                                )}
                                <p className="mt-1 text-xs leading-5 text-stone-500">
                                  Details are not shared for this meeting.
                                </p>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
