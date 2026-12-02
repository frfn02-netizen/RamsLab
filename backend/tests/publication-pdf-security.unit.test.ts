import { beforeEach, describe, expect, it, vi } from "vitest";

const repository = vi.hoisted(() => ({
  findPublicationById: vi.fn(),
}));

vi.mock(
  "../src/modules/publications/publication.repository.js",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("../src/modules/publications/publication.repository.js")
      >();
    return { ...actual, findPublicationById: repository.findPublicationById };
  },
);

import { ObjectId } from "mongodb";

import { getPublicPublicationPdfController } from "../src/modules/publications/publication.controller.js";
import { createPublicationSchema } from "../src/modules/publications/publication.schema.js";
import {
  isAllowedPublicationPdfUrl,
  isSafeSiteImageUrl,
} from "../src/lib/url-security.js";

const PUBLICATION_ID = new ObjectId("64b7f1c2a1b2c3d4e5f60719");

function publication(pdfUrl: string | null) {
  return {
    _id: PUBLICATION_ID,
    title: "Dummy Publication",
    authors: ["A"],
    publicationType: "Article",
    year: 2026,
    journal: "Dummy Journal",
    doi: null,
    pdfUrl,
    pdfFilename: "dummy.pdf",
    topics: [],
    methods: [],
    createdBy: null,
    updatedBy: null,
    normalizedTitle: "dummy publication",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  };
}

function createResponse() {
  const res: Record<string, unknown> = {};
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((body: unknown) => {
    res.body = body;
    return res;
  });
  res.redirect = vi.fn((code: number, url: string) => {
    res.redirectArgs = [code, url];
    return res;
  });
  res.setHeader = vi.fn();
  res.end = vi.fn();
  return res;
}

async function callController(pdfUrl: string | null) {
  repository.findPublicationById.mockResolvedValue(publication(pdfUrl));
  const res = createResponse();
  await getPublicPublicationPdfController(
    { params: { id: PUBLICATION_ID.toHexString() } } as never,
    res as never,
  );
  return res as {
    statusCode?: number;
    body?: { success: boolean };
    redirectArgs?: [number, string];
  };
}

beforeEach(() => {
  repository.findPublicationById.mockReset();
});

describe("publication PDF redirect allowlist", () => {
  it("rejects a non-allowlisted redirect host with 404", async () => {
    const res = await callController("https://attacker.example/verify");
    expect(res.statusCode).toBe(404);
    expect(res.body?.success).toBe(false);
    expect(res.redirectArgs).toBeUndefined();
  });

  it("rejects a look-alike host that only embeds an allowed domain", async () => {
    const res = await callController(
      "https://rams.co.id.attacker.example/verify",
    );
    expect(res.statusCode).toBe(404);
    expect(res.redirectArgs).toBeUndefined();
  });

  it("rejects plain HTTP even on an allowlisted host", async () => {
    const res = await callController(
      "http://res.cloudinary.com/demo/raw/upload/dummy.pdf",
    );
    expect(res.statusCode).toBe(404);
    expect(res.redirectArgs).toBeUndefined();
  });

  it("still redirects to an allowlisted https asset host", async () => {
    const res = await callController("https://cdn.rams.co.id/public/dummy.pdf");
    expect(res.redirectArgs).toEqual([
      302,
      "https://cdn.rams.co.id/public/dummy.pdf",
    ]);
  });
});

describe("publication PDF schema", () => {
  const base = {
    title: "Title",
    authors: ["Author"],
    publicationType: "Article",
    year: 2025,
    journal: "Journal",
    topics: [],
    methods: [],
  };

  it("rejects an arbitrary https host", () => {
    const result = createPublicationSchema.safeParse({
      ...base,
      pdfUrl: "https://attacker.example/dummy.pdf",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a look-alike host", () => {
    const result = createPublicationSchema.safeParse({
      ...base,
      pdfUrl: "https://rams.co.id.attacker.example/dummy.pdf",
    });
    expect(result.success).toBe(false);
  });

  it("accepts the Cloudinary asset host", () => {
    const result = createPublicationSchema.safeParse({
      ...base,
      pdfUrl: "https://res.cloudinary.com/demo/raw/upload/dummy.pdf",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a rams.co.id subdomain over https", () => {
    const result = createPublicationSchema.safeParse({
      ...base,
      pdfUrl: "https://cdn.rams.co.id/public/dummy.pdf",
    });
    expect(result.success).toBe(true);
  });
});

describe("URL allowlist helpers", () => {
  it("only accepts https on the approved publication hosts", () => {
    expect(isAllowedPublicationPdfUrl("https://res.cloudinary.com/a.pdf")).toBe(
      true,
    );
    expect(isAllowedPublicationPdfUrl("https://rams.co.id/a.pdf")).toBe(true);
    expect(isAllowedPublicationPdfUrl("https://files.rams.co.id/a.pdf")).toBe(
      true,
    );
    expect(isAllowedPublicationPdfUrl("http://res.cloudinary.com/a.pdf")).toBe(
      false,
    );
    expect(isAllowedPublicationPdfUrl("https://evil.example/a.pdf")).toBe(
      false,
    );
    expect(isAllowedPublicationPdfUrl("javascript:alert(1)")).toBe(false);
  });

  it("accepts https and /assets/ paths for site-content images", () => {
    expect(isSafeSiteImageUrl("https://res.cloudinary.com/demo/a.png")).toBe(
      true,
    );
    expect(isSafeSiteImageUrl("/assets/images/hero.png")).toBe(true);
    expect(isSafeSiteImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeSiteImageUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isSafeSiteImageUrl("/assets/../secret.png")).toBe(false);
    expect(isSafeSiteImageUrl("//evil.example/a.png")).toBe(false);
  });
});
