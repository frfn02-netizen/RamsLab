"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Building2, MapPin, Search, Users, Video } from "lucide-react";

import { useAuth } from "@/components/providers/auth-providers";
import MeetingsPage, {
  type MeetingModeFilter,
} from "@/components/dashboard/meetings/meetings-page";
import { ErrorState } from "@/components/ui";
import { getUserFacingError } from "@/lib/api/errors";
import { getMeetingAgenda, getMeetings } from "@/lib/api/meetings";
import { meetingGreeting } from "@/lib/meetings/greeting";
import { meetingToCalendarEvent } from "@/lib/meetings/calendar-event";
import { formatClock, formatTimeRange } from "@/lib/meetings/calendar";
import { recurrenceRuleLabel } from "@/lib/meetings/recurrence";
import {
  isActionableMeeting,
  selectUpcomingMeetings,
} from "@/lib/meetings/next-meeting";
import { safeMeetingUrl, meetingModeLabel } from "@/lib/meetings/mode";
import type { MeetingCalendarEvent } from "@/types/meetings";
import { canCreateMeetings } from "@/lib/authz";

type Summary = {
  meetings: MeetingCalendarEvent[];
  thisMonth: number;
};

const EMPTY_SUMMARY: Summary = {
  meetings: [],
  thisMonth: 0,
};

const MODE_FILTERS = [
  { value: "ALL", label: "All" },
  { value: "ONLINE", label: "Online" },
  { value: "OFFLINE", label: "Offline" },
] as const;

function formatSpotlightDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** Month + day only; used where the three-column hero row is narrow. */
function formatSpotlightShortDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function localDayOffset(value: string, nowMs: number) {
  const target = new Date(value);
  const now = new Date(nowMs);
  const targetDay = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  ).getTime();
  const nowDay = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  return Math.round((targetDay - nowDay) / 86_400_000);
}

/**
 * Short human label for the primary card: an in-progress meeting is "Live
 * now", then the nearest calendar days get relative labels, and anything
 * further out falls back to the date itself.
 */
