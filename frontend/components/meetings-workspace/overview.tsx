"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useAuth } from "@/components/providers/auth-providers";
import MeetingsPage from "@/components/dashboard/meetings/meetings-page";
import { ErrorState } from "@/components/ui";
import { getUserFacingError } from "@/lib/api/errors";
import { getMeetingAgenda, getMeetings } from "@/lib/api/meetings";
import { meetingGreeting } from "@/lib/meetings/greeting";
import { meetingToCalendarEvent } from "@/lib/meetings/calendar-event";
import { formatTimeRange } from "@/lib/meetings/calendar";
import { recurrenceRuleLabel } from "@/lib/meetings/recurrence";
import { meetingPlaceSummary } from "@/lib/meetings/venue";
import type { MeetingCalendarEvent } from "@/types/meetings";
import { getMeetingStatus, meetingPlanLabel } from "@/lib/meetings/status";
import { canCreateMeetings } from "@/lib/authz";

type Summary = {
  upcoming: MeetingCalendarEvent[];
  thisMonth: number;
};

const EMPTY_SUMMARY: Summary = {
  upcoming: [],
  thisMonth: 0,
};

function formatSpotlightDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function statusDotTone(status: MeetingCalendarEvent["status"]) {
  if (status === "ONGOING") return "bg-emerald-500";
  if (status === "UPCOMING") return "bg-red-600";
  return "bg-stone-400";
}

function CalendarIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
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

function MetaPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-stone-200/70 bg-stone-50/80 px-2.5 py-1 text-[11px] leading-4 text-stone-600">
      {children}
    </span>
  );
}

