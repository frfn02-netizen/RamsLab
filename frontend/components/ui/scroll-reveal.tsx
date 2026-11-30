"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type ScrollRevealVariant =
  | "fade-up"
  | "fade-in"
  | "slide-left"
  | "slide-right";

type ScrollRevealProps = {
  children: ReactNode;
  className?: string;
  delayMs?: number;
  variant?: ScrollRevealVariant;
};

// Only compositor-friendly properties are animated, so revealing an element
// never reflows the page. Every offset is a fixed utility, not a measurement.
const HIDDEN_OFFSET: Record<ScrollRevealVariant, string> = {
  "fade-up": "translate-y-10",
  "fade-in": "translate-y-0",
  "slide-left": "translate-x-10",
  "slide-right": "-translate-x-10",
};

/**
 * Reveal a block once it scrolls into view.
 *
 * The markup ships in the hidden state on both the server and the first client
 * render, so hydration always agrees. `@media (scripting: none)` in globals.css
 * keeps the content visible when JavaScript never runs.
 */
export default function ScrollReveal({
  children,
  className = "",
  delayMs = 0,
  variant = "fade-up",
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    // Reduced motion is handled entirely in CSS (`motion-reduce:` utilities),
    // so the element is already visible when this returns early.
    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) return;

    if (typeof IntersectionObserver === "undefined") {
      const frame = requestAnimationFrame(() => setIsVisible(true));
      return () => cancelAnimationFrame(frame);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setIsVisible(true);
        // One-time trigger: stop watching so scrolling back up cannot re-hide.
        observer.unobserve(node);
        observer.disconnect();
      },
      // Wait until the element is properly in view, not grazing the fold.
      { threshold: 0.15, rootMargin: "0px 0px -90px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const position = isVisible
    ? "opacity-100 scale-100 translate-x-0 translate-y-0"
    : `opacity-0 scale-95 ${HIDDEN_OFFSET[variant]}`;

  return (
    <div
      ref={ref}
      data-scroll-reveal={variant}
      className={[
        // Tailwind v4 compiles `translate-*`/`scale-*` to the individual
        // `translate`/`scale` properties, so they must be listed explicitly or
        // only the opacity would animate.
        "transition-[opacity,transform,translate,scale] duration-700",
        "ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[transform,opacity]",
        "motion-reduce:transition-none motion-reduce:opacity-100",
        "motion-reduce:scale-100 motion-reduce:translate-x-0",
        "motion-reduce:translate-y-0",
        position,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ transitionDelay: `${delayMs}ms` }}
    >
      {children}
    </div>
  );
}
