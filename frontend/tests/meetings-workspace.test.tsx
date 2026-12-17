import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import DashboardMeetingsPage from "@/app/(internal)/dashboard/meetings/page";
import DashboardMeetingsCalendarPage from "@/app/(internal)/dashboard/meetings/calendar/page";
import DashboardMeetingDetailPage from "@/app/(internal)/dashboard/meetings/[id]/page";
import MeetingsOverview from "@/components/meetings-workspace/overview";
import MeetingsWorkspaceGuard from "@/components/meetings-workspace/workspace-guard";
import MeetingsWorkspaceShell from "@/components/meetings-workspace/workspace-shell";
import { meetingGreeting } from "@/lib/meetings/greeting";
import { formatTimeRange } from "@/lib/meetings/calendar";
import type { Meeting, MeetingCalendarEvent } from "@/types/meetings";

const state = vi.hoisted(() => ({
  pathname: "/meetings",
  status: "authenticated" as "loading" | "authenticated" | "unauthenticated",
  user: {
    id: "user-1",
    email: "dosen@example.com",
    role: "DOSEN",
    isActive: true,
  } as {
    id: string;
    email: string;
    role: string;
    isActive: boolean;
    fullName?: string;
    mustChangePassword?: boolean;
    permissions?: string[];
  } | null,
  replace: vi.fn(),
  getMeetings: vi.fn(),
  getMeetingAgenda: vi.fn(),
  getMeetingCalendar: vi.fn(),
  getMeeting: vi.fn(),
  deleteMeeting: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({
    replace: state.replace,
    push: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-testid="next-image" data-src={src} data-alt={alt} />
  ),
}));

vi.mock("@/components/providers/auth-providers", () => ({
  useAuth: () => ({
    user: state.user,
    status: state.status,
    isAuthenticated: state.status === "authenticated",
    logout: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/lib/api/meetings", () => ({
  getMeetings: state.getMeetings,
  getMeetingAgenda: state.getMeetingAgenda,
  getMeetingCalendar: state.getMeetingCalendar,
  getMeeting: state.getMeeting,
  getMeetingCalendarIcs: vi.fn(),
  createMeeting: vi.fn(),
  updateMeeting: vi.fn(),
  deleteMeeting: state.deleteMeeting,
  checkMeetingConflicts: vi.fn(),
  getUserDirectory: vi.fn(),
}));

function makeMeeting(
  overrides: Partial<Meeting> & { canViewDetails?: boolean },
): Meeting {
  return {
    _id: "meeting-1",
    title: "Weekly sync",
    description: "",
    clientName: "RAMS Test Client",
    mode: "OFFLINE",
    location: "RAMS Meeting Room",
    startAt: "2031-03-01T09:00:00.000Z",
    endAt: "2031-03-01T10:00:00.000Z",
    createdBy: { id: "user-1", email: "dosen@example.com", role: "DOSEN" },
    participants: [],
    participantIds: [],
    meetingLink: null,
    createdAt: "2031-02-01T00:00:00.000Z",
    updatedAt: "2031-02-01T00:00:00.000Z",
    canEdit: true,
    ...overrides,
  };
}

function navLinks() {
  return screen
    .getAllByRole("navigation", { name: "Meetings workspace navigation" })
    .flatMap((nav) => Array.from(nav.querySelectorAll("a")));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  state.pathname = "/meetings";
  state.status = "authenticated";
  state.user = {
    id: "user-1",
    email: "dosen@example.com",
    role: "DOSEN",
    isActive: true,
    fullName: "Budi Santoso",
  };
  state.getMeetings.mockResolvedValue([]);
  state.getMeetingAgenda.mockResolvedValue({
    items: [],
    pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
  });
  state.getMeetingCalendar.mockResolvedValue([]);
});

function makeCalendarEvent(
  overrides: Partial<MeetingCalendarEvent> = {},
): MeetingCalendarEvent {
  return {
    _id: "calendar-1",
    title: "Internal schedule",
    startAt: "2031-03-01T09:00:00.000Z",
    endAt: "2031-03-01T10:00:00.000Z",
    createdBy: {
      id: "user-2",
      displayName: "Other lecturer",
      role: "DOSEN",
    },
    canViewDetails: false,
    ...overrides,
  };
}

describe("meetings workspace shell", () => {
  it("renders the workspace identity and Overview as the only destination", () => {
    render(
      <MeetingsWorkspaceShell>
        <div>Workspace content</div>
      </MeetingsWorkspaceShell>,
    );

    expect(screen.getByText("RAMS")).toBeInTheDocument();
    expect(screen.getByText("Meetings")).toBeInTheDocument();
    expect(screen.getByText("Workspace content")).toBeInTheDocument();
    expect(screen.getAllByText("dosen@example.com").length).toBeGreaterThan(0);
    expect(screen.getAllByText("DOSEN").length).toBeGreaterThan(0);

    const hrefs = navLinks().map((anchor) => anchor.getAttribute("href"));
    expect(hrefs).toEqual(["/meetings"]);
    expect(hrefs).not.toContain("/meetings/calendar");
    expect(hrefs).not.toContain("/meetings/mine");
    expect(hrefs).not.toContain("/dashboard");
    expect(hrefs).not.toContain("/dashboard/meetings");
  });

  it("keeps DOSEN on the standalone /meetings workspace with its greeting", async () => {
    render(
      <MeetingsWorkspaceShell>
        <MeetingsOverview />
      </MeetingsWorkspaceShell>,
    );

    expect(
      await screen.findByText(
        /^Good (morning|afternoon|evening), Budi Santoso\.$/,
      ),
    ).toBeInTheDocument();

    expect(
      new Set(navLinks().map((anchor) => anchor.getAttribute("href"))),
    ).toEqual(new Set(["/meetings"]));
    expect(screen.getByRole("link", { name: /^Overview/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("shows the dashboard exit only for administrators", () => {
    state.user = {
      id: "admin-1",
      email: "admin@example.com",
      role: "ADMIN",
      isActive: true,
    };

    render(
      <MeetingsWorkspaceShell>
        <div>Workspace content</div>
      </MeetingsWorkspaceShell>,
    );

    expect(navLinks().map((anchor) => anchor.getAttribute("href"))).toContain(
      "/dashboard",
    );
  });

  it("keeps Overview active on create, detail, and edit routes", () => {
    for (const pathname of [
      "/meetings",
      "/meetings/new",
      "/meetings/m1",
      "/meetings/m1/edit",
    ]) {
      state.pathname = pathname;
      const view = render(
        <MeetingsWorkspaceShell>
          <div>Content</div>
        </MeetingsWorkspaceShell>,
      );

      expect(screen.getByRole("link", { name: /^Overview/ })).toHaveAttribute(
        "aria-current",
        "page",
      );
      view.unmount();
    }
  });

  it("links the workspace identity back to the overview", () => {
    render(
      <MeetingsWorkspaceShell>
        <div>Content</div>
      </MeetingsWorkspaceShell>,
    );

    expect(
      screen.getByRole("link", { name: "Meetings workspace home" }),
    ).toHaveAttribute("href", "/meetings");
  });

  it("opens and closes the responsive navigation drawer", () => {
    render(
      <MeetingsWorkspaceShell>
        <div>Content</div>
      </MeetingsWorkspaceShell>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Open meetings navigation" }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "Meetings workspace navigation",
    });
    expect(dialog).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: /^Overview/ }),
    ).toHaveAttribute("href", "/meetings");
    expect(
      within(dialog).getByRole("button", {
        name: "Close meetings navigation",
      }),
    ).toHaveFocus();

    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Close meetings navigation",
      }),
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes the drawer after navigating", () => {
    render(
      <MeetingsWorkspaceShell>
        <div>Content</div>
      </MeetingsWorkspaceShell>,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Open meetings navigation" }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Meetings workspace navigation",
    });

    fireEvent.click(within(dialog).getByRole("link", { name: /^Overview/ }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("meetings workspace guard", () => {
  it("redirects unauthenticated visitors to login with the next route", async () => {
    state.status = "unauthenticated";
    state.user = null;
    state.pathname = "/meetings";

    render(
      <MeetingsWorkspaceGuard>
        <div>Protected</div>
      </MeetingsWorkspaceGuard>,
    );

    await waitFor(() =>
      expect(state.replace).toHaveBeenCalledWith("/login?next=%2Fmeetings"),
    );
    expect(
      screen.getByRole("status", { name: "Checking your session" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Protected")).not.toBeInTheDocument();
  });

  it("keeps alumni out of the workspace", async () => {
    state.user = {
      id: "alumni-1",
      email: "alumni@example.com",
      role: "ALUMNI",
      isActive: true,
    };

    render(
      <MeetingsWorkspaceGuard>
        <div>Protected</div>
      </MeetingsWorkspaceGuard>,
    );

    await waitFor(() =>
      expect(state.replace).toHaveBeenCalledWith("/dashboard/alumni/profile"),
    );
    expect(screen.queryByText("Protected")).not.toBeInTheDocument();
  });

  it("sends accounts that must change their password to the password screen", async () => {
    state.user = {
      id: "user-1",
      email: "dosen@example.com",
      role: "DOSEN",
      isActive: true,
      fullName: "Budi Santoso",
      mustChangePassword: true,
    };

    render(
      <MeetingsWorkspaceGuard>
        <div>Protected</div>
      </MeetingsWorkspaceGuard>,
    );

    await waitFor(() =>
      expect(state.replace).toHaveBeenCalledWith("/change-password"),
    );
  });

  it("admits staff roles and renders the workspace", () => {
    render(
      <MeetingsWorkspaceGuard>
        <div>Protected</div>
      </MeetingsWorkspaceGuard>,
    );

    expect(screen.getByText("Protected")).toBeInTheDocument();
    expect(state.replace).not.toHaveBeenCalled();
  });

  it("keeps DOSEN on /meetings without bouncing through /login or /dashboard", async () => {
    state.pathname = "/meetings";
    state.user = {
      id: "user-1",
      email: "dosen@example.com",
      role: "DOSEN",
      isActive: true,
      fullName: "Budi Santoso",
    };

    render(
      <MeetingsWorkspaceGuard>
        <div>Protected</div>
      </MeetingsWorkspaceGuard>,
    );

    expect(await screen.findByText("Protected")).toBeInTheDocument();
    expect(state.replace).not.toHaveBeenCalled();
    expect(state.replace).not.toHaveBeenCalledWith(
      expect.stringContaining("/login"),
    );
    expect(state.replace).not.toHaveBeenCalledWith("/dashboard");
  });

  it("admits administrators", () => {
    state.user = {
      id: "admin-1",
      email: "admin@example.com",
      role: "ADMIN",
      isActive: true,
    };

    render(
      <MeetingsWorkspaceGuard>
        <div>Protected</div>
      </MeetingsWorkspaceGuard>,
    );

    expect(screen.getByText("Protected")).toBeInTheDocument();
  });
});

describe("meetings workspace overview", () => {
  it("greets the authenticated lecturer using the local time and full name", async () => {
    render(<MeetingsOverview />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          name: meetingGreeting("Budi Santoso"),
        }),
      ).toBeInTheDocument(),
    );
  });

  it("renders up to three nearest meetings with ongoing meetings first", async () => {
    const now = Date.now();
    const at = (minutes: number) =>
      new Date(now + minutes * 60_000).toISOString();

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeMeeting({
          _id: "third",
          title: "Third sync",
          startAt: at(240),
          endAt: at(300),
        }),
        makeMeeting({
          _id: "first",
          title: "First sync",
          startAt: at(60),
          endAt: at(120),
        }),
        makeMeeting({
          _id: "fourth",
          title: "Fourth sync",
          startAt: at(360),
          endAt: at(420),
        }),
        makeMeeting({
          _id: "cancelled",
          title: "Cancelled sync",
          status: "CANCELLED",
          startAt: at(-10),
          endAt: at(30),
        }),
        makeMeeting({
          _id: "ended",
          title: "Ended sync",
          startAt: at(-120),
          endAt: at(-60),
        }),
        makeMeeting({
          _id: "second",
          title: "Second sync",
          startAt: at(180),
          endAt: at(240),
        }),
        makeMeeting({
          _id: "ongoing",
          title: "Live standup",
          startAt: at(-30),
          endAt: at(30),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    const section = await screen.findByRole("region", {
      name: /upcoming meetings/i,
    });
    await waitFor(() =>
      expect(within(section).getAllByRole("article")).toHaveLength(3),
    );

    const cards = within(section).getAllByRole("article");
    expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
      "Live standup",
      "First sync",
      "Second sync",
    ]);
    expect(within(cards[0]).getByText("Live now")).toBeInTheDocument();
    expect(
      within(section).getAllByRole("link", { name: /View Details/i }),
    ).toHaveLength(3);
    for (const card of cards) {
      const action = within(card).getByRole("link", {
        name: /View Details/i,
      });
      expect(action).toHaveClass("shrink-0");
      expect(card.querySelector(".border-t")).not.toBeNull();
    }
    expect(within(section).queryByText("Fourth sync")).not.toBeInTheDocument();
    expect(
      within(section).queryByText("Cancelled sync"),
    ).not.toBeInTheDocument();
    expect(within(section).queryByText("Ended sync")).not.toBeInTheDocument();
    expect(state.getMeetings).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("region", { name: "Recent meetings" }),
    ).not.toBeInTheDocument();
  });

  it("keeps the upcoming cards anchored while the calendar browses another month", async () => {
    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeMeeting({
          _id: "anchor",
          title: "Anchor sync",
          startAt: "2031-03-01T09:00:00.000Z",
          endAt: "2031-03-01T10:00:00.000Z",
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    const section = await screen.findByRole("region", {
      name: /upcoming meetings/i,
    });
    await waitFor(() =>
      expect(within(section).getByText("Anchor sync")).toBeInTheDocument(),
    );

    const nextMonth = await screen.findByRole("button", {
      name: "Show next month",
    });
    fireEvent.click(nextMonth);
    fireEvent.click(nextMonth);

    const target = new Date();
    target.setDate(1);
    target.setMonth(target.getMonth() + 2);
    const targetLabel = target.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });

    expect(
      await screen.findByRole("heading", { name: targetLabel }),
    ).toBeInTheDocument();
    expect(within(section).getByText("Anchor sync")).toBeInTheDocument();
  });

  it("renders a link beneath each online title and hides malformed links", async () => {
    const href = "https://meet.google.com/abc-defg-hij";
    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeMeeting({
          _id: "online",
          title: "Online sync",
          mode: "ONLINE",
          meetingLink: href,
        }),
        makeMeeting({
          _id: "malformed",
          title: "Broken sync",
          mode: "ONLINE",
          meetingLink: "https://gmeet/",
        }),
        makeMeeting({
          _id: "offline",
          title: "Offline sync",
          mode: "OFFLINE",
          meetingLink: null,
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<MeetingsOverview />);

    const section = await screen.findByRole("region", {
      name: /upcoming meetings/i,
    });
    await waitFor(() =>
      expect(within(section).getAllByRole("article")).toHaveLength(3),
    );

    const online = within(section).getByRole("article", { name: "Online sync" });
    const heading = within(online).getByRole("heading", {
      name: "Online sync",
    });
    const link = within(online).getByRole("link", {
      name: /meet\.google\.com\/abc-defg-hij/i,
    });

    expect(link).toHaveAttribute("href", href);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      heading.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const malformed = within(section).getByRole("article", {
      name: "Broken sync",
    });
    expect(
      within(malformed).queryByRole("button", { name: /copy meeting link/i }),
    ).not.toBeInTheDocument();
    expect(within(malformed).queryByText(/gmeet/i)).not.toBeInTheDocument();

    const offline = within(section).getByRole("article", {
      name: "Offline sync",
    });
    expect(
      within(offline).queryByRole("button", { name: /copy meeting link/i }),
    ).not.toBeInTheDocument();
    expect(
      within(offline).queryByRole("link", { name: /meet\.google|gmeet/i }),
    ).not.toBeInTheDocument();
    expect(within(offline).queryByText(/no link/i)).not.toBeInTheDocument();

    fireEvent.click(
      within(online).getByRole("button", { name: /copy meeting link/i }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(href));
    expect(within(online).getByText("Copied")).toBeInTheDocument();
  });

  it("renders only the cards that exist when fewer than three meetings remain", async () => {
    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeMeeting({
          _id: "first",
          title: "First sync",
          startAt: "2031-03-01T09:00:00.000Z",
          endAt: "2031-03-01T10:00:00.000Z",
        }),
        makeMeeting({
          _id: "second",
          title: "Second sync",
          startAt: "2031-03-02T09:00:00.000Z",
          endAt: "2031-03-02T10:00:00.000Z",
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    const section = await screen.findByRole("region", {
      name: /upcoming meetings/i,
    });
    await waitFor(() =>
      expect(within(section).getAllByRole("article")).toHaveLength(2),
    );

    expect(
      within(section)
        .getAllByRole("article")
        .map((card) => card.getAttribute("aria-label")),
    ).toEqual(["First sync", "Second sync"]);
    expect(section.querySelectorAll(".animate-pulse")).toHaveLength(0);
  });

  it("renders the interactive monthly calendar below the stats", async () => {
    render(<MeetingsOverview />);

    expect(await screen.findByLabelText("Month calendar")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Upcoming meetings" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Open monthly calendar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "My Meetings" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /View full calendar/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps the calendar beside stacked upcoming highlights with compact cells", async () => {
    render(<MeetingsOverview />);

    const calendar = await screen.findByLabelText("Month calendar");
    const layout = calendar.parentElement as HTMLElement;
    expect(layout.className).toContain(
      "lg:grid-cols-[minmax(0,1fr)_360px]",
    );
    expect(layout.className).toContain("grid-cols-1");
    expect(layout.className).toContain("items-start");
    expect(calendar.className).toContain("min-w-0");

    const highlights = await screen.findByRole("complementary", {
      name: "Selected day agenda",
    });
    expect(layout).toContainElement(highlights);
    expect(highlights.className).toContain("min-w-0");
    expect(highlights.className).toContain("max-w-full");

    const agendaPanel = highlights.firstElementChild as HTMLElement;
    expect(agendaPanel.className).toContain("lg:max-h-[500px]");
    expect(agendaPanel.className).toContain("overflow-hidden");

    const dayButton = screen
      .getAllByRole("button")
      .find((button) =>
        (button.getAttribute("aria-label") ?? "").includes("meeting"),
      );
    expect(dayButton?.className).toContain("min-h-[64px]");
    expect(dayButton?.className).toContain("xl:min-h-[76px]");
    expect(dayButton?.className).toContain("rounded-xl");

    const selected = screen
      .getAllByRole("button")
      .find(
        (button) =>
          (button.getAttribute("aria-label") ?? "").includes("meeting") &&
          button.getAttribute("aria-pressed") === "true",
      );
    expect(selected?.className).toContain("bg-red-50/70");
    expect(selected?.className).toContain("border-red-200");
  });

  it("previews the primary meeting time, title, mode and overflow inside calendar cells", async () => {
    const today = new Date();
    const firstStart = new Date(
      today.getFullYear(),
      today.getMonth(),
      15,
      9,
      30,
    );
    const firstEnd = new Date(firstStart);
    firstEnd.setHours(10, 30);
    const secondStart = new Date(firstStart);
    secondStart.setHours(14, 0);
    const secondEnd = new Date(secondStart);
    secondEnd.setHours(15, 0);

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "preview-online",
          title: "Port Resilience Study",
          mode: "ONLINE",
          canViewDetails: true,
          startAt: firstStart.toISOString(),
          endAt: firstEnd.toISOString(),
        }),
        makeCalendarEvent({
          _id: "preview-offline",
          title: "Harbour Review",
          mode: "OFFLINE",
          canViewDetails: true,
          startAt: secondStart.toISOString(),
          endAt: secondEnd.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    const dayLabel = firstStart.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });

    render(<MeetingsOverview />);

    const cell = await screen.findByRole("button", {
      name: `${dayLabel}, 2 meetings`,
    });
    expect(within(cell).getByText("09:30")).toBeInTheDocument();
    expect(
      within(cell).getByText("Port Resilience Study"),
    ).toBeInTheDocument();
    const overflow = within(cell).getByText("+1");
    expect(overflow).toBeInTheDocument();
    expect(overflow.className).toContain("rounded-full");
    expect(overflow.className).toContain("bg-slate-100");
    expect(overflow.className).toContain("text-slate-700");
    expect(cell.querySelector(".bg-emerald-500")).not.toBeNull();
    expect(cell.querySelector(".truncate")).not.toBeNull();
  });

  it("filters calendar cells and the selected day agenda by mode without refetching", async () => {
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), 15, 10, 0);
    const end = new Date(start);
    end.setHours(11, 0);
    const offlineStart = new Date(start);
    offlineStart.setHours(13, 0);
    const offlineEnd = new Date(offlineStart);
    offlineEnd.setHours(14, 0);
    const dayLabel = start.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "filter-online",
          title: "Online planning",
          mode: "ONLINE",
          canViewDetails: true,
          clientName: "Ocean Lab",
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
        makeCalendarEvent({
          _id: "filter-offline",
          title: "Site walk",
          mode: "OFFLINE",
          canViewDetails: true,
          clientName: "Harbour Co",
          location: "Room 4",
          startAt: offlineStart.toISOString(),
          endAt: offlineEnd.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    fireEvent.click(
      await screen.findByRole("button", { name: `${dayLabel}, 2 meetings` }),
    );
    const agenda = await screen.findByRole("complementary", {
      name: "Selected day agenda",
    });
    await waitFor(() =>
      expect(within(agenda).getByText("Online planning")).toBeInTheDocument(),
    );
    expect(within(agenda).getByText("Site walk")).toBeInTheDocument();

    const callsBeforeFilter = state.getMeetingAgenda.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Online" }));

    await waitFor(() =>
      expect(within(agenda).queryByText("Site walk")).not.toBeInTheDocument(),
    );
    expect(within(agenda).getByText("Online planning")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: `${dayLabel}, 1 meeting` }),
    ).toBeInTheDocument();
    expect(state.getMeetingAgenda.mock.calls.length).toBe(callsBeforeFilter);

    fireEvent.click(screen.getByRole("button", { name: "Offline" }));
    await waitFor(() =>
      expect(within(agenda).getByText("Site walk")).toBeInTheDocument(),
    );
    expect(
      within(agenda).queryByText("Online planning"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() =>
      expect(within(agenda).getByText("Online planning")).toBeInTheDocument(),
    );
    expect(within(agenda).getByText("Site walk")).toBeInTheDocument();
  });

  it("searches titles and clients across the calendar and agenda", async () => {
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), 15, 9, 0);
    const end = new Date(start);
    end.setHours(10, 0);
    const secondStart = new Date(start);
    secondStart.setHours(11, 0);
    const secondEnd = new Date(secondStart);
    secondEnd.setHours(12, 0);
    const dayLabel = start.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "search-title",
          title: "Port Resilience Study",
          mode: "ONLINE",
          canViewDetails: true,
          clientName: "Harbour Co",
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
        makeCalendarEvent({
          _id: "search-client",
          title: "Lab standup",
          mode: "OFFLINE",
          canViewDetails: true,
          clientName: "RAMS Lab",
          location: "Room 2",
          startAt: secondStart.toISOString(),
          endAt: secondEnd.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    fireEvent.click(
      await screen.findByRole("button", { name: `${dayLabel}, 2 meetings` }),
    );
    const agenda = await screen.findByRole("complementary", {
      name: "Selected day agenda",
    });
    const search = screen.getByRole("searchbox", { name: "Search meetings" });

    fireEvent.change(search, { target: { value: "harbour" } });
    await waitFor(() =>
      expect(
        within(agenda).queryByText("Lab standup"),
      ).not.toBeInTheDocument(),
    );
    expect(
      within(agenda).getByText("Port Resilience Study"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: `${dayLabel}, 1 meeting` }),
    ).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "lab standup" } });
    await waitFor(() =>
      expect(within(agenda).getByText("Lab standup")).toBeInTheDocument(),
    );
    expect(
      within(agenda).queryByText("Port Resilience Study"),
    ).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "no such meeting" } });
    await waitFor(() =>
      expect(
        within(agenda).getByText("No meetings match the current filters"),
      ).toBeInTheDocument(),
    );
  });

  it("renders icon-driven metadata and participant counts on upcoming cards", async () => {
    const start = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const offlineStart = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const offlineEnd = new Date(offlineStart.getTime() + 60 * 60 * 1000);

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "meta-online",
          title: "Online review",
          mode: "ONLINE",
          canViewDetails: true,
          clientName: "Ocean Lab",
          participantCount: 5,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
        makeCalendarEvent({
          _id: "meta-offline",
          title: "Room review",
          mode: "OFFLINE",
          canViewDetails: true,
          clientName: "Harbour Co",
          location: "Room 4",
          startAt: offlineStart.toISOString(),
          endAt: offlineEnd.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    const section = await screen.findByRole("region", {
      name: /upcoming meetings/i,
    });
    const online = await within(section).findByRole("article", {
      name: "Online review",
    });
    expect(online.querySelector(".lucide-video")).not.toBeNull();
    expect(online.querySelector(".lucide-building-2")).not.toBeNull();
    expect(online.querySelector(".lucide-users")).not.toBeNull();
    expect(within(online).getByLabelText("5 participants")).toBeInTheDocument();
    const time = within(online).getByText(
      formatTimeRange(start.toISOString(), end.toISOString()),
    );
    const timeWrap = time.parentElement as HTMLElement;
    expect(timeWrap.className).toContain("font-semibold");
    expect(timeWrap.className).toContain("text-slate-900");

    const offline = within(section).getByRole("article", {
      name: "Room review",
    });
    expect(offline.querySelector(".lucide-map-pin")).not.toBeNull();
    expect(within(offline).queryByText(/participants/)).not.toBeInTheDocument();
  });

  it("keeps upcoming cards compact with single header and footer rows", async () => {
    const start = new Date(Date.now() + 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "compact-card",
          title: "Compact planning",
          mode: "ONLINE",
          canViewDetails: true,
          clientName: "Ocean Lab",
          participantCount: 4,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    const card = await screen.findByRole("article", {
      name: "Compact planning",
    });
    expect(card.className).toContain("p-3.5");
    expect(card.className).toContain("sm:p-4");

    const title = within(card).getByRole("heading", {
      name: "Compact planning",
    });
    expect(title.className).toContain("line-clamp-2");
    expect(title.className).not.toContain("min-h-");

    const time = within(card).getByText(
      formatTimeRange(start.toISOString(), end.toISOString()),
    );
    const header = time.closest("p") as HTMLElement;
    expect(header.textContent).toContain("·");
    expect(header.className).toContain("truncate");
    expect(header.parentElement?.className).toContain("justify-between");

    const action = within(card).getByRole("link", { name: /View Details/i });
    const footer = action.parentElement as HTMLElement;
    expect(footer.className).toContain("justify-between");
    expect(footer.className).toContain("border-t");
    expect(within(footer).getByText("Online")).toBeInTheDocument();
    expect(within(footer).getByText("Ocean Lab")).toBeInTheDocument();
    expect(within(footer).getByLabelText("4 participants")).toBeInTheDocument();
  });

  it("shows the selected day agenda and switches when another date is clicked", async () => {
    const today = new Date();
    const at = (dayOffset: number, hour: number) =>
      new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() + dayOffset,
        hour,
        0,
        0,
      ).toISOString();
    const tomorrow = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1,
    );

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "today-2",
          title: "Second today",
          canViewDetails: true,
          status: "UPCOMING",
          clientName: "Client Two",
          mode: "ONLINE",
          location: null,
          meetingLink: "https://meet.google.com/abc-defg-hij",
          startAt: at(0, 11),
          endAt: at(0, 12),
        }),
        makeCalendarEvent({
          _id: "today-1",
          title: "First today",
          canViewDetails: true,
          status: "UPCOMING",
          clientName: "Client One",
          mode: "OFFLINE",
          location: "Room 4",
          startAt: at(0, 9),
          endAt: at(0, 10),
        }),
        makeCalendarEvent({
          _id: "tomorrow-1",
          title: "Tomorrow planning",
          canViewDetails: true,
          status: "UPCOMING",
          clientName: "Client Three",
          mode: "OFFLINE",
          location: "Room 7",
          startAt: at(1, 9),
          endAt: at(1, 10),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    const agenda = await screen.findByRole("complementary", {
      name: "Selected day agenda",
    });
    await waitFor(() =>
      expect(within(agenda).getAllByRole("listitem")).toHaveLength(2),
    );

    expect(within(agenda).getByText(/^Today · /)).toBeInTheDocument();
    expect(within(agenda).getByText("2 meetings")).toBeInTheDocument();

    const agendaList = agenda.querySelector("ul") as HTMLElement;
    expect(agendaList.className).toContain("min-h-0");
    expect(agendaList.className).toContain("flex-1");
    expect(agendaList.className).toContain("overflow-y-auto");
    expect(agendaList.className).toContain("divide-y");

    const todayItems = within(agenda).getAllByRole("listitem");
    expect(todayItems[0].className).toContain("border-l-2");
    expect(todayItems[0].className).not.toContain("rounded-xl");
    expect(within(todayItems[0]).getByText("First today")).toBeInTheDocument();
    expect(within(todayItems[1]).getByText("Second today")).toBeInTheDocument();
    expect(within(agenda).getByText(/Room 4/)).toBeInTheDocument();
    expect(within(agenda).getByText(/Offline · Room 4/)).toBeInTheDocument();
    expect(
      within(agenda).getByRole("link", {
        name: /meet\.google\.com\/abc-defg-hij/i,
      }),
    ).toHaveAttribute("href", "https://meet.google.com/abc-defg-hij");

    expect(
      within(agenda).getAllByRole("link", { name: /View Details/i }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("heading", { name: "Upcoming meetings" }),
    ).toHaveLength(1);

    const tomorrowLabel = tomorrow.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    fireEvent.click(
      screen.getByRole("button", { name: `${tomorrowLabel}, 1 meeting` }),
    );

    await waitFor(() =>
      expect(
        within(agenda).getByText("Tomorrow planning"),
      ).toBeInTheDocument(),
    );
    expect(within(agenda).getByText("1 meeting")).toBeInTheDocument();
    expect(within(agenda).queryByText("First today")).not.toBeInTheDocument();
    expect(
      within(agenda).getByRole("link", { name: /View Details/i }),
    ).toHaveAttribute("href", "/meetings/tomorrow-1");

    const emptyDay = screen
      .getAllByRole("button")
      .find(
        (button) =>
          button.getAttribute("aria-pressed") !== null &&
          (button.getAttribute("aria-label") ?? "").includes(", 0 meetings"),
      );
    expect(emptyDay).toBeTruthy();
    fireEvent.click(emptyDay as HTMLElement);

    await waitFor(() =>
      expect(
        within(agenda).getByText("No meetings scheduled on this date"),
      ).toBeInTheDocument(),
    );
    expect(
      within(agenda).getByRole("link", { name: "+ Schedule on this day" }),
    ).toHaveAttribute("href", expect.stringMatching(/^\/meetings\/new\?date=/));
  });

  it("keeps a compact summary beside the schedule heading", async () => {
    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeMeeting({
          _id: "past",
          title: "Kickoff",
          startAt: "2020-01-10T09:00:00.000Z",
          endAt: "2020-01-10T10:00:00.000Z",
        }),
        makeMeeting({ _id: "next", title: "Weekly sync" }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<MeetingsOverview />);

    const summary = screen.getByLabelText("Meeting summary");
    await waitFor(() =>
      expect(within(summary).getByText("0 left this month")).toBeInTheDocument(),
    );
    expect(within(summary).getByText("1 upcoming")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Meetings Schedule" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Scheduled this month")).not.toBeInTheDocument();
    expect(screen.queryByText("On the agenda")).not.toBeInTheDocument();
  });

  it("renders a clear empty state when nothing is scheduled", async () => {
    render(<MeetingsOverview />);

    await waitFor(() =>
      expect(screen.getByText("No upcoming meetings")).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("link", { name: "Open calendar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "My Meetings" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: "Schedule meeting" }).length,
    ).toBeGreaterThan(0);
  });

  it("shows an error state when the meetings API fails", async () => {
    state.getMeetingAgenda.mockRejectedValue(new Error("network"));

    render(<MeetingsOverview />);

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Something went wrong",
      ),
    );
  });
});

describe("meeting calendar", () => {
  it("shows client, mode, and physical location on offline meeting cards", async () => {
    const start = new Date();
    start.setHours(9, 0, 0, 0);
    const end = new Date(start);
    end.setHours(10, 0, 0, 0);

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "offline-card",
          title: "Offline card",
          canViewDetails: true,
          status: "UPCOMING",
          clientName: "Card Client",
          mode: "OFFLINE",
          location: "Room 4",
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<DashboardMeetingsCalendarPage />);

    expect(await screen.findByText("Offline card")).toBeInTheDocument();
    expect(state.getMeetings).not.toHaveBeenCalled();
    expect(screen.getByText("Card Client")).toBeInTheDocument();
    expect(screen.getByText(/Room 4/)).toBeInTheDocument();
    expect(screen.getByLabelText("Offline meeting")).toBeInTheDocument();
    expect(screen.getAllByText("Upcoming").length).toBeGreaterThan(0);
  });

  it("distinguishes offline and online calendar events and hides private Busy details", async () => {
    const base = new Date();
    base.setHours(9, 0, 0, 0);
    const at = (hour: number) => {
      const value = new Date(base);
      value.setHours(hour, 0, 0, 0);
      return value.toISOString();
    };

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "offline-1",
          title: "Offline sync",
          canViewDetails: true,
          status: "UPCOMING",
          clientName: "Offline Client",
          mode: "OFFLINE",
          location: "Room 4",
          startAt: at(9),
          endAt: at(10),
        }),
        makeCalendarEvent({
          _id: "online-1",
          title: "Online sync",
          canViewDetails: true,
          status: "UPCOMING",
          clientName: "Online Client",
          mode: "ONLINE",
          location: null,
          startAt: at(10),
          endAt: at(11),
        }),
        makeCalendarEvent({
          _id: "busy-1",
          title: "Busy",
          createdBy: null,
          canViewDetails: false,
          startAt: at(11),
          endAt: at(12),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<DashboardMeetingsCalendarPage />);

    expect(await screen.findByText("Offline sync")).toBeInTheDocument();
    expect(state.getMeetings).not.toHaveBeenCalled();
    expect(screen.getByText("Offline Client")).toBeInTheDocument();
    expect(screen.getByText(/Room 4/)).toBeInTheDocument();
    expect(screen.getByLabelText("Offline meeting")).toBeInTheDocument();
    expect(screen.getByText("Online Client")).toBeInTheDocument();
    expect(screen.getByLabelText("Online meeting")).toBeInTheDocument();
    expect(screen.getAllByText("Upcoming").length).toBeGreaterThan(0);

    const busyItem = screen.getByText("Busy").closest("li") as HTMLElement;
    expect(busyItem).not.toBeNull();
    expect(
      within(busyItem).queryByText("Private planning"),
    ).not.toBeInTheDocument();
    expect(
      within(busyItem).queryByText("Secret Client"),
    ).not.toBeInTheDocument();
    expect(
      within(busyItem).queryByLabelText(
        /Online meeting|Offline meeting|Meeting mode not specified/,
      ),
    ).not.toBeInTheDocument();
    expect(within(busyItem).queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByText("Secret Client")).not.toBeInTheDocument();
  });

  it("highlights authorized calendar events involving the configured user", async () => {
    const start = new Date();
    start.setHours(9, 0, 0, 0);
    const end = new Date(start);
    end.setHours(10, 0, 0, 0);

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "highlighted-calendar",
          title: "Highlighted calendar sync",
          canViewDetails: true,
          involvesHighlightedUser: true,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<DashboardMeetingsCalendarPage />);

    const title = await screen.findByText("Highlighted calendar sync");
    expect(title).toHaveClass("text-[var(--rams-red)]");
    expect(screen.getByText("Involves Pak Dhimas")).toBeInTheDocument();
  });

  it("renders legacy calendar events with a neutral mode state", async () => {
    const start = new Date();
    start.setHours(9, 0, 0, 0);
    const end = new Date(start);
    end.setHours(10, 0, 0, 0);

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "legacy-1",
          title: "Legacy sync",
          canViewDetails: true,
          mode: null,
          clientName: null,
          location: null,
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<DashboardMeetingsCalendarPage />);

    expect(await screen.findByText("Legacy sync")).toBeInTheDocument();
    expect(state.getMeetings).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText("Meeting mode not specified"),
    ).toBeInTheDocument();
    expect(screen.getByText("Internal meeting")).toBeInTheDocument();
    expect(screen.queryByLabelText("Online meeting")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Offline meeting")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /join/i }),
    ).not.toBeInTheDocument();
  });

  it("marks an authorized agenda event with missing mode as unavailable, not legacy", async () => {
    const start = new Date();
    start.setHours(9, 0, 0, 0);
    const end = new Date(start);
    end.setHours(10, 0, 0, 0);

    state.getMeetingAgenda.mockResolvedValue({
      items: [
        makeCalendarEvent({
          _id: "missing-mode-1",
          title: "Missing mode sync",
          canViewDetails: true,
          status: "UPCOMING",
          startAt: start.toISOString(),
          endAt: end.toISOString(),
        }),
      ],
      pagination: { limit: 200, offset: 0, hasMore: false, nextOffset: null },
    });

    render(<DashboardMeetingsCalendarPage />);

    expect(await screen.findByText("Missing mode sync")).toBeInTheDocument();
    expect(state.getMeetings).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText("Meeting mode unavailable"),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Meeting mode not specified"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Internal meeting")).toBeInTheDocument();
  });

  it("shows a calendar error state when the agenda request fails", async () => {
    state.getMeetingAgenda.mockRejectedValue(new Error("network"));

    render(<DashboardMeetingsCalendarPage />);

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Something went wrong",
      ),
    );
    expect(state.getMeetings).not.toHaveBeenCalled();
  });

  it("serves the dashboard meetings calendar without resolving it as a meeting id", async () => {
    render(<DashboardMeetingsCalendarPage />);

    expect(
      await screen.findByRole("heading", { name: "Calendar" }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText("Month calendar")).toBeInTheDocument();
    expect(state.getMeeting).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Schedule meeting" }),
    ).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/dashboard\/meetings\/new/),
    );
  });

  it("keeps the dashboard meetings route wired to the existing page", async () => {
    render(<DashboardMeetingsPage />);

    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "Meetings" }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("link", { name: "Schedule meeting" }),
    ).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/dashboard\/meetings\/new/),
    );
  });

  it("keeps the viewed month after deleting a meeting from a future month", async () => {
    const today = new Date();
    const futureMonth = new Date(today.getFullYear(), today.getMonth() + 3, 1);
    const futureMonthLabel = futureMonth.toLocaleDateString(undefined, {
      month: "long",
      year: "numeric",
    });

    const calendar = render(<DashboardMeetingsCalendarPage />);
    await screen.findByLabelText("Month calendar");

    const nextMonth = screen.getByRole("button", { name: "Show next month" });
    fireEvent.click(nextMonth);
    fireEvent.click(nextMonth);
    fireEvent.click(nextMonth);

    expect(
      await screen.findByRole("heading", { name: futureMonthLabel }),
    ).toBeInTheDocument();
    calendar.unmount();

    state.getMeeting.mockResolvedValue(makeMeeting({}));
    state.deleteMeeting.mockResolvedValue(undefined);
    const detail = render(
      await DashboardMeetingDetailPage({
        params: Promise.resolve({ id: "meeting-1" }),
      }),
    );
    await screen.findByRole("heading", { name: "Weekly sync" });

    fireEvent.click(screen.getByRole("button", { name: "Delete meeting" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Delete",
      }),
    );

    await waitFor(() =>
      expect(state.deleteMeeting).toHaveBeenCalledWith("meeting-1"),
    );
    detail.unmount();

    render(<DashboardMeetingsCalendarPage />);
    expect(
      await screen.findByRole("heading", { name: futureMonthLabel }),
    ).toBeInTheDocument();
  });
});
