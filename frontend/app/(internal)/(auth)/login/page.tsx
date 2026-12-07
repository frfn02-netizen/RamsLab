"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/providers/auth-providers";
import { useToast } from "@/components/providers/toast-providers";
import { getUserFacingError } from "@/lib/api/errors";
import { AuthLoadingSkeleton } from "@/components/skeletons";
import { assetPath } from "@/lib/asset-path";
import PasswordInput from "@/components/password-input";
import { Button } from "@/components/ui";
import { authorizedLoginDestination } from "@/lib/authz";

const loginFieldClass =
  "h-12 w-full rounded-xl border border-slate-200/90 bg-slate-50/90 px-4 text-sm text-[var(--charcoal)] outline-none transition-all placeholder:text-slate-400 focus:border-red-700 focus:bg-white focus:ring-4 focus:ring-red-700/10";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, status, login } = useAuth();
  const { error: notifyError } = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const next = searchParams.get("callbackUrl") ?? searchParams.get("next");
  useEffect(() => {
    if (status === "authenticated" && user) {
      router.replace(authorizedLoginDestination(user, next));
    }
  }, [router, status, user, next]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const authenticatedUser = await login({ email, password });
      router.replace(authorizedLoginDestination(authenticatedUser, next));
    } catch (reason) {
      notifyError(getUserFacingError(reason));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F5F2] p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-6xl overflow-hidden bg-white sm:rounded-[28px] sm:border sm:border-slate-200/70 sm:p-3 sm:shadow-[0_20px_60px_-15px_rgba(15,23,42,0.08)] lg:p-4">
        <div className="grid lg:grid-cols-[1.05fr_1fr]">
          <section className="relative isolate hidden min-h-[23rem] overflow-hidden bg-[var(--navy)] text-white sm:min-h-[27rem] sm:rounded-[22px] lg:flex lg:min-h-[40rem]">
            <Image
              src={assetPath("/assets/vessel.jpeg")}
              alt="Marine engineering research vessel"
              fill
              priority
              sizes="(max-width: 1023px) 100vw, 55vw"
              className="object-cover"
            />
            <div
              className="absolute inset-0 bg-gradient-to-br from-[#071625]/95 via-[#0b2038]/88 to-[#12324f]/70"
              aria-hidden="true"
            />
            <div className="relative z-10 flex min-h-[23rem] w-full flex-col justify-between p-8 sm:min-h-[27rem] lg:min-h-[40rem] lg:p-10">
              <div className="hero-entrance">
                <div className="inline-flex rounded-2xl bg-white/95 p-2 shadow-sm backdrop-blur">
                  <div className="relative h-16 w-16 sm:h-20 sm:w-20">
                    <Image
                      src={assetPath("/assets/RamsLogoFIX.png")}
                      alt="RAMS Laboratory"
                      fill
                      sizes="100%"
                      className="object-contain"
                    />
                  </div>
                </div>
                <p className="mt-6 font-display text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
                  RAMS Laboratory
                </p>
                <p className="mt-2 max-w-[18rem] text-sm leading-6 text-white/70">
                  Reliability · Safety · Marine Systems
                </p>
              </div>

              <div className="mt-14 max-w-xl sm:mt-16">
                <p className="font-mono text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-red-200">
                  Institutional access
                </p>
                <p className="mt-5 max-w-lg font-display text-3xl font-semibold leading-[1.1] tracking-[-0.04em] sm:text-4xl xl:text-[2.75rem]">
                  Research and engineering for reliability, safety, Management,
                  and marine systems.
                </p>
                <span
                  className="mt-7 block h-0.5 w-12 bg-[var(--rams-red)]"
                  aria-hidden="true"
                />
                <p className="mt-6 max-w-md text-sm leading-7 text-white/70">
                  Institut Teknologi Sepuluh Nopember
                </p>
              </div>

              <p className="mt-10 text-xs uppercase tracking-[0.16em] text-white/50">
                Authorized users only
              </p>
            </div>
          </section>

          <section className="relative flex items-center overflow-hidden bg-white px-6 py-10 sm:px-12 lg:px-16">
            <div
              className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle_at_center,rgba(185,28,28,0.12),transparent_70%)] blur-2xl"
              aria-hidden="true"
            />

            <div className="relative w-full">
              <div className="hero-entrance">
                <p className="flex items-center gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-red-700">
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-red-700 text-[10px] font-bold leading-none text-white"
                    aria-hidden="true"
                  >
                    R
                  </span>
                  RAMS Platform
                </p>
                <h1 className="mt-4 font-display text-3xl font-semibold tracking-[-0.04em] text-[var(--charcoal)] sm:text-4xl">
                  Welcome back
                </h1>
                <p className="mt-3 max-w-sm text-sm leading-6 text-[var(--gray)]">
                  Sign in to your RAMS Laboratory workspace to manage meetings,
                  publications, and research activity.
                </p>
              </div>

              <form onSubmit={submit} className="mt-9 space-y-5">
                <div>
                  <label
                    htmlFor="email"
                    className="mb-2 block text-sm font-medium text-slate-700"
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
                    className={loginFieldClass}
                  />
                </div>
                <div>
                  <label
                    htmlFor="password"
                    className="mb-2 block text-sm font-medium text-slate-700"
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
                    className={loginFieldClass}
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
                <Button
                  type="submit"
                  disabled={submitting}
                  variant="danger"
                  className="h-12 w-full rounded-xl text-sm font-semibold shadow-sm transition hover:shadow-md disabled:opacity-70"
                >
                  {submitting ? "Signing in…" : "Sign in"}
                </Button>
              </form>

              <p className="mt-10 border-t border-slate-100 pt-6 text-xs leading-5 text-slate-500">
                Need account access? Contact the RAMS Laboratory administrator.
              </p>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <AuthLoadingSkeleton
          label="Loading sign in"
          className="bg-[var(--navy)]"
        />
      }
    >
      <LoginContent />
    </Suspense>
  );
}
