import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AccountsPage from "@/components/dashboard/accounts/accounts-page";
import type { AdminAccount } from "@/types/accounts";

const api = vi.hoisted(() => ({
  getAdminAccounts: vi.fn(),
  updateAdminAccount: vi.fn(),
  getAccountDeletionImpact: vi.fn(),
  deleteAdminAccount: vi.fn(),
  success: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock("@/lib/api/accounts", () => ({
  getAdminAccounts: api.getAdminAccounts,
  updateAdminAccount: api.updateAdminAccount,
  getAccountDeletionImpact: api.getAccountDeletionImpact,
  deleteAdminAccount: api.deleteAdminAccount,
}));
vi.mock("@/components/providers/toast-providers", () => ({
  useToast: () => ({ success: api.success, error: api.notifyError }),
}));

function account(overrides: Partial<AdminAccount>): AdminAccount {
  return {
    id: "u1",
    email: "danu@test.local",
    displayName: "Danu",
    role: "DOSEN",
    isActive: true,
    researchAssociate: false,
    mustChangePassword: false,
    lastLoginAt: null,
    createdAt: null,
    linkedProfile: null,
    isSelf: false,
    ...overrides,
  };
}

const self = account({
  id: "me",
  email: "admin@test.local",
  displayName: "Admin Lab",
  role: "ADMIN",
  isSelf: true,
});
const danu = account({});

function listOf(items: AdminAccount[]) {
  return { items, total: items.length, page: 1, totalPages: 1 };
}

const deletable = {
  user: danu,
  canDelete: true,
  blockers: [],
  meetings: { total: 3, upcoming: 1, created: 2, blocking: [] },
};

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset();
  api.getAdminAccounts.mockResolvedValue(listOf([self, danu]));
});

async function rowFor(name: string) {
  const label = await screen.findByText(name);
  return label.closest("li") as HTMLElement;
}

describe("accounts page", () => {
  it("lists accounts and hides actions on the admin's own row", async () => {
    render(<AccountsPage />);

    const own = await rowFor("Admin Lab");
    expect(within(own).getByText("You")).toBeInTheDocument();
    expect(within(own).queryByRole("button", { name: "Delete" })).toBeNull();
    expect(
      within(own).getByText("Ask another admin to change your account."),
    ).toBeInTheDocument();

    const other = await rowFor("Danu");
    expect(within(other).getByRole("button", { name: "Delete" })).toBeEnabled();
    expect(within(other).getByText("Never")).toBeInTheDocument();
    expect(screen.getByText("2 accounts")).toBeInTheDocument();
  });

  it("sends the search to the API", async () => {
    render(<AccountsPage />);
    await rowFor("Danu");

    fireEvent.change(screen.getByLabelText("Search accounts"), {
      target: { value: "danu" },
    });

    await waitFor(() =>
      expect(api.getAdminAccounts).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "danu", page: 1 }),
        expect.any(AbortSignal),
      ),
    );
  });

  it("shows the empty state for a search with no match", async () => {
    api.getAdminAccounts.mockResolvedValue(listOf([]));
    render(<AccountsPage />);
    fireEvent.change(screen.getByLabelText("Search accounts"), {
      target: { value: "nobody" },
    });
    expect(await screen.findByText("No matching accounts")).toBeInTheDocument();
  });

  it("shows an error with a working retry", async () => {
    api.getAdminAccounts.mockRejectedValueOnce(new Error("down"));
    render(<AccountsPage />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    fireEvent.click(retry);
    expect(await rowFor("Danu")).toBeInTheDocument();
  });

  it("asks before deleting and unlocks only after the email is typed", async () => {
    api.getAccountDeletionImpact.mockResolvedValue(deletable);
    api.deleteAdminAccount.mockResolvedValue({
      id: "u1",
      email: "danu@test.local",
      meetingsUpdated: 3,
    });
    render(<AccountsPage />);

    fireEvent.click(
      within(await rowFor("Danu")).getByRole("button", { name: "Delete" }),
    );

    const dialog = await screen.findByRole("dialog", { name: "Delete Danu?" });
    expect(
      await within(dialog).findByText(/taken off 3 meetings \(1 upcoming\)/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/The 2 meetings it created stay in the calendar/),
    ).toBeInTheDocument();
    const confirm = within(dialog).getByRole("button", { name: "Delete account" });
    expect(confirm).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText("Type the email address to confirm"), {
      target: { value: "DANU@test.local " },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => expect(api.deleteAdminAccount).toHaveBeenCalledWith("u1"));
    expect(api.success).toHaveBeenCalledWith("danu@test.local was deleted.");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.getAdminAccounts).toHaveBeenCalledTimes(2);
  });

  it("explains a blocked delete and offers to disable sign-in instead", async () => {
    api.getAccountDeletionImpact.mockResolvedValue({
      ...deletable,
      canDelete: false,
      blockers: [
        {
          code: "SOLE_MEETING_PIC",
          message:
            "This account is the only PIC of 1 upcoming meeting(s). Reassign the PIC first",
        },
      ],
      meetings: {
        ...deletable.meetings,
        blocking: [{ id: "m1", title: "Sprint review", startAt: "2026-12-30T03:00:00.000Z" }],
      },
    });
    api.updateAdminAccount.mockResolvedValue({ ...danu, isActive: false });
    render(<AccountsPage />);

    fireEvent.click(
      within(await rowFor("Danu")).getByRole("button", { name: "Delete" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Delete Danu?" });
    expect(await within(dialog).findByText(/only PIC of 1 upcoming/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Sprint review/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Delete account" })).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "Disable sign-in instead" }));
    const disable = await screen.findByRole("dialog", {
      name: "Disable sign-in for Danu?",
    });
    fireEvent.click(within(disable).getByRole("button", { name: "Disable sign-in" }));

    await waitFor(() =>
      expect(api.updateAdminAccount).toHaveBeenCalledWith("u1", { isActive: false }),
    );
    expect(await within(await rowFor("Danu")).findByText("Disabled")).toBeInTheDocument();
    expect(api.deleteAdminAccount).not.toHaveBeenCalled();
  });

  it("confirms a role change before calling the API", async () => {
    api.updateAdminAccount.mockResolvedValue({ ...danu, role: "ADMIN" });
    render(<AccountsPage />);

    const trigger = within(await rowFor("Danu")).getByRole("combobox", {
      name: "Role for Danu",
    });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    fireEvent.keyDown(trigger, { key: "Enter" });

    const dialog = await screen.findByRole("dialog", { name: "Make Danu an admin?" });
    expect(api.updateAdminAccount).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Make admin" }));

    await waitFor(() =>
      expect(api.updateAdminAccount).toHaveBeenCalledWith("u1", { role: "ADMIN" }),
    );
    expect(api.success).toHaveBeenCalledWith("Danu is now an admin.");
  });

  it("closes a dialog with Escape without calling the API", async () => {
    render(<AccountsPage />);
    fireEvent.click(
      within(await rowFor("Danu")).getByRole("button", { name: "Disable sign-in" }),
    );
    await screen.findByRole("dialog");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.updateAdminAccount).not.toHaveBeenCalled();
  });
  it("offers Research Associate as a role and confirms it", async () => {
    api.updateAdminAccount.mockResolvedValue({ ...danu, role: "RESEARCH_ASSOCIATE" });
    render(<AccountsPage />);

    const trigger = within(await rowFor("Danu")).getByRole("combobox", {
      name: "Role for Danu",
    });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    fireEvent.keyDown(trigger, { key: "Enter" });

    const dialog = await screen.findByRole("dialog", {
      name: "Make Danu a Research Associate?",
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Make Research Associate" }),
    );
    await waitFor(() =>
      expect(api.updateAdminAccount).toHaveBeenCalledWith("u1", {
        role: "RESEARCH_ASSOCIATE",
      }),
    );
    expect(api.success).toHaveBeenCalledWith("Danu is now a Research Associate.");
  });

  it("adds and shows the Research Associate add-on on alumni rows only", async () => {
    const sari = account({ id: "a1", displayName: "Sari", role: "ALUMNI" });
    const rina = account({
      id: "a2",
      displayName: "Rina",
      role: "ALUMNI",
      researchAssociate: true,
    });
    api.getAdminAccounts.mockResolvedValue(listOf([self, danu, sari, rina]));
    api.updateAdminAccount.mockResolvedValue({ ...sari, researchAssociate: true });
    render(<AccountsPage />);

    const rinaRow = await rowFor("Rina");
    expect(within(rinaRow).getByText("Alumni")).toBeTruthy();
    expect(within(rinaRow).getByText("Research Associate")).toBeTruthy();
    expect(
      within(rinaRow).getByRole("button", { name: "Remove meetings access" }),
    ).toBeTruthy();
    expect(
      within(await rowFor("Danu")).queryByRole("button", {
        name: "Add Research Associate",
      }),
    ).toBeNull();

    fireEvent.click(
      within(await rowFor("Sari")).getByRole("button", {
        name: "Add Research Associate",
      }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Make Sari a Research Associate?",
    });
    expect(api.updateAdminAccount).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Add Research Associate" }),
    );
    await waitFor(() =>
      expect(api.updateAdminAccount).toHaveBeenCalledWith("a1", {
        researchAssociate: true,
      }),
    );
    expect(api.success).toHaveBeenCalledWith(
      "Sari can now use the meetings workspace.",
    );
  });
});
