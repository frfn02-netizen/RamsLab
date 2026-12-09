"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/providers/auth-providers";
import { useToast } from "@/components/providers/toast-providers";
import { getUserFacingError } from "@/lib/api/errors";
import { AuthLoadingSkeleton } from "@/components/skeletons";
import PasswordInput from "@/components/password-input";
import { assetPath } from "@/lib/asset-path";
import { deriveAngkatanFromTahunAngkatan } from "@/lib/alumni-angkatan-suggestion";

const fieldClass =
  "h-12 w-full rounded-xl border border-slate-200/90 bg-slate-50/90 px-4 text-base text-[var(--charcoal)] outline-none transition-all placeholder:text-slate-400 focus:border-red-700 focus:bg-white focus:ring-4 focus:ring-red-700/10 sm:text-sm";

function RegisterContent() {
  const router = useRouter();
  const { user, status, register } = useAuth();
  const { error: notifyError } = useToast();
  const [fullName, setFullName] = useState("");
  const [tahunAngkatan, setTahunAngkatan] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    fullName?: string;
    tahunAngkatan?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const cohort = deriveAngkatanFromTahunAngkatan(tahunAngkatan);

  useEffect(() => {
    if (status === "authenticated" && user) {
      if (user.role === "ALUMNI") router.replace("/alumni/dashboard");
      else router.replace("/dashboard");
    }
  }, [status, user, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: typeof fieldErrors = {};
    if (!fullName.trim() || fullName.trim().length < 2)
      nextErrors.fullName = "Full name must be at least 2 characters.";
    const tahunAngkatanValue = tahunAngkatan.trim();
    if (
      !tahunAngkatanValue ||
      !/^\d{4}$/.test(tahunAngkatanValue) ||
      Number(tahunAngkatanValue) < 1961 ||
      Number(tahunAngkatanValue) > 2059
    )
      nextErrors.tahunAngkatan =
        "Tahun Angkatan must be a whole number between 1961 and 2059.";
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      nextErrors.email = "Enter a valid email address.";
    if (password.length < 8)
      nextErrors.password = "Password must be at least 8 characters.";
    if (password.length > 128)
      nextErrors.password = "Password must be 128 characters or fewer.";
    if (password !== confirmPassword)
      nextErrors.confirmPassword = "Passwords do not match.";
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await register({
        fullName: fullName.trim(),
        tahunAngkatan: Number(tahunAngkatan.trim()),
        email: email.trim(),
        password,
        confirmPassword,
      });
      window.sessionStorage.setItem(
        "rams_alumni_registration_notice",
        "Account created successfully. Please complete your alumni profile. Your profile will be reviewed by an administrator before publication.",
      );
      router.replace("/alumni/dashboard");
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
      <div
        className="pointer-events-none absolute -bottom-32 -left-24 h-[24rem] w-[24rem] rounded-full bg-[radial-gradient(circle_at_center,rgba(11,32,56,0.07),transparent_70%)] blur-2xl"
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-xl rounded-[26px] border border-slate-200/80 bg-white p-6 shadow-[0_20px_60px_-15px_rgba(15,23,42,0.08)] sm:p-10">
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
            Network
          </p>
        </div>

        <h1 className="mt-6 font-display text-3xl font-semibold tracking-[-0.04em] text-[var(--charcoal)] sm:text-[2.1rem]">
          Create Alumni Account
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Fill in your details to join the alumni network.
        </p>

        <form onSubmit={submit} className="mt-8 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="fullName"
                className="mb-2 block text-sm font-semibold text-slate-700"
              >
                Full Name
              </label>
              <input
                id="fullName"
                name="fullName"
                type="text"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  setFieldErrors((c) => ({ ...c, fullName: undefined }));
                }}
                className={fieldClass}
              />
              {fieldErrors.fullName && (
                <p className="mt-1.5 text-xs text-red-600">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label
                  htmlFor="tahunAngkatan"
                  className="block text-sm font-semibold text-slate-700"
                >
                  Tahun Angkatan
                </label>
                <span
                  aria-live="polite"
                  className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${
                    cohort !== undefined
                      ? "border-red-200/80 bg-red-50 text-red-700"
                      : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  {cohort !== undefined ? `Cohort P${cohort}` : "P auto"}
                </span>
              </div>
              <input
                id="tahunAngkatan"
                name="tahunAngkatan"
                type="number"
                inputMode="numeric"
                autoComplete="off"
                required
                min="1961"
                max="2059"
                placeholder="e.g. 2015"
                value={tahunAngkatan}
                onChange={(e) => {
                  setTahunAngkatan(e.target.value);
                  setFieldErrors((c) => ({
                    ...c,
                    tahunAngkatan: undefined,
                  }));
                }}
                className={fieldClass}
              />
              {fieldErrors.tahunAngkatan && (
                <p className="mt-1.5 text-xs text-red-600">
                  {fieldErrors.tahunAngkatan}
                </p>
              )}
            </div>
          </div>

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
              onChange={(e) => {
                setEmail(e.target.value);
                setFieldErrors((c) => ({ ...c, email: undefined }));
              }}
              className={fieldClass}
            />
            {fieldErrors.email && (
              <p className="mt-1.5 text-xs text-red-600">
                {fieldErrors.email}
              </p>
            )}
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
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFieldErrors((c) => ({ ...c, password: undefined }));
              }}
              className={fieldClass}
              toggleStyle="icon"
            />
            {fieldErrors.password && (
              <p className="mt-1.5 text-xs text-red-600">
                {fieldErrors.password}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="confirmPassword"
              className="mb-2 block text-sm font-semibold text-slate-700"
            >
              Confirm Password
            </label>
            <PasswordInput
              id="confirmPassword"
              name="confirmPassword"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setFieldErrors((c) => ({
                  ...c,
                  confirmPassword: undefined,
                }));
              }}
              className={fieldClass}
              toggleStyle="icon"
              label="confirm password"
            />
            {fieldErrors.confirmPassword && (
              <p className="mt-1.5 text-xs text-red-600">
                {fieldErrors.confirmPassword}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex h-12 w-full items-center justify-center rounded-xl bg-[#B91C1C] text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#991B1B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {submitting ? "Creating Account…" : "Create Alumni Account"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-500">
          Already have an account?{" "}
          <Link
            href="/alumni/login"
            className="font-semibold text-red-700 transition hover:text-[var(--navy)]"
          >
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function AlumniRegisterPage() {
  return (
    <Suspense
      fallback={
        <AuthLoadingSkeleton
          label="Loading registration"
          className="bg-[var(--paper)]"
        />
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
