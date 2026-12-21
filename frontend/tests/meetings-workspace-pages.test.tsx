import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import MeetingsNewPage from "@/app/(internal)/meetings/new/page";
import MeetingsDetailPage from "@/app/(internal)/meetings/[id]/page";
import MeetingsEditPage from "@/app/(internal)/meetings/[id]/edit/page";
import DashboardMeetingDetailPage from "@/app/(internal)/dashboard/meetings/[id]/page";
import DashboardNewMeetingPage from "@/app/(internal)/dashboard/meetings/new/page";
import { ApiError } from "@/lib/api/errors";
import type { Meeting } from "@/types/meetings";

const state = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  getMeeting: vi.fn(),
  getMeetingCalendarIcs: vi.fn(),
  getUserDirectory: vi.fn(),
  createMeeting: vi.fn(),
  updateMeeting: vi.fn(),
  deleteMeeting: vi.fn(),
  cancelMeeting: vi.fn(),
  checkMeetingConflicts: vi.fn(),
  success: vi.fn(),
  notifyError: vi.fn(),
  authEmail: "dosen@example.com" as string | null | undefined,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/meetings",
  useRouter: () => ({
    push: state.push,
    replace: state.replace,
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock("@/components/providers/auth-providers", () => ({
  useAuth: () => ({
    user: {
      id: "user-1",
      email: state.authEmail,
      role: "DOSEN",
      isActive: true,
    },
    status: "authenticated",
    isAuthenticated: true,
    logout: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/providers/toast-providers", () => ({
  useToast: () => ({ success: state.success, error: state.notifyError }),
}));

vi.mock("@/lib/api/meetings", () => ({
  getMeetings: vi.fn().mockResolvedValue([]),
  getMeetingCalendar: vi.fn().mockResolvedValue([]),
  getMeeting: state.getMeeting,
  getMeetingCalendarIcs: state.getMeetingCalendarIcs,
  getUserDirectory: state.getUserDirectory,
  createMeeting: state.createMeeting,
  updateMeeting: state.updateMeeting,
  deleteMeeting: state.deleteMeeting,
  cancelMeeting: state.cancelMeeting,
  checkMeetingConflicts: state.checkMeetingConflicts,
}));

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    _id: "m1",
    title: "Weekly sync",
    description: "Agenda",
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

function selectOption(label: string, option: string | RegExp) {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

function openPrimaryPics() {
  fireEvent.click(screen.getByRole("button", { name: "Primary PIC" }));
}

function selectPrimaryPic(email: string) {
  if (
    !screen.queryByRole("checkbox", { name: `Primary PIC: ${email}` })
  ) {
    openPrimaryPics();
  }
  fireEvent.click(
    screen.getByRole("checkbox", { name: `Primary PIC: ${email}` }),
  );
}

function openParticipants() {
  fireEvent.click(
    screen.getByRole("button", { name: "Internal participants" }),
  );
}

function pickTime(
  label: "Start time" | "End time",
  hour: string,
  minute: string,
) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  const dialog = screen.getByRole("dialog", { name: `${label} picker` });
  const hourWheel = within(dialog).getByRole("listbox", { name: "Hour" });
  const minuteWheel = within(dialog).getByRole("listbox", { name: "Minute" });
  fireEvent.click(within(hourWheel).getByRole("option", { name: hour }));
  fireEvent.click(within(minuteWheel).getByRole("option", { name: minute }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
}

function setTimeRange(start: string, end: string) {
  const [startHour, startMinute] = start.split(":");
  const [endHour, endMinute] = end.split(":");
  pickTime("Start time", startHour, startMinute);
  pickTime("End time", endHour, endMinute);
}

beforeEach(() => {
  vi.clearAllMocks();
  state.authEmail = "dosen@example.com";
  state.getUserDirectory.mockResolvedValue([
    { id: "user-2", email: "other@example.com", role: "DOSEN" },
    { id: "user-3", email: "third@example.com", role: "DOSEN" },
    { id: "user-4", email: "fourth@example.com", role: "ADMIN" },
    { id: "user-5", email: "alumni@example.com", role: "ALUMNI" },
    {
      id: "user-6",
      email: "associate@example.com",
      role: "ALUMNI",
      researchAssociate: true,
    },
  ]);
  state.checkMeetingConflicts.mockResolvedValue([]);
  state.getMeeting.mockResolvedValue(makeMeeting());
  state.getMeetingCalendarIcs.mockResolvedValue(
    new Blob(["BEGIN:VCALENDAR"], { type: "text/calendar" }),
  );
});

describe("workspace create meeting page", () => {
  it("excludes plain alumni but lists Research Associate alumni in selectors", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );

    await screen.findByRole("heading", { name: "Schedule meeting" });
    openPrimaryPics();
    expect(
      screen.queryByRole("checkbox", {
        name: "Primary PIC: alumni@example.com",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: "Primary PIC: other@example.com",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: "Primary PIC: associate@example.com",
      }),
    ).toBeInTheDocument();
    openParticipants();
    expect(
      screen.queryByRole("checkbox", {
        name: "Participant: alumni@example.com",
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: associate@example.com",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    ).toBeInTheDocument();
  });

  it("keeps the calendar date query parameter when opening the workspace form", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Schedule meeting" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Date" })).toHaveTextContent(
      "Mar 4, 2031",
    );
    expect(screen.getByRole("link", { name: "← Meetings" })).toHaveAttribute(
      "href",
      "/meetings",
    );
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/meetings",
    );
  });

  it("picks a date from the custom calendar", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    const dateTrigger = screen.getByRole("button", { name: "Date" });
    fireEvent.click(dateTrigger);

    const dialog = screen.getByRole("dialog", { name: "Date calendar" });
    expect(within(dialog).getByText("March 2031")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", {
        name: /March 4, 2031/,
      }),
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(within(dialog).getByRole("button", { name: "Next month" }));
    expect(within(dialog).getByText("April 2031")).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: /April 10, 2031/ }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Date calendar" }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Date" })).toHaveTextContent(
      "Apr 10, 2031",
    );
  });

  it("closes the custom calendar with Escape", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    const dateTrigger = screen.getByRole("button", { name: "Date" });
    fireEvent.click(dateTrigger);
    expect(
      screen.getByRole("dialog", { name: "Date calendar" }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Date calendar" }),
      ).not.toBeInTheDocument(),
    );
    expect(dateTrigger).toHaveFocus();
    expect(dateTrigger).toHaveTextContent("Mar 4, 2031");
  });

  it("creates the meeting and lands on the workspace detail route", async () => {
    state.createMeeting.mockResolvedValue({
      meeting: makeMeeting({ _id: "new-1" }),
      conflicts: [],
    });

    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });
    selectPrimaryPic("other@example.com");

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Planning sync" },
    });
    fireEvent.change(screen.getByLabelText("Client or organization (optional)"), {
      target: { value: "Planning Client" },
    });
    selectOption("Mode", "Offline");
    fireEvent.change(screen.getByLabelText("Physical location"), {
      target: { value: "Planning Room" },
    });
    fireEvent.change(screen.getByLabelText("Meeting Link (optional)"), {
      target: { value: "https://meet.google.com/planning-room" },
    });
    setTimeRange("09:00", "10:00");

    fireEvent.click(
      screen.getByRole("button", { name: "Internal participants" }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));

    await waitFor(() => expect(state.createMeeting).toHaveBeenCalledTimes(1));
    expect(state.createMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        clientName: "Planning Client",
        mode: "OFFLINE",
        location: "Planning Room",
        meetingLink: "https://meet.google.com/planning-room",
        primaryPicId: "user-2",
        primaryPicIds: ["user-2"],
        picIds: ["user-2"],
        participantIds: ["user-2"],
        startAt: new Date(2031, 2, 4, 9, 0).toISOString(),
        endAt: new Date(2031, 2, 4, 10, 0).toISOString(),
      }),
    );
    expect(state.createMeeting).not.toHaveBeenCalledWith(
      expect.objectContaining({ additionalReminderEmails: expect.anything() }),
    );
    expect(state.push).toHaveBeenCalledWith("/meetings/new-1");
  });

  it("creates a meeting with multiple primary PICs", async () => {
    state.createMeeting.mockResolvedValue({
      meeting: makeMeeting({ _id: "new-multi" }),
      conflicts: [],
    });

    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    selectPrimaryPic("other@example.com");
    selectPrimaryPic("third@example.com");
    expect(
      screen.getByRole("button", { name: "Primary PIC" }),
    ).toHaveTextContent("2 selected");

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Multi PIC sync" },
    });
    selectOption("Mode", "Offline");
    fireEvent.change(screen.getByLabelText("Physical location"), {
      target: { value: "Room 2" },
    });
    setTimeRange("09:00", "10:00");

    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));

    await waitFor(() => expect(state.createMeeting).toHaveBeenCalledTimes(1));
    expect(state.createMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        primaryPicId: "user-2",
        primaryPicIds: ["user-2", "user-3"],
        picIds: ["user-2", "user-3"],
      }),
    );
  });

  it("shows a live duration and blocks an end time before the start", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Duration check" },
    });
    fireEvent.change(screen.getByLabelText("Client or organization (optional)"), {
      target: { value: "Duration Client" },
    });
    selectOption("Mode", "Offline");
    fireEvent.change(screen.getByLabelText("Physical location"), {
      target: { value: "Room" },
    });
    setTimeRange("09:00", "10:30");

    expect(screen.getByText(/Duration:/)).toHaveTextContent("1h 30m");

    pickTime("End time", "08", "00");

    expect(screen.getByRole("alert")).toHaveTextContent(
      "End time must be after start time.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));
    expect(state.notifyError).toHaveBeenCalledWith(
      "End time must be after start time.",
    );
    expect(state.createMeeting).not.toHaveBeenCalled();
  });

  it("does not render attachment or additional PIC controls", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    expect(screen.queryByText("Attachments")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Add documents")).not.toBeInTheDocument();
    expect(screen.queryByText("Additional PICs")).not.toBeInTheDocument();
  });

  it("opens the internal participants multi-select and toggles rows without closing", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    const trigger = screen.getByRole("button", {
      name: "Internal participants",
    });
    expect(trigger).toHaveTextContent("Select internal participants");
    expect(
      screen.queryByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    ).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const other = screen.getByRole("checkbox", {
      name: "Participant: other@example.com",
    });
    const third = screen.getByRole("checkbox", {
      name: "Participant: third@example.com",
    });
    expect(other).toHaveClass("sr-only");
    expect(other.parentElement?.querySelector("svg")).not.toBeNull();

    fireEvent.click(other);
    fireEvent.click(third);

    expect(other).toBeChecked();
    expect(third).toBeChecked();
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: fourth@example.com",
      }),
    ).toBeInTheDocument();
    expect(trigger).toHaveTextContent("2 selected");

    fireEvent.mouseDown(document.body);
    await waitFor(() =>
      expect(
        screen.queryByRole("checkbox", {
          name: "Participant: other@example.com",
        }),
      ).not.toBeInTheDocument(),
    );

    fireEvent.click(trigger);
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    ).toBeChecked();
    expect(trigger).toHaveTextContent("2 selected");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("checkbox", {
          name: "Participant: other@example.com",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(trigger).toHaveFocus();
  });

  it("keeps the participant panel open across five or more selections", async () => {
    state.getUserDirectory.mockResolvedValue(
      Array.from({ length: 6 }, (_, index) => ({
        id: `user-${index + 2}`,
        email: `member${index + 1}@example.com`,
        role: "DOSEN",
      })),
    );

    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    const trigger = screen.getByRole("button", {
      name: "Internal participants",
    });
    fireEvent.click(trigger);

    for (let index = 1; index <= 5; index += 1) {
      const checkbox = screen.getByRole("checkbox", {
        name: `Participant: member${index}@example.com`,
      });
      fireEvent.mouseDown(checkbox);
      fireEvent.click(checkbox);
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      expect(
        screen.getByRole("group", { name: "Internal participants" }),
      ).toBeInTheDocument();
    }

    expect(trigger).toHaveTextContent("5 selected");
  });

  it("adds manual participant emails without submitting the parent form", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });
    openParticipants();

    const manualInput = screen.getByLabelText("Manual participant email");

    fireEvent.change(manualInput, { target: { value: " Guest@Rams.Test " } });
    fireEvent.keyDown(manualInput, { key: "Enter" });
    expect(screen.getByText("guest@rams.test")).toBeInTheDocument();
    expect(state.createMeeting).not.toHaveBeenCalled();

    fireEvent.change(manualInput, {
      target: { value: "guest@rams.test" },
    });
    fireEvent.keyDown(manualInput, { key: "Enter" });
    expect(
      screen.getByText("That participant is already added."),
    ).toBeInTheDocument();

    fireEvent.change(manualInput, { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(
      screen.getByText("Enter a valid email address."),
    ).toBeInTheDocument();

    fireEvent.change(manualInput, {
      target: { value: "other@example.com" },
    });
    fireEvent.keyDown(manualInput, { key: "Enter" });
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    ).toBeChecked();
    expect(state.createMeeting).not.toHaveBeenCalled();
  });

  it("selects only the filtered participants and toggles the count label", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });
    openParticipants();

    const search = screen.getByLabelText("Search internal participants");
    fireEvent.change(search, { target: { value: "third" } });

    fireEvent.click(screen.getByRole("button", { name: "Select all (1)" }));
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: third@example.com",
      }),
    ).toBeChecked();
    expect(
      screen.getByRole("button", { name: "Deselect all (1)" }),
    ).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "" } });
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: fourth@example.com",
      }),
    ).not.toBeChecked();

    fireEvent.change(search, { target: { value: "third" } });
    fireEvent.click(screen.getByRole("button", { name: "Deselect all (1)" }));
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: third@example.com",
      }),
    ).not.toBeChecked();
  });

  it("places the internal participants multi-select beside the primary PIC", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    const peopleCard = screen
      .getByRole("heading", { name: "PIC & Internal participants" })
      .closest("section");
    expect(peopleCard).not.toBeNull();

    expect(
      within(peopleCard as HTMLElement).getByRole("button", {
        name: "Primary PIC",
      }),
    ).toHaveTextContent("Select primary PICs");
    const trigger = within(peopleCard as HTMLElement).getByRole("button", {
      name: "Internal participants",
    });
    expect(trigger).toHaveTextContent("Select internal participants");
    expect(
      within(peopleCard as HTMLElement).queryByLabelText(
        "Additional reminder emails",
      ),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole("heading", { name: "Participants" }),
    ).not.toBeInTheDocument();

    fireEvent.click(trigger);
    const panel = screen.getByRole("group", { name: "Internal participants" });
    expect(within(panel).getByText("other@example.com")).toBeInTheDocument();
    expect(within(panel).queryByText("ADMIN")).not.toBeInTheDocument();
    expect(within(panel).queryByText("DOSEN")).not.toBeInTheDocument();
  });

  it("lays out the meeting details in a compact, balanced grid", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    const dateTrigger = screen.getByRole("button", { name: "Date" });
    const timeRow = dateTrigger.parentElement?.parentElement
      ?.parentElement as HTMLElement;
    expect(timeRow).toHaveClass("grid-cols-1", "md:grid-cols-3", "gap-4");

    const startTrigger = screen.getByRole("button", { name: "Start time" });
    const endTrigger = screen.getByRole("button", { name: "End time" });
    expect(timeRow).toContainElement(startTrigger);
    expect(timeRow).toContainElement(endTrigger);
    expect(startTrigger).toHaveClass("min-h-[42px]");
    expect(endTrigger).toHaveClass("min-h-[42px]");
    expect(dateTrigger).toHaveClass("min-h-[42px]");
    expect(startTrigger).toHaveTextContent("Select start time");
    expect(endTrigger).toHaveTextContent("Select end time");

    const modeTrigger = screen.getByRole("combobox", { name: "Mode" });
    const modeField = modeTrigger.parentElement?.parentElement as HTMLElement;
    const modeRow = modeField.parentElement as HTMLElement;
    expect(modeRow).toHaveClass("grid-cols-1", "md:grid-cols-2", "gap-4");
    expect(modeRow).toContainElement(
      screen.getByLabelText("Meeting Link (optional)"),
    );

    expect(screen.getByLabelText("Description (optional)")).toHaveAttribute(
      "rows",
      "2",
    );

    const details = screen
      .getByRole("heading", { name: "Meeting details" })
      .closest("section");
    const footer = screen.getByRole("link", { name: "Cancel" })
      .parentElement as HTMLElement;
    expect(details).toContainElement(footer);
    expect(footer).toHaveClass("border-t", "justify-end");
    expect(
      within(footer).getByRole("button", { name: "Schedule meeting" }),
    ).toBeInTheDocument();

    expect(
      screen.queryByText(/selected separately below/i),
    ).not.toBeInTheDocument();
  });

  it("picks start and end times from the drum-roll wheels", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    pickTime("Start time", "07", "45");
    expect(
      screen.getByRole("button", { name: "Start time" }),
    ).toHaveTextContent("07:45");

    pickTime("End time", "09", "15");
    expect(screen.getByRole("button", { name: "End time" })).toHaveTextContent(
      "09:15",
    );
    expect(screen.getByText(/Duration:/)).toHaveTextContent("1h 30m");
  });

  it("syncs the time wheel selection from scroll position", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    fireEvent.click(screen.getByRole("button", { name: "Start time" }));
    const dialog = screen.getByRole("dialog", { name: "Start time picker" });
    const hourWheel = within(dialog).getByRole("listbox", { name: "Hour" });
    const minuteWheel = within(dialog).getByRole("listbox", { name: "Minute" });
    hourWheel.scrollTop = 6 * 40;
    fireEvent.scroll(hourWheel);
    minuteWheel.scrollTop = 25 * 40;
    fireEvent.scroll(minuteWheel);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));

    expect(
      screen.getByRole("button", { name: "Start time" }),
    ).toHaveTextContent("06:25");
  });

  it("cancels the time wheel without changing the selected time", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    const startTrigger = screen.getByRole("button", { name: "Start time" });
    fireEvent.click(startTrigger);
    let dialog = screen.getByRole("dialog", { name: "Start time picker" });
    fireEvent.click(
      within(within(dialog).getByRole("listbox", { name: "Hour" })).getByRole(
        "option",
        { name: "08" },
      ),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Start time picker" }),
      ).not.toBeInTheDocument(),
    );
    expect(startTrigger).toHaveTextContent("Select start time");

    fireEvent.click(startTrigger);
    dialog = screen.getByRole("dialog", { name: "Start time picker" });
    fireEvent.click(
      within(within(dialog).getByRole("listbox", { name: "Hour" })).getByRole(
        "option",
        { name: "08" },
      ),
    );
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Start time picker" }),
      ).not.toBeInTheDocument(),
    );
    expect(startTrigger).toHaveTextContent("Select start time");
    expect(startTrigger).toHaveFocus();
  });

  it("creates an online meeting with null location and a valid URL", async () => {
    state.createMeeting.mockResolvedValue({
      meeting: makeMeeting({ _id: "new-online" }),
      conflicts: [],
    });

    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });
    selectPrimaryPic("other@example.com");

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Online sync" },
    });
    fireEvent.change(screen.getByLabelText("Client or organization (optional)"), {
      target: { value: "Online Client" },
    });
    selectOption("Mode", "Online");
    fireEvent.change(screen.getByLabelText("Meeting Link"), {
      target: { value: "https://meet.google.com/online-sync" },
    });
    setTimeRange("09:00", "10:00");

    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));

    await waitFor(() => expect(state.createMeeting).toHaveBeenCalledTimes(1));
    expect(state.createMeeting).toHaveBeenCalledWith(
      expect.objectContaining({
        clientName: "Online Client",
        mode: "ONLINE",
        location: null,
        meetingLink: "https://meet.google.com/online-sync",
      }),
    );
  });

  it("creates without a client and sends null", async () => {
    state.createMeeting.mockResolvedValue({
      meeting: makeMeeting({ _id: "new-internal" }),
      conflicts: [],
    });

    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });
    selectPrimaryPic("other@example.com");

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Internal sync" },
    });
    selectOption("Mode", "Offline");
    fireEvent.change(screen.getByLabelText("Physical location"), {
      target: { value: "Room" },
    });
    setTimeRange("09:00", "10:00");
    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));

    await waitFor(() => expect(state.createMeeting).toHaveBeenCalledTimes(1));
    expect(state.createMeeting).toHaveBeenCalledWith(
      expect.objectContaining({ clientName: null }),
    );
  });

  it("requires a location for offline meetings", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Offline without room" },
    });
    fireEvent.change(screen.getByLabelText("Client or organization (optional)"), {
      target: { value: "Client" },
    });
    selectOption("Mode", "Offline");
    setTimeRange("00:00", "00:00");
    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));

    expect(state.notifyError).toHaveBeenCalledWith(
      "A physical location is required for offline meetings.",
    );
    expect(state.createMeeting).not.toHaveBeenCalled();
  });

  it("requires a URL for online meetings", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Online without URL" },
    });
    fireEvent.change(screen.getByLabelText("Client or organization (optional)"), {
      target: { value: "Client" },
    });
    selectOption("Mode", "Online");
    setTimeRange("09:00", "10:00");
    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));

    expect(state.notifyError).toHaveBeenCalledWith(
      "A meeting link is required for online meetings.",
    );
    expect(state.createMeeting).not.toHaveBeenCalled();
  });

  it("rejects a non-HTTP meeting link", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Invalid URL" },
    });
    fireEvent.change(screen.getByLabelText("Client or organization (optional)"), {
      target: { value: "Client" },
    });
    selectOption("Mode", "Online");
    fireEvent.change(screen.getByLabelText("Meeting Link"), {
      target: { value: "ftp://example.com/meeting" },
    });
    setTimeRange("09:00", "10:00");
    fireEvent.click(screen.getByRole("button", { name: "Schedule meeting" }));

    expect(state.notifyError).toHaveBeenCalledWith(
      "Enter a valid HTTP(S) meeting link.",
    );
    expect(state.createMeeting).not.toHaveBeenCalled();
  });

  it("switches conditional fields immediately when mode changes", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    expect(
      screen.queryByLabelText("Physical location"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByLabelText("Meeting Link (optional)"),
    ).toBeInTheDocument();

    selectOption("Mode", "Offline");
    expect(screen.getByLabelText("Physical location")).toBeInTheDocument();
    expect(
      screen.getByLabelText("Meeting Link (optional)"),
    ).toBeInTheDocument();

    selectOption("Mode", "Online");
    expect(
      screen.queryByLabelText("Physical location"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Meeting Link")).toBeInTheDocument();
  });

  it("does not render removed external participant controls", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add external participant" }),
    ).not.toBeInTheDocument();
  });

  it("shows detected conflicts without blocking the save", async () => {
    state.checkMeetingConflicts.mockResolvedValue([
      {
        busy: false,
        _id: "other",
        title: "Overlapping sync",
        startAt: "2031-03-04T09:30:00.000Z",
        endAt: "2031-03-04T10:30:00.000Z",
        participants: [],
      },
    ]);

    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    setTimeRange("09:00", "10:00");

    expect(
      await screen.findByText("Overlapping sync", {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/You can still save if this is intentional/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Schedule meeting" }),
    ).toBeEnabled();
  });
});

