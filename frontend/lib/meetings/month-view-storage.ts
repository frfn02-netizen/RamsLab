/**
 * Remembers the month a calendar was last showing so returning from a meeting
 * detail page does not snap the calendar back to the real-world current month.
 * The value is scoped per calendar base path to keep the dashboard and the
 * meetings workspace independent.
 */
const STORAGE_PREFIX = "rams_meetings_viewed_month:";
const MONTH_KEY_PATTERN = /^(\d{4})-(\d{2})$/;

export type StoredMonthView = {
  year: number;
  /** Zero-based month, matching `Date#getMonth`. */
  month: number;
};

function storageKey(basePath: string) {
  return `${STORAGE_PREFIX}${basePath}`;
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readViewedMonth(basePath: string): StoredMonthView | null {
  const target = storage();
  if (!target) return null;

  try {
    const raw = target.getItem(storageKey(basePath));
    if (!raw) return null;

    const match = MONTH_KEY_PATTERN.exec(raw);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    if (!Number.isInteger(year) || month < 0 || month > 11) return null;

    return { year, month };
  } catch {
    return null;
  }
}

export function storeViewedMonth(
  basePath: string,
  year: number,
  month: number,
): void {
  const target = storage();
  if (!target) return;

  try {
    target.setItem(
      storageKey(basePath),
      `${year}-${String(month + 1).padStart(2, "0")}`,
    );
  } catch {
    // Storage may be unavailable (private mode, quota); restoring the month
    // is a convenience, so a failure must not break the calendar.
  }
}

export function clearViewedMonth(basePath: string): void {
  const target = storage();
  if (!target) return;

  try {
    target.removeItem(storageKey(basePath));
  } catch {
    // Ignore storage failures for the same reason as `storeViewedMonth`.
  }
}
