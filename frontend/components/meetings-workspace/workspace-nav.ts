import { canAccessMeetingsWorkspace } from "@/lib/authz";
import type { UserRole } from "@/types/auth";

export type MeetingsNavItem = {
  label: string;
  href: string;
  description: string;
};

export const meetingsNavItems: readonly MeetingsNavItem[] = [
  {
    label: "Overview",
    href: "/meetings",
    description: "Workspace home and monthly agenda",
  },
];

/** Alumni who are also Research Associates keep a way back to their portal. */
export const alumniProfileNavItem: MeetingsNavItem = {
  label: "Alumni profile",
  href: "/dashboard/alumni/profile",
  description: "Your alumni portal",
};

export function visibleMeetingsNavItems(
  role: UserRole | undefined,
  grantedPermissions: readonly string[] = [],
): readonly MeetingsNavItem[] {
  if (!canAccessMeetingsWorkspace(role, grantedPermissions)) {
    return [];
  }

  return role === "ALUMNI"
    ? [...meetingsNavItems, alumniProfileNavItem]
    : meetingsNavItems;
}

function normalizePath(pathname: string) {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function isMeetingsNavItemActive(pathname: string, href: string) {
  const current = normalizePath(pathname);
  if (href === "/meetings") {
    return current === "/meetings" || current.startsWith("/meetings/");
  }
  return current === href || current.startsWith(`${href}/`);
}

export function meetingsPageTitle(pathname: string) {
  const current = normalizePath(pathname);
  if (current === "/meetings/new") return "Schedule meeting";
  if (/^\/meetings\/[^/]+\/edit$/.test(current)) return "Edit meeting";
  if (/^\/meetings\/[^/]+$/.test(current)) return "Meeting details";
  return "Overview";
}

export function meetingsPageDescription(pathname: string) {
  const current = normalizePath(pathname);
  if (current === "/meetings/new") {
    return "Set the agenda, invite registered accounts, and choose the time.";
  }
  if (/^\/meetings\/[^/]+\/edit$/.test(current)) {
    return "Update the schedule, participants, or meeting details.";
  }
  if (/^\/meetings\/[^/]+$/.test(current)) {
    return "Agenda, participants, and meeting details.";
  }
  return "Workspace home and monthly agenda";
}