describe("workspace recurring meeting creation", () => {
  it("shows the repeat selector with a live weekly preview", async () => {
    render(
      await MeetingsNewPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );
    await screen.findByRole("heading", { name: "Schedule meeting" });

    expect(
      screen.getByRole("combobox", { name: "Repeat" }),
    ).toBeInTheDocument();

    setTimeRange("09:00", "10:00");
    selectOption("Repeat", "Weekly");

    expect(screen.getByRole("button", { name: "Repeat until" })).toHaveTextContent(
      "Apr 1, 2031",
    );
    expect(await screen.findByText(/^Creates/)).toHaveTextContent(
      "Creates 5 weekly meetings from Mar 4, 2031 to Apr 1, 2031.",
    );
  });

  it("keeps the repeat generator out of the edit form", async () => {
    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));

    await screen.findByRole("heading", { name: "Edit meeting" });
    expect(
      screen.queryByRole("combobox", { name: "Repeat" }),
    ).not.toBeInTheDocument();
  });
});

describe("workspace edit meeting page", () => {
  it("hydrates the form and participant selection from the API", async () => {
    state.getUserDirectory.mockResolvedValue([
      { id: "user-2", email: "other@example.com", role: "DOSEN" },
    ]);
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        isOrganizer: true,
        participantIds: ["user-2"],
        participants: [
          { id: "user-2", email: "other@example.com", role: "DOSEN" },
        ],
      }),
    );

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));

    expect(
      await screen.findByRole("heading", { name: "Edit meeting" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Title Meeting")).toHaveValue("Weekly sync");
    expect(screen.getByLabelText("Client or organization (optional)")).toHaveValue(
      "RAMS Test Client",
    );
    expect(screen.getByRole("combobox", { name: "Mode" })).toHaveTextContent(
      "Offline",
    );
    expect(screen.getByLabelText("Physical location")).toHaveValue(
      "RAMS Meeting Room",
    );
    openParticipants();
    expect(
      screen.getByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    ).toBeChecked();
    expect(screen.queryByText("Delegation")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Add internal delegate" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "← Back to meeting" }),
    ).toHaveAttribute("href", "/meetings/m1");
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/meetings/m1",
    );
  });

  it("hydrates a legacy primaryPicId into the multi-PIC selector", async () => {
    state.getUserDirectory.mockResolvedValue([
      { id: "user-2", email: "other@example.com", role: "DOSEN" },
      { id: "user-3", email: "third@example.com", role: "DOSEN" },
    ]);
    state.getMeeting.mockResolvedValue(
      makeMeeting({ primaryPicId: "user-2" }),
    );
    state.updateMeeting.mockResolvedValue({
      meeting: makeMeeting(),
      conflicts: [],
    });

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    expect(
      screen.getByRole("button", { name: "Primary PIC" }),
    ).toHaveTextContent("1 selected");
    openPrimaryPics();
    expect(
      screen.getByRole("checkbox", {
        name: "Primary PIC: other@example.com",
      }),
    ).toBeChecked();

    selectPrimaryPic("third@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(state.updateMeeting).toHaveBeenCalledTimes(1));
    expect(state.updateMeeting).toHaveBeenCalledWith(
      "m1",
      expect.objectContaining({
        primaryPicId: "user-2",
        primaryPicIds: ["user-2", "user-3"],
        picIds: ["user-2", "user-3"],
      }),
    );
  });

  it("updates the meeting with participant changes and routes back to the workspace detail", async () => {
    state.getUserDirectory.mockResolvedValue([
      { id: "user-2", email: "other@example.com", role: "DOSEN" },
    ]);
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        participantIds: ["user-2"],
        participants: [
          { id: "user-2", email: "other@example.com", role: "DOSEN" },
        ],
      }),
    );
    state.updateMeeting.mockResolvedValue({
      meeting: makeMeeting({ participantIds: [] }),
      conflicts: [],
    });

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    openParticipants();
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Participant: other@example.com",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(state.updateMeeting).toHaveBeenCalledWith(
        "m1",
        expect.objectContaining({
          participantIds: [],
          expectedUpdatedAt: "2031-02-01T00:00:00.000Z",
        }),
      ),
    );
    expect(state.push).toHaveBeenCalledWith("/meetings/m1");
  });

  it("edits an existing offline meeting without losing conditional fields", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        title: "Offline meeting",
        clientName: "Offline Client",
        mode: "OFFLINE",
        location: "Offline Room",
        participantIds: ["user-2"],
      }),
    );
    state.updateMeeting.mockResolvedValue({
      meeting: makeMeeting({ title: "Offline meeting updated" }),
      conflicts: [],
    });

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Offline meeting updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(state.updateMeeting).toHaveBeenCalledTimes(1));
    expect(state.updateMeeting).toHaveBeenCalledWith(
      "m1",
      expect.objectContaining({
        title: "Offline meeting updated",
        clientName: "Offline Client",
        mode: "OFFLINE",
        location: "Offline Room",
        meetingLink: null,
        participantIds: ["user-2"],
      }),
    );
  });

  it("edits an existing online meeting with null location", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        title: "Online meeting",
        clientName: "Online Client",
        mode: "ONLINE",
        location: null,
        meetingLink: "https://meet.google.com/existing-online",
      }),
    );
    state.updateMeeting.mockResolvedValue({
      meeting: makeMeeting({ title: "Online meeting updated" }),
      conflicts: [],
    });

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    expect(
      screen.queryByLabelText("Physical location"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Meeting Link")).toHaveValue(
      "https://meet.google.com/existing-online",
    );
    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Online meeting updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(state.updateMeeting).toHaveBeenCalledTimes(1));
    expect(state.updateMeeting).toHaveBeenCalledWith(
      "m1",
      expect.objectContaining({
        title: "Online meeting updated",
        clientName: "Online Client",
        mode: "ONLINE",
        location: null,
        meetingLink: "https://meet.google.com/existing-online",
      }),
    );
  });

  it("preserves legacy meetings without inventing a mode", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        title: "Legacy meeting",
        clientName: null,
        mode: null,
        location: null,
        meetingLink: "https://meet.google.com/legacy-form",
        participantIds: ["user-2"],
      }),
    );
    state.updateMeeting.mockResolvedValue({
      meeting: makeMeeting({ title: "Legacy meeting updated" }),
      conflicts: [],
    });

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    expect(screen.getByRole("combobox", { name: "Mode" })).toHaveTextContent(
      "Not specified (legacy)",
    );
    expect(
      screen.getByLabelText("Client or organization (optional)"),
    ).toHaveValue("");
    expect(
      screen.queryByLabelText("Physical location"),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Meeting Link (optional)")).toHaveValue(
      "https://meet.google.com/legacy-form",
    );

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "Legacy meeting updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(state.updateMeeting).toHaveBeenCalledTimes(1));
    const payload = state.updateMeeting.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(payload).toEqual(
      expect.objectContaining({
        title: "Legacy meeting updated",
        participantIds: ["user-2"],
      }),
    );
    expect(payload).not.toHaveProperty("mode");
    expect(payload).not.toHaveProperty("location");
    expect(payload).toHaveProperty(
      "meetingLink",
      "https://meet.google.com/legacy-form",
    );
    expect(payload).not.toHaveProperty("clientName");
  });

  it("requires conditional fields when a legacy meeting selects a mode", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        title: "Legacy mode selection",
        clientName: null,
        mode: null,
        location: null,
        meetingLink: "https://meet.google.com/legacy-mode",
      }),
    );

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    selectOption("Mode", "Offline");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(state.notifyError).toHaveBeenCalledWith(
      "A physical location is required for offline meetings.",
    );
    expect(state.updateMeeting).not.toHaveBeenCalled();
  });

  it("allows the assigned primary PIC to open and save the edit form", async () => {
    state.getUserDirectory.mockResolvedValue([
      { id: "user-1", email: "dosen@example.com", role: "DOSEN" },
    ]);
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        canEdit: false,
        createdBy: { id: "user-2", email: "other@example.com", role: "DOSEN" },
        primaryPicId: "user-1",
        primaryPicIds: ["user-1"],
      }),
    );
    state.updateMeeting.mockResolvedValue({
      meeting: makeMeeting(),
      conflicts: [],
    });

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    fireEvent.change(screen.getByLabelText("Title Meeting"), {
      target: { value: "PIC updated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(state.updateMeeting).toHaveBeenCalledWith(
        "m1",
        expect.objectContaining({ title: "PIC updated" }),
      ),
    );
    expect(state.push).toHaveBeenCalledWith("/meetings/m1");
  });

  it("returns to the meeting detail when an update is forbidden", async () => {
    state.getMeeting.mockResolvedValue(makeMeeting());
    state.updateMeeting.mockRejectedValue(
      new ApiError("You cannot change this meeting", 403),
    );

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Edit meeting" });

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(state.notifyError).toHaveBeenCalledWith(
        "You cannot change this meeting",
      ),
    );
    expect(state.replace).toHaveBeenCalledWith("/meetings/m1");
  });
});

