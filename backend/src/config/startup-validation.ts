const MIN_CRON_SECRET_LENGTH = 16;

export type ProductionEnvironmentIssue = {
  variable: "AUTH_COOKIE_DOMAIN" | "CRON_SECRET" | "MAILJET_DRY_RUN";
  reason: "missing" | "too_short" | "dry_run_enabled";
};

function readTrimmed(env: NodeJS.ProcessEnv, name: string): string {
  return env[name]?.trim() ?? "";
}

export function collectProductionEnvironmentIssues(
  env: NodeJS.ProcessEnv = process.env,
): ProductionEnvironmentIssue[] {
  if (env.NODE_ENV !== "production") return [];

  const issues: ProductionEnvironmentIssue[] = [];

  if (!readTrimmed(env, "AUTH_COOKIE_DOMAIN")) {
    issues.push({ variable: "AUTH_COOKIE_DOMAIN", reason: "missing" });
  }

  const cronSecret = readTrimmed(env, "CRON_SECRET");
  if (!cronSecret) {
    issues.push({ variable: "CRON_SECRET", reason: "missing" });
  } else if (cronSecret.length < MIN_CRON_SECRET_LENGTH) {
    issues.push({ variable: "CRON_SECRET", reason: "too_short" });
  }

  if (readTrimmed(env, "MAILJET_DRY_RUN").toLowerCase() === "true") {
    issues.push({ variable: "MAILJET_DRY_RUN", reason: "dry_run_enabled" });
  }

  return issues;
}


export function assertProductionEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): void {
  const issues = collectProductionEnvironmentIssues(env);
  if (issues.length === 0) return;

  const names = issues.map((issue) => issue.variable);

  console.error(
    JSON.stringify({
      level: "fatal",
      event: "invalid_production_environment",
      message: `Production startup refused: ${names.join(", ")}`,
      variables: issues,
      hint: "AUTH_COOKIE_DOMAIN and CRON_SECRET (>= 16 characters) are required in production, and MAILJET_DRY_RUN must not be true.",
    }),
  );

  process.exit(1);
}
