import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import InternalAccountsCard from "@/components/dashboard/internal-accounts-card";

const { getUserDirectory, renameInternalAccount, success, notifyError } =
  vi.hoisted(() => ({
    getUserDirectory: vi.fn(),
    renameInternalAccount: vi.fn(),
    success: vi.fn(),
    notifyError: vi.fn(),
  }));

vi.mock("@/lib/api/meetings", () => ({ getUserDirectory }));
vi.mock("@/lib/api/modules", () => ({ renameInternalAccount }));
vi.mock("@/components/providers/toast-providers", () => ({
  useToast: () => ({ success, error: notifyError }),
}));

const entries = [
  {
    id: "user-1",
    displayName: "Ayu Lestari",
    email: "ayu@test.local",
    role: "DOSEN" as const,
  },
  {
    id: "user-2",
    displayName: "Budi Santoso",
    email: "budi@test.local",
    role: "ADMIN" as const,
  },
];

beforeEach(() => {
  getUserDirectory.mockReset();
  renameInternalAccount.mockReset();
  success.mockReset();
  notifyError.mockReset();
  getUserDirectory.mockResolvedValue(entries);
  renameInternalAccount.mockResolvedValue({
    id: "user-1",
    displayName: "Ayu Renamed",
    email: "ayu@test.local",
    role: "DOSEN",
    profileUpdated: true,
  });
});

describe("internal accounts panel", () => {
  it("starts collapsed and expands from the keyboard-accessible header", async () => {
    render(<InternalAccountsCard />);

    await waitFor(() => expect(screen.getByText("2 accounts")).toBeInTheDocument());

    const toggle = screen.getByRole("button", { name: /internal accounts/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.getByText(
        "Every staff login, including accounts without a public lecturer profile.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("Search internal accounts"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Ayu Lestari")).not.toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Search internal accounts")).toHaveAttribute(
      "placeholder",
      "Filter by name or email...",
    );
    expect(screen.getByText("Ayu Lestari")).toBeInTheDocument();
    expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
  });

  it("filters by name or email and keeps inline rename", async () => {
    const onRenamed = vi.fn();
    render(<InternalAccountsCard onRenamed={onRenamed} />);

    await waitFor(() => expect(screen.getByText("2 accounts")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /internal accounts/i }));

    fireEvent.change(screen.getByLabelText("Search internal accounts"), {
      target: { value: "budi" },
    });
    expect(screen.getByText("Budi Santoso")).toBeInTheDocument();
    expect(screen.queryByText("Ayu Lestari")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search internal accounts"), {
      target: { value: "" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Rename Ayu Lestari" }));
    fireEvent.change(screen.getByLabelText("Account name for ayu@test.local"), {
      target: { value: "Ayu Renamed" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(renameInternalAccount).toHaveBeenCalledWith("user-1", "Ayu Renamed"),
    );
    expect(screen.getByText("Ayu Renamed")).toBeInTheDocument();
    expect(onRenamed).toHaveBeenCalledWith("ayu@test.local", "Ayu Renamed");
    expect(success).toHaveBeenCalled();
    expect(notifyError).not.toHaveBeenCalled();
  });
});
