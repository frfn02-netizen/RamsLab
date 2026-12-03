import { NextRequest, NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/middleware", () => ({
  default: () => {
    return () => {
      const response = NextResponse.next();
      response.headers.set("x-intl-middleware", "true");
      return response;
    };
  },
}));

vi.mock("next-intl/routing", () => ({
  defineRouting: vi.fn(() => ({
    locales: ["en", "id"],
    defaultLocale: "en",
  })),
}));

import proxy, { config } from "../proxy";

function makeRequest(pathname: string) {
  return new NextRequest(`http://localhost:3000${pathname}`);
}

describe("proxy middleware – alumni routing", () => {
  it("sends /alumni/{id} through i18n middleware", () => {
    const request = makeRequest("/alumni/6ab0d6de07058c3a572ea486");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBe("true");
  });

  it("keeps /alumni (portal landing) as private (no i18n)", () => {
    const request = makeRequest("/alumni");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("keeps /alumni/login as private", () => {
    const request = makeRequest("/alumni/login");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("keeps /alumni/register as private", () => {
    const request = makeRequest("/alumni/register");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("keeps /alumni/dashboard as private", () => {
    const request = makeRequest("/alumni/dashboard");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("keeps /alumni/history as private", () => {
    const request = makeRequest("/alumni/history");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("sends /team/{id} through i18n (not private)", () => {
    const request = makeRequest("/team/some-id-123");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBe("true");
  });

  it("keeps /dashboard as private", () => {
    const request = makeRequest("/dashboard");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("keeps /api as private", () => {
    const request = makeRequest("/api/some-endpoint");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("config matcher skips Next internals and public files, but routes other file-like paths", () => {
    const [pattern] = config.matcher;
    const matcher = new RegExp(`^${pattern}$`);

    expect(matcher.test("/_next/static/chunks/app.js")).toBe(false);
    expect(matcher.test("/assets/RamsLogoFIX.png")).toBe(false);
    expect(matcher.test("/robots.txt")).toBe(false);
    expect(matcher.test("/sitemap.xml")).toBe(false);
    expect(matcher.test("/dashboard")).toBe(true);

    // File-like paths must reach the proxy so the i18n rewrite sends them to
    // the 404 page instead of matching `[locale]` as a locale value.
    expect(matcher.test("/favicon.ico")).toBe(true);
    expect(matcher.test("/zzz.js")).toBe(true);
  });
});

describe("proxy middleware – alumni detail IDs go through i18n", () => {
  it.each([
    "/alumni/abc123",
    "/alumni/6ab0d6de07058c3a572ea486",
    "/alumni/507f1f77bcf86cd799439011",
  ])("%s is routed through i18n middleware", (pathname) => {
    const request = makeRequest(pathname);
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBe("true");
  });
});

describe("proxy middleware – private meetings", () => {
  it("leaves unauthenticated meetings requests to the client guard", () => {
    const response = proxy(makeRequest("/meetings/calendar"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-intl-middleware")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("rewrites unauthenticated localized meetings URLs to the private workspace", () => {
    const response = proxy(makeRequest("/id/meetings/calendar"));

    expect(response.headers.get("x-middleware-rewrite")).toContain(
      "/meetings/calendar",
    );
  });

  it("rewrites authenticated localized meetings URLs to the private workspace", () => {
    const request = makeRequest("/id/meetings/calendar");
    request.cookies.set("rams_access_token", "token");

    const response = proxy(request);

    expect(response.headers.get("x-middleware-rewrite")).toContain(
      "/meetings/calendar",
    );
  });
});

describe("proxy middleware – trailing slash (TRALING_SLASH_CONFIG=true)", () => {
  it.each([
    "/alumni/",
    "/alumni/login/",
    "/alumni/register/",
    "/alumni/dashboard/",
    "/alumni/history/",
  ])("%s stays private (no i18n)", (pathname) => {
    const request = makeRequest(pathname);
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it.each(["/alumni/6ab0d6de07058c3a572ea486/", "/alumni/some-id/"])(
    "%s is routed through i18n middleware",
    (pathname) => {
      const request = makeRequest(pathname);
      const response = proxy(request);
      expect(response.headers.get("x-intl-middleware")).toBe("true");
    },
  );

  it("keeps /dashboard/ private while normalizing only the alumni check", () => {
    const request = makeRequest("/dashboard/");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBeNull();
  });

  it("routes the root / through i18n middleware", () => {
    const request = makeRequest("/");
    const response = proxy(request);
    expect(response.headers.get("x-intl-middleware")).toBe("true");
  });
});
