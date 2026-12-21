import { describe, expect, it } from "vitest";

import {
  authorizedLoginDestination,
  canAccessAuthenticatedPath,
  canAccessDashboardPath,
  canAccessMeetingsWorkspace,
  canCreateMeetings,
  canViewMeetingsAgenda,
  defaultAuthenticatedDestination,
  hasPermission,
  PERMISSIONS,
} from "@/lib/authz";
import type { AuthUser } from "@/types/auth";

function account(
  role: AuthUser["role"],
  mustChangePassword = false,
  permissions: string[] = [],
): AuthUser {
  return {
    id: `${role.toLowerCase()}-1`,
    email: `${role.toLowerCase()}@example.com`,
    role,
    isActive: true,
    permissions,
    mustChangePassword,
  };
}

describe("RAMS access policy", () => {
  it("gives administrators both dashboard and Meetings access", () => {
    expect(canAccessDashboardPath("ADMIN", "/dashboard/content/homepage")).toBe(
      true,
    );
    expect(canAccessAuthenticatedPath("ADMIN", "/meetings/calendar")).toBe(
      true,
    );
    expect(defaultAuthenticatedDestination(account("ADMIN"))).toBe(
      "/dashboard",
    );
  });

  it("limits DOSEN to the standalone Meetings workspace", () => {
    expect(canAccessMeetingsWorkspace("DOSEN")).toBe(true);
    expect(canAccessAuthenticatedPath("DOSEN", "/meetings")).toBe(true);
    expect(canAccessAuthenticatedPath("DOSEN", "/meetings/mine")).toBe(true);
    expect(canAccessAuthenticatedPath("DOSEN", "/meetings/calendar")).toBe(
      true,
    );
    expect(canAccessDashboardPath("DOSEN", "/dashboard")).toBe(false);
    expect(canAccessDashboardPath("DOSEN", "/dashboard/dosen")).toBe(false);
    expect(canAccessAuthenticatedPath("DOSEN", "/dashboard/dosen")).toBe(false);
    expect(canAccessDashboardPath("DOSEN", "/dashboard/meetings")).toBe(false);
    expect(
      canAccessDashboardPath("DOSEN", "/dashboard/meetings/calendar"),
    ).toBe(false);
    expect(
      canAccessAuthenticatedPath("DOSEN", "/dashboard/meetings/calendar"),
    ).toBe(false);
    expect(canAccessDashboardPath("DOSEN", "/dashboard/meetings-evil")).toBe(
      false,
    );
    expect(defaultAuthenticatedDestination(account("DOSEN"))).toBe("/meetings");
    expect(hasPermission("DOSEN", PERMISSIONS.MEETINGS_ACCESS)).toBe(true);
    expect(hasPermission("DOSEN", PERMISSIONS.MEETINGS_CREATE)).toBe(true);
    expect(hasPermission("DOSEN", PERMISSIONS.DASHBOARD_READ)).toBe(false);
    expect(hasPermission("DOSEN", PERMISSIONS.PUBLICATION_READ)).toBe(false);
  });

  it("keeps alumni on the existing profile portal without Meetings access", () => {
    expect(canAccessAuthenticatedPath("ALUMNI", "/profile")).toBe(true);
    expect(canAccessDashboardPath("ALUMNI", "/dashboard/alumni/profile")).toBe(
      true,
    );
    expect(canAccessMeetingsWorkspace("ALUMNI")).toBe(false);
    expect(canAccessAuthenticatedPath("ALUMNI", "/meetings")).toBe(false);
    expect(defaultAuthenticatedDestination(account("ALUMNI"))).toBe(
      "/dashboard/alumni/profile",
    );
  });

  it("restricts the Meetings workspace to ADMIN and DOSEN", () => {
    expect(canViewMeetingsAgenda("ADMIN")).toBe(true);
    expect(canViewMeetingsAgenda("DOSEN")).toBe(true);
    expect(canAccessMeetingsWorkspace("ADMIN")).toBe(true);
    expect(canAccessMeetingsWorkspace("DOSEN")).toBe(true);
    expect(canCreateMeetings("ADMIN")).toBe(true);
    expect(canCreateMeetings("DOSEN")).toBe(true);

    expect(canViewMeetingsAgenda("ALUMNI")).toBe(false);
    expect(canAccessMeetingsWorkspace("ALUMNI")).toBe(false);
    expect(canAccessAuthenticatedPath("ALUMNI", "/meetings/calendar")).toBe(
      false,
    );
    expect(canCreateMeetings("ALUMNI")).toBe(false);
  });

  it("gives the Research Associate role the meetings workspace only", () => {
    const ra = account("RESEARCH_ASSOCIATE");
    expect(canAccessMeetingsWorkspace("RESEARCH_ASSOCIATE")).toBe(true);
    expect(canCreateMeetings("RESEARCH_ASSOCIATE")).toBe(true);
    expect(canAccessAuthenticatedPath("RESEARCH_ASSOCIATE", "/meetings/new")).toBe(
      true,
    );
    expect(canAccessDashboardPath("RESEARCH_ASSOCIATE", "/dashboard")).toBe(false);
    expect(
      canAccessDashboardPath("RESEARCH_ASSOCIATE", "/dashboard/content/homepage"),
    ).toBe(false);
    expect(hasPermission("RESEARCH_ASSOCIATE", PERMISSIONS.DASHBOARD_READ)).toBe(
      false,
    );
    expect(defaultAuthenticatedDestination(ra)).toBe("/meetings");
    expect(authorizedLoginDestination(ra, "/dashboard/accounts")).toBe("/meetings");
  });

  it("opens meetings to alumni with the Research Associate add-on", () => {
    const granted = [
      PERMISSIONS.MEETINGS_ACCESS,
      PERMISSIONS.MEETINGS_READ,
      PERMISSIONS.MEETINGS_CREATE,
      PERMISSIONS.MEETINGS_MANAGE_OWN,
      PERMISSIONS.MEETINGS_DIRECTORY_READ,
    ];
    const alumniRa = account("ALUMNI", false, granted);
    expect(canAccessMeetingsWorkspace("ALUMNI", granted)).toBe(true);
    expect(canCreateMeetings("ALUMNI", granted)).toBe(true);
    expect(canAccessAuthenticatedPath("ALUMNI", "/meetings", granted)).toBe(true);
    // The alumni portal stays reachable, the staff dashboard does not.
    expect(
      canAccessAuthenticatedPath("ALUMNI", "/dashboard/alumni/profile", granted),
    ).toBe(true);
    expect(canAccessDashboardPath("ALUMNI", "/dashboard", granted)).toBe(false);
    expect(defaultAuthenticatedDestination(alumniRa)).toBe("/meetings");
    expect(authorizedLoginDestination(alumniRa, "/dashboard/alumni/profile")).toBe(
      "/dashboard/alumni/profile",
    );
    // Without the add-on nothing changes.
    expect(canAccessMeetingsWorkspace("ALUMNI", [])).toBe(false);
  });

  it("allows only authorized meeting destinations after login", () => {
    expect(
      authorizedLoginDestination(account("ADMIN"), "/meetings/calendar"),
    ).toBe("/meetings/calendar");
    expect(authorizedLoginDestination(account("DOSEN"), "/meetings/mine")).toBe(
      "/meetings/mine",
    );
    expect(authorizedLoginDestination(account("DOSEN"), "/dashboard")).toBe(
      "/meetings",
    );
    expect(
      authorizedLoginDestination(account("DOSEN"), "//external.test"),
    ).toBe("/meetings");
    expect(
      authorizedLoginDestination(account("DOSEN", true), "/meetings"),
    ).toBe("/change-password");
  });
});

describe("meetings workspace navigation for alumni Research Associates", () => {
  it("adds a link back to the alumni profile", async () => {
    const { visibleMeetingsNavItems } = await import(
      "@/components/meetings-workspace/workspace-nav"
    );
    const granted = [PERMISSIONS.MEETINGS_ACCESS];
    expect(
      visibleMeetingsNavItems("ALUMNI", granted).map((item) => item.href),
    ).toEqual(["/meetings", "/dashboard/alumni/profile"]);
    expect(
      visibleMeetingsNavItems("RESEARCH_ASSOCIATE").map((item) => item.href),
    ).toEqual(["/meetings"]);
    expect(visibleMeetingsNavItems("ALUMNI")).toEqual([]);
  });
});
