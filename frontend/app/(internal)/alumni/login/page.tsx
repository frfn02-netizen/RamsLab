"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/providers/auth-providers";
import { useToast } from "@/components/providers/toast-providers";
import { getUserFacingError } from "@/lib/api/errors";
import { AuthLoadingSkeleton } from "@/components/skeletons";
import PasswordInput from "@/components/password-input";
import { assetPath } from "@/lib/asset-path";
import { isSafeInternalPath } from "@/lib/authz";
import type { AuthUser } from "@/types/auth";

const fieldClass =
  "h-12 w-full rounded-xl border border-slate-200/90 bg-slate-50/90 px-4 text-base text-[var(--charcoal)] outline-none transition-all placeholder:text-slate-400 focus:border-red-700 focus:bg-white focus:ring-4 focus:ring-red-700/10 sm:text-sm";

function destinationFor(account: AuthUser, next: string | null) {
  if (account.mustChangePassword) return "/change-password";
  if (account.role === "ALUMNI") return next ?? "/alumni/dashboard";
  return "/dashboard";
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, status, login } = useAuth();
  const { error: notifyError } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const requestedPath =
    searchParams.get("callbackUrl") ?? searchParams.get("next");
  const next =
    requestedPath && isSafeInternalPath(requestedPath) ? requestedPath : null;

  useEffect(() => {
    if (status === "authenticated" && user) {
      router.replace(destinationFor(user, next));
    }
  }, [router, status, user, next]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const authenticatedUser = await login({ email, password });
      router.replace(destinationFor(authenticatedUser, next));
    } catch (reason) {
      notifyError(getUserFacingError(reason));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F6F5F2] px-4 py-8 sm:py-12">
      <div
        className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(rgba(15,23,42,0.10)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_78%)]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -right-24 -top-24 h-[26rem] w-[26rem] rounded-full bg-[radial-gradient(circle_at_center,rgba(185,28,28,0.10),transparent_70%)] blur-2xl"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md rounded-[26px] border border-slate-200/80 bg-white p-6 shadow-[0_20px_60px_-15px_rgba(15,23,42,0.08)] sm:p-10">
        <div className="flex items-center gap-3">
          <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-white shadow-sm">
            <Image
              src={assetPath("/assets/RamsLogoFIX.png")}
              alt="RAMS Laboratory"
              width={44}
              height={44}
              priority
              className="h-9 w-9 object-contain"
            />
          </span>
          <p className="font-mono text-[0.58rem] font-semibold uppercase leading-4 tracking-[0.13em] text-red-700 sm:text-[0.68rem] sm:tracking-[0.18em]">
            RAMS Laboratory <span className="text-slate-300">·</span> Alumni
            Portal
          </p>
        </div>

        <h1 className="mt-6 font-display text-3xl font-semibold tracking-[-0.04em] text-[var(--charcoal)] sm:text-[2.1rem]">
          Alumni Sign In
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Sign in to manage your alumni profile and stay connected with the
          laboratory community.
        </p>

        <form onSubmit={submit} className="mt-8 space-y-5">
          <div>
            <label
              htmlFor="email"
              className="mb-2 block text-sm font-semibold text-slate-700"
            >
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={fieldClass}
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-semibold text-slate-700"
            >
              Password
            </label>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={fieldClass}
              toggleStyle="icon"
            />
            <div className="mt-2 flex justify-end">
              <Link
                href="/forgot-password"
                className="rounded text-xs font-semibold text-red-700 transition hover:text-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex h-12 w-full items-center justify-center rounded-xl bg-[#B91C1C] text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#991B1B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-500">
          Don&apos;t have an account?{" "}
          <Link
            href="/alumni/register"
            className="font-semibold text-red-700 transition hover:text-[var(--navy)]"
          >
            Create Alumni Account
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function AlumniLoginPage() {
  return (
    <Suspense
      fallback={
        <AuthLoadingSkeleton
          label="Loading sign in"
          className="bg-[var(--paper)]"
        />
      }
    >
      <LoginContent />
    </Suspense>
  );
}
