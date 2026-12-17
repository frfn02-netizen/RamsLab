// Generic Mailjet transport. Mailjet is reserved for the H-24h meeting
// reminder engine; password reset and lecturer onboarding do not send email.
import { env } from "../config/env.js";

const MAILJET_SEND_ENDPOINT = "https://api.mailjet.com/v3.1/send";
const MAILJET_TIMEOUT_MS = 8000;
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DEFAULT_SENDER_NAME = "RAMS Platform";

export type EmailFailureReason =
  | "not_configured"
  | "provider_error"
  | "authentication_failed"
  | "connection_failed"
  | "envelope_rejected"
  | "timeout"
  | "invalid_response";

export type EmailAcceptanceStatus = "accepted" | "failed" | "not_configured";

export interface EmailSendResult {
  sent: boolean;
  status: EmailAcceptanceStatus;
  provider: string;
  providerMessageId?: string;
  httpStatus?: number;
  reason?: EmailFailureReason;
}

export interface TransactionalEmailAttachment {
  contentType: string;
  filename: string;
  base64Content: string;
}

export interface TransactionalEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: TransactionalEmailAttachment[];
}

export interface MailjetDiagnostics {
  provider: "mailjet";
  emailDeliveryConfigured: boolean;
  mailjetConfigured: boolean;
  mailjetApiKeyConfigured: boolean;
  mailjetSecretKeyConfigured: boolean;
  mailjetSenderEmailConfigured: boolean;
  mailjetSenderDomain: string | null;
  mailjetSenderNameConfigured: boolean;
  dryRun: boolean;
}

interface MailjetConfiguration {
  apiKey?: string;
  secretKey?: string;
  senderEmail?: string;
  senderName: string;
}

let transportOverride: typeof fetch | null = null;

/**
 * Test-only transport injection. A supplied transport bypasses the dry-run
 * gate so unit tests can inspect the exact Mailjet payload without network
 * access.
 */
export function setMailjetTransportForTesting(impl: typeof fetch | null) {
  transportOverride = impl;
}

function readConfiguration(): MailjetConfiguration {
  const apiKey = env.MAILJET_API_KEY?.trim();
  const secretKey =
    env.MAILJET_SECRET_KEY?.trim() || env.MAILJET_API_SECRET?.trim();
  const senderEmail = env.MAILJET_SENDER_EMAIL?.trim();
  const senderName =
    env.MAILJET_SENDER_NAME?.replace(/[\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || DEFAULT_SENDER_NAME;

  return { apiKey, secretKey, senderEmail, senderName };
}

function isConfigured(config: MailjetConfiguration) {
  return Boolean(
    config.apiKey &&
    config.secretKey &&
    config.senderEmail &&
    EMAIL_PATTERN.test(config.senderEmail),
  );
}

export function isMailjetConfigured(): boolean {
  return isConfigured(readConfiguration());
}

export function isMailjetDryRun(): boolean {
  return (
    env.NODE_ENV === "test" ||
    env.MAILJET_DRY_RUN?.trim().toLowerCase() === "true"
  );
}

export function getMailjetConfigurationDiagnostics(): MailjetDiagnostics {
  const config = readConfiguration();
  return {
    provider: "mailjet",
    emailDeliveryConfigured: isConfigured(config),
    mailjetConfigured: isConfigured(config),
    mailjetApiKeyConfigured: Boolean(config.apiKey),
    mailjetSecretKeyConfigured: Boolean(config.secretKey),
    mailjetSenderEmailConfigured: Boolean(config.senderEmail),
    mailjetSenderDomain: config.senderEmail?.match(/@([^>\s]+)$/)?.[1] ?? null,
    mailjetSenderNameConfigured: Boolean(env.MAILJET_SENDER_NAME?.trim()),
    dryRun: isMailjetDryRun(),
  };
}

function failureReasonForStatus(httpStatus: number): EmailFailureReason {
  if (httpStatus === 401 || httpStatus === 403) return "authentication_failed";
  if (httpStatus === 408 || httpStatus === 504) return "timeout";
  return "provider_error";
}

function isTimeoutError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    ((error as { name?: unknown }).name === "TimeoutError" ||
      (error as { name?: unknown }).name === "AbortError")
  );
}

