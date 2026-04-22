# Email + webhook white-label audit

**TODOs:** [TODO-107](./REDESIGN-BRANCH-GAP-CLOSURE.md#todo-107--audit-email-templates-for-chatforge-brand-leaks) · [TODO-107b](./REDESIGN-BRANCH-GAP-CLOSURE.md#todo-107b--build-brevo-backed-outbound-email-pipeline) · [TODO-108](./REDESIGN-BRANCH-GAP-CLOSURE.md#todo-108--audit-webhook-payloads-for-chatforge-references)
**Branch:** `dashboard-redesign-handoff`
**Created:** 2026-04-21
**TODO-107b shipped:** 2026-04-22 — audit context below preserved for history; outbound email pipeline landed per [TODO-107b post-shipping notes](#todo-107b-shipping-notes-2026-04-22) at the bottom of this doc.
**Methodology:** `grep` every string/module that could touch an email or an outbound webhook in `packages/server/src/`, then trace each call site to (a) whether real dispatch happens today, (b) who the recipient is (end-user vs. tenant admin), (c) whether the outgoing bytes contain any ChatForge-branded string that a non-admin could see.

> Per Ground Rule 2 (white-label is non-negotiable), any bytes an end user sees must be tenant-configured. Admin-facing surfaces (password reset for a tenant's own owner, dead-letter alert to the tenant's own owner) are allowed to stay ChatForge-branded because only a ChatForge customer admin ever reads them.

---

## Scenario classification

| Track | Scenario | Evidence |
|-------|----------|----------|
| **Email** | **C — partially implemented** | One working transport (`packages/server/src/lib/email.ts`, Nodemailer + generic SMTP) + two *admin-facing* callers. Zero end-user-facing email templates exist. |
| **Webhook** | **D — fully implemented, needs white-label prep** | Full BullMQ worker in `packages/server/src/modules/lead/webhook.worker.ts` with retries, dead-letter, `Idempotency-Key` header, end-to-end metrics. Payload is already tenant-neutral — no `source: "chatforge"` or similar brand leak. |

The scope decision follows directly:

- **TODO-107** — admin-facing emails don't need white-labelling (Bucket B). End-user email templates *don't exist yet*, so white-labelling them is vacuously true today. Per Ground Rule 4 (only add backend code when genuinely new), shipping an `EmailConfigSchema` + `resolveEmail` helper + Settings UI for a feature that has zero callers is premature: when the Brevo-backed outbound email pipeline lands (**TODO-107b**, see below), its shape will be driven by Brevo's API surface and the first real end-user email template, not by a guess written today. The correct outcome here is a closed TODO-107 with an explicit deferral and a logged TODO-107b that owns the schema + helper + UI when real callers exist.
- **TODO-108** — webhook dispatch works end-to-end, payload is clean. Ship the tenant-config `integrations.webhookSourceName` override so a tenant who wants the payload to say `source: "acme"` can configure it, and the server starts emitting the field once set. Low-risk additive change, no honest-disabled state required.

---

## Email — current state

### Infrastructure

| Field | Value |
|-------|-------|
| Transport | Nodemailer generic SMTP (`host`/`port`/`user`/`pass`) |
| File | `packages/server/src/lib/email.ts` |
| Vendor | **None chosen.** Works against any SMTP server. Trivial to point at Brevo's SMTP relay (`smtp-relay.brevo.com:587`) via env vars — no code change. |
| Env vars | `SMTP_HOST`, `SMTP_PORT` (default `587`), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (default `noreply@chatforge.dev`) |
| Dev setup | **Not configured.** When `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` are missing, `sendEmail()` logs the message via pino and returns quietly (seen in `lib/email.ts:42-52`). No Mailpit / MailHog in the repo. Dev today = log-only. |
| Template engine | None. Plain string concatenation inside each caller (`auth.service.ts`, `webhook-alerting.ts`). |

### Emails sent today (actual working sends)

**Bucket A — end-user-facing:** *(zero)*

No code path sends email to a tenant's end customers. Lead confirmation, OOS back-in-stock notifications, ingest replies — none exist. The tracker references them but no module implements them.

**Bucket B — admin-facing (stays ChatForge-branded):**

| file:line | Email type | Trigger | Template location | Branding notes |
|-----------|-----------|---------|-------------------|----------------|
| `packages/server/src/modules/auth/auth.service.ts:195-216` | Password reset | Tenant admin submits `POST /auth/forgot-password` | Inline in `requestPasswordReset()` — plain text + plain HTML | From = `SMTP_FROM` (`noreply@chatforge.dev` default). No ChatForge string in subject or body. `resetLink` uses `env.API_BASE_URL`, which is tenant-neutral. **Recipient is always the tenant's own admin user** — no end-user exposure. |
| `packages/server/src/modules/lead/webhook-alerting.ts:41-151` | Webhook dead-letter alert | BullMQ webhook worker terminal failure after N retries | Inline in `webhookDeadAlertHandler()` — plain text + inline-styled HTML | From = `SMTP_FROM`. Subject = `Lead webhook delivery failed`. No ChatForge brand in body. **Recipient is always the tenant's own owner** (`db.user.findFirst({ tenantId, role: 'owner' })`). Admin-facing. |

### Emails referenced but NOT implemented

Per grep + tracker cross-reference:

| Reference | Status | Follow-up |
|-----------|--------|-----------|
| Lead confirmation to visitor (end-user) | Not implemented. Mentioned in TODO-107. | Deferred to new **TODO-107b** (build outbound email pipeline). |
| OOS back-in-stock notification (end-user) | Not implemented. Mentioned in TODO-107. | Deferred to **TODO-107b**. |
| Invite email for team members (TODO-202) | Not implemented. `InviteTeammateModal` is honest-disabled. | Will be built as part of TODO-202 once TODO-107b lands. |
| Async export download link (TODO-204) | Not implemented. `ExportConversationsModal` is honest-disabled. | Will be built as part of TODO-204. |
| Human reply delivery (TODO-404) | Not implemented. Composer is honest-disabled. | Will be built as part of TODO-404. |
| Tenant admin login security alerts | Not implemented. Mentioned in TODO-107 (stays ChatForge-branded). | Out of current scope. |

---

## Webhook — current state

### Infrastructure

| Field | Value |
|-------|-------|
| Dispatcher | `packages/server/src/modules/lead/webhook.worker.ts` |
| Queue | BullMQ `QUEUE_NAMES.WEBHOOK`, concurrency 2 |
| Retries | 3 attempts, exponential backoff (1s base) |
| Dead-letter | Terminal failure sets `lead.webhookStatus = 'dead'`, invokes `onDeadHook` → `webhookDeadAlertHandler` (emails tenant owner) |
| SSRF | `validateOutboundUrl()` before `fetch` |
| Timeout | `AbortSignal.timeout(10000)` |
| Metrics | `lead_webhook_delivery_duration_seconds{outcome}`, `lead_webhook_dead_total` |
| Callers | `LeadService.enqueueWebhookDelivery()` (lead-reducer-driven create), `admin.service.ts:398` (manual retry) |
| Config lookup | `tenant.config.webhookUrl` (string) |

### Current outbound payload

Source: `buildWebhookPayload()` in `packages/server/src/modules/lead/lead.service.ts:62-81` and the `body` serialization inside `webhook.worker.ts:93-110`.

```http
POST <tenant.config.webhookUrl>
Content-Type: application/json
Idempotency-Key: lead-<leadId>-<attempt>

{
  "event": "lead_captured",
  "lead": {
    "id": "...",
    "email": "...",
    "name": "...",
    "organization": "...",
    "phone": "...",
    "interestedProduct": "...",
    "type": "...",
    "priority": "...",
    "tags": [...],
    "productInterests": [...],
    "visitorId": "...",
    "score": 72,
    "scoreBreakdown": {...}
  }
}
```

### Brand-leak audit

| Field | Current value | Verdict |
|-------|--------------|---------|
| URL | Tenant-configured | ✅ Clean |
| `event` string | `lead_captured` | ✅ Tenant-neutral |
| `Content-Type` header | `application/json` | ✅ Clean |
| `Idempotency-Key` header | `lead-<id>-<attempt>` | ✅ Tenant-neutral (no `chatforge-` prefix) |
| `X-ChatForge-Signature` header | **Not present.** HMAC signing is not implemented today. | Not a leak. |
| `source` field | **Not present.** Payload has no `source` or `platform` key. | Not a leak. Adding `source` once `integrations.webhookSourceName` is configured will paint *tenant* branding, not ChatForge. |
| `lead.*` keys | All business-domain names | ✅ Clean |
| Lead content | Tenant data only | ✅ Clean |

The webhook payload is **already white-label clean**. TODO-108's original scope was "replace `source: 'chatforge'` with `source: tenant.slug`" — there is nothing to replace. The remaining work is adding the optional `integrations.webhookSourceName` override for tenants who want a custom `source` field in the payload.

### Scheduled / planned

- HMAC signing (`X-ChatForge-Signature`) — not implemented. Referenced in the tracker as acceptable for the admin-facing header (tenant knows it's from ChatForge). Log as **TODO-108b** when prioritized.
- 24h delivery heatmap on `IntegrationsPage` — currently placeholder data. Mentioned in `session-3-summary.md` as needing a `/admin/integrations/webhook-deliveries?window=24h` aggregation. Out of white-label scope.

---

## Why deferrals are correct choices

1. **Don't build Brevo integration in TODO-107.** A full `EmailProvider` + `BrevoProvider` + template engine + per-tenant sender verification is a multi-day feature, not a 2-hour audit TODO. Shipping half of it invites the exact drift the Ground Rules exist to prevent.
2. **Don't ship `EmailConfigSchema` + `resolveEmail(tenant)` speculatively.** Ground Rule 4: *only add backend code when genuinely new.* Email config would have no endpoint needing it, no service method using it, and no caller today — the two working emails (password reset, dead-letter alert) are admin-facing Bucket B and stay ChatForge-branded by design. Committing to a schema shape before TODO-107b's first real template exists risks guessing wrong and forcing a migration later. The schema belongs with the feature that needs it.
3. **Don't replace Nodemailer in this TODO.** The two working emails are functional. Moving them to an `EmailProvider` abstraction belongs with TODO-107b where the abstraction is designed end-to-end against a concrete vendor contract. Touching them now risks breaking the only working email paths for zero user-visible gain.
4. **Don't add HMAC signing in TODO-108.** HMAC is a security / payload-integrity feature, not a white-label feature. Bundling it here muddies the commit and forces credential-encryption prerequisites (TODO-301) onto an unrelated TODO. Log as TODO-108b.

---

## Follow-up TODOs opened by this audit

Added to the tracker under **Priority 3 — Complete the broken pipelines**:

- **TODO-107b — Build Brevo-backed outbound email pipeline.** Builds the `EmailProvider` interface (parallel to `LLMProvider` / `PlatformAdapter`), `BrevoEmailProvider` implementation, template engine with `resolveEmail(tenant)` variable substitution, `EmailConfigSchema` + Settings UI informed by real Brevo requirements, dashboard config UI, migrates the two existing Nodemailer callers, and lands the first end-user-facing email (lead confirmation). ~4-6 hours. Depends on **TODO-301** (credential encryption for the Brevo API key). Blocks TODO-202 (team invites), TODO-204 (async export), TODO-404 (human reply delivery).
- **TODO-108b — Add HMAC signing to webhook payloads.** Tenant config field `integrations.webhookSigningSecret` (encrypted at rest), webhook worker signs body with HMAC-SHA256 and sends `X-Webhook-Signature` header, dashboard UI in Settings → Integrations to display / rotate the signing secret, docs for the tenant's webhook receiver to verify signatures. ~1 hour. Depends on **TODO-301** (credential encryption).

---

## This session's scope

Per Scenario C (email) + D (webhook), the scope narrows to the webhook track plus the audit deliverable itself:

1. `tenant.config.integrations.webhookSourceName` optional override (`IntegrationsConfigSchema`). Webhook worker emits `source: <resolved>` in the payload when set; otherwise the payload stays exactly as today (backward compat preserved).
2. Dashboard **Integrations → Webhook payload source** input. Validates against the schema regex, saves via the existing `PATCH /tenants/:id` deep-merge path.
3. Prototype HTML updated with the new Integrations input + `<!-- Updated 2026-04-21 via TODO-108 -->` sync marker.
4. Tracker stamped: TODO-107 closed with explicit deferral + scenario classification, TODO-108 closed with commit hashes, new TODO-107b + TODO-108b logged under Priority 3.
5. This audit document itself (`docs/design/email-webhook-audit.md`).

**Out of scope:** any change to the two existing Nodemailer sends, any Brevo code, HMAC signing, `EmailConfigSchema` / `resolveEmail` helpers (owned by TODO-107b), Settings-page Email section (owned by TODO-107b).

---

## TODO-107b shipping notes (2026-04-22)

TODO-107b landed in 13 commits on `dashboard-redesign-handoff` and moves the email track out of Scenario C (partially implemented) into Scenario D (fully implemented + white-label clean).

### What shipped

- `packages/server/src/modules/email/` — new module:
  - `providers/email-provider.ts` — vendor-agnostic `EmailProvider` interface.
  - `providers/brevo-email-provider.ts` — Brevo transactional API (`https://api.brevo.com/v3/smtp/email`), 10s timeout, throws `BrevoApiError` with full response body on failure.
  - `providers/smtp-email-provider.ts` — preserves the legacy Nodemailer behavior for BYO-SMTP dev setups (Mailpit, etc.).
  - `providers/mock-email-provider.ts` — in-memory recorder for tests.
  - `providers/log-only-email-provider.ts` — writes to pino when nothing is configured; matches the pre-TODO-107b `lib/email.ts` fallback.
  - `email.module.ts` — `getEmailProvider()` singleton, resolution order: `test -> mock`, `BREVO_API_KEY -> brevo`, `SMTP_HOST+USER+PASS -> smtp`, else `log-only`.
  - `resolve-email-config.ts` — `resolveEmailConfig(tenant, 'admin' | 'end-user')` splits ChatForge-branded admin emails from tenant-branded end-user emails (Rule 2).
  - `templates/` — typed template objects for `password-reset`, `webhook-dead-letter`, `team-invite`, `workspace-deletion-scheduled`.

- `tenant.schema.ts` gains `EmailConfigSchema` with `senderName`, `replyTo`, `brandColor`, `footerText`. `TenantService.update` validates it. The field gate in `tenant.controller.ts#assertMemberUpdate` leaves `config.email` out of the member allowlist, so only owner/admin can edit.

- Callers migrated to the new provider interface:
  - `auth.service.ts#requestPasswordReset` — password reset now uses `passwordResetTemplate` + admin-kind sender. Email failure is caught silently so "reset flow exists" never leaks user existence to probing attackers.
  - `webhook-alerting.ts#webhookDeadAlertHandler` — dead-letter alert uses `webhookDeadLetterTemplate` + admin-kind sender. Full swallow-all-errors contract preserved.
  - `tenant.service.ts#sendDeletionEmail` — workspace-deletion notice uses `workspaceDeletionScheduledTemplate` + admin-kind sender.
  - **`members.service.ts#sendInviteEmail`** — team invite now uses `teamInviteTemplate` + **end-user-kind** sender. TODO-202 is now fully wired end-to-end: invite row persists, email dispatches via Brevo, invitee receives a tenant-branded message with the accept-invite link.

- `packages/server/src/lib/email.ts` — deleted. All callers are on the new provider module.

- New admin endpoints:
  - `GET /api/admin/email/status` — returns the selected provider + whether BREVO_API_KEY/SMTP are configured. No secrets.
  - `POST /api/admin/email/test` — dispatches a password-reset-flavoured test email to the acting admin's own inbox through the real provider, returns `{ provider, messageId, to }`.

- Dashboard `SettingsPage` has a new "Email" card:
  - Shows the resolved provider via the status chip.
  - Honest-disabled Callout when neither BREVO_API_KEY nor SMTP is configured.
  - Admin+ fields: sender name, reply-to, readonly sending address (`<slug>@<EMAIL_DOMAIN>`).
  - "Send test email" button hits `/admin/email/test`.

- `.env.example` documents `BREVO_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_DOMAIN`, and the SMTP fallback.

### Rule coverage

- **Rule 1 (backend is truth):** `EmailConfigSchema` is the authority. Dashboard does loose client-side checks; server Zod is the gate.
- **Rule 2 (white-label):** team invite `from` is `<slug>@mail.chatforge.dev` with `tenant.name` as the display name; subject is `You've been invited to {tenant}` (no ChatForge string). Admin emails (password reset, dead-letter, deletion) stay ChatForge-branded because the recipient is always a tenant admin.
- **Rule 4 (only new backend when needed):** `EmailConfigSchema` + `resolveEmailConfig` + provider factory are all genuinely new. The two admin `/email/*` endpoints piggyback on the existing admin router; no new module or service.
- **Rule 5 (verify before commit):** per-commit `pnpm test` + `pnpm typecheck` + `pnpm build` green.

### Out of scope (logged as future TODOs)

- `TODO-107c` — Brevo inbound webhooks for bounce / spam / delivery notifications. Valuable but orthogonal to outbound; adds a webhook ingest endpoint + Prisma `EmailDeliveryEvent` model. Not wired yet.
- Email sending queue. Brevo free tier is 300/day and current volume is low; synchronous dispatch is fine. A queue lands if we start seeing rate-limit failures or need to retry in the background.
- Per-tenant Brevo sub-accounts with tenant-controlled sender domains. Would need credential encryption at rest (TODO-301 groundwork already exists for WooCommerce). Not on the critical path.
- Future end-user templates (lead confirmation, OOS back-in-stock) will be added when the features that send them land — the template system is ready; no speculative scaffolding shipped.

### Unblocked

- **TODO-202** — team invites now actually deliver email. No longer a dead-code UI; admins can invite teammates and they receive a working accept-invite link.
- **TODO-204** (async conversation export) can land — when it delivers the download link via `sendEmail`, it'll use the new `EmailProvider` with its own template.
- **TODO-404** (human reply composer) can land — when it sends replies through email, it plugs into the same pipeline.
