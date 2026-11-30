import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import ScrollReveal from "@/components/ui/scroll-reveal";

type ObserverEntry = Pick<IntersectionObserverEntry, "isIntersecting">;

let trigger: ((entries: ObserverEntry[]) => void) | null = null;
let observerOptions: IntersectionObserverInit | null = null;
const observe = vi.fn();
const unobserve = vi.fn();
const disconnect = vi.fn();

class ObserverStub {
  readonly root = null;
  readonly rootMargin = "0px 0px -90px 0px";
  readonly thresholds = [0.15];

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    observerOptions = options ?? null;
    trigger = (entries) =>
      callback(entries as IntersectionObserverEntry[], this as never);
  }

  observe = observe;
  unobserve = unobserve;
  disconnect = disconnect;
  takeRecords = () => [];
}

const originalObserver = globalThis.IntersectionObserver;
const originalMatchMedia = window.matchMedia;

function reveal() {
  const node = screen
    .getByText("Section body")
    .closest<HTMLElement>("[data-scroll-reveal]");
  if (!node) throw new Error("ScrollReveal wrapper was not rendered");
  return node;
}

afterEach(() => {
  globalThis.IntersectionObserver =
    originalObserver as typeof globalThis.IntersectionObserver;
  window.matchMedia = originalMatchMedia;
  trigger = null;
  observerOptions = null;
  observe.mockClear();
  unobserve.mockClear();
  disconnect.mockClear();
});

describe("ScrollReveal", () => {
  it("starts hidden and reveals once when it intersects the viewport", () => {
    globalThis.IntersectionObserver =
      ObserverStub as unknown as typeof globalThis.IntersectionObserver;

    render(
      <ScrollReveal>
        <p>Section body</p>
      </ScrollReveal>,
    );

    const node = reveal();
    expect(node).toHaveClass("opacity-0", "scale-95", "translate-y-10");
    expect(node).toHaveClass("duration-700");
    expect(node).toHaveClass("will-change-[transform,opacity]");
    expect(observe).toHaveBeenCalledTimes(1);

    act(() => trigger?.([{ isIntersecting: true }]));

    expect(node).toHaveClass(
      "opacity-100",
      "scale-100",
      "translate-x-0",
      "translate-y-0",
    );
    expect(node).not.toHaveClass("opacity-0");
    expect(unobserve).toHaveBeenCalledTimes(1);
  });

  it("waits until the element is properly inside the viewport", () => {
    globalThis.IntersectionObserver =
      ObserverStub as unknown as typeof globalThis.IntersectionObserver;

    render(
      <ScrollReveal>
        <p>Section body</p>
      </ScrollReveal>,
    );

    expect(observerOptions).toMatchObject({
      threshold: 0.15,
      rootMargin: "0px 0px -90px 0px",
    });
  });

  it("keeps the element revealed after it leaves the viewport again", () => {
    globalThis.IntersectionObserver =
      ObserverStub as unknown as typeof globalThis.IntersectionObserver;

    render(
      <ScrollReveal>
        <p>Section body</p>
      </ScrollReveal>,
    );

    act(() => trigger?.([{ isIntersecting: true }]));
    act(() => trigger?.([{ isIntersecting: false }]));

    expect(reveal()).toHaveClass("opacity-100");
  });

  it("applies the requested variant and stagger delay", () => {
    globalThis.IntersectionObserver =
      ObserverStub as unknown as typeof globalThis.IntersectionObserver;

    render(
      <ScrollReveal variant="slide-left" delayMs={300}>
        <p>Section body</p>
      </ScrollReveal>,
    );

    const node = reveal();
    expect(node).toHaveAttribute("data-scroll-reveal", "slide-left");
    expect(node).toHaveClass("translate-x-10");
    expect(node.style.transitionDelay).toBe("300ms");
  });

  it("does not observe when the user prefers reduced motion", () => {
    globalThis.IntersectionObserver =
      ObserverStub as unknown as typeof globalThis.IntersectionObserver;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: "(prefers-reduced-motion: reduce)",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }) as unknown as typeof window.matchMedia;

    render(
      <ScrollReveal>
        <p>Section body</p>
      </ScrollReveal>,
    );

    expect(observe).not.toHaveBeenCalled();
    expect(reveal()).toHaveClass("motion-reduce:opacity-100");
  });
});