const MAX_LOGGED_ERRORS = 5;
const MAX_LOGGED_TEXT = 300;
const EMAIL_IN_TEXT = /[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+/g;

interface MailjetMessageResult {
  Status?: unknown;
  Errors?: unknown;
  To?: Array<{ MessageID?: unknown; MessageUUID?: unknown }>;
}

interface MailjetResponseBody {
  Messages?: unknown;
  ErrorCode?: unknown;
  ErrorMessage?: unknown;
  StatusCode?: unknown;
}

export interface SanitizedMailjetError {
  errorCode?: string;
  statusCode?: string;
  errorMessage?: string;
  errorRelatedTo?: string[];
}

function sanitizeLogText(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const text = String(value)
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(EMAIL_IN_TEXT, "[redacted-email]")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return undefined;
  return text.length > MAX_LOGGED_TEXT
    ? `${text.slice(0, MAX_LOGGED_TEXT)}…`
    : text;
}

function sanitizeRelated(value: unknown): string[] | undefined {
  const list = Array.isArray(value)
    ? value
    : value === undefined || value === null
      ? []
      : [value];
  const cleaned = list
    .map(sanitizeLogText)
    .filter((entry): entry is string => Boolean(entry))
    .slice(0, MAX_LOGGED_ERRORS);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function sanitizeMailjetErrors(
  errors: unknown,
): SanitizedMailjetError[] | undefined {
  if (!Array.isArray(errors)) return undefined;

  const sanitized = errors
    .slice(0, MAX_LOGGED_ERRORS)
    .map((entry) => {
      const record =
        typeof entry === "object" && entry !== null
          ? (entry as Record<string, unknown>)
          : {};
      const related = sanitizeRelated(record.ErrorRelatedTo);
      const item: SanitizedMailjetError = {};
      const errorCode = sanitizeLogText(record.ErrorCode);
      const statusCode = sanitizeLogText(record.StatusCode);
      const errorMessage = sanitizeLogText(record.ErrorMessage);
      if (errorCode) item.errorCode = errorCode;
      if (statusCode) item.statusCode = statusCode;
      if (errorMessage) item.errorMessage = errorMessage;
      if (related) item.errorRelatedTo = related;
      return item;
    })
    .filter((entry) => Object.keys(entry).length > 0);

  return sanitized.length > 0 ? sanitized : undefined;
}

function sanitizeTopLevelError(
  body: MailjetResponseBody | null,
): SanitizedMailjetError | undefined {
  if (!body) return undefined;
  const errorCode = sanitizeLogText(body.ErrorCode);
  const statusCode = sanitizeLogText(body.StatusCode);
  const errorMessage = sanitizeLogText(body.ErrorMessage);
  if (!errorCode && !statusCode && !errorMessage) return undefined;
  return {
    ...(errorCode ? { errorCode } : {}),
    ...(statusCode ? { statusCode } : {}),
    ...(errorMessage ? { errorMessage } : {}),
  };
}

async function readJsonBody(
  response: Response,
): Promise<MailjetResponseBody | null> {
  const raw = await response.text().catch(() => "");
  if (!raw.trim()) return null;
  try {
    return JSON.parse(raw) as MailjetResponseBody;
  } catch {
    return null;
  }
}

export async function sendEmail(
  message: TransactionalEmail,
): Promise<EmailSendResult> {
  const config = readConfiguration();
  if (!isConfigured(config)) {
    return {
      sent: false,
      status: "not_configured",
      provider: "mailjet",
      reason: "not_configured",
    };
  }
  if (!EMAIL_PATTERN.test(message.to)) {
    return {
      sent: false,
      status: "failed",
      provider: "mailjet",
      reason: "envelope_rejected",
    };
  }

  if (!transportOverride && isMailjetDryRun()) {
    console.info("Mailjet dry run: message not sent", {
      recipients: [message.to],
      subject: message.subject,
    });
    return { sent: true, status: "accepted", provider: "mailjet" };
  }

  const authorization = `Basic ${Buffer.from(
    `${config.apiKey}:${config.secretKey}`,
  ).toString("base64")}`;

  let response: Response;
  try {
    response = await (transportOverride ?? fetch)(MAILJET_SEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        Messages: [
          {
            From: { Email: config.senderEmail, Name: config.senderName },
            To: [{ Email: message.to }],
            Subject: message.subject,
            TextPart: message.text,
            ...(message.html ? { HTMLPart: message.html } : {}),
            ...(message.attachments?.length
              ? {
                  Attachments: message.attachments.map((attachment) => ({
                    ContentType: attachment.contentType,
                    Filename: attachment.filename,
                    Base64Content: attachment.base64Content,
                  })),
                }
              : {}),
          },
        ],
      }),
      signal: AbortSignal.timeout(MAILJET_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = isTimeoutError(error) ? "timeout" : "connection_failed";
    console.error("Mailjet send failed", {
      provider: "mailjet",
      status: "failed",
      reason,
    });
    return { sent: false, status: "failed", provider: "mailjet", reason };
  }

  const body = await readJsonBody(response);

  if (!response.ok) {
    const reason = failureReasonForStatus(response.status);
    const messages = body?.Messages;
    const message = Array.isArray(messages)
      ? (messages[0] as MailjetMessageResult | undefined)
      : undefined;
    const topLevelError = sanitizeTopLevelError(body);
    const errors = sanitizeMailjetErrors(message?.Errors);

    console.error("Mailjet rejected a message", {
      provider: "mailjet",
      status: "failed",
      reason,
      httpStatus: response.status,
      ...(topLevelError ? { error: topLevelError } : {}),
      ...(errors ? { errors } : {}),
    });
    return {
      sent: false,
      status: "failed",
      provider: "mailjet",
      httpStatus: response.status,
      reason,
    };
  }

  if (!body) {
    console.error("Mailjet returned an unreadable response", {
      provider: "mailjet",
      status: "failed",
      reason: "invalid_response",
      httpStatus: response.status,
    });
    return {
      sent: false,
      status: "failed",
      provider: "mailjet",
      httpStatus: response.status,
      reason: "invalid_response",
    };
  }

  const result = Array.isArray(body.Messages)
    ? (body.Messages[0] as MailjetMessageResult | undefined)
    : undefined;

  if (result?.Status !== "success") {
    const topLevelError = sanitizeTopLevelError(body);
    const errors = sanitizeMailjetErrors(result?.Errors);

    console.error("Mailjet returned an unsuccessful message status", {
      provider: "mailjet",
      status: "failed",
      reason: "provider_error",
      httpStatus: response.status,
      messageStatus: sanitizeLogText(result?.Status) ?? null,
      ...(topLevelError ? { error: topLevelError } : {}),
      ...(errors ? { errors } : {}),
    });
    return {
      sent: false,
      status: "failed",
      provider: "mailjet",
      httpStatus: response.status,
      reason: "provider_error",
    };
  }

  const recipient = result.To?.[0];
  const providerMessageId =
    typeof recipient?.MessageID === "string" && recipient.MessageID
      ? recipient.MessageID
      : typeof recipient?.MessageUUID === "string" && recipient.MessageUUID
        ? recipient.MessageUUID
        : undefined;

  if (!providerMessageId) {
    console.warn("Mailjet accepted a message without a tracking id", {
      provider: "mailjet",
      status: "accepted",
      httpStatus: response.status,
    });
  }

  return {
    sent: true,
    status: "accepted",
    provider: "mailjet",
    ...(providerMessageId ? { providerMessageId } : {}),
  };
}