export default function MeetingsOverview({
  basePath = "/meetings",
  source = "agenda",
  canCreateOverride,
}: {
  basePath?: string;
  source?: "agenda" | "accessibles";
  canCreateOverride?: boolean;
}) {
  const { user } = useAuth();
  const canCreate = canCreateOverride ?? canCreateMeetings(user?.role);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);

      const loadMeetings =
        source === "agenda"
          ? getMeetingAgenda({ limit: 200 }).then((page) => page.items)
          : getMeetings().then((items) => items.map(meetingToCalendarEvent));

      loadMeetings
        .then((data) => {
          if (cancelled) return;
          const now = new Date();
          const current = now.getTime();
          const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
          const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

          const upcoming = data
            .filter((meeting) => {
              const status =
                meeting.status ?? getMeetingStatus(meeting, current);
              return status === "UPCOMING" || status === "ONGOING";
            })
            .sort(
              (a, b) =>
                new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
            );

          setSummary({
            upcoming,
            thisMonth: data.filter((meeting) => {
              const start = new Date(meeting.startAt).getTime();
              return (
                start >= monthStart.getTime() && start < monthEnd.getTime()
              );
            }).length,
          });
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
  }, [reloadKey, source, user?.id]);

  const next = summary.upcoming[0];
  const nextStatus = next ? (next.status ?? getMeetingStatus(next)) : null;

  return (
    <div className="min-h-full bg-[#FAF8F5]">
      <div className="space-y-4 px-5 py-4 sm:px-7 lg:px-10 lg:py-5">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="font-display text-[1.5rem] font-semibold leading-tight tracking-[-0.03em] text-[var(--rams-charcoal)] sm:text-[1.65rem]">
            {meetingGreeting(user?.fullName)}
          </h1>
          {canCreate && (
            <Link
              href={`${basePath}/new`}
              className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg bg-[var(--rams-red)] px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--rams-red-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-2 sm:self-auto"
            >
              <span
                className="text-base font-normal leading-none"
                aria-hidden="true"
              >
                +
              </span>
              Schedule meeting
            </Link>
          )}
        </header>

        <section
          aria-label="Next meeting"
          aria-busy={loading}
          className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-sm"
        >
          {loading ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="h-10 w-10 shrink-0 animate-pulse rounded-xl bg-stone-100" />
                <div className="min-w-0 flex-1 space-y-2">
                  <span className="block h-2.5 w-24 animate-pulse rounded bg-stone-100" />
                  <span className="block h-5 w-64 max-w-full animate-pulse rounded bg-stone-100" />
                </div>
              </div>
              <div className="flex gap-2 border-t border-stone-100 pt-4">
                <span className="h-6 w-28 animate-pulse rounded-full bg-stone-100" />
                <span className="h-6 w-32 animate-pulse rounded-full bg-stone-100" />
                <span className="h-6 w-24 animate-pulse rounded-full bg-stone-100" />
              </div>
            </div>
          ) : next ? (
            <>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                    <CalendarIcon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                      Next meeting
                    </p>
                    <h2
                      className={`mt-1 truncate font-display text-lg font-semibold leading-snug tracking-tight ${
                        next.involvesHighlightedUser
                          ? "text-[var(--rams-red)]"
                          : "text-stone-900"
                      }`}
                    >
                      {next.title}
                    </h2>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 lg:justify-end lg:pt-0.5">
                  <dl className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <div className="flex items-baseline gap-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400">
                        Date
                      </dt>
                      <dd className="text-sm font-medium text-stone-800">
                        {formatSpotlightDate(next.startAt)}
                      </dd>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400">
                        Time
                      </dt>
                      <dd className="text-sm font-medium tabular-nums text-stone-800">
                        {formatTimeRange(next.startAt, next.endAt)}
                      </dd>
                    </div>
                  </dl>

                  <Link
                    href={`${basePath}/${next._id}`}
                    className="group inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-2"
                  >
                    View Details
                    <ChevronIcon />
                  </Link>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
                <MetaPill>
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotTone(nextStatus ?? undefined)}`}
                    aria-hidden="true"
                  />
                  <span className="text-stone-500">Status:</span>
                  <span className="font-semibold text-stone-800">
                    {nextStatus ? meetingPlanLabel(nextStatus) : "Scheduled"}
                  </span>
                </MetaPill>
                <MetaPill>
                  <span className="text-stone-500">Mode:</span>
                  <span className="min-w-0 truncate font-semibold text-stone-800">
                    {meetingPlaceSummary(next)}
                  </span>
                </MetaPill>
                <MetaPill>
                  <span className="text-stone-500">Client:</span>
                  <span className="min-w-0 truncate font-semibold text-stone-800">
                    {next.clientName?.trim() || "Internal meeting"}
                  </span>
                </MetaPill>
                <MetaPill>
                  <span className="text-stone-500">Primary PIC:</span>
                  <span className="min-w-0 truncate font-semibold text-stone-800">
                    {next.primaryPicName?.trim() || "Not assigned"}
                  </span>
                </MetaPill>
                {next.recurrenceRule && (
                  <MetaPill>
                    <span className="text-stone-500">Repeats:</span>
                    <span className="font-semibold text-stone-800">
                      {recurrenceRuleLabel(next.recurrenceRule)}
                    </span>
                  </MetaPill>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-400">
                <CalendarIcon className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400">
                  Next meeting
                </p>
                <h2 className="mt-1 font-display text-lg font-semibold leading-snug tracking-tight text-stone-900">
                  No upcoming meetings
                </h2>
                <p className="mt-1 text-sm leading-5 text-stone-500">
                  The agenda is clear. Pick a date on the calendar below.
                </p>
              </div>
            </div>
          )}
        </section>

        {error && (
          <ErrorState
            message={error}
            onRetry={() => setReloadKey((value) => value + 1)}
          />
        )}

        <section
          aria-labelledby="meetings-schedule-heading"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              id="meetings-schedule-heading"
              className="font-display text-lg font-semibold tracking-tight text-stone-900"
            >
              Meetings Schedule
            </h2>
            <div
              aria-label="Meeting summary"
              className="flex items-center gap-2 text-xs font-medium text-stone-500"
            >
              <span className="whitespace-nowrap tabular-nums">
                {loading ? "…" : summary.thisMonth} this month
              </span>
              <span className="text-stone-300" aria-hidden="true">
                ·
              </span>
              <span className="whitespace-nowrap tabular-nums">
                {loading ? "…" : summary.upcoming.length} upcoming
              </span>
            </div>
          </div>

          <MeetingsPage
            basePath={basePath}
            source={source}
            canCreateOverride={canCreate}
            embedded
            showError={false}
          />
        </section>
      </div>
    </div>
  );
}