describe("workspace meeting detail page", () => {
  it("renders details and workspace edit navigation", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        participants: [
          {
            id: "user-2",
            displayName: "Internal colleague",
            email: "colleague@example.com",
            role: "DOSEN",
          },
        ],
        participantIds: ["user-2"],
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));

    expect(
      await screen.findByRole("heading", { name: "Weekly sync" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Meetings" })).toHaveAttribute(
      "href",
      "/meetings",
    );
    expect(screen.getByRole("link", { name: "Edit meeting" })).toHaveAttribute(
      "href",
      "/meetings/m1/edit",
    );
    expect(screen.getByText("Internal colleague")).toBeInTheDocument();
    expect(screen.queryByText("External participants")).not.toBeInTheDocument();
    expect(screen.queryByText("Attachments")).not.toBeInTheDocument();
    expect(screen.queryByText("Additional PICs")).not.toBeInTheDocument();
  });

  it("offers compact Google, Outlook, and .ics add-to-calendar actions", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        title: "Add to calendar sync",
        description: "Discuss milestones",
        mode: "ONLINE",
        meetingLink: "https://meet.google.com/add-calendar",
        location: null,
        startAt: "2031-03-04T02:00:00.000Z",
        endAt: "2031-03-04T03:30:00.000Z",
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Add to calendar sync" });

    const trigger = screen.getByRole("button", { name: "Add to calendar" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const google = screen.getByRole("menuitem", { name: "Google Calendar" });
    const googleUrl = new URL(google.getAttribute("href") ?? "");
    expect(googleUrl.origin).toBe("https://calendar.google.com");
    expect(googleUrl.searchParams.get("text")).toBe("Add to calendar sync");
    expect(googleUrl.searchParams.get("dates")).toBe(
      "20310304T020000Z/20310304T033000Z",
    );
    expect(googleUrl.searchParams.get("location")).toBe(
      "https://meet.google.com/add-calendar",
    );
    expect(googleUrl.searchParams.has("authuser")).toBe(false);

    const outlookWork = screen.getByRole("menuitem", {
      name: "Outlook (Work / ITS)",
    });
    const outlookWorkUrl = new URL(outlookWork.getAttribute("href") ?? "");
    expect(outlookWorkUrl.origin).toBe("https://outlook.office.com");
    expect(outlookWorkUrl.pathname).toBe("/calendar/0/deeplink/compose");

    const outlookPersonal = screen.getByRole("menuitem", {
      name: "Outlook (Personal)",
    });
    const outlookPersonalUrl = new URL(
      outlookPersonal.getAttribute("href") ?? "",
    );
    expect(outlookPersonalUrl.origin).toBe("https://outlook.live.com");
    expect(outlookPersonalUrl.pathname).toBe(
      "/calendar/0/deeplink/compose",
    );
    expect(outlookPersonalUrl.search).toBe(outlookWorkUrl.search);

    for (const outlookUrl of [outlookWorkUrl, outlookPersonalUrl]) {
      expect(outlookUrl.searchParams.get("subject")).toBe(
        "Add to calendar sync",
      );
      expect(outlookUrl.searchParams.get("startdt")).toBe(
        "2031-03-04T02:00:00.000Z",
      );
      expect(outlookUrl.searchParams.get("enddt")).toBe(
        "2031-03-04T03:30:00.000Z",
      );
    }
    expect(
      screen.getByRole("menuitem", { name: "Download .ics" }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(trigger).toHaveAttribute("aria-expanded", "false"),
    );
    expect(
      screen.queryByRole("menu", { name: "Add to calendar options" }),
    ).not.toBeInTheDocument();
  });

  it("adds the authenticated Gmail address as a Google Calendar authuser hint", async () => {
    state.authEmail = "  rams.user@gmail.com  ";
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        title: "Gmail calendar sync",
        startAt: "2031-03-04T02:00:00.000Z",
        endAt: "2031-03-04T03:30:00.000Z",
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Gmail calendar sync" });

    fireEvent.click(screen.getByRole("button", { name: "Add to calendar" }));

    const google = screen.getByRole("menuitem", { name: "Google Calendar" });
    const googleHref = google.getAttribute("href") ?? "";
    const googleUrl = new URL(googleHref);
    expect(googleUrl.searchParams.get("authuser")).toBe("rams.user@gmail.com");
    expect(googleHref).toContain("&authuser=rams.user%40gmail.com");

    const outlookWork = screen.getByRole("menuitem", {
      name: "Outlook (Work / ITS)",
    });
    const outlookPersonal = screen.getByRole("menuitem", {
      name: "Outlook (Personal)",
    });
    expect(
      new URL(outlookWork.getAttribute("href") ?? "").searchParams.has(
        "authuser",
      ),
    ).toBe(false);
    expect(
      new URL(outlookPersonal.getAttribute("href") ?? "").searchParams.has(
        "authuser",
      ),
    ).toBe(false);
  });

  it("downloads the authenticated .ics file with a stable filename", async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => "blob:calendar-ics");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      render(
        await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }),
      );
      await screen.findByRole("heading", { name: "Weekly sync" });

      fireEvent.click(screen.getByRole("button", { name: "Add to calendar" }));
      fireEvent.click(
        screen.getByRole("menuitem", { name: "Download .ics" }),
      );

      await waitFor(() =>
        expect(state.getMeetingCalendarIcs).toHaveBeenCalledWith("m1"),
      );
      await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:calendar-ics");
      const anchor = clickSpy.mock.instances[0] as unknown as HTMLAnchorElement;
      expect(anchor.download).toBe("rams-meeting-m1.ics");
    } finally {
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        writable: true,
        value: originalCreateObjectURL,
      });
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        writable: true,
        value: originalRevokeObjectURL,
      });
    }
  });

  it("highlights the authorized detail title and shows the involvement badge", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({ involvesHighlightedUser: true }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));

    const heading = await screen.findByRole("heading", { name: "Weekly sync" });
    expect(heading).toHaveClass("text-[var(--rams-red)]");
    expect(screen.getByText("Involves Pak Dhimas")).toBeInTheDocument();
  });

  it("renders an offline meeting with client, mode, location, and no online link", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        mode: "OFFLINE",
        clientName: "Offline Client",
        location: "Meeting Room A",
        meetingLink: "https://meet.google.com/must-not-render",
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));

    expect(
      await screen.findByRole("heading", { name: "Weekly sync" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Offline Client")).toBeInTheDocument();
    expect(screen.getByLabelText("Offline meeting")).toBeInTheDocument();
    expect(screen.getByText("Meeting Room A")).toBeInTheDocument();
    expect(screen.queryByText("Visibility")).not.toBeInTheDocument();
    expect(screen.getByText("Meeting link")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /meet\.google\.com\/must-not-render/ }),
    ).toHaveAttribute("href", "https://meet.google.com/must-not-render");
    expect(
      screen.queryByRole("link", { name: "Join meeting" }),
    ).not.toBeInTheDocument();
  });

  it("renders an online meeting with a safe join link and no physical location", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        mode: "ONLINE",
        clientName: "Remote Client",
        location: "Ignored physical room",
        meetingLink: "https://meet.google.com/online-room",
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));

    await screen.findByRole("heading", { name: "Weekly sync" });
    expect(screen.getByLabelText("Online meeting")).toBeInTheDocument();
    expect(screen.getByText("Remote Client")).toBeInTheDocument();
    expect(screen.queryByText("Physical location")).not.toBeInTheDocument();
    expect(screen.queryByText("Ignored physical room")).not.toBeInTheDocument();

    const joinLink = screen.getByRole("link", { name: "Join meeting" });
    expect(joinLink).toHaveAttribute(
      "href",
      "https://meet.google.com/online-room",
    );
    expect(joinLink).toHaveAttribute("target", "_blank");
    expect(joinLink).toHaveAttribute("rel", "noopener noreferrer");

    expect(
      screen.getByRole("link", { name: /meet\.google\.com\/online-room/ }),
    ).toHaveAttribute("href", "https://meet.google.com/online-room");
  });

  it("renders a legacy meeting without inferring a mode from the meeting link", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        mode: null,
        clientName: null,
        location: null,
        meetingLink: "https://meet.google.com/legacy-link",
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));

    await screen.findByRole("heading", { name: "Weekly sync" });
    expect(
      screen.getByLabelText("Meeting mode not specified"),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Online meeting")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Offline meeting")).not.toBeInTheDocument();
    expect(screen.getAllByText("Not specified").length).toBeGreaterThan(1);
    expect(
      screen.queryByRole("link", { name: "Join meeting" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /meet\.google\.com\/legacy-link/ }),
    ).toHaveAttribute("href", "https://meet.google.com/legacy-link");
  });

  it("refreshes the meeting when cancellation reports that it already ended", async () => {
    const now = Date.now();
    state.getMeeting
      .mockResolvedValueOnce(
        makeMeeting({
          canEdit: true,
          startAt: new Date(now + 60 * 60 * 1000).toISOString(),
          endAt: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
        }),
      )
      .mockResolvedValueOnce(
        makeMeeting({
          canEdit: true,
          startAt: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
          endAt: new Date(now - 60 * 60 * 1000).toISOString(),
        }),
      );
    state.cancelMeeting.mockRejectedValue(
      new ApiError("Meeting has already ended and cannot be cancelled.", 409, {
        code: "MEETING_ALREADY_ENDED",
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    fireEvent.click(screen.getByRole("button", { name: "Cancel meeting" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm cancellation" }),
    );

    await waitFor(() =>
      expect(state.notifyError).toHaveBeenCalledWith(
        "Meeting has already ended and cannot be cancelled.",
      ),
    );
    await waitFor(() => expect(state.getMeeting).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Cancel meeting" }),
      ).not.toBeInTheDocument(),
    );
  });

  it("allows the organizer to cancel explicitly", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({ status: "UPCOMING", canEdit: true }),
    );
    state.cancelMeeting.mockResolvedValue(
      makeMeeting({
        status: "CANCELLED",
        cancelledAt: "2031-02-02T00:00:00.000Z",
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    expect(screen.queryByText("Audit history")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel meeting" }));
    expect(
      screen.getByRole("dialog", { name: "Cancel this meeting?" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm cancellation" }),
    );

    await waitFor(() =>
      expect(state.cancelMeeting).toHaveBeenCalledWith("m1", ""),
    );
    expect(state.success).toHaveBeenCalledWith("Meeting cancelled.");
  });

  it.each([
    {
      label: "UPCOMING",
      status: "UPCOMING" as const,
      startOffset: 60 * 60 * 1000,
      endOffset: 2 * 60 * 60 * 1000,
    },
    {
      label: "ONGOING",
      status: "ONGOING" as const,
      startOffset: -60 * 60 * 1000,
      endOffset: 60 * 60 * 1000,
    },
    {
      label: "PAST",
      status: "UPCOMING" as const,
      startOffset: -2 * 60 * 60 * 1000,
      endOffset: -60 * 60 * 1000,
    },
    {
      label: "CANCELLED",
      status: "CANCELLED" as const,
      startOffset: 60 * 60 * 1000,
      endOffset: 2 * 60 * 60 * 1000,
      cancelledAt: "2031-02-02T00:00:00.000Z",
    },
  ])("shows cancellation only for $label meetings", async (testCase) => {
    const now = Date.now();
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        status: testCase.status,
        startAt: new Date(now + testCase.startOffset).toISOString(),
        endAt: new Date(now + testCase.endOffset).toISOString(),
        cancelledAt: testCase.cancelledAt ?? null,
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    const cancelButton = screen.queryByRole("button", {
      name: "Cancel meeting",
    });
    if (testCase.label === "UPCOMING" || testCase.label === "ONGOING") {
      expect(cancelButton).toBeInTheDocument();
    } else {
      expect(cancelButton).not.toBeInTheDocument();
    }
  });

  it("does not render removed delegation or guest management controls", async () => {
    state.getMeeting.mockResolvedValue(makeMeeting({ isOrganizer: true }));

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    expect(screen.queryByText("Delegation")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Add internal delegate" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Guest invitations")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create guest invitation" }),
    ).not.toBeInTheDocument();
  });

  it("deletes the meeting and returns to the workspace root", async () => {
    state.deleteMeeting.mockResolvedValue(undefined);

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    fireEvent.click(screen.getByRole("button", { name: "Delete meeting" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(state.deleteMeeting).toHaveBeenCalledWith("m1"));
    expect(state.push).toHaveBeenCalledWith("/meetings");
  });

  it("offers single and series deletion for a recurring meeting", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        recurrenceGroupId: "group-1",
        recurrenceRule: { frequency: "WEEKLY", until: "2031-04-01" },
      }),
    );
    state.deleteMeeting.mockResolvedValue(undefined);

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    expect(screen.getAllByText("Repeats weekly").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Delete meeting" }));
    const dialog = screen.getByRole("dialog", {
      name: "Delete recurring meeting?",
    });
    expect(
      within(dialog).getByRole("button", { name: "Delete this meeting only" }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete entire series" }),
    );

    await waitFor(() =>
      expect(state.deleteMeeting).toHaveBeenCalledWith("m1", "series"),
    );
    expect(state.success).toHaveBeenCalledWith("Recurring series deleted.");
    expect(state.push).toHaveBeenCalledWith("/meetings");
  });

  it("deletes only the selected meeting from a recurring series", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        recurrenceGroupId: "group-1",
        recurrenceRule: { frequency: "MONTHLY", until: "2031-06-01" },
      }),
    );
    state.deleteMeeting.mockResolvedValue(undefined);

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    fireEvent.click(screen.getByRole("button", { name: "Delete meeting" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Delete this meeting only" }),
    );

    await waitFor(() =>
      expect(state.deleteMeeting).toHaveBeenCalledWith("m1"),
    );
    expect(state.success).toHaveBeenCalledWith("Meeting deleted.");
  });

  it("hides edit and delete actions when the viewer cannot modify the meeting", async () => {
    state.getMeeting.mockResolvedValue(makeMeeting({ canEdit: false }));

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    expect(
      screen.queryByRole("link", { name: "Edit meeting" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Delete meeting" }),
    ).not.toBeInTheDocument();
  });

  it("shows edit but not delete to the assigned primary PIC", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        canEdit: false,
        createdBy: { id: "user-2", email: "other@example.com", role: "DOSEN" },
        primaryPicId: "user-1",
        primaryPicIds: ["user-1"],
      }),
    );

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));
    await screen.findByRole("heading", { name: "Weekly sync" });

    expect(screen.getByRole("link", { name: "Edit meeting" })).toHaveAttribute(
      "href",
      "/meetings/m1/edit",
    );
    expect(
      screen.queryByRole("button", { name: "Delete meeting" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cancel meeting" }),
    ).not.toBeInTheDocument();
  });

  it("shows a permission error when an unauthorized user opens the edit form", async () => {
    state.getMeeting.mockResolvedValue(
      makeMeeting({
        canEdit: false,
        createdBy: { id: "user-2", email: "other@example.com", role: "DOSEN" },
        primaryPicId: "user-3",
        primaryPicIds: ["user-3"],
      }),
    );

    render(await MeetingsEditPage({ params: Promise.resolve({ id: "m1" }) }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You do not have permission to edit this meeting.",
    );
  });

  it("surfaces read errors from the API", async () => {
    state.getMeeting.mockRejectedValue(new Error("network"));

    render(await MeetingsDetailPage({ params: Promise.resolve({ id: "m1" }) }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Something went wrong",
    );
  });
});

describe("legacy dashboard meeting routes", () => {
  it("keeps /dashboard/meetings/new on dashboard-relative navigation", async () => {
    render(
      await DashboardNewMeetingPage({
        searchParams: Promise.resolve({ date: "2031-03-04" }),
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Schedule meeting" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Date" })).toHaveTextContent(
      "Mar 4, 2031",
    );
    expect(screen.getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/dashboard/meetings",
    );
  });

  it("keeps /dashboard/meetings/[id] on dashboard-relative navigation", async () => {
    state.getMeeting.mockResolvedValue(makeMeeting());

    render(
      await DashboardMeetingDetailPage({
        params: Promise.resolve({ id: "m1" }),
      }),
    );

    await screen.findByRole("heading", { name: "Weekly sync" });
    expect(screen.getByRole("link", { name: "← Meetings" })).toHaveAttribute(
      "href",
      "/dashboard/meetings",
    );
    expect(screen.getByRole("link", { name: "Edit meeting" })).toHaveAttribute(
      "href",
      "/dashboard/meetings/m1/edit",
    );
  });

  it("renders a meeting whose optional list fields are missing", async () => {
    state.getMeeting.mockResolvedValue({
      ...makeMeeting(),
      participants: undefined,
    } as unknown as Meeting);

    render(
      await DashboardMeetingDetailPage({
        params: Promise.resolve({ id: "m1" }),
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Weekly sync" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No participants were added.")).toBeInTheDocument();
  });

  it("shows a not-found state when the API returns a calendar list for a meeting id", async () => {
    state.getMeeting.mockResolvedValue([] as unknown as Meeting);

    render(
      await DashboardMeetingDetailPage({
        params: Promise.resolve({ id: "calendar" }),
      }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Meeting not found",
    );
  });
});
