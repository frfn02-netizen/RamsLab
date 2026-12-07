import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthUser } from "@/types/auth";

const { replace, search, auth } = vi.hoisted(() => ({
  replace: vi.fn(),
  search: { value: "" },
  auth: {
    status: "unauthenticated" as "authenticated" | "unauthenticated",
    user: null as AuthUser | null,
    login: vi.fn(),
  },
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
  useAuth: () => auth,
}));

vi.mock("@/components/providers/toast-providers", () => ({
  useToast: () => ({ error: vi.fn() }),
}));

import LoginPage from "@/app/(internal)/(auth)/login/page";

const ADMIN: AuthUser = {
  id: "admin-1",
  email: "admin@example.com",
  role: "ADMIN",
  isActive: true,
  permissions: [],
  mustChangePassword: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  search.value = "";
  auth.status = "unauthenticated";
  auth.user = null;
  auth.login.mockResolvedValue(ADMIN);
});

describe("login page", () => {
  it("renders the institutional form with a forgot-password link", () => {
    render(<LoginPage />);

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Authorized users only")).toBeInTheDocument();
  });

  it("keeps only the centered form card on mobile viewports", () => {
    const { container } = render(<LoginPage />);

    const main = container.querySelector("main") as HTMLElement;
    expect(main.className).toContain("min-h-screen");
    expect(main.className).toContain("items-center");
    expect(main.className).toContain("justify-center");
    expect(main.className).toContain("p-4");

    const hero = container.querySelector("section") as HTMLElement;
    expect(hero.className).toContain("hidden");
    expect(hero.className).toContain("lg:flex");
  });

  it("toggles password visibility without losing the value", () => {
    render(<LoginPage />);

    const password = screen.getByLabelText("Password");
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
    expect(hide).toHaveAttribute("type", "button");
    expect(hide).toHaveAttribute("aria-pressed", "true");
    expect(hide.querySelector(".lucide-eye-off")).not.toBeNull();

    fireEvent.click(hide);
    expect(password).toHaveAttribute("type", "password");
  });

  it("submits credentials and follows the safe next destination", async () => {
    search.value = "next=%2Fmeetings%2Fmine";
    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "admin@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "rahasia-123" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(auth.login).toHaveBeenCalledWith({
        email: "admin@example.com",
        password: "rahasia-123",
      }),
    );
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/meetings/mine"),
    );
  });
});
