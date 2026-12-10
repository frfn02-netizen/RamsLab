import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DosenPage from "@/app/(internal)/dashboard/dosen/page";
import StudentsPage from "@/app/(internal)/dashboard/students/page";
import { ToastProvider } from "@/components/providers/toast-providers";

const mocks = vi.hoisted(() => ({
  getDosenList: vi.fn(),
  deleteDosen: vi.fn(),
  getStudentList: vi.fn(),
  deleteStudent: vi.fn(),
  getUserDirectory: vi.fn(),
  renameInternalAccount: vi.fn(),
  syncInternalParticipants: vi.fn(),
  auth: { role: "ADMIN" as string },
}));
vi.mock("@/lib/api/modules", () => mocks);
vi.mock("@/lib/api/meetings", () => ({
  getUserDirectory: mocks.getUserDirectory,
}));
vi.mock("@/components/providers/auth-providers", () => ({
  useAuth: () => ({ user: { role: mocks.auth.role }, status: "authenticated" }),
}));

const dosen = {
  _id: "dosen-1",
  fullName: "Dr. Sea Lecturer",
  specialization: ["Reliability"],
  isPublic: true,
};
const student = {
  _id: "student-1",
  fullName: "Marine Student",
  studentType: "PHD_STUDENT",
  specialization: [],
  isPublic: true,
};

afterEach(() => {
  cleanup();
  mocks.getDosenList.mockReset();
  mocks.deleteDosen.mockReset();
  mocks.getStudentList.mockReset();
  mocks.deleteStudent.mockReset();
  mocks.getUserDirectory.mockReset();
  mocks.renameInternalAccount.mockReset();
  mocks.syncInternalParticipants.mockReset();
  vi.restoreAllMocks();
});

function renderWithToast(ui: ReactNode) {
  return render(<ToastProvider>{ui}</ToastProvider>);
}

describe("Admin People list deletion", () => {
  it("deletes the selected Dosen after confirmation", async () => {
    mocks.getDosenList.mockResolvedValue([dosen]);
    mocks.getUserDirectory.mockResolvedValue([]);
    mocks.deleteDosen.mockResolvedValue(undefined);
    renderWithToast(<DosenPage />);
    await waitFor(() =>
      expect(screen.getByText("Dr. Sea Lecturer")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Dr. Sea Lecturer");
    fireEvent.click(
      screen.getByRole("dialog").querySelector("button.bg-red-700")!,
    );
    await waitFor(() =>
      expect(mocks.deleteDosen).toHaveBeenCalledWith("dosen-1"),
    );
    expect(screen.queryByText("Dr. Sea Lecturer")).not.toBeInTheDocument();
  });

  it("renames an internal account that has no public lecturer profile", async () => {
    mocks.getDosenList.mockResolvedValue([]);
    mocks.getUserDirectory.mockResolvedValue([
      { id: "user-9", email: "dhimas@example.com", role: "DOSEN" },
    ]);
    mocks.renameInternalAccount.mockResolvedValue({
      id: "user-9",
      displayName: "Dr. Eng. Dhimas Widhi Handani",
      email: "dhimas@example.com",
      role: "DOSEN",
      profileUpdated: false,
    });

    renderWithToast(<DosenPage />);
    await screen.findByRole("button", {
      name: "Rename dhimas@example.com",
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Rename dhimas@example.com" }),
    );
    fireEvent.change(
      screen.getByLabelText("Account name for dhimas@example.com"),
      { target: { value: "Dr. Eng. Dhimas Widhi Handani" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mocks.renameInternalAccount).toHaveBeenCalledWith(
        "user-9",
        "Dr. Eng. Dhimas Widhi Handani",
      ),
    );
    expect(
      screen.getByText("Dr. Eng. Dhimas Widhi Handani"),
    ).toBeInTheDocument();
  });

  it("syncs participant names after admin confirmation", async () => {
    mocks.getDosenList.mockResolvedValue([dosen]);
    mocks.getUserDirectory.mockResolvedValue([
      { id: "user-9", email: "rahwidhi@gmail.com", role: "DOSEN" },
    ]);
    mocks.syncInternalParticipants.mockResolvedValue({
      updated: 1,
      created: 0,
      unchanged: 11,
      total: 12,
      rows: [
        {
          fullName: "Putu Widhi, ST.",
          email: "rahwidhi@gmail.com",
          action: "updated",
          profileUpdated: false,
          changes: ["displayName: Putu -> Putu Widhi, ST."],
        },
      ],
    });

    renderWithToast(<DosenPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Sync participant names" }),
    );

    expect(
      screen.getByRole("alertdialog", {
        name: "Confirm participant name sync",
      }),
    ).toHaveTextContent("12 official participant names");
    fireEvent.click(screen.getByRole("button", { name: "Confirm sync" }));

    await waitFor(() =>
      expect(mocks.syncInternalParticipants).toHaveBeenCalledTimes(1),
    );
    expect(
      await screen.findByText(/Synced 12 participants: 1 updated/),
    ).toHaveTextContent("1 updated, 0 created, 11 unchanged");
    await waitFor(() =>
      expect(mocks.getUserDirectory).toHaveBeenCalledTimes(2),
    );
  });

  it("does not delete a Student when confirmation is cancelled", async () => {
    mocks.getStudentList.mockResolvedValue([student]);
    renderWithToast(<StudentsPage />);
    await waitFor(() =>
      expect(screen.getByText("Marine Student")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("dialog").querySelector("button")!);
    expect(mocks.deleteStudent).not.toHaveBeenCalled();
    expect(screen.getByText("Marine Student")).toBeInTheDocument();
  });

  it("keeps a Student row when deletion fails", async () => {
    mocks.getStudentList.mockResolvedValue([student]);
    mocks.deleteStudent.mockRejectedValue(new Error("Delete failed"));
    renderWithToast(<StudentsPage />);
    await waitFor(() =>
      expect(screen.getByText("Marine Student")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(
      screen.getByRole("dialog").querySelector("button.bg-red-700")!,
    );
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("Marine Student")).toBeInTheDocument();
  });
});
