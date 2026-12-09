import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthUser } from "@/types/auth";

const { replace, login, search } = vi.hoisted(() => ({
  replace: vi.fn(),
  login: vi.fn(),
  search: { value: "" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search.value),
}));

vi.mock("next/link", () => ({
  default: ({ children, ...props }: React.ComponentProps<"a">) => (
    <a {...props}>{children}</a>
  ),
}));

vi.mock("next/image", () => ({
  default: ({ alt }: { alt: string }) => <span role="img" aria-label={alt} />,
}));

vi.mock("@/components/providers/auth-providers", () => ({
  useAuth: () => ({ user: null, status: "unauthenticated", login }),
}));

vi.mock("@/components/providers/toast-providers", () => ({
  useToast: () => ({ error: vi.fn() }),
}));

import AlumniLoginPage from "@/app/(internal)/alumni/login/page";

const ALUMNI: AuthUser = {
  id: "alumni-1",
  email: "alumni@example.test",
  role: "ALUMNI",
  isActive: true,
  mustChangePassword: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  search.value = "";
  login.mockResolvedValue(ALUMNI);
});

describe("alumni login", () => {
  it("renders the editorial sign-in card with its support links", () => {
    render(<AlumniLoginPage />);

    expect(
      screen.getByRole("heading", { name: "Alumni Sign In" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Forgot password?" }),
    ).toHaveAttribute("href", "/forgot-password");
    expect(
      screen.getByRole("link", { name: "Create Alumni Account" }),
    ).toHaveAttribute("href", "/alumni/register");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("toggles password visibility with a working icon control", () => {
    render(<AlumniLoginPage />);

    const password = screen.getByLabelText("Password");
    expect(password.className).toContain("pr-11");
    fireEvent.change(password, { target: { value: "rahasia-123" } });
    expect(password).toHaveAttribute("type", "password");

    const show = screen.getByRole("button", { name: "Show password" });
    expect(show).toHaveAttribute("type", "button");
    expect(show).toHaveAttribute("aria-pressed", "false");
    expect(show.className).toContain("cursor-pointer");
    expect(show.className).toContain("z-10");
    expect(show.querySelector(".lucide-eye")).not.toBeNull();

    fireEvent.click(show);
    expect(password).toHaveAttribute("type", "text");
    expect(password).toHaveValue("rahasia-123");

    const hide = screen.getByRole("button", { name: "Hide password" });
    expect(hide.querySelector(".lucide-eye-off")).not.toBeNull();
    fireEvent.click(hide);
    expect(password).toHaveAttribute("type", "password");
  });

  it("signs in and sends alumni to their dashboard", async () => {
    render(<AlumniLoginPage />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "alumni@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "rahasia-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(login).toHaveBeenCalledWith({
        email: "alumni@example.test",
        password: "rahasia-123",
      }),
    );
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/alumni/dashboard"),
    );
  });

  it("follows a safe next destination and ignores external ones", async () => {
    const submit = () => {
      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "alumni@example.test" },
      });
      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "rahasia-123" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    };

    search.value = "callbackUrl=%2Falumni%2Fhistory";
    const { unmount } = render(<AlumniLoginPage />);
    submit();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/alumni/history"),
    );

    unmount();
    replace.mockClear();
    search.value = "next=https%3A%2F%2Fevil.test%2Fphish";

    render(<AlumniLoginPage />);
    submit();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/alumni/dashboard"),
    );
  });

  it("still forces a password change before any redirect target", async () => {
    search.value = "next=%2Falumni%2Fhistory";
    login.mockResolvedValue({ ...ALUMNI, mustChangePassword: true });

    render(<AlumniLoginPage />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "alumni@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "rahasia-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/change-password"),
    );
  });
});
