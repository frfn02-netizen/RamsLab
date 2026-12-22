# RAMS Backend

## Email configuration

All transactional email (password reset, lecturer onboarding, meeting alerts, and reminders) is delivered through the Mailjet Send API v3.1 in `src/lib/mailjet.ts` using native `fetch` and HTTP Basic authentication. There is no secondary provider and no SMTP dependency.

```env
MAILJET_API_KEY=your-mailjet-api-key
MAILJET_SECRET_KEY=your-mailjet-secret-key
MAILJET_SENDER_EMAIL=no-reply@your-verified-domain
MAILJET_SENDER_NAME="RAMS Platform"
MAILJET_DRY_RUN=false
FRONTEND_URL=https://rams.co.id
```

`MAILJET_SENDER_EMAIL` must be an approved sender address or belong to an authenticated sending domain in the Mailjet account. `MAILJET_SENDER_NAME` is optional and defaults to `RAMS Platform`.

Do not reuse credentials that were shared in chat, email, or tickets. Rotate them in the Mailjet dashboard before enabling delivery. The API key and secret are sent only from the backend to `https://api.mailjet.com/v3.1/send`; they are never returned by the admin health endpoint, written to logs, or exposed to the frontend.

Set `MAILJET_DRY_RUN=true` to log recipients and the subject without calling the Mailjet API. Tests always dry-run unless they inject a transport explicitly. Delivery requests time out after 8 seconds.

Mailjet returns HTTP 200 with a per-message `Status`. A `success` status is treated as accepted, not as inbox delivery. Any other status is reported as `provider_error`. Authentication failures, timeouts, network failures, and malformed responses are mapped to sanitized reasons without logging the response body, recipient, or credentials.

### Meetings reminders

Meeting creation notifications and the reminder cron use the native Mailjet
client in `src/lib/mailjet.ts`. Creation alerts send to all active `ADMIN` and
`DOSEN` users in `users`, deduplicated by email. The meeting is written before
notification delivery, and a failed send leaves the meeting saved while the UI
reports the warning.

```env
MAILJET_API_KEY=your-mailjet-api-key
MAILJET_SECRET_KEY=your-mailjet-secret-key
MAILJET_SENDER_EMAIL=no-reply@your-verified-domain
MAILJET_SENDER_NAME="RAMS Platform"
CRON_SECRET=your-long-random-cron-secret
```

Call `GET` or `POST /api/cron/meeting-reminders` with
`Authorization: Bearer $CRON_SECRET` every few minutes. The endpoint is the
single trigger for reminder delivery: it runs the delivery cycle, which
reconciles scheduled deliveries, claims each one atomically, and records the
outcome. There is no in-process scheduler and no interval loop.

Reminders are implemented as an isolated module under `src/modules/meeting-reminders/`. They are delivered by email through the same Mailjet client used for transactional email; there is no other channel.

```env
MEETING_REMINDER_POLL_MS=60000
MEETING_REMINDER_TIMEZONE=Asia/Jakarta
MEETING_REMINDER_MAX_ATTEMPTS=4
MEETING_REMINDER_LEASE_MS=120000
MEETING_REMINDER_RETRY_BASE_MS=60000
MEETING_REMINDER_RETRY_CAP_MS=900000
```

Behavior:

- Reminders are sent 24 hours and 1 hour before `startAt`.
- First attempts use grace windows of 60 minutes and 10 minutes respectively.
- Recipients are `createdBy`, internal `participantIds`, and the meeting's additional reminder emails. Active `ADMIN` and `DOSEN` accounts are eligible. PIC fields never add recipients, and external participants are excluded.
- Dates are rendered in `Asia/Jakarta`.
- No reminder is sent at or after the meeting start.
- Rescheduling creates reminders for the new time, preserves sent history, and cancels obsolete pending reminders.
- Cancelling a meeting cancels pending reminders. No cancellation message is sent.
- Hard-deleted meetings are handled by orphan cleanup.
- The cron endpoint runs the delivery cycle. Multiple API instances are supported through a unique delivery index and atomic per-delivery claims.
- Startup ensures the reminder delivery indexes exist and drops obsolete index names.
- When Mailjet is not configured, the cycle expires sending leases and cleans up obsolete deliveries but does not dispatch.

Delivery status:

- `accepted` from the provider is not proof of delivery.
- Known transient failures retry with exponential backoff up to 4 attempts.
- Ambiguous outcomes after transmission (timeouts, connection loss, invalid responses, 5xx where acceptance cannot be ruled out) become `unknown` and are not automatically retried.
- Expired `sending` leases become `unknown` for operator review.
- Exactly-once delivery is not guaranteed. Final account and meeting checks run immediately before the adapter call, but a small race remains between that check and the external provider request. An already-started external request cannot be transactionally cancelled.

### Meeting calendar invites