function meetingTimingLabel(meeting: MeetingCalendarEvent, nowMs: number) {
  const start = new Date(meeting.startAt).getTime();
  if (start <= nowMs) return "Live now";

  const offset = localDayOffset(meeting.startAt, nowMs);
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  if (offset > 1 && offset <= 6) return `In ${offset} days`;
  return formatSpotlightDate(meeting.startAt);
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

function MetaPill({
  icon,
  className = "",
  children,
}: {
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center gap-0.5 rounded-md border border-stone-200/70 bg-stone-50/80 px-1 py-0.5 text-[10px] leading-4 text-stone-600 xl:gap-1 xl:px-1.5 ${className}`}
    >
      {icon && (
        <span className="shrink-0 text-stone-400" aria-hidden="true">
          {icon}
        </span>
      )}
      {children}
    </span>
  );
}

function ExternalLinkIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M11.5 4.5h4v4" />
      <path d="M15.5 4.5 9.5 10.5" />
      <path d="M8 6H5.5A1.5 1.5 0 0 0 4 7.5v7A1.5 1.5 0 0 0 5.5 16h7a1.5 1.5 0 0 0 1.5-1.5V12" />
    </svg>
  );
}

function MeetingLinkRow({ href, title }: { href: string; title: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copyLink() {
    const clipboard = navigator.clipboard;
    if (!clipboard?.writeText) return;
    try {
      await clipboard.writeText(href);
      setCopied(true);
    } catch {
      // Clipboard access can be denied; the visible link still opens the meeting.
    }
  }

  return (
    <div className="flex min-w-0 max-w-full items-center gap-2">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={href}
        className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-red-700 transition hover:text-red-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-1"
      >
        <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 truncate">
          {href.replace(/^https?:\/\//i, "")}
        </span>
      </a>
      <button
        type="button"
        onClick={() => void copyLink()}
        aria-label={`Copy meeting link for ${title}`}
        className="inline-flex shrink-0 items-center rounded-md border border-stone-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-stone-500 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-1"
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}

function MeetingCardSkeleton() {
  return (
    <div className="flex h-full flex-col rounded-2xl border border-stone-200/80 bg-white p-3.5 shadow-sm sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="h-2.5 w-32 animate-pulse rounded bg-stone-100" />
        <span className="h-4 w-16 animate-pulse rounded-full bg-stone-100" />
      </div>
      <span className="mt-2 h-4 w-40 max-w-full animate-pulse rounded bg-stone-100" />
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <div className="flex min-w-0 gap-1.5">
          <span className="h-4 w-14 animate-pulse rounded bg-stone-100" />
          <span className="h-4 w-20 animate-pulse rounded bg-stone-100" />
        </div>
        <span className="h-3 w-20 shrink-0 animate-pulse rounded bg-stone-100" />
      </div>
    </div>
  );
}

function UpcomingMeetingCard({
  meeting,
  basePath,
  nowMs,
  primary,
}: {
  meeting: MeetingCalendarEvent;
  basePath: string;
  nowMs: number;
  primary: boolean;
}) {
  const timing = meetingTimingLabel(meeting, nowMs);
  const timingIsFallbackDate = timing === formatSpotlightDate(meeting.startAt);
  const live = new Date(meeting.startAt).getTime() <= nowMs;
  const recurrence = recurrenceRuleLabel(meeting.recurrenceRule);
  // Only trust links with a real host; malformed values such as
  // `https://gmeet/` never render.
  const link = safeMeetingUrl(meeting.meetingLink);
  const client = meeting.clientName?.trim() || "Internal meeting";
  const participantCount =
    typeof meeting.participantCount === "number" && meeting.participantCount > 0
      ? meeting.participantCount
      : null;
  const ModeIcon =
    meeting.mode === "OFFLINE"
      ? MapPin
      : meeting.mode === "ONLINE"
        ? Video
        : null;

  return (
    <article
      aria-label={meeting.title}
      className={`flex h-full flex-col rounded-2xl border p-3.5 shadow-sm sm:p-4 ${
        primary
          ? "border-red-200/80 bg-gradient-to-br from-red-50/70 to-white ring-1 ring-red-100"
          : "border-stone-200/80 bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] leading-5 text-stone-600 lg:text-[10px] xl:text-[11px]">
          <span className="font-semibold uppercase tracking-[0.12em] text-stone-500">
            <span className="inline lg:hidden xl:inline">
              {formatSpotlightDate(meeting.startAt)}
            </span>
            <span className="hidden lg:inline xl:hidden">
              {formatSpotlightShortDate(meeting.startAt)}
            </span>
          </span>
          <span className="mx-0.5 text-stone-400 xl:mx-1" aria-hidden="true">
            ·
          </span>
          <span className="font-semibold tabular-nums text-slate-900">
            <span className="inline lg:hidden xl:inline">
              {formatTimeRange(meeting.startAt, meeting.endAt)}
            </span>
            <span className="hidden lg:inline xl:hidden">
              {formatClock(meeting.startAt)}–{formatClock(meeting.endAt)}
            </span>
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {recurrence && (
            <span className="hidden items-center rounded-full border border-stone-200 bg-white px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-stone-500 sm:inline-flex lg:hidden xl:inline-flex">
              {recurrence}
            </span>
          )}
          <span
            className={`${
              timingIsFallbackDate ? "hidden xl:inline-flex" : "inline-flex"
            } items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] xl:px-2 xl:text-[10px] ${
              live
                ? "bg-emerald-50 text-emerald-700"
                : primary
                  ? "bg-red-50 text-red-700"
                  : "bg-stone-100 text-stone-600"
            }`}
          >
            {live && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                aria-hidden="true"
              />
            )}
            {timing}
          </span>
        </div>
      </div>

      <h3
        className={`mt-1.5 line-clamp-2 font-display text-sm font-semibold leading-snug tracking-tight sm:text-base ${
          meeting.involvesHighlightedUser
            ? "text-[var(--rams-red)]"
            : "text-stone-900"
        }`}
      >
        {meeting.title}
      </h3>

      {link && (
        <div className="mt-1">
          <MeetingLinkRow href={link} title={meeting.title} />
        </div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <div className="flex min-w-0 items-center gap-1 overflow-hidden xl:gap-1.5">
          <MetaPill
            icon={
              ModeIcon ? (
                <ModeIcon className="h-3 w-3 lg:hidden xl:block" />
              ) : undefined
            }
            className="shrink-0"
          >
            <span className="truncate">{meetingModeLabel(meeting.mode)}</span>
          </MetaPill>
          <MetaPill
            icon={<Building2 className="h-3 w-3 lg:hidden xl:block" />}
          >
            <span className="truncate">{client}</span>
          </MetaPill>
          {participantCount !== null && (
            <span
              className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium tabular-nums leading-4 text-stone-600"
              aria-label={`${participantCount} ${
                participantCount === 1 ? "participant" : "participants"
              }`}
            >
              <Users className="h-3 w-3 text-stone-400" aria-hidden="true" />
              {participantCount}
            </span>
          )}
        </div>
        <Link
          href={`${basePath}/${meeting._id}`}
          aria-label="View Details"
          title="View Details"
          className="group inline-flex shrink-0 items-center gap-0.5 rounded px-0.5 text-xs font-medium text-stone-600 transition hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-2"
        >
          <span className="inline lg:hidden xl:inline">View Details</span>
          <ChevronIcon />
        </Link>
      </div>
    </article>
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
  const canCreate = canCreateOverride ?? canCreateMeetings(user?.role, user?.permissions ?? []);
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [modeFilter, setModeFilter] = useState<MeetingModeFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Keep the banner honest as time passes without re-fetching: an upcoming
  // meeting becomes "ongoing" and a finished one drops out.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setLoading(true);
      setError(null);

      // Bound the query from "now" so historical meetings can never fill the
      // page and hide the meeting that is actually next. The filter keeps
      // ongoing occurrences because their `endAt` is still in the future.
      const from = new Date().toISOString();
      const loadMeetings =
        source === "agenda"
          ? getMeetingAgenda({ from, limit: 200 }).then((page) => page.items)
          : getMeetings({ from }).then((items) =>
              items.map(meetingToCalendarEvent),
            );

      loadMeetings
        .then((data) => {
          if (cancelled) return;
          const now = new Date();
          const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
          const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

          setSummary({
            meetings: data,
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

  const upcoming = selectUpcomingMeetings(summary.meetings, nowMs, 3);
  const upcomingCount = summary.meetings.filter((meeting) =>
    isActionableMeeting(meeting, nowMs),
  ).length;

  return (
    <div className="min-h-full bg-[#FAF8F5]">
      <div className="min-w-0 space-y-4 px-5 py-4 sm:px-7 lg:px-10 lg:py-5">
        <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
          aria-labelledby="upcoming-meetings-heading"
          aria-busy={loading}
          className="min-w-0 space-y-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2
              id="upcoming-meetings-heading"
              className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone-400"
            >
              Upcoming meetings
            </h2>
            {!loading && upcoming.length > 0 && (
              <span className="text-[11px] font-medium text-stone-400">
                {upcoming.length === 1
                  ? "Next meeting"
                  : `Next ${upcoming.length} meetings`}
              </span>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <MeetingCardSkeleton />
              <MeetingCardSkeleton />
              <MeetingCardSkeleton />
            </div>
          ) : upcoming.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {upcoming.map((meeting, index) => (
                <UpcomingMeetingCard
                  key={meeting._id}
                  meeting={meeting}
                  basePath={basePath}
                  nowMs={nowMs}
                  primary={index === 0}
                />
              ))}
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-sm">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-400">
                <CalendarIcon className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0">
                <h3 className="font-display text-lg font-semibold leading-snug tracking-tight text-stone-900">
                  No upcoming meetings
                </h3>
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
          className="min-w-0 space-y-3"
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
                {loading ? "…" : summary.thisMonth} left this month
              </span>
              <span className="text-stone-300" aria-hidden="true">
                ·
              </span>
              <span className="whitespace-nowrap tabular-nums">
                {loading ? "…" : upcomingCount} upcoming
              </span>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="group"
              aria-label="Filter meetings by mode"
              className="inline-flex w-fit shrink-0 items-center gap-0.5 rounded-lg border border-stone-200/80 bg-white p-0.5"
            >
              {MODE_FILTERS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={modeFilter === option.value}
                  onClick={() => setModeFilter(option.value)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--rams-red)] focus-visible:ring-offset-1 ${
                    modeFilter === option.value
                      ? "bg-[var(--rams-red)] text-white"
                      : "text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <label className="relative flex min-w-0 items-center sm:max-w-xs sm:flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search meetings"
                placeholder="Search title or client..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                className="h-8 w-full min-w-0 rounded-lg border border-stone-200/80 bg-white pl-8 pr-2.5 text-xs text-stone-700 outline-none transition placeholder:text-stone-400 focus:border-[var(--rams-red)] focus:ring-2 focus:ring-[var(--rams-red)]/15"
              />
            </label>
          </div>

          <MeetingsPage
            basePath={basePath}
            source={source}
            canCreateOverride={canCreate}
            embedded
            showError={false}
            modeFilter={modeFilter}
            searchQuery={searchQuery}
          />
        </section>
      </div>
    </div>
  );
}
