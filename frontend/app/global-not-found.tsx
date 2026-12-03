import type { Metadata } from "next";
import Link from "next/link";

import "./globals.css";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

/**
 * Global 404. It renders its own document shell because unmatched paths,
 * including file-like URLs such as /favicon.ico, are not covered by the
 * (internal) or (public) root layouts.
 */
export default function NotFound() {
  return (
    <html lang="en">
      <body>
        <main className="flex min-h-screen items-center bg-[var(--paper)] px-6 py-16">
          <div className="mx-auto w-full max-w-xl">
            <p className="font-mono text-xs font-semibold tracking-[0.18em] text-[var(--rams-red)]">
              404
            </p>
            <h1 className="font-display mt-4 text-4xl font-semibold leading-tight text-[var(--navy)] sm:text-5xl">
              This page could not be found
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-[var(--slate)]">
              The address may be mistyped, or the page may have moved. Use the
              link below to return to the RAMS Laboratory homepage.
            </p>
            <Link
              href="/"
              className="mt-8 inline-block bg-[var(--rams-red)] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[var(--rams-red-dark)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--rams-red)]"
            >
              Return to homepage
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