With `MEETING_CALENDAR_INVITES_ENABLED=true`, a single (non-recurring) meeting
is added to the calendar of its creator and every invited participant: the
same recipients as reminders, including emails added by hand. Each recipient
gets an email with an `.ics` attachment (`METHOD:REQUEST` or `METHOD:CANCEL`).
Outlook and Google Calendar read it as a meeting invite.

| Change in RAMS                               | What each recipient gets                    |
| -------------------------------------------- | ------------------------------------------- |
| Meeting created                              | Invitation                                  |
| Title, time, location, link, or agenda edited | Updated invitation (same UID, higher SEQUENCE) |
| Participant added                            | Invitation, sent to that participant only   |
| Participant removed                          | Cancellation, sent to that participant only |
| Meeting cancelled or deleted                 | Cancellation                                |

How it works:

- The meeting service records the wanted state per recipient in
  `meeting_calendar_invites` and returns. A failure there is logged and never
  fails the meeting request.
- The invites for that meeting are then sent in the background. The scheduled
  cycle (in-process scheduler and `/api/cron/meeting-reminders`) sends anything
  left over and retries failures with the `MEETING_REMINDER_*` retry settings.
- SEQUENCE only grows per recipient, so calendars never ignore a newer message
  as stale.
- The `.ics` ORGANIZER is the Mailjet sender address with the creator's name,
  and the creator is an attendee. With the creator's own address as
  ORGANIZER, Gmail shows "Unable to load event" on the creator's copy.
- An online meeting has no LOCATION, so calendars offer no directions; its
  link is in DESCRIPTION and URL. An offline meeting's LOCATION is the venue
  text.
- Ambiguous provider outcomes and expired leases are retried, unlike
  reminders: resending the same UID and SEQUENCE updates the existing event.
- Meetings that have already ended are left alone. Recurring series are not
  covered yet; they keep the `.ics` attached to their reminder emails.
- While invites are on, single meetings get no reminder emails (24 hours,
  1 hour, 15 minutes before). The invitation sent when the meeting is
  scheduled is their only email until something visible changes, and the
  calendar app reminds people before the meeting. Reminders already queued
  for such a meeting are cancelled on the next cycle. Recurring series still
  get reminder emails.

### Agenda access

The shared Meetings agenda is restricted to authenticated `ADMIN` and `DOSEN`
accounts. The legacy `STUDENT` role, lab-membership records, and the public
schedule module are no longer part of the product. `ALUMNI` accounts keep their
separate self-service portal but cannot access `/meetings`.

Backend meeting routes enforce the role on every request and return `401` when
the session is missing and `403` for an unsupported role. The Next.js
`/meetings` layout validates the httpOnly session cookie against `/api/auth/me`
before rendering and redirects unauthenticated visitors to the localized login
flow with a safe `callbackUrl`.

Run the legacy-role cleanup once after deploying this change:

```bash
npm run migrate:remove-student-role          # dry run
npm run migrate:remove-student-role -- --apply
```

The migration deactivates legacy `STUDENT` documents, increments their token
version to invalidate existing sessions, and removes student-only identity
fields. Review the dry-run email list before applying it.

Agenda endpoints:

```text
GET /api/meetings/agenda?from=<ISO>&to=<ISO>&limit=<1-200>&offset=<n>
GET /api/meetings/calendar?from=<ISO>&to=<ISO>
```

- Agenda read access never grants meeting-management or private-detail access.
- PRIVATE meetings without detail access are reduced to the `Busy` whitelist.
- Detail access remains ADMIN, creator, or internal participant.
- My Meetings remains creator-only in the frontend.

### Operational diagnostics

As an authenticated ADMIN, inspect:

```text
GET /api/admin/health
```

The response includes `emailDeliveryConfigured`, `provider`, boolean Mailjet credential status, `mailjetSenderDomain`, `dryRun`, and trust proxy status. It never returns the Mailjet API key, secret, or reset token. The public `/api/health` does not expose these fields.

Mailjet is reserved for the H-24h meeting reminder cycle. Lecturer onboarding and self-service password reset do not send email; admins share one-time temporary passwords directly.

Backend logs use these safe events:

- `Mailjet send failed`: provider, status, sanitized reason.
- `Mailjet rejected a message`: provider, status, sanitized reason, HTTP status.
- `Mailjet returned an unexpected response`: provider, status, sanitized reason, HTTP status.

Recipients, temporary passwords, reset URLs, App Passwords, and API keys are never logged.

### Provider status limits

`accepted` means the provider accepted the send request. It is not proof of inbox delivery. Gmail delivery, spam placement, bounces, and complaints must be checked in the Gmail account, Resend dashboard, or provider webhooks.

### Manual reminder email test

1. Configure Mailjet and restart the backend.
2. Sign in as ADMIN and check `GET /api/admin/health`.
3. Schedule a meeting that starts within the next 24 hours and includes an additional reminder email.
4. Trigger `POST /api/cron/meeting-reminders` with `CRON_SECRET`.
5. Check the recipient inbox and the sanitized Mailjet log events. Do not treat accepted provider status as delivery proof.
6. If sending fails, use the sanitized log reason and the Mailjet dashboard.
