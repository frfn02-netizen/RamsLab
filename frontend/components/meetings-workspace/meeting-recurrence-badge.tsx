import { recurrenceRuleLabel } from "@/lib/meetings/recurrence";
import type { MeetingRecurrenceRule } from "@/types/meetings";

function RepeatIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3 w-3"
      aria-hidden="true"
    >
      <path d="M4 7.5h10a2.5 2.5 0 0 1 0 5H7" />
      <path d="m6 5-2 2.5L6 10" />
      <path d="m14 12.5 2 2L14 17" />
    </svg>
  );
}

export default function MeetingRecurrenceBadge({
  rule,
  className = "",
}: {
  rule: MeetingRecurrenceRule | null | undefined;
  className?: string;
}) {
  const label = recurrenceRuleLabel(rule);
  if (!rule || !label) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-stone-600 ${className}`}
      title={`Repeats ${label.toLowerCase()} until ${rule.until}`}
    >
      <RepeatIcon />
      <span>Repeats {label.toLowerCase()}</span>
    </span>
  );
}
