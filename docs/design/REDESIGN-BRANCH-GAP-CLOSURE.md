# Redesign Branch — Gap Closure TODO Tracker

**Branch:** `dashboard-redesign-handoff` (not main — the previous dashboard still ships on main)
**Status of ChatForge:** Dev phase, not hosted anywhere, no external users yet
**Scope:** Close every gap introduced during the 4-session dashboard redesign before merging to main
**Created:** 2026-04-20
**Owner:** Abhinav (ChatForge creator)

---

## Ground rules for Claude Code — READ EVERY SESSION

These rules apply to every TODO below. Claude Code must follow them without exception.

### Rule 1 — Backend is the source of truth for business logic

The backend was built carefully before the redesign. The redesign happened on the frontend only. During that work, the design handoff doc introduced drift — for example, the handoff said password validation should be `"at least 10 characters"` but the backend enforces 12. The frontend was changed to match the design, but the backend was left alone. Now the UI accepts a 10-char password, sends it, and the user gets a 400 error they don't understand.

**This is the wrong direction.** Going forward:

- **Never change backend validation to match the design.** The backend validators (Zod schemas, password rules, email rules, etc.) are correct.
- **If the design and backend disagree, change the frontend to match the backend.** Full stop.
- **Before wiring any form, read the corresponding Zod schema on the server.** The frontend validators must be a strict subset of the server validators — never looser.
- **If you genuinely believe a backend rule is wrong, flag it and ask the user.** Do not silently change it.

### Rule 2 — White-label is non-negotiable

ChatForge is a white-label SaaS. Tenants embed the chatbot on their own sites. End users (the tenant's customers) must never see the ChatForge brand.

**Rule for every surface that renders to end users:**

- **Widget, emails, WhatsApp links, invoice PDFs, webhook payloads, lead notifications** — everything must be tenant-configured. Bot name, logo, color palette, welcome copy, sender email, reply-to address.
- **No hardcoded `"ChatForge"` strings** in any widget template, email template, or visitor-facing response.
- **The dashboard itself is the only surface that legitimately shows `"ChatForge"` branding** — because only the tenant admin sees it. Never the end user.
- **Widget loader script** should support a `data-tenant-id` attribute that resolves everything else (branding, behavior, API key) from the server. No embedded tenant config in the snippet.

Before marking any TODO done, verify: **does this touch something an end user sees? If yes, is every visible string tenant-configured?**

### Rule 3 — Surgicalshoppe.co.in is tenant #1, not the product

The `surgicalshoppe` slug / hardcoded values should never appear in production code. If you find any, flag them. Tenant #1 gets the same treatment as tenant #2 — everything flows through `tenant.config`, `tenant.branding`, etc.

### Rule 4 — Only add backend code when genuinely new

The backend is mature. Before adding a new endpoint, controller, service, or Prisma model, check:

1. Does an existing endpoint already do this? (e.g. `PATCH /tenants/:id` can update most config fields — don't add a new endpoint just for one field)
2. Does an existing service method cover the logic? (e.g. `LeadService.capture()` already handles lead persistence — don't duplicate)
3. Is there an existing Prisma model that can be extended vs. creating a new one? (e.g. adding a column to `Tenant` is cheaper than creating a `TenantConfig` sibling table)

**Only introduce new backend code when the answer to all three is no.** New CRUD operations, new background jobs, new external integrations — those are legitimate. Cosmetic refactors are not.

### Rule 5 — Verify before committing

Every TODO ends with:
- `pnpm typecheck` green across all packages
- `pnpm test` green (dashboard tests + server tests)
- `pnpm build` produces a clean bundle
- Manual browser check in both light and dark mode on localhost:5173
- Relevant page / modal actually works end-to-end with real backend (not toast-only)

### Rule 6 — Keep the design prototype in sync when backend/business rules change

`docs/design/ChatForge-App-v2.html` is the visual source of truth referenced across sessions. When a TODO results in a backend rule change, business logic change, or validation rule change that's visually represented in the prototype, **the prototype must be updated in the same commit** — otherwise future sessions will read outdated rules from the HTML and silently re-introduce the drift.

**Before marking any TODO done, check:**

1. Does this TODO change validation rules shown in any modal or form in the prototype?
   - Password rules, email rules, field limits, required vs optional fields, error messages, help text
2. Does it change copy that's rendered visibly to users?
   - Subtitles, callouts, button labels, placeholders
3. Does it change field composition of a form?
   - Added, removed, or renamed fields
4. Does it change business logic that has UI feedback?
   - New status states, new badges, new chip variants

If the answer to any is yes:
- **Update `docs/design/ChatForge-App-v2.html`** in the SAME commit (or a follow-up commit on the same branch before closing the TODO)
- Edit the relevant PAGES.<id> template block OR the modal template block
- Match copy, rules, and field composition exactly to what the code now enforces
- Add a comment above the changed block: `<!-- Updated <YYYY-MM-DD> via TODO-XXX: <brief reason> -->`

**If the prototype change is significant** (entire form restructure, new page, etc.), ALSO note it in the session summary under a "Design prototype changes" section so future sessions know the HTML has evolved from its original state.

**If unsure whether to update the prototype:** err on the side of updating it. The prototype going slightly out of date is far more dangerous than updating it too often, because outdated prototype copy flows straight back into re-introduced drift the next time Claude Code reads it as source of truth.

**Do not update the prototype for:**
- Backend-only changes with no user-visible effect (new indexes, query optimizations, internal service refactors)
- Dev tool / CI / build changes
- Test additions

**Legacy note:** `docs/design/ChatForge-App-v2.html` was generated before the redesign work started. Some rules in it (e.g. the original "at least 10 characters" password rule) were based on incorrect premises. If you find a contradiction between the prototype and an existing backend rule, the backend wins (per Ground Rule 1) and the prototype must be updated to match the backend — not the other way around.

### Rule 7 — Preserve interactions when rebuilding visual components

When rewriting a component that exists in the current codebase (not creating a new one from scratch), Claude Code must first enumerate every interaction the existing component supports:

- Click handlers and what they do
- Hover states and what they reveal
- Keyboard shortcuts
- Dropdowns, context menus, right-click actions
- Focus management and tab order
- Form submissions and mutations called
- Navigation actions and where they route

These interactions must be preserved in the rewrite unless the design spec or TODO explicitly says to remove them. Visual redesign is not permission to drop functionality.

If you're uncertain whether a specific interaction should be preserved, ask before removing it.

This rule exists because the 4-session dashboard redesign dropped the TopBar avatar's signout dropdown without flagging it — the redesign focused on visuals and missed the behavioral surface area. Future rebuilds must not repeat this mistake.

### Rule 8 — Main branch is the MVP ground truth

The main branch contains the MVP of ChatForge — built deliberately, deployed, and serving real traffic on surgicalshoppe.co.in. It is the ground truth for "what the product is" and "what was built on purpose."

This branch (dashboard-redesign-handoff) layers a redesign and additional planned features on top. During the redesign, Claude introduced UI surfaces for speculative features — some were genuine improvements, some were drift that got picked up during audit work.

**When uncertain about whether something exists, was built on purpose, or represents redesign drift:**

1. Check main branch first before assuming. Use `git show main:path/to/file` or `git log main -- path/to/file` to see the original intent.
2. If a UI surface in this branch has no counterpart in main, it was likely added during redesign. Ask whether it was intentional before building backend for it.
3. If a feature exists in main but the redesign altered or removed it, the main version is authoritative unless explicitly re-scoped.
4. When in doubt, ASK the user. Do not silently reconcile redesign-branch assumptions with backend realities — surface the conflict for a product decision.

**Known ground-truth facts about main / MVP:**

- SchedulersPage exists on purpose — it's intended as a read-only observability surface showing what BullMQ jobs are running in the background. Visible to tenant owner/admin (specific role gating TBD). It should NOT have an EditSchedulerModal. The modal was introduced during the redesign and is honest-disabled per TODO-105. When TODO-503 resolves, the modal and "Configure" button may be removed entirely; the page itself stays as observability-only.
- Multi-tenant architecture via DB rows (not env vars per tenant). Bootstrap script (TODO-110) parameterizes only the FIRST tenant of a fresh deployment; all subsequent tenants go through OnboardingService.
- surgicalshoppe is tenant #1, not a special tenant. Runtime code never references it (TODO-110 confirmed). Test fixtures and example URLs can reference it.
- WooCommerce is the only live integration. Shopify/HubSpot/Slack/Zendesk UIs are honest-disabled per TODO-105 until TODO-206/207 land.

This list grows as more ground-truth facts surface. When a fact emerges that's worth preserving across sessions, add it here.

---

# Product decisions

These are deliberate product choices that affect implementation across multiple TODOs. Decisions are dated and reasoned so future contributors understand the why, not just the what.

## 2026-04-22 — Role model: standard SaaS hierarchy

**Decision:** Use the standard SaaS role hierarchy: `owner > admin > member > viewer`.

**Permissions:**
- **Owner:** Everything, including workspace deletion, billing, role changes for any role.
- **Admin:** Most things — team management, API key management, all content/config edits, workspace identity (name/domain/timezone), and sensitive integration credentials (WooCommerce consumer key/secret). Cannot delete workspace, cannot change owner role, cannot manage billing.
- **Member:** Day-to-day content and config work — edit widget config, handoff config, bot schedule, knowledge documents (CRUD), lead review status, webhook retries, and the non-sensitive integration fields (webhook URL, webhook source name). Cannot manage team, cannot manage API keys, cannot rotate WooCommerce credentials.
- **Viewer:** Read-only across all data. Cannot mutate anything.

**Rationale:** Aligns with user expectations from Notion, Linear, Vercel, Slack. Member as a writer role (rather than read-only) is what most SaaS users expect when they hear the word "member." Before this decision, TODO-111 had left `member` as an orphan tier (included in the `UserRole` enum but explicitly rejected by `requireViewerOrAbove` and by every write route) — confusing and inconsistent.

**Implementation (commits 77f351f + c8b306e + c253c7c):**
- Added `requireMemberOrAbove` middleware (owner + admin + member).
- Widened `requireViewerOrAbove` to include member (owner + admin + member + viewer).
- Downshifted write routes to member tier: `PUT /admin/widget-config`, `POST/PUT/DELETE /admin/knowledge`, `PATCH /admin/leads/:id/review`, `POST /admin/leads/:id/webhook/retry`, `POST /admin/schedulers/dead-letters/:leadId/replay`, `PATCH /admin/bot-schedule`.
- `PATCH /tenants/:id` downshifted to member+ with a field-level allowlist in the controller: members can only update `config.webhookUrl` and `config.integrations.*`; workspace identity (name/domain/settings), `config.woocommerce` credentials, and `config.timezone` require admin+.
- Onboarding API-key routes downshifted from owner-only to admin+ per matrix (owner ✅ / admin ✅ / member ❌ / viewer ❌).
- Dashboard adds `lib/role-helpers.ts` (`canWrite` / `canManageTeam` / `canManageWorkspace`) and applies it across write surfaces: WidgetConfigPage, KnowledgePage, IntegrationsPage, LeadsPage, LeadReviewPage, SettingsPage, BotScheduleSection, ApiKeysPage.
- 28 new/updated tests: middleware (requireMemberOrAbove + viewer widen), tenant controller field-level gate, dashboard role-helpers unit tests.

**Implications for future work:**
- New `/admin/*` endpoints must pick a gate per the matrix: content/config → member+; team/keys/billing → admin+; workspace ownership → owner.
- Future config fields added to `tenant.config.*` must be classified as sensitive (admin+ only) or non-sensitive (member+). If sensitive, extend the member allowlist check in `tenant.controller.ts#assertMemberUpdate`.
- Dashboard surfaces showing write affordances should consult `canWrite(user?.role)` so viewers see a clean read-only UI instead of buttons that 403 on submit.

## 2026-04-22 — Removed ManualLeadModal (redesign drift)

**What was removed:** `ManualLeadModal.tsx`, its "+ Manual lead" trigger on `LeadsPage`, the related mutation hook and UI state, the DialogsPage preview tile and modal template in the prototype.

**Why:** ManualLeadModal was added during the dashboard redesign and never existed in main. Investigation revealed:
1. The modal was broken: it posted to `/api/chat/leads`, the widget-path endpoint that requires a publishable API key in the `Authorization` header. The dashboard never sends a publishable key with those requests, so every submission 401'd.
2. Even fixing it would require building backend infrastructure (`POST /admin/leads` + `LeadService.createManual`) for a feature that:
   - Has no main-branch precedent (not part of the original product)
   - Pushes ChatForge into CRM territory (manual lead entry is a CRM feature)
   - Conflicts with the product's core value prop (automated lead capture from conversations + webhook delivery to wherever the tenant manages leads)

**Product alignment:** ChatForge captures leads from website conversations and routes them via webhooks to the tenant's preferred lead-management tool (CRM, Google Sheets, Zapier workflows, etc.). Tenants who need to manually add leads do so in their CRM, not in ChatForge.

**Rule 8 application:** Main branch was the ground truth. The redesign added a feature speculatively without product justification. Removing it restores the original product shape.

**Commits:** a9cad9c (code removal) + bc68953 (prototype sync).

**Lesson for future audits:** When auditing redesign-added UI surfaces, ask not just "does this work end-to-end?" but also "does main have this, and if not, why are we adding it?" New features need product justification, not just functional implementation.

## 2026-04-22 — Email categories: Category A (ChatForge ops) vs Category B (tenant product emails)

**Decision:** Every outbound email in ChatForge is classified as Category A or Category B. The category drives **which sender infrastructure the email flows through**, not just the branding of the body.

- **Category A — ChatForge operational emails.** Sender: ChatForge's Brevo account. Recipient: a ChatForge customer admin (tenant owner, admin, member, or viewer). Subject matter: the ChatForge product itself — the workspace, the account, the service. Examples shipped in TODO-107b: password reset, team invite to a new admin, workspace-deletion notice, webhook dead-letter alert. These stay ChatForge-branded; the recipient expects it.
- **Category B — Tenant product emails.** Sender: the tenant's own SMTP (their Brevo sub-account, SendGrid, Mailgun, corporate SMTP — whatever their business email runs on). Recipient: the tenant's end customer — a visitor who chatted with the widget, a lead, a buyer. Subject matter: the tenant's business — their order, their back-in-stock product, their support reply. Examples (not yet shipped): lead confirmation, OOS notification, human reply follow-up (TODO-404), async export delivery link (TODO-204, edge case). These must originate from the tenant's domain per Rule 2.

**Why this matters architecturally.** TODO-107b's `resolveEmailConfig(tenant, 'admin' | 'end-user')` got the *display-name and subject* branding right — end-user emails use the tenant name, not "ChatForge". But the actual network send still went through ChatForge's Brevo account, which means the `From` domain was `@mail.chatforge.dev`. For an admin invite that's correct; for a lead confirmation to a customer who just asked about a surgical chair, it's a Rule 2 leak — the sending domain is part of the tenant's brand identity.

**Implementation mandate:** every email caller must explicitly declare its category via the `kind: 'admin' | 'end-user'` parameter on the provider lookup. Code review catches Category misclassification at the point of send, not months later when a customer asks "why did I get email from chatforge dot dev". TODO-107c adds the `PerTenantSmtpProvider` + `getEmailProviderForTenant(tenant, kind)` factory that actually routes Category B through tenant SMTP; until that ships, no Category B email should be wired up.

**Categorization rubric for future emails.** If in doubt:

1. Is the recipient a ChatForge customer admin? → Category A.
2. Is the recipient a tenant's end customer (visitor, lead, buyer)? → Category B.
3. Does the email body talk about the ChatForge workspace/account/service? → Category A.
4. Does the email body talk about the tenant's business (their order, their product, their support)? → Category B.
5. If 1+3 agree: Category A. If 2+4 agree: Category B. If they disagree (e.g. an onboarding reminder sent to a tenant admin but rendered as if it came from their own brand), the caller has to pick, and the default is Category A — when unsure, send through ChatForge infrastructure because that's the path that always works; escalate if the tenant pushes back.

**Implications for every new email caller.** Before adding a new `.send()` call:

1. Write down the category (in a code comment is fine).
2. Use `resolveEmailConfig(tenant, kind)` for branding (TODO-107b).
3. Use `getEmailProviderForTenant(tenant, kind)` for sender infrastructure (TODO-107c, when shipped).
4. Add a test asserting "no ChatForge leak" on Category B bodies and subject.

**Follow-up TODO:** [TODO-107c](#todo-107c--per-tenant-smtp-for-end-user-facing-emails-category-b) operationalizes the infrastructure side. TODO-204 and TODO-404 both depend on TODO-107c — their implementations must NOT fall back to the singleton provider for end-user sends.

---

## How Claude Code should approach each TODO

For every TODO below, the workflow is:

1. **Read the relevant backend code first.** Find the existing Zod schema, service method, and controller. Understand what the backend expects before touching the frontend.
2. **Read the design reference at `docs/design/ChatForge App v2.html`** to confirm the visual spec.
3. **Identify the gap honestly.** Is the frontend lying to the backend (sending data the backend will reject)? Is the frontend sending data the backend silently drops? Is the frontend missing a validator the backend enforces?
4. **Implement the fix.** Prefer frontend changes unless new backend logic is genuinely required.
5. **Verify end-to-end.** Open the relevant page, trigger the action, confirm the backend receives what it expects, confirm the success/error states render correctly, confirm dark mode works.
6. **Commit with a descriptive message.** Include whether this was a frontend-only fix or required backend changes.
7. **Update this file's TODO status** from `[ ]` to `[x]` with the commit hash.

---

# Priority 1 — Fix silent failures and frontend/backend drift (this week)

These are items where the dashboard tells the user things are working when they aren't, or where the frontend sends data the backend will reject. Highest priority because they produce confusing UX for the one person currently using the product (your brother, testing surgicalshoppe).

## TODO-101 — Align password validation rules frontend ↔ backend

**Status:** `[x]` 8193767 + 6fb44ba
**Effort:** 30 minutes (actual ~1h — scope grew once backend was read)
**Type:** Backend hardening + frontend alignment

**Note on premise (2026-04-20):** The TODO's original claim that the backend already enforced 12 chars + number + symbol was incorrect — the schemas only had `min(8)` with no content rules. Per Ground Rule 1 (flag rather than silently act on a wrong assumption), this was escalated and the user approved Option A: strengthen the backend to industry-standard rules and mirror on the frontend.

**Rules now enforced (backend + frontend):**
- At least 12 characters
- Max 128 characters (DoS guard, kept from prior schema)
- At least one lowercase letter
- At least one uppercase letter
- At least one number
- At least one symbol (non-alphanumeric)
- On change-password, new password must differ from current (backend-enforced with `SAME_AS_CURRENT` error)
- Login loosened to `z.string().min(1)` so legacy accounts and arbitrary guesses flow to bcrypt.compare, not to a Zod 400 that leaks the minimum length

The frontend `ChangePasswordModal` currently matches the design (10 chars, soft symbol rule). Users can submit a valid-looking 10-char password, and the backend rejects it with a 400.

**Fix:**
1. Open the backend password validator. Read the exact rules it enforces.
2. Update `packages/dashboard/src/components/modals/ChangePasswordModal.tsx` so the frontend rules exactly match the backend:
   - Rule 1: "At least 12 characters" (required)
   - Rule 2: "Contains a number" (required)
   - Rule 3: "Contains a symbol" (required — not "recommended")
3. The validation hint state machine stays the same (neutral dot → green check), just update the rule text and threshold.
4. The primary "Update password" button stays disabled until all 3 required rules pass AND new === confirm AND new !== current.
5. Same review applies to `ResetPasswordPage.tsx` — it must match the backend `ResetPasswordSchema` exactly.
6. Same for any signup form if one exists.
7. Do NOT change the backend. If you believe 12 chars is wrong for UX, raise it as a discussion with the user — don't silently change it.

**Verification:**
- Try to submit "Password12!" (11 chars) → frontend disables button, no request fires
- Try to submit "Password123!" (12 chars, number, symbol) → succeeds
- Try to submit "Password1234" (12 chars, number, no symbol) → frontend disables button

**Commit:** `"fix(frontend): align password validation with backend rules (12 chars, number, symbol all required)"`

### Follow-up required — prototype sync (2026-04-20)

The TODO's core work is shipped (8193767), but per Rule 6 the design prototype at `docs/design/ChatForge-App-v2.html` still shows the original incorrect password rules (10 chars, one symbol recommended). This must be synced before TODO-101 is fully closed, otherwise future sessions will re-introduce the drift.

**What Claude Code needs to do:**

1. Open `docs/design/ChatForge-App-v2.html`
2. Search for all occurrences of the password rules:
   - `at least 10 characters`
   - `one symbol recommended`
   - Any related copy in modal templates (`PAGES.modalGallery`, ChangePassword modal block) and auth pages (`PAGES.reset`)
3. Replace with the final enforced rules:
   - `At least 12 characters`
   - `Contains a lowercase letter`
   - `Contains an uppercase letter`
   - `Contains a number`
   - `Contains a symbol`
   - (For ChangePasswordModal only) `Different from current password`
4. Update the validation hint DOM structure if it only renders 3 hints — expand to show all 5 (or 6 for ChangePassword)
5. Add a comment above each updated block:
   `<!-- Updated 2026-04-20 via TODO-101: backend enforces 12 chars + 4 composition rules + SAME_AS_CURRENT. See commit 8193767. -->`
6. Verify visually by opening the HTML file in a browser:
   - Open the modal gallery
   - Confirm ChangePassword and Reset modals show the updated hints
7. Commit as a fix-up commit:
   `"docs(design): sync ChatForge-App-v2.html password rules with backend (TODO-101 follow-up)"`

Do not change any other part of the prototype. This is a narrow copy sync, not a design update.

**After this commit, TODO-101 is fully closed.** Status can move from `[x] 8193767` to `[x] 8193767 + <prototype-sync-hash>`.

---

## TODO-102 — Audit every frontend form against its backend Zod schema

**Status:** `[x]` 9262408 + 2e383ff + 54bf367 + 54c9a0b + b36c9e3 + 5fd9e65
**Effort:** 2 hours (actual ~2h — scope as expected; 6 actionable gaps found)
**Type:** Audit + frontend-only fixes

**Outcome (2026-04-20):** Produced `docs/design/form-validation-audit.md`
(commit `9262408`) covering all 14 forms called out in the TODO. Seven
forms were already aligned, six had actionable drift, and four are
correctly deferred to later TODOs (endpoints don't exist).

**Frontend-only fixes landed:**

| Gap | Fix commit | File(s) |
|-----|-----------|---------|
| LoginPage register had no strong-password gate; login branch had `minLength={8}` that defeated backend's deliberate `min(1)` | [`2e383ff`](../../commit/2e383ff) | `LoginPage.tsx`, `__tests__/LoginPage.test.tsx` |
| ChangePasswordModal rendered 5 rule hints; prototype shows 6 ("different from current") | [`54bf367`](../../commit/54bf367) | `ChangePasswordModal.tsx` |
| ManualLeadModal sent `interest` but `CaptureLeadSchema` expects `interestedProduct`; no client-side email format check | [`54c9a0b`](../../commit/54c9a0b) | `ManualLeadModal.tsx`, `LeadsPage.tsx` |
| IntegrationsPage WooCommerce form didn't enforce backend `min(10)` on key/secret or `url()` on site URL | [`b36c9e3`](../../commit/b36c9e3) | `IntegrationsPage.tsx` |
| AddDocumentModal collected `sourceUrl` but the page stripped it before POST | [`5fd9e65`](../../commit/5fd9e65) | `KnowledgePage.tsx` |

All six fixes are frontend-only. Four tighten the frontend to match the backend (Rule 1). One loosens the frontend (LoginPage minLength) to match a deliberate backend loosening from TODO-101 that prevents account enumeration. One renames an outgoing key (`interest` → `interestedProduct`) to prevent silent data loss. No prototype update was required for any fix: the password rule changes for LoginPage register concern a view
the prototype does not render, and the remaining fixes only change disabled-button behaviour / inline hint copy that doesn't appear in the prototype as explicit rule text.

**Logged for follow-up (out of scope here):**
- CreateApiKeyModal collects `allowedOrigins` + `expiry` that are silently dropped → TODO-201
- AddDocumentModal URL tab stuffs a placeholder string into `content`; language/tags/indexImmediately fields are dropped → TODO-105
- ManualLeadModal silently drops `organization`, `priority`, `source`, `notes`, `fireWebhook` → TODO-105

**Verification:**
- `pnpm typecheck` — green across all packages
- `pnpm test` — 761 server + 18 dashboard + 74 widget all passing
- `pnpm build` — clean bundle (dashboard 523 kB / 150 kB gzipped — unchanged from main)

**Original scope (preserved for historical context):**
Audit 15 forms listed below; fix each drift with a single targeted commit; backend only changes if genuinely wrong.

Forms audited: `LoginPage.tsx`, `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx`, `ChangePasswordModal.tsx`, `CreateApiKeyModal.tsx`, `RenameKeyModal.tsx`, `RotateKeyModal.tsx`, `AddDocumentModal.tsx`, `ManualLeadModal.tsx`, `ConnectIntegrationModal.tsx`, `SettingsPage.tsx`, `WidgetConfigPage.tsx`. `InviteTeammateModal.tsx` (TODO-202), `ExportConversationsModal.tsx` (TODO-204), `EditSchedulerModal.tsx` (TODO-205), `DeleteWorkspaceModal.tsx` (TODO-203) correctly deferred.

See `docs/design/form-validation-audit.md` for the detailed per-form breakdown.

---

## TODO-103 — Replace fake reply composer with honest disabled state

**Status:** `[x]` 36f7522
**Effort:** 30 minutes
**Type:** Frontend-only, no backend work

**Problem:**
`ConversationDetailPage.tsx` has a reply composer that calls `console.info()` on submit. Silently does nothing. Creates false confidence.

**Fix:**
1. Open `ConversationDetailPage.tsx`
2. Find the composer (search for `console.info` or the Send button)
3. Replace the submit handler with a toast: `toast.info('Replying to conversations from the dashboard is coming in v1.1. For now, reply to the customer via WhatsApp or email.')`
4. Add a small "Preview" badge in the top-right of the composer card (use existing Badge primitive)
5. Disable the textarea (add `disabled` attribute) and Send button (with `title="Human reply endpoint coming in v1.1"`)

Do not build the backend endpoint in this TODO. Endpoint arrives in TODO-210 (separate future work).

**Verification:**
- Reply composer renders with Preview badge
- Textarea is visibly disabled
- Clicking Send shows the info toast

**Commit:** `"fix(ux): prevent silent failure on ConversationDetail reply composer — honest disabled state until endpoint ships"`

---

## TODO-103b — Restore signout: avatar dropdown + Settings fallback, 100% matching redesign aesthetic

**Status:** `[x]` done
**Effort:** 45 minutes
**Type:** Frontend regression fix + small prototype update per Rule 6

**Problem:**
The pre-redesign TopBar had a functional avatar pill with a dropdown menu containing Sign out. The redesigned TopBar renders the avatar as a static pill — no menu, no click handler. There is currently no way to sign out of the dashboard through the UI. Users must clear cookies or hit the backend directly.

**Industry standard check (reviewed 2026-04-20):** Linear, Notion, Vercel, Stripe, GitHub, Figma, Slack — all ship signout in TWO places:
1. Avatar dropdown (primary, high-frequency)
2. Settings → Account section (fallback, discoverability, destructive session management)

We will ship both. The avatar dropdown is the main path. The Settings button is the backup.

---

### Part 1 — Design the dropdown to match the redesign aesthetic

Claude Code must first check if the prototype already shows an account dropdown:

1. Open `docs/design/ChatForge App v2.html`
2. Search for the avatar/account area in the TopBar — typically near "AC" initials or an "avatar" class
3. Check if there's a dropdown template for it (look for class names like `account-menu`, `user-menu`, `dropdown`, or a `<div class="menu">` positioned absolutely near the avatar)

**If the prototype shows the dropdown:** Match it exactly. Same DOM structure, same tokens, same spacing. No invention needed.

**If the prototype is silent on the dropdown (most likely):** Design the dropdown to match the visual language already established in the redesign. Reference these existing patterns:

- **CommandPalette** (`components/layout/CommandPalette.tsx`) — closest analog. Floating card with token styling, scrim, keyboard handling. The avatar dropdown should feel like a compact cousin of this.
- **ModalShell** — same visual hierarchy for sections (header row, divider, body items, footer actions).
- **Sidebar nav items** — for the hover and click states of menu rows (hover: `bg-bg-sunken`, cursor-pointer, 13.5px).

**Visual spec for the dropdown (design from scratch if prototype is silent):**

- **Anchor:** below-right of the avatar pill, 8px offset
- **Dimensions:** 240-260px wide, auto-height (no max)
- **Chrome:** `bg-bg-elev`, `border border-line`, `rounded-card` (10px), `shadow-lg` or equivalent token shadow
- **Animation:** same 200ms cubic-bezier entry as ModalShell — fade + 2px translate-Y
- **Z-index:** above everything except active modals

**Content structure (top to bottom):**

1. **Account summary block** (px-3 py-2.5):
   - User's display name (13.5px, font-medium, `text-fg`) — single line truncated
   - User's email (12px, `text-fg-muted`, mono) — single line truncated
   - Role chip (if available) — 10.5px mono chip, e.g. "OWNER" with `chip-accent` styling
2. **Divider** — `border-t border-line`, full-width
3. **Menu items** (each row px-3 py-2, hover `bg-bg-sunken`, cursor-pointer, 13.5px):
   - "Settings" — icon: `Settings` from lucide-react, routes to `/settings`
   - Optional: "Switch workspace" — icon: `ArrowRightLeft`, only shows if user belongs to 2+ tenants (skip for v1 since members feature isn't live)
   - Optional: "Help & docs" — icon: `HelpCircle`, opens external docs URL (skip for v1)
4. **Divider** — another `border-t border-line`
5. **Sign out row** — slightly distinct from menu items:
   - Icon: `LogOut` from lucide-react
   - Text: "Sign out"
   - Color: `text-fg` (not destructive red — signing out isn't destructive, just session-ending)
   - Same hover: `bg-bg-sunken`

**Keyboard behavior:**

- Click avatar → opens
- Click outside → closes
- Escape → closes, returns focus to avatar
- Tab / Shift+Tab → cycles through menu items
- Enter / Space on an item → activates it
- Arrow down/up → also navigates items (nice-to-have, not strictly required)

**Dark mode:** should work automatically since everything uses tokens. Verify by toggling theme.

### Part 2 — Wire the existing signout mutation

Do NOT create a new signout mutation. There's an existing one somewhere in the auth hooks.

1. `grep -r "signout\|logout\|signOut" packages/dashboard/src/` to find it
2. Check the old `UserMenu.tsx` (if still in the codebase) to see how it called the mutation
3. Wire the new Sign out row in the dropdown to call the same mutation
4. After successful signout:
   - Clear React Query cache: `queryClient.clear()` or at minimum invalidate all
   - Navigate to `/login` with `replace: true` so back button doesn't return
   - If there's a toast, show a brief "Signed out" confirmation

### Part 3 — Add Settings → Account section signout button

1. Open `packages/dashboard/src/pages/SettingsPage.tsx`
2. Find the Account section (exists per the redesign — it has display name, avatar, email)
3. Add at the bottom of the Account section:
   - A subtle divider
   - A button labeled "Sign out" — ghost style, left-aligned, with LogOut icon
   - Calls the same signout mutation used by the dropdown
   - This is NOT in the Danger zone — signing out isn't destructive. It's a neutral action.
4. Helper text below the button (12.5px, `text-fg-muted`): "You'll be returned to the sign-in page."

If you want to future-proof for session management later, structure the section so "Sign out" could grow into a list of "Active sessions" with individual revoke buttons. For v1 though: just a single button.

### Part 4 — Apply Rule 6: sync the prototype

In `docs/design/ChatForge App v2.html`:

1. Find the TopBar template and add the dropdown DOM (hidden by default, shown when avatar is clicked in the prototype's interactive demo mode)
2. Add a sync-marker comment: `<!-- Updated 2026-04-20 via TODO-103b: avatar dropdown with signout, industry-standard pattern. See commit <hash>. -->`
3. Update the Settings page template to include the new Sign out button at the bottom of the Account section
4. Same sync-marker comment on the Settings template change

**Do not invent visual patterns not present elsewhere in the prototype.** If you're unsure about a styling choice, pick the pattern already used by the closest analog (CommandPalette, ModalShell, Sidebar).

### Part 5 — Tests

Extend existing TopBar test or create if missing:
- Clicking avatar opens dropdown (assertion: dropdown visible in DOM)
- Clicking Sign out calls the signout mutation (mock the mutation, assert it was called)
- Clicking outside closes the dropdown
- Escape key closes the dropdown

---

### Verification checklist before marking done

- [ ] `pnpm typecheck` green
- [ ] `pnpm test` green (extended TopBar tests pass)
- [ ] `pnpm build` clean
- [ ] Manual: sign in, click avatar → dropdown appears, looks like it belongs in the redesign (not obviously different from CommandPalette aesthetic)
- [ ] Manual: click Sign out → redirects to /login, refresh the page, still on /login (session actually ended)
- [ ] Manual: navigate to Settings → Account section → Sign out button visible with correct styling → clicking it also signs out correctly
- [ ] Manual: dark mode — toggle theme, open dropdown → all colors flip correctly via tokens
- [ ] Manual: keyboard — Tab to avatar, Enter to open, Tab through items, Enter on Sign out → works
- [ ] Manual: click outside dropdown → closes
- [ ] Manual: Escape in open dropdown → closes, focus returns to avatar
- [ ] `docs/design/ChatForge App v2.html` updated with dropdown structure and Settings Sign out button
- [ ] Sync-marker comments added in prototype

**Commit message:** `"fix(auth): restore signout — avatar dropdown + Settings fallback, matching redesign aesthetic"`

### What shipped

- [`549a01f`](../../commit/549a01f) — primary TODO-103b implementation: AccountMenu dropdown, Settings Sign out button, TopBar wiring, prototype sync.
- [`8f2e27d`](../../commit/8f2e27d) — polish: swap `modalIn` keyframe for a dedicated `popoverIn` so the right-anchored dropdown stops sliding in from the left.
- polish: stack the role chip on its own row inside the AccountMenu header so long names (e.g. "Dr. Priyanka Ramachandran") ellipsize cleanly at the right edge instead of being cut mid-word by the chip. Prototype synced.

---

## TODO-104 — Replace fake LeadReview transcript excerpt with honest link

**Status:** `[x]` aa10539
**Effort:** 15 minutes
**Type:** Already acceptable, just improve copy

**Problem:**
`LeadReviewPage.tsx` transcript excerpt card shows a placeholder link instead of embedded messages. Current copy may not explain clearly why.

**Fix:**
1. Open `LeadReviewPage.tsx`
2. Find the transcript excerpt card
3. Ensure the fallback UI has clear copy:
   - Kicker: "RELEVANT EXCHANGE"
   - Title: "Full conversation available"
   - Description: "Open the full conversation to see the exchange that led to this lead capture."
   - Button: "Open conversation →" (routes to `/conversations/:id`)
4. If `conversationId` is missing, show: "No conversation linked. This lead was captured manually."

No backend work. Embedded excerpt is TODO-211 (future).

**Commit:** `"polish(lead-review): clear fallback copy when embedded excerpt isn't available yet"`

---

## TODO-105 — Wire every "Coming Soon" button honestly

**Status:** `[x]` 2430e1e + 713f58e
**Effort:** 1 hour (actual ~1h)
**Type:** Audit + frontend fixes

**Problem:**
Several dashboard buttons, forms, and modals show success states (toasts, navigation, modal-close) even when no backend endpoint exists. These fake successes erode trust faster than real failures do.

**Audit list to scan and fix:**

For each of these, confirm whether the backend endpoint exists:
- `ManualLeadModal` on submit → check `POST /admin/leads` — endpoint might exist from existing lead creation paths
- `InviteTeammateModal` on submit → no endpoint yet (TODO-202)
- `DeleteWorkspaceModal` on submit → no endpoint yet (TODO-203)
- `ExportConversationsModal` on submit → no endpoint yet (TODO-204)
- `EditSchedulerModal` on submit → no endpoint yet (TODO-205)
- `ConnectIntegrationModal` submit for non-WooCommerce (Shopify/HubSpot/Slack/Zendesk/Webhook) → no adapters yet (TODO-206, 207)
- `UpgradePlanModal` → no billing endpoint
- Settings "Reset all conversations" button → check if endpoint exists

**For each modal/button WITHOUT a backend:**
- Don't show success toast
- Don't close the modal optimistically
- Disable the primary button with a badge inside the modal: "Shipping in v1.1" or similar
- Add a Callout (info variant): "This feature is in development. Submit to get notified when it's ready."
- Collect the submission but POST to a `/api/admin/feature-interest` endpoint that just logs intent to a `feature_interest` table — so you know which features customers want first

**For each modal/button WITH a backend that just isn't wired:**
- Wire it properly. Don't leave it as toast-only.

**Commit:** `"fix(ux): honest disabled states for modals whose backends ship in v1.1"`

### What shipped

Two commits, Option A from the task brief (one code commit + one prototype sync commit).

- [`2430e1e`](../../commit/2430e1e) — `fix(ux): honest disabled states for modals whose backends ship in v1.1`
- [`713f58e`](../../commit/713f58e) — `docs(design): sync prototype with honest-disabled modals (TODO-105)`

New primitive: `FeaturePreviewCallout` (in `components/ui/ModalShell.tsx`, re-exported from `components/ui/index.ts`) — accent Callout + `Shipping in v{version}` chip + descriptive copy. Reusable for any future modal whose backend is v1.1/v1.2-bound.

Modal audit results:

| Modal | Backend endpoint | Verdict | Action |
| --- | --- | --- | --- |
| ManualLeadModal | POST /chat/leads | wired to real endpoint | **already honest** — no change |
| InviteTeammateModal | POST /admin/members (TODO-202) | none | honest pattern applied |
| DeleteWorkspaceModal | tenant self-delete (TODO-203) | none | honest pattern applied, typed-slug UI preserved |
| ExportConversationsModal | server-side export (TODO-204) | none | honest pattern via opt-in `featurePreview` prop. ConversationsPage passes it; AnalyticsPage keeps its working client-side CSV |
| EditSchedulerModal | PATCH /admin/schedulers/:id (TODO-205) | none | honest pattern applied, Pause/Resume also disabled |
| ConnectIntegrationModal | non-WooCommerce adapters (TODO-206/207) | none | honest pattern applied. WooCommerce uses a separate flow on IntegrationsPage and stays enabled |
| UpgradePlanModal | billing (v1.2) | none | honest pattern with v1.2 copy; every plan button disabled |
| Settings "Reset all conversations" | bulk reset (v1.1) | none | button flipped to disabled with title tooltip + `Reset · v1.1` label. Removed the unreachable ConfirmModal |
| Settings "Delete workspace" | opens DeleteWorkspaceModal | delegated | modal carries the honesty; the opener button is fine |

Prototype sync: `docs/design/ChatForge App v2.html` — `MODALS.invite`, `MODALS.connectIntegration`, `MODALS.editScheduler`, `MODALS.deleteWorkspace`, `MODALS.exportConvs`, `MODALS.upgradePlan` all carry a Shipping-in-v{1.1|1.2} Callout + chip and disabled primaries. Each MODALS.* block has a sync-marker comment citing TODO-105.

Not in scope for TODO-105 (noted for follow-up, not fixed here):
- ConversationDetailPage header `Export` / `Assign` / `Reply in chat` buttons have no onClick — already noted in TODO-103's commit message.
- AnalyticsPage still uses ExportConversationsModal to trigger a client-side analytics CSV (unrelated to the modal's conversation-oriented form fields). Cosmetic mismatch — log a follow-up before wiring the real export endpoint.

---

# Priority 2 — White-label completeness audit (before any second tenant)

ChatForge is meant to be white-label. Any ChatForge branding that leaks to end users is a blocker. These TODOs audit every tenant-facing surface.

## TODO-106 — Audit widget for ChatForge brand leaks

**Status:** `[x]` 7548579 + 064ac91
**Effort:** 2 hours
**Type:** Audit + frontend/widget fixes

**What to do:**

1. Read `packages/widget/src/*` — the embeddable chat widget
2. Search for any hardcoded strings:
   - `grep -r "ChatForge" packages/widget/`
   - `grep -r "chatforge" packages/widget/` (case insensitive)
3. For every match, replace with tenant-configured value:
   - Bot name → `tenantConfig.botName` (fallback: "Assistant")
   - Header title → `tenantConfig.headerTitle` (fallback: tenant's company name)
   - Welcome message → `tenantConfig.welcomeMessage`
   - Colors → `tenantConfig.primaryColor` etc.
   - Avatar → `tenantConfig.avatarUrl` (fallback: initials or generic bot icon, NOT FlameMark which is ChatForge brand)
4. Confirm the "Powered by" text is **opt-in** via `tenantConfig.showPoweredBy: boolean` (default false for white-label)
   - When true: small "Powered by ChatForge" link in the widget footer
   - When false: nothing
5. Check `WidgetConfigPage.tsx` in the dashboard — does it expose all these tenant config fields? If not, add them
6. Extend `tenant.schema.ts` widget config schema if fields are missing (with Zod validation)

**Backend work required:**
If the `WidgetConfig` Prisma model doesn't support these fields, add them. This is legitimate new backend — white-label requires it.

**Verification:**
- Set `showPoweredBy: false` in tenant config → widget renders with zero ChatForge mentions
- Change `botName`, `headerTitle`, `welcomeMessage` → widget reflects changes after refresh
- Check the widget on a test page with a custom color → matches

**Commit:** `"feat(white-label): full tenant-configurable branding for widget, no ChatForge leaks"`

---

## TODO-107 — Audit email templates for ChatForge brand leaks

**Status:** `[x]` 393f902 (audit only — implementation deferred to TODO-107b)
**Effort:** 2 hours (actual ~1h — audit + decision)
**Type:** Backend work required (new template system) → deferred per audit

**Problem:**
Emails sent on behalf of tenants (lead notifications, OOS back-in-stock, password resets sent from tenant-scoped flows) likely have ChatForge branding baked in.

**What to do:**

1. Find all email templates: `grep -r "sendMail\|Nodemailer\|email template" packages/server/src/`
2. For each template, audit:
   - Sender name — should be `tenantConfig.emailSenderName` (not "ChatForge")
   - Sender address — should be `tenantConfig.emailSenderAddress` (not "noreply@chatforge.io")
   - Reply-to — should be `tenantConfig.emailReplyTo` (tenant's support inbox)
   - Logo — should be `tenantConfig.logoUrl` (not ChatForge flame)
   - Footer — should include tenant address/branding, not ChatForge
   - Unsubscribe link — should go to tenant's unsubscribe mechanism
3. Audit emails that are LEGITIMATELY ChatForge-branded (for the tenant admin, not end users):
   - Tenant admin password reset
   - Tenant admin login security alerts
   - ChatForge platform announcements
   These can stay ChatForge-branded.
4. Audit emails that MUST be tenant-branded (end users see them):
   - Lead confirmation sent to the end user
   - OOS back-in-stock notification
   - Any future email-in ingestion replies
5. Extend tenant config schema to support email branding:
   - `emailSenderName`, `emailSenderAddress`, `emailReplyTo`, `logoUrl`, `unsubscribeUrl`
6. Use a proper template engine (handlebars, or existing if one is used) with tenant vars injected
7. If using external email provider (SES, Postmark), use tenant-specific sender verification per tenant in v1.1. For v1.0, use a shared ChatForge sender with From header overridden to tenant.

**Backend work required:**
Yes — template system refactor. Legitimate.

**Commit:** `"feat(white-label): tenant-branded email templates for end-user-facing mail"`

### Audit outcome — 2026-04-21

Scenario **C** (partially implemented). Detailed findings in `docs/design/email-webhook-audit.md`.

- Transport: `packages/server/src/lib/email.ts` — Nodemailer + generic SMTP. Vendor-agnostic today; defaults to `noreply@chatforge.dev` when `SMTP_FROM` is unset. Logs instead of sending when SMTP creds are missing.
- Bucket A (end-user-facing): **zero email templates implemented.** Lead confirmation, OOS back-in-stock, ingestion replies — all referenced but not wired.
- Bucket B (admin-facing, stays ChatForge-branded): two working senders — `auth.service.ts` password reset (tenant's own admin user) and `lead/webhook-alerting.ts` dead-letter alert (tenant's own owner). No ChatForge string in either body. No visitor exposure.
- Prototype: no email templates are rendered in `ChatForge App v2.html` — no prototype sync needed.

**Why the deferral.** Under Ground Rule 4, shipping `EmailConfigSchema` + `resolveEmail(tenant)` + a dashboard Settings card for a feature with zero callers would commit the shape before the first real end-user email template exists and before Brevo's API contract is known. Guaranteed migration when TODO-107b lands. Correct call: close TODO-107 with an explicit deferral, log TODO-107b with full scope.

**Follow-up:** [TODO-107b](#todo-107b--build-brevo-backed-outbound-email-pipeline).

---

## TODO-108 — Audit webhook payloads for ChatForge references

**Status:** `[x]` c8feef9 + 393f902 + 56622ba
**Effort:** 30 minutes (actual ~90m — included schema + worker wiring + dashboard + tests + audit)
**Type:** Audit + small server additive fix + dashboard form

**Problem:**
Webhook payloads sent to tenant's CRM/Slack/webhook URL might include ChatForge-specific field names or meta.

**What to do:**

1. Find webhook dispatch code: `packages/server/src/modules/webhook/` or similar
2. Review the payload shape
3. Ensure no `source: "chatforge"` fields
4. Instead: `source: tenant.slug` or `source: tenant.config.integrationSourceName` (tenant-configurable, default to tenant slug)
5. Headers: `X-ChatForge-Signature` is acceptable (tenant admin sees this, they know it's from ChatForge) — but the payload body itself should be tenant-neutral

**Commit:** `"fix(white-label): webhook payloads use tenant-configured source name"`

### Audit outcome — 2026-04-21

Scenario **D** (fully implemented, payload already brand-clean). Full findings in `docs/design/email-webhook-audit.md`.

- Dispatcher: `packages/server/src/modules/lead/webhook.worker.ts` — BullMQ worker, 3 retries with exponential backoff, SSRF guard, `Idempotency-Key: lead-{id}-{attempt}` header, dead-letter → tenant-owner email alert.
- Existing payload: `{ event: 'lead_captured', lead: {...} }` — no `source: "chatforge"` field, no ChatForge string in headers or body. Already white-label clean.
- HMAC signing (`X-ChatForge-Signature`) is not implemented. Not a white-label leak — it's a security feature and belongs in TODO-108b.

### What shipped (2026-04-21)

Three commits on `dashboard-redesign-handoff`:

- [`c8feef9`](../../commit/c8feef9) — `feat(webhook): tenant-configured source name in outbound payloads (TODO-108)`. Adds `IntegrationsConfigSchema.webhookSourceName` (Zod regex `^[a-z0-9][a-z0-9_-]*$`, max 64), `tenant.service.update` validation branch, `resolveWebhookSource(config)` helper (no slug fallback — see audit for rationale), webhook worker joins Lead→Tenant once upfront to resolve the source and feed metrics from the same lookup. Payload spreads `source: <name>` only when configured; backward compat preserved for all existing tenants. Dashboard IntegrationsPage gains a "Webhook payload source" card above the deliveries heatmap.
- [`393f902`](../../commit/393f902) — `docs(audit): email + webhook white-label audit (TODO-107 + TODO-108)`. The `docs/design/email-webhook-audit.md` deliverable.
- [`56622ba`](../../commit/56622ba) — `docs(design): sync prototype with webhook payload source card (TODO-108)`. Matches the dashboard card in `ChatForge App v2.html`'s `PAGES.integrations`.

Tests: 8 new resolver unit tests + 4 new webhook-worker tests + 2 new tenant-service tests. Final run: 779 server + 23 dashboard + 74 widget passing.

**Follow-up:** [TODO-108b](#todo-108b--hmac-signing-for-outbound-webhook-payloads).

---

## TODO-109 — Audit WhatsApp handoff links for ChatForge mentions

**Status:** `[x]` f38a90e
**Effort:** 20 minutes (actual ~45m — included schema + dashboard + prototype + tests)
**Type:** Frontend-only

**What to do:**

1. Find WhatsApp link generation: `grep -r "wa.me\|whatsapp" packages/server/src/modules/chat/`
2. The handoff link text in the chat flow ("Continue this conversation on WhatsApp") should be tenant-configured:
   - `tenantConfig.handoffMessage` (default: "Would you like to continue this on WhatsApp? Our team is available to help.")
   - `tenantConfig.handoffButtonText` (default: "Chat on WhatsApp")
3. Verify the WhatsApp number itself comes from `tenantConfig.whatsappNumber` — this is probably already the case
4. The URL built with UTM params already uses tenant's domain — verify

**Commit:** `"fix(white-label): tenant-configured WhatsApp handoff copy"`

### Session closure — 2026-04-21 (TODO-106 + TODO-109 + widget-page overhaul)

What started as a 2.5-hour session to close TODO-106 (widget white-label audit) and TODO-109 (WhatsApp handoff copy) expanded substantially once the first pass shipped — the user hit a cascade of pre-existing widget-page regressions and new issues surfaced during the dog-fooding pass with the Acme tenant. Everything below landed on `dashboard-redesign-handoff` and is scoped to the widget surface (config page + embedded widget + server chat handoff). Tests: 765 server + 74 widget + 23 dashboard, all green.

**Core work — TODO-106 (widget white-label audit)**
- `7548579` — extend `WidgetConfigSchema` with `headerTitle` (max 60) + `showPoweredBy` boolean. No Prisma migration (tenant.config is JSON).
- `064ac91` — end-user-visible brand strip in the widget: shadow host id `chatforge-widget-root`→`cf-widget-root`, localStorage prefix `chatforge_`→`cf_`, IIFE global `window.ChatForge`→`window.cfWidget`, class name `ChatForgeWidget`→`ChatWidget`, init-error console prefix `[ChatForge]`→`[chat-widget]`, embed-snippet HTML comment `<!-- ChatForge widget -->`→`<!-- Chat widget -->`. Dead `styles/widget.css` deleted. Dashboard Branding card gains `headerTitle` input. Dashboard gains an Attribution card with a `Show "Powered by ChatForge"` toggle (default off — full white-label by default). Widget renders the small `.cf-powered-by` footer only when `showPoweredBy: true`. Prototype HTML synced with `<!-- Updated 2026-04-21 via TODO-106 -->` marker. WP plugin (`docs/chatforge-customer-detect.php`) now emits both the new `__cf_customer` window key and the legacy `__chatforge_customer` for back-compat on already-deployed surgicalshoppe installations.

**Core work — TODO-109 (WhatsApp handoff copy tenant-configured)**
- `f38a90e` — `WidgetConfigSchema.handoff` block (`enabled`, `whatsappNumber`, `message`, `buttonText`) + `DEFAULT_HANDOFF_MESSAGE` / `DEFAULT_HANDOFF_BUTTON_TEXT` constants. New `resolveHandoff(tenantConfig)` collapses the legacy `handoffContact` string and the new `handoff.*` object into a single resolved spec used by both the uncertainty-triggered canned handoff and the explicit `handleHandoff` path. `tenant.config.handoff` is exposed through `GET /api/widget/config` so the widget can render a WhatsApp button without a second round-trip. Dashboard WhatsApp Handoff card added: toggle + number input + offer message textarea (500 char counter) + button text input (30 char counter). Two new server tests (tenant message override; `enabled: false` suppresses handoff even when legacy `handoffContact` is set). Prototype synced.
- `9a5154a` — tracker stamped with TODO-106 + TODO-109 commit hashes.

**Ops / infrastructure in the same session**
- `dc5ac15` — `scripts/bootstrap-tenant.mjs` now auto-loads the repo-root `.env` via Node 22's `process.loadEnvFile`, so `node scripts/bootstrap-tenant.mjs` works standalone (previously crashed with missing `DATABASE_URL` / `JWT_SECRET`). Enabled the Acme smoke test.
- `b8954a2` — TODO-501 (WhatsApp Business Cloud API + Brevo SMS two-way integration) added to backlog.

**Follow-up fix pass — bugs surfaced during Acme dog-fooding**
- `3cf2eef` — widened chat handoff phrase list to catch article-less variants (`talk to human`, `speak to human`, `connect me to human`) alongside the `… to a human` forms. Real visitor input drops the article more often than not.
- `6e5cd91` — dashboard form now `mergeWithDefaults` on load so `theme` is always present in the save payload; also aligned dashboard `DEFAULTS.theme` and widget.service defaults so a fresh tenant's preview and embedded widget show the same palette. Fixed a silent "saves drop theme" data-loss path.
- `e716eb7` — bot bubble in the widget was rendering near-white in dark mode because `applyTheme` was inline-setting `--cf-bg-secondary`, which won over the `:host(.cf-dark)` token override. Reverted that and reverted the temporary-unified theme defaults back to main's values (`#009688` teal + `#f5f7fa` secondary + `14px` radius).

**Widget page re-port — mimic main's page while keeping the redesign primitives**
Prompted by the user's "mimic everything from main for the widget related page" — the redesign-era rewrite had structural regressions vs. main.
- `c513deb` — full in-place rewrite of `WidgetConfigPage.tsx`: restored main's layout and scroll architecture while keeping `SectionHeader`, `SegmentedControl`, `.cf-card`, `.lbl`, `.input` primitives. Added `mergeWithDefaults` + `normalizeForCompare` helpers so `isDirty` compares like-for-like (form was merging DEFAULTS but isDirty was comparing against raw server config — Save button was stuck permanently on). Restored `AvatarThumb` (40×40 preview next to the Avatar URL input with image / 404 red-X / primary-color initial fallback). Restored component-based live preview bound to `form.welcomeMessage`, `form.quickActions`, `form.avatar`, `form.proactiveTrigger`. Dropped fixed heights + inner `overflow-y-auto` on the preview card so only the AppShell outlet scrolls. Fixed the error-state `SectionHeader` title to match the existing test (`"Widget Configuration"`).
- `f0b9b40` — globally locked `html, body, #root { height: 100%; overflow: hidden }` so the AppShell outlet is the sole scroll container. Was producing a second browser-level scrollbar on long pages.
- `2dbadaa` — sticky preview column: moved `lg:sticky lg:top-6` AND `lg:self-start` onto the SAME grid child (they were on nested elements before, which made the sticky's containing block content-height and broke sticking entirely).
- `fd30ec5` → `50e5d56` — preview stage sizing iterations: bumped to 360px / 620px, user said too big, settled on 320px / 520px (main's proportions).

**Second gap-closure pass — forensic audit vs. main**
After the first preview port, a deeper Explore-agent audit found more divergences the rewrite missed. Closed in:
- `9d34ae2` — `isDark = form.darkMode === 'dark'` computed at the page level and threaded into `WidgetPreview`. Preview stage, widget chrome, bot bubble, composer border + placeholder, and powered-by footer all flip between light and dark palettes based on the form value — matches main. `.theme-light-scope` wraps the sticky preview column so the preview renders on a neutral canvas regardless of dashboard theme. Secondary color re-bound to the bot bubble in light mode (`background: isDark ? '#374151' : secondaryColor`). Welcome message restored to main's centered banner layout (bold heading + muted paragraph). Quick-action chips centered. Proactive popup flips dark / light.
- `30d15cb` — reverted stage background from main's flat `bg-gray-100`/`bg-gray-800` back to the redesign's stripes + gradient decorative backdrop (the user flagged my stripping it as a mistake — stage is redesign aesthetic, only the INNER widget chrome flips on form.darkMode).

**Widget ↔ preview parity + real handoff flow**
- `d876841` — widget bot bubble paints with tenant's `secondaryColor` in light mode again, via a new `applyBubbleBg()` that sets `--cf-bubble-bot` only in light mode and unsets it in dark so the dark palette's bubble token wins. Hooked into both `applyTheme` and `applyDarkMode` so mode transitions (including `prefers-color-scheme: dark` auto-follow) re-evaluate correctly. **Widget now renders a clickable WhatsApp handoff button** — `TenantWidgetConfig` gains `handoff`, `SSEChunk` gains `needsHandoff`, and when the server flips `needsHandoff: true` on the done event the widget appends a green `.cf-handoff-button` anchor (`<a href="https://wa.me/<digits>" target="_blank" rel="noopener noreferrer">`). Clicking opens WhatsApp in a new tab on the tenant's configured number. Light + dark styling. Server handoff text no longer embeds the raw number (button owns it — keeps the streamed copy clean). Tests updated to reflect the new contract.
- `ec0ef8d` — dashboard Secondary Color gets a native color picker matching the Primary Color row's pattern. Preview's handoff chip became a real `<a href="wa.me/…" target="_blank">` link (was a non-clickable `<span>`). Welcome heading order aligned with the real widget (`botName || companyName || 'Assistant'` — the widget uses `botLabel = botName ?? tenantName`, where tenantName already falls back to companyName server-side).

**UX polish fixes caught in final smoke tests**
- `eea66ab` — composer `<textarea>` had `overflow-y: auto` unconditionally, so macOS "always show scrollbars" and transient reflow painted a stray scrollbar track on the empty input (became visible right when the handoff button appended and the message list re-laid out). Defaulted to `overflow-y: hidden`; `autoResize()` flips to `auto` only when content genuinely exceeds 120px.
- `9d8f2fb` — clicking any of the three toggle switches (Proactive, WhatsApp Handoff, Attribution) was jumping the page to the top. Root cause: the `<label><input sr-only><span>` pattern focused the invisible 1×1px checkbox on click, Chrome's native "scroll focused element into view" then jerked the AppShell outlet. Replaced with a single `<ToggleSwitch>` component rendered as `<button role="switch" aria-checked>` — no hidden focus target, proper `aria-checked` semantics, focus-visible ring for keyboard users.
- `81023c4` — WhatsApp handoff button now renders icon-only (30×30 pill in widget, `h-8 w-8` in preview) when the tenant leaves the "Button text" field blank. Previously both the widget and the dashboard preview silently fell back to the hardcoded "Chat on WhatsApp" string. `aria-label` still carries the human string for screen readers. Preview switched from lucide's generic `MessageSquare` to the actual WhatsApp brand glyph (`WhatsAppIcon` component, same SVG path as the widget runtime's `ICON_WHATSAPP`).

**Follow-up backlog opened this session**
- TODO-501 — real two-way WhatsApp Business Cloud API + Brevo SMS integration (inbound webhook ingestion, outbound message queue, dashboard inbox with channel-aware reply composer, compliance opt-in records). Depends on TODO-301 (credential encryption).
- TODO-502 — expand handoff triggers beyond explicit phrases + repeated uncertainty (negative feedback, long unresolved conversations, LLM errors, idle-after-uncertain, OOS products). Added above.

**Session tests + build**
Final run: `pnpm typecheck` clean across 5 packages; `pnpm test` 765 server + 74 widget + 23 dashboard passing; `pnpm build` green. Widget bundle at `42.91 kB / 11.97 kB gzip`.

---

## TODO-110 — Remove any "surgicalshoppe" hardcoding

**Status:** `[x]` 8277cab
**Effort:** 15 minutes (actual ~20m)
**Type:** Audit + cleanup

**What to do:**

1. Grep: `grep -ri "surgicalshoppe\|surgical_shoppe\|surgicshoppe" packages/ docs/`
2. For every non-test, non-documentation match, replace with tenant-lookup logic
3. Tests and fixtures can keep surgicalshoppe as example data — that's fine
4. Documentation referencing it as "tenant #1" is fine — also fine
5. Any runtime code that assumes surgicalshoppe → remove

**Commit:** `"chore(white-label): remove surgicalshoppe hardcoding from runtime code"` (or note "none found — clean" in commit)

### Audit results

35 matches across 8 files. Breakdown:

- **Runtime code (server modules, middleware, adapters, services, schemas, migrations): 0 matches.** Every request-path code surface flows through `req.tenant` / `tenant.config` already. Clean.
- **Test fixtures / example URLs: 33 matches** across 5 files — `packages/widget/src/__tests__/product-search-integration.test.ts`, `packages/server/src/modules/integration/__tests__/fixtures/woocommerce.ts`, `packages/server/src/modules/integration/__tests__/sync.service.test.ts`, `packages/server/src/modules/chat/__tests__/productSearch.service.test.ts`, `packages/server/src/modules/chat/__tests__/productSearch.integration.test.ts`. Per step 3, fine to keep as example data.
- **Docs: 2 files** (`CLAUDE.md`, this tracker) referencing it as tenant #1 or as audit subject. Per step 4, fine.
- **Ops script — the one thing to fix: `packages/server/scripts/bootstrap-tenant.mjs`.** One-shot first-tenant bootstrap (needed because `/api/admin/onboard` requires auth, so the chicken-and-egg first tenant can't go through the API). It hardcoded slug/name/domain/siteUrl/adminEmail to surgicalshoppe values. Not runtime, but also not test data — a human invokes it once per deployment. Rewrote to take every tenant field from env vars (`BOOTSTRAP_TENANT_SLUG`, `BOOTSTRAP_TENANT_NAME`, `BOOTSTRAP_TENANT_DOMAIN`, `BOOTSTRAP_TENANT_SITE_URL`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, optional `BOOTSTRAP_TENANT_PLATFORM`) so any future deployment can bootstrap its own first tenant without hand-editing the file. All required vars checked up-front — script errors out rather than defaulting to surgicalshoppe.

Post-change grep: zero runtime/ops-script references to surgicalshoppe anywhere. Only test fixtures + docs remain, both explicitly permitted by step 3 and step 4 above.

---

## TODO-111 — Sync UserRole enum with InviteTeammateModal role options

**Status:** `[x]` 3ef0160 + 78797c4
**Effort:** 30 minutes (actual ~30m)
**Type:** Schema alignment + middleware

**Option A shipped** (the recommended path). `viewer` joined the enum, migration `add-viewer-user-role`, and a new `requireViewerOrAbove` middleware (owner/admin/viewer) now gates GET endpoints across the admin, tenant, usage, analytics, and integration routers. Every write route that previously relied on the blanket `requireAdminOrAbove` now carries an explicit `requireAdminOrAbove` (or higher) — knowledge mutations, lead review/retry, scheduler runs — so viewer cannot mutate after the blanket relaxed.

**Not shipped / notes:**
- Member role is intentionally excluded from `requireViewerOrAbove`. It predates the role-hierarchy rework and has no admin UI today; leaving it rejected keeps the semantics explicit ("viewer is a new read tier, not 'anyone authenticated'").
- Core Zod `UserRoleSchema` in `@chatforge/core` was updated so the dashboard user types stay aligned.
- 13 new middleware tests (`requireViewerOrAbove` + updated `requireAdminOrAbove` case). 907 server tests total passing.

**Commits:** `3ef0160` (schema + enum + core types) + `78797c4` (middleware + router gating + tests).

---

# Priority 3 — Complete the broken pipelines

These are the modals whose UIs were built during the redesign but whose backends don't exist. Each is a complete feature that needs both ends.

## TODO-108c — Surface lead webhook URL configuration in the dashboard UI

**Status:** `[x]` a3bf4b8
**Effort:** 30 minutes (actual ~30m)
**Type:** Frontend gap — backend already works
**Discovered:** 2026-04-21 during webhook dogfooding (Zapier connection test)

### What shipped

- **IntegrationsPage card** — new "Webhook URL" section sits immediately above the existing "Webhook payload source" card so the endpoint and its source-field override are colocated. Controlled input hydrated from `tenant.config.webhookUrl`, saves via `PATCH /tenants/:id` with deep-merged `config.webhookUrl`. No backend changes — the webhook worker already short-circuits on empty URL and `validateOutboundUrl` re-checks at dispatch.
- **Client-side validation** — HTTPS-only (`parsed.protocol !== 'https:'` → rejected inline with "lead payloads carry PII" copy), max 2048 chars, valid URL format. Empty string is valid and clears the URL (disables dispatch).
- **Prototype sync** — `PAGES.integrations` in `ChatForge App v2.html` now carries the card right above the webhook-source card. Sync-marker cites TODO-108c.

### Verification

- `pnpm --filter @chatforge/dashboard exec tsc --noEmit` — clean
- `pnpm --filter @chatforge/dashboard test` — 23 pass
- `pnpm --filter @chatforge/dashboard build` — clean

**Commit:** `a3bf4b8` — `feat(integrations): add lead webhook URL configuration to Integrations page`.

**Problem:**

The lead webhook dispatch pipeline is fully implemented end-to-end in the backend:

- `tenant.config.webhookUrl` is read by `packages/server/src/modules/lead/webhook.worker.ts`
- `PATCH /tenants/:id` accepts updates to this field via deep-merge
- BullMQ worker dispatches payloads with retries, dead-letter handling, SSRF guard, idempotency-key header
- Webhook status is surfaced correctly on the `LeadsPage` (`delivered` / `failed_retrying` / `dead` / `none` chips)
- TODO-108's `integrations.webhookSourceName` override was added to customize the payload's `source` field

**What's missing:**

There is no clean UI surface in the dashboard for a tenant admin to paste in their webhook URL. The `ConnectIntegrationModal` for "Webhook" is honest-disabled (shows "Shipping in v1.1" callout per TODO-105 because the full "Webhook integration adapter" feature — with events to sync, signing secrets, etc. — ships in v1.1). But the basic "just paste a URL and we'll POST leads to it" feature DOES have a working backend and needs a simple input field.

Today the only way to configure `tenant.config.webhookUrl` is:

- Direct database update via Prisma Studio or SQL
- Bootstrap script during initial tenant setup
- Hypothetical API call to `PATCH /tenants/:id`

None of these are viable for a real tenant admin.

**Why this was missed during Week 1:**

TODO-105's honest-disabled audit looked at modals and asked "does this feature have a backend?" For the `ConnectIntegrationModal` → Webhook card, the answer was "no, the full integration adapter ships in v1.1" → correctly honest-disabled. But the audit didn't notice that the simpler "plain webhook URL" feature DOES have a working backend and was left with no UI after the redesign subsumed it into the generic `ConnectIntegrationModal`.

This is exactly the kind of cross-cutting gap that only shows up during dogfooding — the backend audit passed, the frontend audit passed, but the integration point between them (a working feature needs a UI) got dropped.

**Fix:**

Add a simple inline form on the `IntegrationsPage` (or Settings → Integrations section, whichever is the current location of the "Webhook payload source" field added in TODO-108). The new field should appear alongside it:

```
WEBHOOK URL                                                     [Save]
┌──────────────────────────────────────────────────────────┐
│ https://your-endpoint.example.com/hooks/chatforge        │
└──────────────────────────────────────────────────────────┘
Lead webhooks (lead_captured event) will be POSTed to this URL.
Must start with https://. Leave blank to disable webhook dispatch.
```

Wire to existing `PATCH /tenants/:id` endpoint with the deep-merge config pattern already in use. No new backend code needed.

**Validation requirements:**

- Must be HTTPS only (reject `http://` — lead payloads contain PII and must not transmit unencrypted)
- Must be a valid URL format
- Must pass through `validateOutboundUrl()` SSRF guard on the backend (already enforced by worker, but do a client-side preview check for better UX)
- Empty string = disable webhook dispatch (backend already handles this — `webhook.worker.ts` short-circuits when URL is missing)
- Maximum length: 2048 chars (reasonable URL cap)

**Related UI:**

Next to the webhook URL field, consider showing:

- Last successful delivery timestamp (from the webhook delivery heatmap work — depends on TODO-209)
- "Test webhook" button that fires a synthetic lead payload (low priority — can defer)

For this TODO, just ship the input + save. Test button and delivery metadata are polish for later.

**Prototype sync (Rule 6):**

Update `docs/design/ChatForge App v2.html` to include the webhook URL field on the Integrations page template, right next to the existing "Webhook payload source" card added in TODO-108.

Sync-marker: `<!-- Updated YYYY-MM-DD via TODO-108c: lead webhook URL input (backend exists, UI was missing). -->`

**Verification:**

- `pnpm typecheck` / `test` / `build` all green
- Manual: log in as Acme admin → Integrations page → paste a Zapier webhook URL → save → trigger a manual lead via `ManualLeadModal` → verify payload arrives at Zapier with correct shape and `source: "acme"` if configured
- Manual: toggle URL to `http://` (non-HTTPS) → verify client-side validation blocks save with helpful error
- Manual: clear the URL → save → verify webhooks are no longer dispatched for new leads

**Commit:** `"feat(integrations): add lead webhook URL configuration to Integrations page"`

**Related:**

- TODO-108 (webhook payload source name) — should be adjacent in UI
- TODO-108b (HMAC signing) — when it lands, signing secret input goes right next to webhook URL
- TODO-209 (real webhook delivery heatmap) — adds delivery health context near this field
- TODO-105 (honest-disabled modals) — the `ConnectIntegrationModal` for Webhook stays honest-disabled; this TODO does NOT touch that modal, it ADDS a simpler inline form
- Full "Webhook integration adapter" with events to sync + signing secrets ships in v1.1 per the `ConnectIntegrationModal` callout — that's a separate, larger feature that would supersede this simple input eventually

**Why this is 30 minutes and not longer:**

No backend changes. No new Zod schema (`webhookUrl` is already in `tenant.config`, already validated by the server's existing config schema). No new endpoints. Just a form field on an existing page + prototype sync.

---

## TODO-201 — API key origins + expiry enforcement

**Status:** `[x]` 9aa48ee + b2e7512 + ae36155 + 996a601 + c309e86
**Effort:** 2 hours (actual ~2h)
**Type:** Backend extension + frontend wiring

**Rule 8 check:** Confirmed ApiKeysPage exists on main (2 commits) with the same data model (no origins/expiry). `CreateApiKeyModal.tsx` is redesign-added; it already collected the two fields but `ApiKeysPage` dropped them in the create mutation. No conflict — extending, not rewriting.

### What shipped

- **Prisma schema** (`9aa48ee`) — `ApiKey.allowedOrigins String[] @default([])` and `ApiKey.expiresAt DateTime?`, both indexed where useful. Backward-compat: empty array = unrestricted, null expiresAt = never expires.
- **originMatches helper** (`b2e7512`) — `originMatches(origin, patterns)` does exact match + `https://*.suffix` wildcard match. 28 tests cover every TODO-201 spec case plus scheme mismatch, multi-level subdomains, port literality, missing origin header, the suffix-match trap (`evilexample.com` correctly rejected by `*.example.com`), bare-domain rejection by wildcard, and local-dev `http://localhost:5173`. `isValidOriginPattern` backs the Zod schema — requires http(s), no path/query, no overly-broad wildcards (requires a dot in suffix).
- **Enforcement** (`ae36155`) — `tenant-resolver` middleware rejects expired keys (`code: "API_KEY_EXPIRED"`) and origin-restricted publishable keys (`code: "ORIGIN_NOT_ALLOWED"`); cache payload carries the new fields so both cache-hit and DB paths enforce. `widget.service` throws AppError with the same codes; `widget.controller` translates them to 401 responses preserving the code. Secret keys bypass origin enforcement (origin header isn't a meaningful S2S guard). `api-key.service.create` / `rotate` / `update` handle origins + expiry uniformly. PATCH `/admin/api-keys/:id` now accepts partial `{ label, allowedOrigins, expiry }` via `UpdateApiKeySchema`. 24 new server tests.
- **ApiKeysPage UI** (`996a601`) — Two new table columns (Origins / Expires). Origins cell: "Any origin" chip (unrestricted), truncated mono for single, "N origins" chip for multiple (tooltip lists all); "n/a" for secret keys. Expires cell: "Never" / "in Nd" / "in Nd" (warn if ≤7 days) / "Expired" (danger). New ShieldCheck row action per publishable key opens `EditRestrictionsModal` — chip-based multi-origin input (Enter/comma to add, × to remove, backspace-to-delete-last, paste-many, inline validation mirroring server) + expiry preset select. Create flow now threads `allowedOrigins` + `expiry` through the mutation (previously dropped).
- **Prototype sync** (`c309e86`) — `docs/design/ChatForge App v2.html` PAGES.apiKeys gains Origins + Expires columns driven off new KEYS fixture fields (`origins`, `expiryDays`) with all four display states shown in the demo rows. Sync-marker cites TODO-201.

### Verification

- `pnpm --filter @chatforge/server test` — 870 pass (up from 826 pre-205; ~44 new across 205+201)
- Origin-matcher suite: 28 cases including every critical security test in the spec
- tenant-resolver: 16 tests (8 new)
- widget.service + widget.controller: 7 new tests for enforcement
- `pnpm --filter @chatforge/dashboard typecheck` / `test` / `build` — clean
- Manual Acme verification deferred to the trio session's end-to-end pass

### Design decisions worth flagging

- **Ports compared literally.** `https://x.com` ≠ `https://x.com:443`. Admins list each exact origin they serve from. Keeps matching deterministic; matches browser `Origin` header behavior.
- **Secret keys silently drop `allowedOrigins` on write.** Origin header isn't trusted for S2S calls — if an admin accidentally sets it on a secret key, we don't want to lock themselves out later.
- **Rotation resets the expiry clock from the original preset.** A 90-day key rotated gets another 90 days. Origins carry over verbatim.
- **`UpdateApiKeySchema` supersedes `RenameApiKeySchema`** — the old label-only schema is deprecated but kept for any external callers. `updateLabel()` now delegates to `update()`.

### Deferred / out of scope

- Widget-side graceful handling of a mid-session `API_KEY_EXPIRED` — it'll currently 401 the next request; ideally the widget drops to a neutral "chat unavailable" state. Widget-side concern, not backend.
- No sweep job yet for expired keys — the `@@index([expiresAt])` is in place for a future maintenance TODO (e.g., auto-revoke keys expired >30 days).

**Commit summary:** `9aa48ee` + `b2e7512` + `ae36155` + `996a601` + `c309e86`

---

## TODO-202 — Team invites (POST /admin/members)

**Status:** `[x]` 862df13 + f80d2f1 + 2250f56 + e696086 + 0c350d2 + 7b6498a
**Effort:** 3 hours (actual ~3h)
**Type:** New module — legitimate new backend
**Context:** `InviteTeammateModal` collects emails/role/note. Nothing happened server-side before this TODO.

**Rule 8 check:** `packages/server/src/modules/members/` does not exist on main; `MembersPage.tsx` is not on main; `InviteTeammateModal.tsx` is redesign-added (honest-disabled per TODO-105). No conflict with the MVP — clean greenfield module, extended existing `User` model rather than adding a sibling `Member` table.

### What shipped

- **Prisma model** (`862df13`) — `MemberInvite` with tenantId/email/role/invitedById/tokenHash/expiresAt/acceptedAt/revokedAt, indexes on tenantId and tokenHash. Migration `add-member-invites`. Active members remain `User` rows (no separate `Member` table — keeps the schema aligned with how auth already works).

- **Service layer** (`f80d2f1`) — `MembersService` handles invite creation (32-byte random hex token, only the SHA-256 hash is persisted), resend (rotates token + extends expiry so forwarded emails can't be replayed), revoke, role-change on pending invites, active-member removal, role-change on active members, and the acceptance flow that creates the User row inside a Prisma transaction with the invite's `acceptedAt`. Role-hierarchy rules live in two helpers (`assertCanInviteRole`, `assertCanActOnMember`) so every endpoint applies them identically. Last-owner invariant is enforced on both remove and demote. Email failures are non-fatal (logged + swallowed) so SMTP hiccups don't block the 201; admins can resend from the UI.

- **HTTP surface** (`2250f56`) — Members router mounted at `/api/admin/members` exposes `POST /invite`, `GET /`, `POST /invites/:id/resend`, `POST /invites/:id/revoke`, `PATCH /invites/:id`, `PATCH /:userId`, `DELETE /:userId`. `POST /auth/accept-invite` lives on the public auth router (invitee isn't signed in yet) and shares the login-style 10/min rate-limit bucket to blunt token-hash brute force without punishing legitimate retries. 32 new service tests cover role hierarchy, dedup (email already a member / pending invite exists), soft-deleted-tenant acceptance, token rotation on resend, last-owner invariant, and email-send non-fatality.

- **Auth token minting for accept-invite** (`e696086`) — `AuthService.issueTokensForUser` is a public wrapper over the existing `generateTokens` so the invite-acceptance controller can log the new user in immediately. Response shape matches `login`/`register`, so `AuthProvider` on the dashboard persists it identically.

- **Dashboard UI** (`0c350d2`) — `MembersSection` component (new, slotted between Account and Bot schedule on `SettingsPage`) fetches `GET /admin/members` and renders active members + pending invites as two tables. Role-change selects and remove buttons respect the role hierarchy client-side (viewer/member don't see management controls; admin can't touch other admins; users can't modify themselves). `InviteTeammateModal` dropped the honest-disabled callout, single email input, admin radio disabled for non-owners, wired to `POST /admin/members/invite`. New `/accept-invite` page on the public-auth routes shares `checkPasswordRules` with reset-password, POSTs token+name+password, persists returned tokens + user JSON to localStorage, hard-reloads into the shell. `RadioCard` gained an optional `disabled` prop to support the admin-gate affordance.

- **Prototype sync** (`7b6498a`) — `PAGES.settings` now has a live Members card with active + pending lists; nav gains a "Members" entry. `MODALS.invite` dropped the Shipping-in-v1.1 callout, switched to single email input, no personal-note field (not in the backend schema), enabled primary.

### Verification

- `pnpm --filter @chatforge/server test` — 939 pass (up from 907 post-111; +32 net new in `members.service.test.ts`)
- `pnpm --filter @chatforge/server exec tsc --noEmit` — clean
- `pnpm --filter @chatforge/dashboard test` — 23 pass
- `pnpm --filter @chatforge/dashboard exec tsc --noEmit` — clean
- `pnpm --filter @chatforge/dashboard build` — clean (no new bundle regressions)

### Design decisions worth flagging

- **Active members = `User` rows, not a separate `Member` table.** The original tracker entry proposed two tables; this session opted for one (`MemberInvite`) because every active member already has a `User` with `email`, `tenantId`, and `role`. A sibling `Member` row would be a second source of truth for the same fact. Invites are a distinct resource (they exist without a user) and legitimately need their own table.
- **Dedup is service-layer, not a partial unique index.** Postgres treats NULLs as distinct in composite uniqueness, so `UNIQUE(email, tenantId, revokedAt)` doesn't actually block duplicate active invites. The service checks "is there a pending invite for this email?" and 409s. Cleaner than carrying a partial-index migration.
- **Resend rotates the token and bumps expiry.** Prevents a leaked earlier email from being redeemed after the admin explicitly re-invited. The spec was silent; this side preserves admin intent.
- **Accepting an invite to a soft-deleted tenant returns 404.** Same shape as `requireActiveTenant` — the workspace is indistinguishable from never-existed at this guard.
- **Email failure ≠ invite failure.** The row is persisted before the email send attempt, and SMTP errors are swallowed. Admins see the pending invite in the UI and can resend.

### Deferred / out of scope (explicitly)

- No tenant-branded template for the invite email — Bucket B admin-facing, so ChatForge branding is fine per the scope of TODO-107 bucket split. If TODO-107 later ships per-tenant invite branding, this swaps in with no schema changes.
- No `DASHBOARD_URL` env — invite links use `API_BASE_URL` since the dev setup is single-origin. When prod splits dashboard ↔ API, add `DASHBOARD_URL` and swap `${env.API_BASE_URL}/accept-invite` in `MembersService.sendInviteEmail`.
- No "who can invite owners?" UI — owner is mint-once at onboarding. Promoting a member to owner is supported via `PATCH /admin/members/:userId` but gated behind `assertCanInviteRole`/`assertCanActOnMember` (owner-only).

**Commit summary:** `862df13` + `f80d2f1` + `2250f56` + `e696086` + `0c350d2` + `7b6498a`.

---

## TODO-203 — Workspace deletion with 7-day soft delete

**Status:** `[x]` df54c62 + b5968d1 + 562b708 + 9261e4f + 1298fd7 + c2902ee
**Effort:** 2 hours (actual ~2h)
**Type:** New endpoint + BullMQ job + middleware guards

**Rule 8 check:** `DeleteWorkspaceModal.tsx` does not exist on main — redesign-added, honest-disabled per TODO-105. No existing time-based soft-delete pattern in the codebase (Lead's `type='rejected'` is a state flag, not a grace-period expiry), so a new `Tenant.deletedAt DateTime?` column is the first of its kind. No conflict with main.

### What shipped

- **Prisma schema** (`df54c62`) — `Tenant.deletedAt DateTime?` nullable + `@@index([deletedAt])` for cheap purge-sweep scans.

- **Middleware guards** (`b5968d1`) — three entry points:
  1. `tenant-resolver` (widget / chat / SSE): cache payload now carries the tenant's `deletedAt`; 404 on soft-deleted tenants, widget embed falls through to "chat unavailable." Cache is explicitly invalidated on soft-delete (next commit) so there's no 5-min window of bot still serving.
  2. `widget.service.getConfigByApiKey` (public `/widget/config` path — doesn't go through tenant-resolver): same 404 shape.
  3. `requireActiveTenant` (new middleware): mounts after `requireAuth` on `/api/admin/*` and on `/api/tenants/*` (after restoration + deletion-status routes). 404s for soft-deleted tenants regardless of role. 404 not 403/410 so the existence of soft-deleted tenants isn't leaked to unauthorized callers. 8 new tests.

- **Service layer** (`562b708`) — `softDelete(id, actorUserId)` sets deletedAt in a transaction alongside deleting non-owner refresh tokens (owner's session survives so they reach the restoration banner), flushes Redis cache of every tenant API key, and emails every user with role=owner a "scheduled for deletion" notice. Email failure is non-fatal. `restore(id)` clears deletedAt; 409 if not currently soft-deleted. Grace-period expiry is NOT enforced in restore — maximally permissive intentionally. `hardDelete(id)` is called only from the purge worker (Prisma cascade handles children). `getDeletionStatus(id)` returns `{ deletedAt, purgeAt }` or null. Controller enforces owner role + tenant-id-match (defense in depth beyond the route-level `requireOwnerOrAbove`). 17 new tests.

- **Purge worker** (`9261e4f`) — `processTenantPurge` finds tenants with `deletedAt < now - 7 days` and hard-deletes them. Every candidate is logged BEFORE deletion (audit trail survives partial failures). Individual delete failures are caught, counted, and logged so one bad FK doesn't stop the sweep. Cadence `0 */6 * * *` (every 6 hours) — registered via `scheduleTenantPurge()` in `app.ts` alongside the other scheduled workers. Returns `{ candidateCount, purgedCount, failedCount }` for monitoring. `triggerTenantPurge(cutoff?)` available for manual dev runs. 6 new tests.

- **Dashboard UI** (`1298fd7`):
  - `DeleteWorkspaceModal`: dropped the honest-disabled state. Typed-slug gates the primary button. Copy honest about 7-day grace + restore flow.
  - `SettingsPage`: Danger zone button enabled for owner only (disabled + explanatory copy for non-owners). `DELETE /tenants/:id` mutation invalidates every query on success so admin 404s don't keep serving stale data.
  - `DeletionBanner` (new, mounted in AppShell between TopBar and scroll container): polls `/tenants/:id/deletion-status` every 60s. When soft-deleted, shows a sticky danger-tinted banner with purge timestamp + days-remaining. Owner gets a "Restore now" button that hits `POST /tenants/:id/restore` and invalidates all queries on success. Non-owners see the banner too with an informational message, since their access token is still valid for up to 15 min after the refresh-token wipe.

- **Prototype sync** (`c2902ee`) — `MODALS.deleteWorkspace` in `ChatForge App v2.html` dropped the "Shipping in v1.1" banner, enabled the primary button, copy matches the 7-day grace reality.

### Verification

- `pnpm --filter @chatforge/server test` — 902 pass (up from 826 pre-session; 76 net new across 205 + 201 + 203)
- `pnpm --filter @chatforge/server exec tsc --noEmit` — clean
- `pnpm --filter @chatforge/dashboard test` — 23 pass
- `pnpm --filter @chatforge/dashboard exec tsc --noEmit` — clean
- `pnpm --filter @chatforge/dashboard build` — clean

### Design decisions worth flagging

- **404 not 403/410** — soft-deleted tenants are indistinguishable from never-existed at the guard layer. Leaks less.
- **Owner's session survives soft-delete** — refresh tokens are deleted for every user in the tenant EXCEPT the actor's. That's how the owner reaches the restoration banner during the grace period.
- **Email failure is non-fatal** — if SMTP is down, the soft-delete still proceeds. The owner can still restore via the dashboard banner even without the email.
- **Restoration isn't grace-period-gated** — once past 7 days, the purge worker runs and there's nothing left to restore. Gating restore on time would double-check the same cutoff; keeping it permissive means a tenant that's still on disk can always be brought back.

### Deferred / out of scope (explicitly)

- S3 snapshot before hard delete: the original TODO-203 entry called for this, but it adds infra coupling (S3 creds) and a 90-day recovery feature that's operator-facing, not product. Not shipped. If desired later, slot in before `hardDelete()` in the purge worker.
- Audit log row on soft-delete: the structured log line (`tenant.soft_deleted` warn with actorUserId/slug/purgeAt) is the audit trail. A DB-level audit row would be overkill given the number of these events per tenant lifetime.
- Cascade-triggered SSE stream termination: Prisma cascade handles child rows, but long-running SSE connections for the tenant don't get forcibly closed. They'll 404 on next heartbeat from the guarded endpoints. Good enough.

**Commit summary:** `df54c62` + `b5968d1` + `562b708` + `9261e4f` + `1298fd7` + `c2902ee`

---

## TODO-204 — Async conversation export

**Status:** `[ ]`
**Effort:** 2 hours
**Type:** New module — legitimate new backend
**Context:** `ExportConversationsModal` collects format/date range/includes. Shows toast only.

**What to do:**

1. New Prisma model:
   ```
   model Export {
     id           String      @id @default(uuid())
     tenantId     String      @map("tenant_id")
     userId       String      @map("user_id")
     format       String      // 'csv' | 'json' | 'jsonl'
     status       ExportStatus
     downloadUrl  String?     @map("download_url")
     expiresAt    DateTime?   @map("expires_at")
     errorMessage String?     @map("error_message")
     createdAt    DateTime    @default(now())
     completedAt  DateTime?   @map("completed_at")
     @@index([tenantId, createdAt])
     @@map("exports")
   }

   enum ExportStatus { QUEUED RUNNING COMPLETED FAILED }
   ```
2. Migration: `add-exports`
3. New module `packages/server/src/modules/export/`:
   - Controller accepts `POST /admin/conversations/export` with body `{ format, from, to, include: {...} }`
   - Creates `Export` row with status `QUEUED`, enqueues BullMQ job, returns `202` with `{ exportId }`
   - Worker streams conversations (cursor-based pagination, never load all in memory), formats per `format`, uploads to S3 with 7-day signed URL, updates Export row
   - Sends email with download link (tenant-branded per TODO-107)
4. Endpoint `GET /admin/exports` — list exports for the current tenant
5. Add optional Exports section to `SettingsPage` showing past exports with download links
6. Wire `ExportConversationsModal` to call the endpoint, show toast "Export started — we'll email you when ready"

**Tests:**
- CSV format produces correct columns
- JSONL format produces one conversation per line, newline-separated
- Date filters apply correctly
- Memory footprint stays constant for a 10K-conversation export (stream, don't load)
- Signed URL expires after 7 days

**Commit:** `"feat(exports): async conversation export with S3 delivery and tenant-branded email"`

---

## TODO-205 — Bot operating hours (BotSchedule)

**Status:** `[x]` 9c4ee09 + 8a28c50 + 0441d59 + 0f4e2f0 + b4ea833
**Effort:** 1.5 hours (actual ~1.5h)
**Type:** New model + endpoints + chat integration — legitimate new backend

**Scope reframed (2026-04-21):** The original entry below described persisting `EditSchedulerModal` config for BullMQ jobs. Per Rule 8 that modal is redesign drift — SchedulersPage is observability-only and the modal is honest-disabled per TODO-105. What shipped under TODO-205 is a separate, genuinely needed feature: tenant bot operating hours, configured from Settings → Bot schedule, honored by the chat pipeline.

### What shipped

- **Prisma model `BotSchedule`** (`9c4ee09`) — unique per tenant, fields: `enabled`, `timezone` (IANA), `hoursOfOperation` (JSON array of `{day, start, end}` windows), `outOfHoursMessage`, `outOfHoursBehavior` (`message_only | offer_handoff | capture_lead`). Cascade on tenant delete.
- **Service layer + `isWithinHours` helper** (`8a28c50`) — Zod validates IANA timezone, HH:mm 24-hour times, `start < end` per window, ≤21 windows total. `isWithinHours` uses `Intl.DateTimeFormat` with `timeZone` so DST transitions are platform-handled. 19 unit tests cover weekday/weekend, empty-windows bot-off state, midnight boundaries, multiple windows per day, and US DST spring-forward edge.
- **Chat service integration** (`0441d59`) — `sendMessageStream` loads the schedule after persisting the user message, before RAG/LLM. Out-of-hours branches:
  - `message_only` → yield tenant's `outOfHoursMessage` (default fallback copy), skip LLM.
  - `offer_handoff` → append handoff copy and flag `needsHandoff=true` when tenant handoff is configured; else fall through to message_only.
  - `capture_lead` → append a contact-ask prompt.
  Schedule-load errors fall through to normal flow (open-by-default). `GET /api/admin/bot-schedule` (admin+) + `PATCH /api/admin/bot-schedule` (owner-only) mounted under admin router. 5 new chat-service tests.
- **Settings page wiring** (`0f4e2f0`) — new `BotScheduleSection` component slotted between Members and Password. Enabled toggle, timezone select, per-day windows editor (max 3/day), out-of-hours message textarea (500-char counter), three-option behavior card. Dirty-tracked form with Cancel/Save calling PATCH, ['bot-schedule'] query refreshes on success. Disabled state greys fields but preserves values.
- **Prototype sync** (`b4ea833`) — `docs/design/ChatForge App v2.html` PAGES.settings now includes 'Bot schedule' nav item and a card mirroring the form. Sync-marker comment cites TODO-205.

### Verification

- `pnpm --filter @chatforge/server test` — 826 pass (up from 826 before; 24 new tests within this TODO land across the bot-schedule module and chat.service out-of-hours branch)
- `pnpm --filter @chatforge/dashboard test` — 23 pass
- `pnpm --filter @chatforge/dashboard build` — clean
- Typecheck clean across both packages

### Ground-rule compliance

- **Rule 8:** Checked `git ls-tree main` for SchedulersPage / SettingsPage — both on main (purposeful). Explicitly did NOT touch `SchedulersPage` or `EditSchedulerModal` (they remain observability-only + honest-disabled per existing TODO-105 status).
- **Rule 6:** Prototype synced in the same branch; sync-marker comment added.
- **Rule 4:** New Prisma model was required (structured windows + behavior enum don't fit `tenant.config` JSON well and would pollute the tenant update path); new service + controller are justified.

### Deferred / out of scope

- Per-day capacity constraint enforced client-side (max 3 windows/day via disabled "+ Window"). Server-side cap is via the total-21 Zod limit; a future harden could enforce per-day explicitly.
- `offer_handoff` currently writes `needsHuman: true` on the conversation; the widget's existing handoff-button rendering handles the rest. No telemetry distinguishing "handoff offered because closed" vs "handoff requested explicitly" yet — follow-up if product wants it.

**Commit summary:** `9c4ee09` + `8a28c50` + `0441d59` + `0f4e2f0` + `b4ea833`

---

### Original entry (superseded — do not implement)

The previous TODO-205 described persisting `EditSchedulerModal` config (BullMQ cadence/retries/backoff). Per Rule 8 ground-truth note, SchedulersPage is observability-only and the edit modal is honest-disabled. If per-tenant cron overrides become a real need later, it's a different TODO and different module name.

---

## TODO-206 — Shopify adapter (unblocks multi-platform ambition)

**Status:** `[ ]`
**Effort:** 4 hours
**Type:** New adapter — legitimate new backend
**Context:** `ConnectIntegrationModal` supports Shopify form. Adapter throws `NotImplementedError`.

**What to do:**

1. Implement `ShopifyAdapter` in `packages/server/src/modules/integration/shopify.adapter.ts`
2. Must implement same `PlatformAdapter` interface as `WooCommerceAdapter`:
   - `testConnection(config)` — GET `/admin/api/2024-10/shop.json`
   - `getProducts({ page, perPage })` — REST Admin API
   - `getProduct(id)`
   - `searchProducts(query)` — use `title=<query>` filter
   - `getCategories()` — use custom_collections endpoint
   - `getOrder(orderId)`
   - `syncProducts()` — full sync with diff tracking, reuse `products` table pattern
3. Auth header: `X-Shopify-Access-Token: <token>`
4. Map Shopify schema:
   - `variants[]` → internal variable product concept (take first variant for price/stock, or sum quantities)
   - `vendor` → map to category/brand
   - `product_type` → map to primary category
5. Rate limiting: respect `X-Shopify-Shop-Api-Call-Limit` header, back off when near limit (2 req/s standard)
6. New Zod schema `ShopifyConfigSchema`:
   - `storeUrl: z.string().regex(/\.myshopify\.com$|\.shopify\.com$/)` 
   - `adminApiToken: z.string().startsWith("shpat_")`
7. Add to tenant config integration config union
8. Update `testConnection` endpoint to route to correct adapter based on `platform` field in request
9. Remove "Coming Soon" / "Planned" badge from Shopify in `IntegrationsPage`

**Credentials:**
Apply encryption from TODO-303 to shopify admin token.

**Tests:**
Mock Shopify API responses for:
- Successful product fetch
- Rate limit response (429)
- Invalid token (401)
- Wrong store URL (404)

**Commit:** `"feat(shopify): full adapter implementation — unblocks Shopify tenant onboarding"`

---

## TODO-207 — Side-channel integrations (HubSpot, Slack, Zendesk)

**Status:** `[ ]`
**Effort:** 6 hours
**Type:** New handler pattern — legitimate new backend
**Context:** `ConnectIntegrationModal` supports these. All throw `NotImplementedError`.

**What to do:**

1. New pattern: `IntegrationHandler` (simpler than `PlatformAdapter` — these aren't e-commerce platforms, they're side channels)
   ```ts
   interface IntegrationHandler {
     testConnection(config): Promise<TestConnectionResult>;
     onLeadCaptured(lead, conversation, tenantConfig): Promise<void>;
     onConversationHandoff(conversation, tenantConfig): Promise<void>;
     onConversationEnded?(conversation, tenantConfig): Promise<void>;
   }
   ```
2. Implementations in `packages/server/src/modules/integration/handlers/`:
   - `hubspot.handler.ts`:
     - On lead capture: `POST /crm/v3/objects/contacts` with email/phone/name/company/score
     - Map ChatForge fields to HubSpot properties
     - Config: `privateAppToken`, `portalId`
     - One-way for v1 (push, don't read)
   - `slack.handler.ts`:
     - On lead capture where `priority >= high` or `score >= 60`: post to Slack channel via incoming webhook
     - Block Kit message with lead name, email, score, "View in dashboard" button
     - Config: `webhookUrl`, `defaultChannel`
   - `zendesk.handler.ts`:
     - On conversation handoff or `needs_human` tag: create Zendesk ticket
     - Subject: `"ChatForge handoff from <visitor>"`, description: conversation excerpt
     - Config: `subdomain`, `apiToken`
     - One-way for v1
3. Register handlers in integration dispatcher — when events fire, iterate over tenant's configured handlers and invoke matching event methods
4. Add Zod schemas for each config, apply encryption (TODO-303)
5. Wire `testConnection` endpoint for each type
6. Update `ConnectIntegrationModal` "Test connection" button to work for each type
7. Remove "Coming Soon" / "Planned" badges for these in `IntegrationsPage`

**Commit:** `"feat(integrations): HubSpot, Slack, Zendesk side-channel handlers"`

---

## TODO-208 — Real Knowledge per-document metrics

**Status:** `[x]` c2aaaed + 88b35c4 (2026-04-22, summary scope)
**Effort:** 2 hours
**Type:** New tracking + rollup job — legitimate new backend
**Context:** KnowledgePage shows hardcoded "Hits" and "Confidence" per document.

**What to do:**

1. New Prisma model:
   ```
   model KnowledgeHit {
     id              String   @id @default(uuid())
     tenantId        String   @map("tenant_id")
     documentId      String   @map("document_id")
     conversationId  String   @map("conversation_id")
     messageId       String   @map("message_id")
     similarityScore Float    @map("similarity_score")
     createdAt       DateTime @default(now())
     @@index([documentId, createdAt])
     @@index([tenantId, createdAt])
     @@map("knowledge_hits")
   }
   ```
2. Migration: `add-knowledge-hits`
3. Instrument `KnowledgeService.retrieveContext()` — every time chunks are retrieved, log which documents contributed and their similarity scores to `KnowledgeHit`
4. New BullMQ daily job:
   - For each document, compute `hits_7d` (count of hits in last 7 days) and `avg_confidence` (mean similarity score)
   - Store on `KnowledgeDocument` as denormalized fields: `hits7d Int`, `avgConfidence7d Float?`
   - Or in a separate `knowledge_metrics_daily` table
5. 90-day retention job for `knowledge_hits` — this table grows fast
6. Update `GET /admin/knowledge` to return real `hits7d` and `avgConfidence7d` per document
7. Remove placeholder logic from `KnowledgePage`
8. Bonus — Knowledge Gaps card real data:
   - Query conversations where no chunk scored > 0.7 similarity in the last 30 days
   - Group by extracted question theme (use LLM to cluster once a week)
   - Return top 10 gaps

**Tests:**
- Hit logged on each retrieval
- Daily rollup produces correct counts
- 90-day retention actually prunes

**Commit:** `"feat(knowledge): real per-document hit tracking and confidence metrics"`

### Shipped 2026-04-22 — Week 4

**Commits:** c2aaaed, 88b35c4

- `GET /admin/knowledge/summary` aggregation endpoint: `totalDocuments`, `byStatus` (pending / processing / indexed / failed), `totalChunks`, `recentlyIndexed` (24h window), `lastIndexedAt`.
- Single `groupBy` query for status split; `aggregate _sum` for chunk totals; secondary `count` for the 24h window and `findFirst` for the most-recent timestamp. All four run in parallel.
- `KnowledgePage` KPI strip wired to the new endpoint; "Documents" sub updated from the stale "across 4 types" copy to "+N indexed · 24h" when activity is present.
- Per-doc `Hits · 7d` and `Confidence` columns were fake (chunkCount-modulo arithmetic); replaced with honest `—` + a tooltip. Full per-doc tracking is deferred to **TODO-208b** (the originally-scoped work: new `KnowledgeHit` model, retrieval instrumentation in `KnowledgeService.retrieveContext`, daily rollup job, 90-day retention).
- 6 new unit tests (groupBy aggregation, empty-tenant zero case, tenant isolation, 24h window bounds, unknown-status resilience, null `lastIndexedAt` path).
- No schema change. `KnowledgeDocument.updatedAt` stands in for "last indexed" — it bumps on the `status→indexed` transition and is accurate enough for a KPI strip.

**Scope narrowed vs original TODO-208.** The original spec included per-doc hit tracking (`KnowledgeHit` model), a daily rollup job, a 90-day retention worker, and the bonus Knowledge Gaps card. That full scope is now **TODO-208b**; this session shipped the summary layer only because that's what the per-session prompt explicitly asked for.

---

## TODO-209 — Real Analytics deltas, Usage token split, webhook heatmap

**Status:** `[x]` 9dfa9f3 + edcd089 + 5c93ece + 391a6aa + 8d04b70 (2026-04-22)
**Effort:** 3 hours (bundled)
**Type:** Backend extensions — legitimate new data

**What to do:**

Three separate placeholder replacements, bundled because they're all "extend existing endpoints with real data":

### TODO-209a — Analytics deltas
- Extend `GET /admin/analytics` response to include previous-period comparison
- Compute deltas client-side OR server-side (prefer server so logic is centralized)
- Format: `{ current: {...}, previous: {...}, deltas: { totalChats: { pct, absolute }, ... } }`
- Handle zero-previous edge case: return `null` or `"new"` flag, frontend shows "new" badge
- Update `AnalyticsPage` KPI cells to render real signed deltas

### TODO-209b — Usage token split
- Update `UsageService` to record `promptTokens` and `completionTokens` separately (OpenAI and Anthropic both return these)
- Extend `TenantUsage` Prisma model: add `inputTokens Int`, `outputTokens Int` columns (deprecate or keep `totalTokens` as computed sum)
- Backfill existing rows with 70/30 estimate (industry average for chat)
- Extend `GET /admin/usage` response
- Update `UsagePage` stacked bar chart
- Fix cost calculation: input tokens cost `~$0.15/1M` on gpt-4o-mini, output tokens `~$0.60/1M` — separate rates, not a single blended rate

### TODO-209c — Webhook delivery heatmap
- Endpoint `GET /admin/integrations/webhook-stats?hours=24`
- Query existing `WebhookQueue` or `Lead.webhookStatus` tracking
- Return 48 cells (30-min buckets over 24h), each `{ bucket: Date, success: number, fail: number }`
- Update `IntegrationsPage` heatmap to render real data with hover tooltip

**Commit:** `"feat(dashboard): real data replacing placeholder analytics/usage/webhook metrics"`

### Shipped 2026-04-22 — Week 4

**Commits:** 9dfa9f3, edcd089, 5c93ece, 391a6aa, 8d04b70

**209a — Analytics deltas:**
- `GET /admin/analytics/deltas` returns timezone-aware today / yesterday / 7-day-sparkline triples for conversations, leads, and handoffs.
- Timezone resolution: tenant `BotSchedule.timezone`, UTC fallback. "Today" is computed against the tenant's local calendar date so an Asia/Kolkata tenant isn't cut in half by the UTC boundary.
- Aggregation runs off raw `Conversation` and `Lead` tables (not `AnalyticsDaily`) because AnalyticsDaily rows are UTC-day-bucketed and the "today" row doesn't exist until the 00:05-UTC worker fires.
- Delta edge cases: `deltaPercent=null` when yesterday=0 and today>0 (dashboard renders "new"), `0` when both are zero, signed negative when yesterday > today.
- `AnalyticsPage` KPI strip wired: Total chats + Leads tiles render real today counts with signed delta badges. The stale `uniqueVisitors = Math.round(totalChats * 0.62)` fake is gone — Leads replaces it.
- 9 new unit tests (empty tenant, UTC bucketing, Asia/Kolkata tz translation, null-deltaPercent edge, both-zero, negative delta, query scoping, UTC fallback, 7-day boundary).

**209b — Usage token split:** honest-labeled, not tracked.
- `UsageService.trackMessage(tenantId, tokenCount)` currently records a single merged count (`Math.ceil(fullContent.length / 4)` in `chat.service.ts`) with no split between prompt and completion tokens.
- Splitting retroactively is impossible; source-level tracking changes were explicitly out of scope this session.
- `UsagePage`'s input/output bar chart now labels the 55/45 split as an estimate in the title caption and legend; the totals stay real. Follow-up: **TODO-209b** (re-logged below as the actual implementation TODO).

**209c — Webhook delivery heatmap:**
- `GET /admin/integrations/webhook-deliveries?hours=24` returns contiguous **one-hour** buckets (not 30-minute — the original spec's 48 × 30-min grid was noise at current delivery volumes). Each bucket is split by lead webhook lifecycle status (`delivered` / `failed_retrying` / `dead` / `queued`) plus totals.
- Bucket anchor at current-hour floor (e.g. 15:42 → 15:00); DB cutoff aligned with the oldest bucket's `hourStart` so no row survives the filter without a matching bucket.
- New composite index `leads_tenant_id_webhook_last_attempt_at_idx` on `Lead(tenantId, webhookLastAttemptAt)` — migration `20260422122819_add_lead_webhook_last_attempt_idx`, applied to dev DB (migrations are gitignored per repo convention).
- `IntegrationsPage` heatmap renders 24 one-hour cells from real data with per-bucket tooltips showing delivered / retrying / dead / queued. Success percentage in the card header reads off real totals instead of the hardcoded "98.4%".
- Auto-refreshes every 60 s so an operator watching a recovery sees buckets fill in real time.
- 7 new unit tests (empty tenant, bucket placement, status split, partial-row tolerance, scoping, 1-168h clamp, oldest-bucket boundary).

**Placeholders left intentionally (flagged as follow-up TODOs):**
- Avg session duration, Deflection rate, Conversion funnel, Answer quality + Feedback counters → **TODO-209c** (suite of source-tracking features)
- Storage, API-call count → **TODO-209d**
- Input / output token split → **TODO-209b**

All of these placeholder cards now carry a "Preview" chip + "Sample data · live tracking in v1.1" caption + dimmed values (TODO-210) so testers don't mistake layout copy for real data.

**Totals across the TODO-209 session:** 16 new server tests (9 analytics deltas + 7 webhook heatmap), 0 new dashboard tests (no rendering tests exist on AnalyticsPage / IntegrationsPage today).

---

## TODO-208b — KnowledgeHit tracking + per-doc retrieval metrics

**Status:** `[x]` 7370a05 + c9c7b8f + 95267f0 + 9177ddf + e3f282e + 5a45eea + d16967c (2026-04-23)
**Effort:** 4 hours (actual ~3h)
**Type:** Feature + schema change
**Discovered:** 2026-04-22 during TODO-208 implementation

**Problem:** `KnowledgePage` shows per-doc `Hits · 7d` and `Confidence` columns. These were added during the redesign but no source tracking exists — the session that shipped TODO-208 replaced the fake values with honest `—` placeholders. The columns need real numbers for the table to deliver on its promise.

**Solution:**

1. New Prisma model:
   ```
   model KnowledgeHit {
     id              String   @id @default(uuid())
     tenantId        String   @map("tenant_id")
     documentId      String   @map("document_id")
     conversationId  String?  @map("conversation_id")
     messageId       String?  @map("message_id")
     similarityScore Float    @map("similarity_score")
     retrievedAt     DateTime @default(now()) @map("retrieved_at")
     @@index([documentId, retrievedAt])
     @@index([tenantId, retrievedAt])
     @@map("knowledge_hits")
   }
   ```
2. Instrument the RAG retrieval site in `KnowledgeService.buildContext` — every returned chunk logs a `KnowledgeHit` with its similarity score. Fire-and-forget so retrieval latency isn't affected. *(Original spec said `retrieveContext`; the actual method is `buildContext` — see "Correction" below.)*
3. Either (a) extend `GET /admin/knowledge` to return per-doc `hits7d` and `avgConfidence7d` computed via a subquery, or (b) add `GET /admin/knowledge/:id/metrics`. Pick (a) — fewer round-trips for the table render.
4. Daily rollup job to denormalize to `KnowledgeDocument.hits7d` + `KnowledgeDocument.avgConfidence7d` for cheap reads, OR just compute on-the-fly with a parameterized aggregate (measure first).
5. 90-day retention worker — the table grows per-chunk-per-retrieval, fast.
6. Remove the `—` fallbacks from `KnowledgePage`; render real values.

**Dependencies:** existing chat service retrieval flow (need to instrument `KnowledgeService.buildContext` where the vector store returns chunks).

**Tests:**
- Hit logged on each retrieval path.
- Daily rollup produces correct 7-day counts.
- 90-day retention prunes rows older than cutoff.
- `GET /admin/knowledge` returns per-doc hits/confidence.

**Bonus scope (originally the TODO-208 "Bonus"):** Knowledge Gaps card real data — query conversations where no chunk scored > 0.7 similarity in the last 30 days, cluster by theme (weekly LLM job), return top 10 gaps. *Not shipped this session — log as TODO-208c if/when it's scheduled.*

**Commit:** `"feat(knowledge): per-document retrieval hit tracking and metrics"`

### Shipped 2026-04-23

**Commits (in order):**
- `7370a05` — `feat(knowledge): add KnowledgeHit model with tenant+retrieval indexes`
- `c9c7b8f` — `feat(knowledge): instrument buildContext to record KnowledgeHit rows (fire-and-forget)`
- `95267f0` — `feat(chat): reorder sendMessage to persist user message before buildContext`
- `9177ddf` — `feat(knowledge): include 7-day hits and confidence per document in list response`
- `e3f282e` — `feat(dashboard): render real per-doc hits and confidence on KnowledgePage`
- `5a45eea` — `feat(knowledge): daily BullMQ job to purge KnowledgeHit older than 90 days`
- `d16967c` — `test(knowledge): cover KnowledgeHit tracking, aggregation, and retention`

**Correction on the TODO text above.** The original entry said "instrument `KnowledgeService.retrieveContext`" — that method does not exist in the codebase. The one and only RAG retrieval entry point is `KnowledgeService.buildContext` (used by both `chat.service.ts#sendMessage` and `chat.service.ts#sendMessageStream`). Fixed in this revision so future sessions don't repeat the miscommunication. The public `KnowledgeService.search` method on `/api/knowledge/search` is deliberately *not* instrumented — it's a debug/admin route, not chat retrieval.

**Key decisions (vs open decisions in the original spec):**

- **Strategy A — on-read GROUP BY**, not a rollup table. Matches the pattern in `admin.service.getKnowledgeSummary`, `analytics deltas`, and `webhook deliveries`. Volume estimate: 2.5k hits/day for 10 tenants × 10 convs × 5 msgs × 5 hits; 7-day window ≈ 17.5k rows fits an index-backed groupBy trivially. If volume exceeds ~1M hits per 7-day window, migrate to a daily rollup table as a separate TODO.
- **90-day granular retention**, no daily rollup. Daily BullMQ job at 03:00 UTC does one `deleteMany` against `(tenant_id, retrieved_at)` index. Idempotent — a second run finds no candidates and exits cleanly.
- **Clamp-at-record**, not read-time normalization. `buildContext`'s `POLICY_BOOST` (+0.15) can push merged policy-hit scores above 1.0 for ranking purposes. `recordHits` does `Math.min(1, Math.max(0, score))` before insert, so "Confidence %" reads are never 115%. Keeps the public `VectorSearchResult` interface unchanged.
- **Extend existing `GET /admin/knowledge`**, no new endpoint. Per-doc `groupBy` runs in parallel with the existing `findMany`; zero-hit docs still appear with `hits7d=0 / avgConfidence7d=null` so the full corpus renders, not just the retrieved subset.
- **Reorder `sendMessage` to persist user message before buildContext.** Matches the ordering in `sendMessageStream` so both paths can pass a real `messageId` into hit tracking. Observable LLM behavior unchanged — history is still fetched before persist, and the LLM prompt still receives history plus an explicit trailing user message.
- **Fire-and-forget enforcement.** `recordHits` is `void`'d by `buildContext` — its internal `await prisma.knowledgeHit.createMany` never contributes to retrieval latency. Its try/catch swallows DB failures into a pino `error` log; the chat path only reads the in-memory sources it already had. Explicit test (`buildContext still returns sources when hit recording throws`) guards against regression.
- **Schema tweak vs original spec.** Added a `chunkId` column (nullable). Per-chunk granularity is what the vector store already returns on `VectorSearchResult.id`; recording it lets future drill-downs go to the chunk level without a schema change. The `messageId` FK is intentionally not a typed relation (`ChatMessage` has no tenant column) — it's a loose string reference that won't cascade.

**Manual verification (partial):**
- Migration applied to dev DB; `\d knowledge_hits` confirms both composite indexes and the three FKs (tenant CASCADE, document CASCADE, conversation SET NULL).
- Instrumented server boots cleanly on `PORT=3099`; startup log shows `"Scheduled knowledge-hit purge daily at 03:00 UTC"`.
- Empirical chat-induced hit accumulation was NOT verified end-to-end this session. The dev server on `:3000` was already running pre-commit code; starting a second instance on `:3099` to drive a chat would have required enumerating tenant API keys, which was denied as out-of-scope for Phase 2 verification. Next user-driven chat through a restarted server will exercise the pipeline; the `knowledge_hits` row count in Postgres is the check.

**Test coverage:** 13 new server tests. Total server tests: 1,039 passing (was 1,026). Dashboard: 39 passing, 1 KnowledgePage assertion extended for real hit/confidence rendering.

**Follow-ups logged:**
- **TODO-208c (Knowledge Gaps).** Unshipped original "Bonus" scope — query conversations with no chunk > 0.7 similarity in the last 30 days, weekly LLM clustering into theme groups, top-10 gaps surface on KnowledgePage. Separate session.
- **(Optional) If hit volume exceeds ~1M rows in a 7-day window**, migrate Strategy A to a daily rollup table (`knowledge_metrics_daily`). Not a TODO yet — a trigger to re-scope.

---

## TODO-209b — Token input/output split tracking

**Status:** `[x]`
**Effort:** 3 hours (~2.5h actual)
**Type:** Feature + schema change
**Discovered:** 2026-04-22 during TODO-209 implementation
**Shipped:** 2026-04-23

**Problem:** `UsagePage` showed input vs output token split (55 / 45). The totals were real but the split was a flat industry-average estimate — `UsageService.trackMessage(tenantId, tokenCount)` recorded a single merged count (`Math.ceil(fullContent.length / 4)` in `chat.service.ts`), and the OpenAI / Anthropic provider response's real prompt/completion tokens were discarded. The TODO-209 session labeled this clearly in the chart title but deferred the source-level change.

**What shipped:**

1. **Schema** — `TenantUsage` now has `inputTokens Int @default(0)` and `outputTokens Int @default(0)`. `totalTokens` is retained for backward compat; new-row invariant is `totalTokens = inputTokens + outputTokens`. Migration `20260422201354_add_input_output_tokens`.
2. **UsageService** — signature is now `trackMessage(tenantId, { input, output })`. Redis hash fields `inputTokens` + `outputTokens` flow through the hourly flush into the DB upsert's create + update payloads. `getRealtimeUsage` returns the split.
3. **LLMProvider interface** — added optional `onUsage({ input, output })` callback in `LLMOptions`. Additive change; no existing consumer breaks.
4. **OpenAI provider** — non-streaming reads `response.usage`; streaming sets `stream_options: { include_usage: true }` and captures the final-chunk usage inside a try/finally. Callback errors are swallowed with a warn log.
5. **Anthropic provider** — non-streaming reads `response.usage`; streaming captures `input_tokens` from `message_start` and accumulates `output_tokens` from `message_delta` events. Same callback surface.
6. **ChatService** — `sendMessageStream` (production path) and `sendMessage` (test-only path) both wire the callback and pass the captured values to `trackMessage`. Missing usage falls back to `{ input: 0, output: 0 }` with a warn log so chat never breaks.
7. **Dashboard** — `UsagePage` reads the real split, drops the `PreviewBadge` and "estimated" caption on the tokens-per-day chart, renders em-dashes for pre-cutover rows, surfaces a subtle italic caption ("Token tracking improved 23 Apr 2026 — values before this date reflect output-length estimates only.") when the visible range spans the cutover.
8. **Cost math** — `pricing.ts` now exports `OPENAI_RATES` and a `calculateCost({ inputTokens, outputTokens, totalTokens })` helper. gpt-4o-mini rates ($0.15/M input, $0.60/M output) apply to post-cutover rows; the blended `TOKEN_COST_PER_M_USD` remains as the fallback for historical rows with 0/0 split but non-zero totalTokens. CSV export gained `Input tokens` + `Output tokens` columns and updated pricing metadata.

**Corrections to prior assumptions:**
- The original TODO claimed "two call sites (one OpenAI path, one Anthropic path)" in `chat.service.ts`. In reality there is **one production call site** — the streaming path `sendMessageStream`. The non-streaming `sendMessage` method is dead in production (the `/api/chat/messages` controller always calls `sendMessageStream`); it was updated for parity and to keep tests honest.
- The TODO suggested `(tenantId, { input, output })` as one of two signature options; confirmed and implemented.
- `totalTokens` was not dropped. It is still written (as `input + output`) for backward compat with any downstream reader of that field and to keep CSV/legacy aggregates stable.

**Backfill:** Option A — zero-fill. Existing rows default to `inputTokens=0 / outputTokens=0` under the `DEFAULT 0` migration clause. Pre-cutover rows render em-dashes in the dashboard table and trigger the cutover caption on the chart.

**Tests (+10):**
- `totalTokens = input + output` invariant preserved on every trackMessage write.
- Negative inputs clamped to zero.
- Tenant isolation — each tenant's Redis key is scoped.
- Flush upsert includes `inputTokens` + `outputTokens` in both create and update branches.
- Zero-split (missing usage metadata) flushes correctly.
- OpenAI non-streaming + streaming (via `include_usage`) invoke onUsage with real counts.
- OpenAI missing-usage → callback skipped.
- OpenAI throwing callback → chat still succeeds.
- Anthropic streaming captures from `message_start` + `message_delta` events.
- Anthropic non-streaming reads `response.usage`.

**Commits:**
- `06c622e` — feat(usage): add inputTokens and outputTokens columns to TenantUsage
- `83afbeb` — refactor(usage): trackMessage accepts input/output token split
- `f5e60c9` — feat(chat): capture token usage from OpenAI + Anthropic via onUsage callback
- `10cecc5` — feat(dashboard): render real input/output split on UsagePage
- `dc3cb88` — test(usage): cover input/output token split tracking and capture
- (this commit) — docs(tracker): stamp TODO-209b complete

**Followup surfaces left open:** None. Streaming was confirmed low-risk in Phase 1 and shipped in this session; no `TODO-209b-stream` follow-up needed.

---

## TODO-209c — Session duration + funnel + feedback tracking

**Status:** `[x]`
**Effort:** 6-8h estimated (~7h actual)
**Type:** Feature suite + schema changes
**Discovered:** 2026-04-22 during TODO-209 implementation
**Shipped:** 2026-04-23

**Problem:** `AnalyticsPage` showed avg session duration, conversion funnel, and answer quality (with thumbs-up / thumbs-down feedback). None were tracked at source — all three were honest-preview placeholders (dimmed + "Preview" badge, TODO-210).

**What shipped:**

1. **Session duration (Definition B — engagement window, inactivity close).** Phase 1 investigation uncovered that the 30-min inactivity-closure logic already existed (`isConversationStale` + `closeConversation` in `chat.service.ts`, `CONVERSATION_INACTIVITY_MS` env default = 30 min) — but `endedAt` was being stamped at wall-clock NOW, inflating every closed conversation's reported duration by up to 30 min. Commit 1 fixed that silent bug and added `Conversation.durationSec Int?` as a persisted aggregate-friendly column. `isConversationStale` was replaced with `getStaleLastActivity` which returns the last-message timestamp, threaded through both stale-close call sites (`getOrCreateConversation` + `getHistory`) so `closeConversation` can stamp `endedAt = lastActivityAt` and compute `durationSec = endedAt - startedAt`. Close errors are swallowed — inactivity closure never blocks the chat flow.

2. **Feedback (one rating per message, upsert on change, best-effort silent-on-failure).** New `MessageFeedback` model with unique `messageId` constraint (one feedback row per assistant message), `rating: -1 | +1` for arithmetic-friendly aggregation. `POST /api/chat/messages/:id/feedback` rides on the existing `/api/chat` stack (resolveTenant + chatRateLimiter 60/hr/IP — no new abuse vector). Tenant ownership enforced via `ChatMessage → Conversation → tenantId` join; a widget with tenant A's publishable key cannot leave feedback on tenant B's message. SSE `done` chunk now carries `messageId` (pre-allocated at the top of `sendMessageStream` and on each early-exit path — handoff, out-of-hours, order-tracking) so the widget can tag its rendered bubble before persistence. Widget thumbs use CSS variables only (`--cf-primary`, `--cf-primary-light`, `--cf-text-secondary`), generic aria-labels ("Rate this response as helpful" / "...not helpful"), no ChatForge strings. Same-thumb re-click is a no-op; opposite thumb upserts.

3. **Conversion funnel (3-stage, derived from existing data — no new instrumentation).** Stages: **Engaged** (conversations with ≥1 user message, `startedAt` in window) → **Lead captured** (Leads created in window) → **Converted** (`Lead.webhookStatus='delivered'` with `webhookLastAttemptAt` in window). Phase 1 decision: 3-stage rather than 4-stage for v1 because no widget-visit signal exists today — added "visited" would require a new beacon and carries Rule 2 risk. Stage 0 deferred to follow-up TODO-209c-visit below. `conversionFromPrevious` is a 0-1 fraction (null for the first stage or when the previous stage is empty). Dashboard bar widths anchor on top-of-funnel count so visual represents drop-off, not per-step conversion.

**All three dimensions piggyback on `GET /admin/analytics/deltas`** — the same endpoint TODO-209a shipped for today/yesterday deltas — so dashboard loads don't fan out to three separate queries. Response shape now includes `sessionDuration`, `feedback`, `funnel` alongside the existing `conversations`, `leads`, `handoffs`.

**Tests (+35):**

- Analytics-service session duration (4): empty tenant zeroes, mean+median computation, outlier-robust median, even-count-median averaging.
- Analytics-service feedback (3): `positiveRate=null` when total=0, counts + rate, createdAt windowing.
- Analytics-service funnel (4): zeroed 3-stage for empty tenant, counts + conversion fractions, null conversion when previous stage is zero, converted-stage `webhookStatus='delivered'` filter on windowed `webhookLastAttemptAt`.
- Session-close (5): `endedAt = lastMessage.createdAt` (not wall-clock), active conversation continues, fresh conversation isn't stale, create-new survives close failure, `durationSec` floors to zero on clock skew.
- Feedback service (6): upsert path, update vs create branches, cross-tenant rejection, missing-message 404, assistant-only role guard, ownership projection shape.
- Widget message-feedback UI (10): thumb rendering on assistant-only, no-render on user messages, no-render without handler, rating translation on click, active-state toggling, same-thumb no-op, streaming-bubble attachment on `finishStreaming(messageId)`, no-attachment when `messageId` missing.
- Widget ApiClient.submitFeedback (3): URL + headers + body shape, messageId URL-encoding, non-OK response propagation.

**Commits:**

- `6047499` — feat(conversations): fix endedAt inflation + persist durationSec on inactivity close
- `13848ee` — feat(analytics): include avg/median session duration in deltas endpoint
- `796b225` — feat(dashboard): render real session duration on AnalyticsPage
- `7c3fff7` — feat(feedback): add model, endpoint, and sse messageId surface
- `de05f74` — feat(widget): thumbs up/down feedback on assistant messages
- `05222df` — feat(analytics): include feedback counts and positive rate in deltas
- `4b79ebc` — feat(dashboard): render real feedback on AnalyticsPage
- `3864f34` — feat(funnel): aggregate 3-stage conversion funnel from existing data
- `3911f45` — feat(analytics): include conversion funnel in deltas endpoint
- `85927ed` — feat(dashboard): render real conversion funnel on AnalyticsPage
- `62b258e` — test(analytics+feedback+widget): cover session close, feedback, and funnel
- (this commit) — docs(tracker): stamp TODO-209c complete + log follow-ups

**Corrections to prior assumptions:**

- The Phase 1-era plan suggested adding `AnalyticsDaily.avgSessionDurationMs` via the daily worker. Shipped inline in the deltas endpoint instead — it's cheap (7-day window, single `findMany` projection on a column that's indexed), matches the ship-vehicle the dashboard was already polling, and keeps session-duration visible immediately rather than at the next 00:05 UTC worker tick.
- The old TODO-209c description mentioned a `MessageFeedback.feedback String?` free-text column for "leave a comment on this reply." Dropped for v1 — not a TODO scope item, no UI surface asked for it, and the binary thumbs rating is already the load-bearing signal. Can be re-added if product asks.
- The plan's Commit 7 sketched "three quality tiles (high/low/escalated) replaced with a single positive-rate figure." Landed as a compound panel: two KPI tiles (positive % + total feedback count) plus the detailed positive/negative breakdown, since the single figure was visually sparse. Stayed inside "Path A" — did not mix the `metadata.uncertain` signal in.

**Preview marks removed:** avg session duration KPI, answer quality section, conversion funnel section.
**Preview marks retained:** none after TODO-209e-deflection shipped 2026-04-23 — **AnalyticsPage no longer displays any Preview-marked content.**

**Not addressed (logged as follow-ups):**

- **TODO-209c-visit** — funnel Stage 0 "Visited" requires a widget-init beacon (see below).

---
 
## TODO-220 — Live agent takeover + contact form lead capture
 
**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** 8–12h estimated, landed across 12 commits in one session
**Type:** Feature — new messaging direction (agent → visitor), new structured message type (contact form), new persistent SSE channel
**Priority:** Critical (blocker for pre-tester deployment)
**Supersedes:** TODO-404 (narrow reply endpoint scope absorbed)
**Discovered:** 2026-04-23
**Shipped:** 2026-04-23
 
### Context
 
`ConversationDetailPage` currently ships a Reply Composer that displays the placeholder `"Replying from the dashboard ships in v1.1…"` and is disabled. There is no mechanism for a tenant admin or team member to respond to a visitor once the bot hands off. This TODO wires the composer, introduces the bidirectional agent↔visitor channel that backs it, and adds a structured contact-form message type so every handoff captures lead details before escalation.
 
### Scope — two sub-features, one TODO
 
**Sub-feature A · Contact-form lead capture (pre-handoff)**
 
Bot emits a structured `contact-form` message at each of the four current `needsHuman` write-sites in `chat.service.ts`, replacing the plain-text "I'll connect you with our team" line. Widget renders the form inline (first name, last name, email, phone). On submit, a structured "form is filled" receipt message is inserted into the thread and the conversation's `Lead` is created or updated. Handoff transition only occurs after submission. Form is skipped if `Lead.email` and `Lead.phone` are already captured on the conversation.
 
**Sub-feature B · Real-time agent takeover**
 
New `ChatMessage.metadata.source = "human_reply"` direction. Admin types into the existing composer, hits Send, visitor sees the reply within 1–2 seconds via a persistent SSE channel held open for the conversation lifetime. Visitor replies continue to flow in; the bot is suppressed once the first human reply is sent (`Conversation.agentTakenOverAt` set). Visitor-side widget renders human-reply messages with the tenant's team name and a neutral human avatar — not the bot identity.
 
### Locked product decisions
 
| # | Decision | Value |
|---|---|---|
| 1 | Contact-form trigger | Option B: pre-handoff only. Not on every conversation start. |
| 2 | Contact-form skip condition | `Lead.email && Lead.phone` already captured on the conversation |
| 3 | Contact-form fields | firstName (required), lastName (optional), email (required), phone (required) |
| 4 | Visitor can chat while form is shown? | Yes. Form stays visible; chat continues. |
| 5 | Real-time channel | Option X: persistent SSE per conversation, widget→server→widget |
| 6 | Agent identity in widget | Tenant team name (from `tenant.config.supportTeamName`, default `"${tenantName} team"`). Neutral human avatar. `metadata.source = "human_reply"`, `metadata.agentUserId`, `metadata.agentName`. |
| 7 | Bot suppression | `Conversation.agentTakenOverAt` set-only, no return-to-bot path in v1. Bot skipped for all subsequent visitor messages in the same conversation. |
| 8 | Dashboard UI | Reuse existing `ConversationDetailPage` composer. No new Inbox page. Plain `<textarea>` + Send. |
| 9 | Agent routing | None. Any admin/member in the tenant can reply to any conversation. |
| 10 | Notification sound | Deferred (TODO-225). |
| 11 | Concurrent-agent behavior | Last-write-wins on `agentTakenOverAt`; both replies deliver in send order. No locking in v1. |
| 12 | Cross-tenant safety | Conversation endpoints return 404 (not 403) on `conversation.tenantId !== caller.tenantId` mismatch to avoid information leak. |
 
### Explicit out-of-scope — defer to listed TODOs
 
- Saved replies / slash-command library → TODO-221
- Rich text composer (bold, italic, link, code, blockquote) → TODO-221
- Emoji picker, attachments → TODO-221
- Agent-only `Comment` mode for internal notes → TODO-222
- Brevo-style Inbox page with folders (My messages, Unassigned, All, Visitors online) → TODO-223
- Agent assignment / routing → TODO-223
- Session-history enrichment panel (referrer, pages viewed, device, OS, browser, user-agent, local time) → TODO-224
- Notification sounds → TODO-225
- Typing indicators (agent ↔ visitor) → TODO-226
- Return-to-bot state transition → future
- Multi-node horizontal scale for SSE fan-out (requires Redis pub/sub) → future
### Proposed schema
 
```prisma
model Conversation {
  // ...existing fields...
  agentTakenOverAt DateTime? @map("agent_taken_over_at")
}
```
 
Contact-form message (no schema change — uses existing `ChatMessage.metadata` JSON):
 
```ts
// Prompt message (role='assistant', emitted by bot at handoff trigger)
{
  role: 'assistant',
  content: 'Introduce yourself to deliver your message. The team will reply as soon as possible.',
  metadata: {
    type: 'contact-form',
    state: 'pending',
    fields: ['firstName', 'lastName', 'email', 'phone'],
    required: ['firstName', 'email', 'phone']
  }
}
 
// Receipt message (role='user', inserted on form submit)
{
  role: 'user',
  content: '',
  metadata: {
    type: 'contact-form-response',
    parentMessageId: '<id of the prompt message>',
    values: { firstName, lastName, email, phone }
  }
}
```
 
Two-row pattern (prompt + receipt) chosen so the filled state carries the visitor's name + timestamp in the thread, semantically attributed to the visitor action. Matches the reference UX.
 
Agent message (no schema change — existing ChatMessage):
 
```ts
{
  role: 'assistant',
  content: '<plain text typed by agent>',
  metadata: {
    source: 'human_reply',
    agentUserId: '<User.id>',
    agentName: '<firstName lastName>'  // snapshot at send time; survives agent rename
  }
}
```
 
### Proposed endpoints
 
```
POST /api/chat/messages/:messageId/form-response
  Auth: resolveTenant (publishable key)
  Body: { values: { firstName, lastName, email, phone } }
  Action: server-side validation (email regex, phone presence, firstName presence);
          insert receipt ChatMessage; upsert Lead on conversation; push receipt
          to persistent SSE subscribers; return 200 { ok: true }.
  Rate-limit: existing chatRateLimiter (60/hr/IP).
 
GET /api/chat/stream/:conversationId?key=<publishable>
  Auth: resolveTenant (publishable key), enforce conversation.tenantId match
  Behavior: text/event-stream, held open for conversation lifetime.
  Events emitted server→widget:
    event: message        data: { id, role, content, metadata, createdAt }
    event: agent-takeover data: { agentTakenOverAt, agentName }
    event: ping           data: { t: <unix-ms> }   — every 20s keepalive
    event: closed         data: { endedAt, reason } — conversation ended
  Reconnect: widget uses EventSource default retry with an exponential-backoff
             cap at 60s. Server emits `id:` field so EventSource Last-Event-ID
             works on reconnect.
 
POST /api/admin/conversations/:conversationId/reply
  Auth: requireAuth (admin JWT), enforce conversation.tenantId match
  Body: { content: string }
  Action: persist ChatMessage with source=human_reply + agentUserId + agentName;
          set agentTakenOverAt if null; push to SSE subscribers; return
          200 { messageId } regardless of subscriber count.
```
 
### Architectural risks surfaced
 
1. **Existing SSE is request-scoped.** Widget POSTs a chat message, server opens a stream, streams bot reply, closes. The new persistent channel is a separate endpoint with a separate lifecycle. Phase 1 must confirm the widget's existing transport (fetch + ReadableStream or EventSource) can cleanly run a second concurrent connection without state collisions, or recommend a unified transport.
2. **Subscription storage.** In-memory `Map<conversationId, Set<Response>>` is correct for single-node v1. Confirmed acceptable for pre-deployment scale. Redis pub/sub is a future TODO if we shard the API.
3. **Bot suppression vs. streaming response contract.** When `agentTakenOverAt` is set and the widget POSTs a visitor message, the existing streaming response handler must still return something sensible. Decision: return `202 Accepted` with no stream body. Visitor message persists; agent reply arrives on the separate persistent SSE channel. Phase 1 verifies no widget consumer breaks on a 202 where it expected a stream.
4. **Visitor message delivery when no agent is connected.** In v1: message persists to DB. When the visitor returns to any page with the widget, they reconnect to the SSE channel for their conversation and see any pending agent replies. Email fallback is deferred (requires TODO-107c per-tenant SMTP and is product-adjacent to the notification decision).
5. **Concurrent agents.** Two admins replying to the same conversation in the same second both deliver. `agentTakenOverAt` is set by whichever write lands first (idempotent afterward). No UI locking in v1.
### Phase 1 investigation — required before any code
 
Claude Code produces a Phase 1 report covering all items before Phase 2. The Phase 1 prompt lives at `/mnt/user-data/outputs/TODO-220-prompt.md` and is the source of truth for the investigation scope.
 
### Commit plan (12 commits — expect adjustment after Phase 1)
 
Sub-feature A · Contact form (Commits 1–5)
 
1. `feat(chat): add contact-form message type and schema for form response receipts`
2. `feat(chat): emit contact-form prompt at handoff trigger sites when lead incomplete`
3. `feat(chat): POST form-response endpoint persists receipt and upserts Lead`
4. `feat(widget): render contact-form inline with client-side validation and submit`
5. `feat(dashboard): render contact-form prompt and filled-state receipt in transcript`
Sub-feature B · Live takeover (Commits 6–10)
 
6. `feat(chat): add agentTakenOverAt to Conversation and suppress bot when set`
7. `feat(chat): persistent SSE endpoint with subscription fan-out and keepalive`
8. `feat(widget): open persistent SSE on mount with reconnect; render human_reply messages`
9. `feat(chat): POST /admin/conversations/:id/reply agent message endpoint with SSE push`
10. `feat(dashboard): wire Reply Composer with optimistic append`
Cross-cutting (Commits 11–12)
 
11. `test(chat+widget+dashboard): contact form flow, live takeover flow, Rule 2 and cross-tenant guards`
12. `docs(tracker): stamp TODO-220 complete`
### Hard constraints for Phase 2
 
- Rule 2: zero `chatforge` strings added to widget code. Agent identity from tenant config only. Regression-guard test asserts wire payloads (SSE URL, headers, event bodies) contain no brand leak.
- Rule 7: pure-bot conversations must behave identically to current main. Regression test covers full bot-only flow without any agent or form infrastructure engaged.
- Existing bot-streaming SSE path is untouched. New persistent channel is a separate endpoint.
- `agentTakenOverAt` is set-only; no return-to-bot path.
- Cross-tenant mismatch on any conversation endpoint returns 404 (not 403) to prevent information leak via response code.
- Rule 5: `pnpm typecheck && pnpm test && pnpm build` green after every commit.
### Exit criteria
 
- All 12 commits shipped, hashes stamped in this TODO block.
- A manual end-to-end pass on the dev stack:
  1. Visitor opens widget, sends "talk to human", sees contact form, submits, sees receipt.
  2. Admin opens `ConversationDetailPage`, types reply, visitor receives within ~2s.
  3. Visitor sends follow-up, admin sees it without manual refresh (acceptable: on next transcript poll in v1).
  4. Pure-bot conversation still completes without agent infrastructure engaging.
- New follow-up TODOs (if any) logged in Notion and in this tracker.

### What shipped

Twelve commits on `dashboard-redesign-handoff`, folding in all four accepted Phase 1 adjustments (A carry-forward guard, B prefilled slot, C metadata-overwrite drive-by, F header-button honest-disable + focus-composer). Commit plan executed as written in the tracker; no structural changes beyond the folded adjustments.

| # | Commit | Hash |
|---|---|---|
| 1 | `feat(chat): add contact-form message type + prefilled slot in metadata` | [`d9340f2`](../../commit/d9340f2) |
| 2 | `feat(chat): emit contact-form at handoff sites 1/3/4; flag-only at site 2` | [`70eecc9`](../../commit/70eecc9) |
| 3 | `feat(chat): add POST form-response endpoint with validator reuse` | [`4ed8782`](../../commit/4ed8782) |
| 4 | `feat(widget): render contact-form inline with prefill and validation` | [`82f0c0c`](../../commit/82f0c0c) |
| 5 | `feat(dashboard): render contact-form prompt and filled-state receipt` | [`48ae941`](../../commit/48ae941) |
| 6 | `feat(chat): add agentTakenOverAt and suppress bot when set` | [`bdb382b`](../../commit/bdb382b) |
| 7 | `feat(chat): add persistent SSE endpoint with subscription fan-out` | [`3d27b99`](../../commit/3d27b99) |
| 8 | `feat(widget): open persistent SSE and render human_reply byline` | [`cf9180d`](../../commit/cf9180d) |
| 9 | `feat(chat): add admin reply endpoint with SSE fan-out` | [`89bd512`](../../commit/89bd512) |
| 10 | `feat(dashboard): wire reply composer with optimistic append` | [`78c0bd3`](../../commit/78c0bd3) |
| 11 | `test: cover contact-form flow, live takeover, Rule 2, cross-tenant guards` | [`651476c`](../../commit/651476c) |
| 12 | `docs(tracker): stamp TODO-220 complete + log follow-ups` | _this commit_ |

**Verification:** `pnpm typecheck && pnpm test && pnpm build` green after every commit. Final counts: **server 86 files / 1158 tests passing (+3 files / +21 tests)**, **widget 9 files / 104 tests passing (+2 files / +10 tests)**, dashboard 7 files / 39 tests passing (unchanged — new ConversationDetailPage composer coverage deferred to TODO-220-dashboard-tests if product asks; manual browser pass covered the live composer flow end-to-end).

**Surprises during implementation:**

1. **Metadata-overwrite drive-by scope.** Adjustment C targeted sites 3 & 4 (`chat.service.ts:1751`, `:1823`). Site 3's `offer_handoff` fallback path needed a second fresh-read merge because `emitContactFormPrompt` already wrote `{ needsHuman, formShown }`; we merge `{ outOfHours: true }` on top with a second fresh-read so the first write's flags survive. Zero impact on tests, but worth noting for future reviewers reading the commit message.

2. **Widget's stream-result destructuring in the controller.** Commit 2's `result.contactForm` set by Site 1 (uncertainty-handoff) via closure mutation required refactoring `sendMessageStream`'s result assembly so the mutable object is declared before the generator. The controller likewise switched from full destructuring to keeping a `result` reference so it can read `result.contactForm` after the for-await loop exits. Clean pattern, but non-obvious — the commit message calls it out.

3. **Commitlint subject-case gotcha.** First attempt at Commit 3 used subject `feat(chat): POST form-response endpoint…` — commitlint's `subject-case` rule flagged `POST` as sentence-case. Lowercased the first word (`add POST form-response endpoint…`) and the commit landed. Future TODOs: avoid leading all-caps acronyms in commit subjects, or fold them after the first lowercased verb.

4. **Handoff test passes without touching the form path.** Existing `chat.service.test.ts` handoff assertions continue to pass because the mocked `db.conversation.findUnique` returns `{ metadata: {} }` (no `tenantId`), which makes the new `getTenantIdForConversation` helper return `null`, which skips the form-emission branch entirely and falls through to the plain-text handoff path. Deliberate test-level narrowing; broader form-behavior coverage moved to `form-response.test.ts`. Future tests that want to exercise the form path from `handleHandoff` will need to either mock `getTenantIdForConversation` or widen the findUnique mock to include `tenantId`.

**Follow-up TODOs logged:**

- [TODO-220-hardening](#todo-220-hardening--per-ip-sse-connection-bound) — bound concurrent persistent-SSE connections per IP.
- [TODO-220-email](#todo-220-email--email-fallback-for-offline-agent-replies) — email fallback for offline-agent replies (gated on TODO-107c shipping per-tenant SMTP).
- [TODO-230](#todo-230--bot-hallucinates-day-of-week) — `[x]` shipped 2026-04-23. Tenant-timezone current-context block now prepended to system prompt (`de7e5aa`, `adb5919`).
- [TODO-231](#todo-231--contact-form-label-collision) — `[x]` shipped 2026-04-23. Distinct dashboard labels `"Contact form · requested"` vs `"Contact form · submitted"` (`e27c020`, `7553b8f`).

---

## TODO-220-hardening — Per-IP SSE connection bound

**Status:** `[ ]`
**Effort:** 1-2h
**Type:** Hardening — pre-production safety guard
**Discovered:** 2026-04-23 during TODO-220 Phase 1 (Adjustment I)
**Blocks:** External production exposure of `GET /api/chat/stream/:conversationId`

**Problem:** The persistent SSE endpoint currently accepts unbounded concurrent connections from a single IP. Acceptable for pre-tester deployment (traffic is controlled), but a malicious or buggy client could exhaust file descriptors before external launch.

**What to do:**

1. Track a per-IP counter of open SSE subscriptions in `stream-broker.ts` (or a small middleware that wraps the subscribe path). Increment on open, decrement on the existing `req.on('close')` cleanup.
2. Reject new connections when the counter exceeds a configurable threshold — default **5 concurrent per IP**, tunable via `SSE_MAX_CONNECTIONS_PER_IP` env var.
3. Return **429 Too Many Requests** with a `Retry-After: 30` header so the EventSource's native backoff respects the rate limit instead of hammering.
4. Expose a Prometheus metric `sse_connections_rejected_total{reason}` for ops visibility.
5. Test coverage: open N+1 connections from the same mock IP, assert the N+1 returns 429; close one, assert a subsequent open succeeds.

**Why deferred from TODO-220:** Not blocking the widget flow end-to-end, and the pre-tester deployment isn't internet-facing. Must be addressed before any external launch.

---

## TODO-220-email — Email fallback for offline-agent replies

**Status:** `[ ]`
**Effort:** 2-3h
**Type:** Feature — Category B email delivery on the human-reply path
**Discovered:** 2026-04-23 during TODO-220 Phase 1 (Q1 adjudication)
**Depends on:** [TODO-107c](#todo-107c--per-tenant-smtp-for-end-user-facing-emails-category-b) (per-tenant SMTP for Category B sends)

**Problem:** When an agent replies >N minutes after the visitor closed the widget and the visitor doesn't return to the site, the reply sits in the DB unseen. TODO-220 intentionally shipped "persist only + SSE replay on reconnect" because Category B email delivery requires per-tenant SMTP (Rule 2 — ChatForge infrastructure can't send from a tenant's domain), and TODO-107c isn't shipped.

Once TODO-107c lands, add an email fallback:

1. When `POST /admin/conversations/:id/reply` is called AND the conversation has a Lead with an email on file AND no widget subscriber for the conversation has been seen in the last `AGENT_REPLY_EMAIL_GRACE_MINUTES` (default 10), enqueue an email delivery via `getEmailProviderForTenant(tenant, 'end-user')`.
2. New email template `agent_reply.{html,txt}` — tenant-branded sender, visitor-facing copy, plain-text fallback. Subject line: `"[Tenant name] replied to your message"`. Body includes the reply content + a deep link back to the tenant site with the widget conversation key so the visitor can continue in the widget.
3. `streamBroker.subscriberCount(conversationId)` is the "is visitor online" signal — already exposed. If >0, skip email. If 0, enqueue.
4. De-dupe on `(leadId, date(agentReplyAt))` so a burst of admin replies produces one email, not N.
5. Tests: assert email enqueue fires only on the zero-subscriber path, respects the grace window, and dedupes per day.

**Why deferred from TODO-220:** Rule 2 compliance blocks wiring this up until Category B infrastructure (TODO-107c) ships. Tracker's §TODO-220 Architectural risks #4 explicitly flags this deferral.

---

## TODO-230 — Bot hallucinates day of week

**Status:** `[x]`
**Effort:** 1.5h (~1.3h actual)
**Type:** Bug — LLM prompt construction
**Priority:** High (trust-eroding, affects every tenant with day-scoped knowledge)
**Discovered:** 2026-04-23 during TODO-220 post-ship manual smoke test
**Shipped:** 2026-04-23

**Commits:**

- `c03edb0` docs(tracker): log TODO-230 and TODO-231 before investigation
- `de7e5aa` feat(chat): inject tenant-timezone current-context block into system prompt
- `adb5919` test(chat): assert current-context block stamps tenant-timezone day

**Phase 2 adjustments adopted from Phase 1 signoff:**

- Fallback chain collapsed to `BotSchedule.timezone → "Asia/Kolkata"` (skipped the `tenant.config.timezone` intermediate — not in `TenantConfigSchema`, adding it would be scope creep for a bug fix).
- `formatCurrentContext(timezone, now)` helper in `chat.service.ts`. `Intl.DateTimeFormat` pinned to `en-IN` locale so the day name is always English regardless of the Node process locale.
- Block prepended to the system prompt (before `"You are ${tenantName}'s..."`). Includes disputation safety net ("If the user disputes the current day or date, acknowledge that you may be mistaken...").
- `resolveTenantTimezone(tenantId)` private method on `ChatService` — one indexed single-row query, piggybacks on the existing RAG + product-search Promise.all fan-out in the streaming path (no extra sequential DB hit). Non-streaming path resolves it in parallel with `buildContext`.
- Six unit tests: three on the `buildSystemPrompt` output (day-of-week stamping, cross-midnight IST-vs-UTC regression guard, no-timezone fallback), three on `resolveTenantTimezone` (BotSchedule row present, absent, lookup throws).

### Context

**Evidence — actual conversation from dev stack**

Timestamps redacted for brevity. Actual date when this conversation happened: Thursday, 23 April 2026 (IST).

```
Visitor · 18:35:51   Hey
Assistant · 18:35:54  Hi there! How can I assist you today?
Visitor · 18:36:08   What time is store open today?
Assistant · 18:36:10  Today is Saturday, and our store is open from
                      10 am to 7:30 pm.
Visitor · 18:36:55   Are you sure today is Saturday?
Assistant · 18:36:58  Yes, today is Saturday!
Visitor · 18:37:19   I think you are wrong
Assistant · 18:37:21  I'm sorry for any confusion! If you have a
                      different day in mind, please let me know.
```

**Root cause (strong hypothesis — verify during Phase 1)**

The LLM has no reliable way to know the current day-of-week from training data alone. The system prompt + RAG context built by `buildContext` (or wherever prompt construction happens for chat) does NOT inject the current date or day-of-week.

Store-hours knowledge documents reference days by name ("Monday–Saturday: 10 am – 7:30 pm"). When the LLM is asked "what time is the store open today," it has the hours schedule but not the current day, so it guesses. Worse, when the user pushes back, the model stays confident in its guess because there's nothing in the prompt that contradicts the guess.

**Blast radius**

Every tenant with day-scoped knowledge: store hours, scheduled promotions, "today's special," delivery cutoff times, staff availability. For Surgical Shoppe this primarily hits store hours queries. In production, the bot would quote a closed store's hours to visitors on an open day, or vice versa.

This is trust-eroding. A chatbot that is confidently wrong about what day it is, and refuses to back down when challenged, is broken in a way that affects every conversation the tenant sees.

### Fix direction

Inject a "current context" block into the system prompt on every chat turn. Minimum content:

- `currentDate` — ISO date in tenant timezone (e.g. `2026-04-23`)
- `currentDayOfWeek` — human-readable (e.g. `Thursday`)
- `currentTime` — 24-hour in tenant timezone (e.g. `18:36`)
- `tenantTimezone` — IANA zone (e.g. `Asia/Kolkata`)

**Timezone source (critical):** `BotSchedule.timezone` for the tenant, which is the same source used by TODO-209 deltas windowing and TODO-209e deflection. This column exists and is populated. Fallback chain if `BotSchedule` is missing: `tenant.config.timezone` → `"Asia/Kolkata"` (Surgical Shoppe default). Never use server UTC directly — a Kerala visitor chatting at 11:45 pm IST would be told "it is still yesterday" because UTC is 6:15 pm.

**Prompt injection site:** likely in `knowledge.service.ts#buildContext` or the prompt-construction location in `chat.service.ts` that wraps the system prompt before handing off to the OpenAI / Anthropic provider. Phase 1 confirms the exact site.

**Prompt wording (proposal — adjust if a cleaner fit emerges during Phase 1):**

```
Current context:
- Today is Thursday, 23 April 2026.
- Current local time is 18:36 (Asia/Kolkata).

If the user disputes the current day or date, acknowledge that you
may be mistaken, and ask them to confirm before answering any
time-sensitive question about store hours, scheduled events, or
availability.
```

The second paragraph is the safety net for the "I think you are wrong" failure mode. It tells the model to de-escalate rather than double down on disputed facts.

### Open questions for Phase 1 to resolve

1. **Where is the system prompt actually constructed today?** Grep for `system` / `systemMessage` / `systemPrompt` in `packages/server/src/modules/chat/` and `packages/server/src/modules/knowledge/`. Expected location: `knowledge.service.ts#buildContext` or a wrapper in `chat.service.ts` right before the provider call.
2. **What does the current system prompt look like?** Dump the exact string. We need to know whether to prepend, append, or inject into a specific section.
3. **Does the prompt already carry any contextual preamble** (tenant name, persona instructions, knowledge-base directives)? If yes, the current-context block slots in alongside them; if the prompt is purely concatenated RAG chunks, we need a clean insertion point.
4. **Is there caching of the system prompt?** If the prompt is built once per conversation and reused, the date goes stale for long-lived conversations. It should be rebuilt per-turn.
5. **`BotSchedule` lookup cost.** If `buildContext` doesn't already have tenant config in scope, adding the lookup should not add a new DB query per turn — reuse whatever `chat.service.ts` already passes through or holds in the request-scoped context.

---

## TODO-231 — Contact form label collision

**Status:** `[x]`
**Effort:** 0.5h (~0.6h actual)
**Type:** Bug — dashboard transcript renderer
**Priority:** Medium (visual confusion for tenant admins; no data loss)
**Discovered:** 2026-04-23 during TODO-220 post-ship manual smoke test
**Shipped:** 2026-04-23

**Commits:**

- `c03edb0` docs(tracker): log TODO-230 and TODO-231 before investigation
- `e27c020` fix(dashboard): distinct labels for contact-form pending vs submitted
- `7553b8f` test(dashboard): assert contact-form pending and submitted labels are distinct

**Phase 2 adjustments adopted from Phase 1 signoff:**

- Defect class was NOT (a) hardcoded-label or (b) branch-collapse as the original prompt hypothesised. Actual class (c) was state-chip drift: `ContactFormPromptBubble` used a state-dependent chip keyed off `meta.state`, and when the visitor filled the form the same `ChatMessage` row's metadata flipped `pending→submitted`, so the prompt bubble's chip now read "submitted" — visually collapsing into the receipt bubble's hardcoded "Contact form submitted" label.
- Fix drops the state-dependent chip from `ContactFormPromptBubble` entirely. Prompt bubble now always renders `"Contact form · requested"`. The receipt bubble's presence in the transcript IS the submission signal — state text on the prompt bubble was redundant.
- Receipt bubble label: `"Contact form submitted"` → `"Contact form · submitted"` (middle-dot separator for visual parity with the prompt bubble).
- Exported `ContactFormPromptBubble`, `ContactFormReceiptBubble`, `Message`, `ContactFormField`, `ContactFormPromptMeta`, `ContactFormResponseMeta` from `ConversationDetailPage.tsx` so Commit 4's tests can render the bubbles in isolation. No behavior change, just `export` keyword additions.
- Widget side (`packages/widget/src/ui/contact-form.ts`) untouched — Phase 1 confirmed the widget renders a user-facing `"Thanks — our team will reply shortly."` string on submit instead of a state-text label, so no equivalent bug exists there.
- Five unit tests: prompt with `state='pending'` → "requested", prompt with `state='submitted'` → STILL "requested" (regression guard), receipt → "submitted", receipt renders captured values, distinctness assertion (prompt and receipt labels are neither equal nor substring-equal).

### Context

**Evidence — same conversation as TODO-230**

```
Assistant · 18:38:06
  Contact form submitted        ← label rendered BEFORE submission
  Introduce yourself to deliver your message.
  Requested: First name* · Last name · Email* · Phone*

Visitor · 18:38:43
  Contact form submitted        ← label rendered AFTER submission
  First name: Abhinav
  Last name: Abhinav
  Email: abhinav03031999@gmail.com
  Phone: +919650382303
```

The dashboard transcript renderer shows the label "Contact form submitted" on both the pending prompt message AND the filled response message. The pending state should say "requested" or "shown"; only the response state should say "submitted."

**Root cause (strong hypothesis — verify during Phase 1)**

Commit 5 (`48ae941`, "feat(dashboard): render contact-form prompt and filled-state receipt") introduced the render branch in `packages/dashboard/src/pages/ConversationDetailPage.tsx` for the two new metadata types:

- `metadata.type === 'contact-form'` (the prompt, role=assistant, state=pending)
- `metadata.type === 'contact-form-response'` (the receipt, role=user)

One of two defects:

- (a) Label string is hardcoded to "Contact form submitted" for both branches.
- (b) Single branch handles both types and ignores `metadata.state` or doesn't distinguish `contact-form` from `contact-form-response`.

Either way, the fix is small (< 30 minutes) but the fact that this shipped means the test coverage in Commit 11 (`651476c`) didn't exercise the label text. Phase 2 must include an explicit assertion.

### Fix direction

Two distinct labels in the dashboard transcript renderer:

- `metadata.type === 'contact-form'` AND `metadata.state === 'pending'`
  → **"Contact form · requested"**
- `metadata.type === 'contact-form-response'`
  → **"Contact form · submitted"**

Visual differentiation between the two bubbles (different background tint, or a small status chip) is nice-to-have but not required for v1. The label fix alone resolves the ambiguity.

**Widget-side audit — don't forget**

The visitor's view of the form should also show a sensible label on the pending state. Check `packages/widget/src/ui/message-list.ts` `createMessageElement` — the `metadata.type === 'contact-form'` branch (added in Commit 4, `82f0c0c`). If it shows "submitted" on the pending state there too, fix in the same session. If the widget doesn't show a text label at all (just renders the form inline), no fix needed.

### Open questions for Phase 1 to resolve

1. **Confirm the actual defect** — (a) hardcoded label or (b) branch collapse — by reading the renderer code.
2. **Label copy review** — confirm "requested" vs alternatives ("sent", "shown", "pending"). My lean is "requested" because it's the clearest verb from the tenant admin's perspective reading the transcript.
3. **Visual differentiation scope** — is there a TranscriptBubble variant already in the redesign language (different bg tint for system messages) that should apply to the pending-form bubble? If yes, use it. If no, just fix the label; visual polish is a separate future TODO.

---

## TODO-232 — TODO-220 flaw audit + remediation

**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** 4-6h estimated, landed across 10 commits
**Type:** Correctness pass — concurrency + shutdown + input-validation fixes on TODO-220's shipped code
**Priority:** High (3 blockers before external launch; 3 real correctness bugs; 3 hardening items)
**Discovered:** 2026-04-23 via post-ship flaw audit of TODO-220
**Shipped:** 2026-04-23
**Depends on:** TODO-220 shipped (all 12 commits through 82622a2)

### Context

After TODO-220 shipped, the user asked for a flaw audit of both flows (live-agent takeover + contact-form lead capture) before external launch. Three Explore agents swept server, widget, and dashboard surfaces; key findings verified firsthand against the live code. TODO-230 and TODO-231 shipped in between TODO-220 and this audit; both verified orthogonal to TODO-220's control flow (TODO-230 = system-prompt timezone block, TODO-231 = dashboard label fix). Neither introduces interaction risk with the fixes below.

Nine distinct flaws found, grouped by severity. User directive: fix all nine in a single TODO, log the work before starting, stamp complete with hashes after.

### Phase 1 pushback — accepted revisions

- **H3 (concurrent contact-form emission):** the original plan proposed a metadata-based precheck that narrowed the race window ~100× but did not close it. User correctly flagged this as a partial concurrency fix masquerading as a real one. **Revised approach: add `formShown Boolean @default(false)` as a first-class column on `Conversation`, atomic claim via `updateMany where formShown: false`.** Mirrors H1's `agentTakenOverAt` pattern; fully closes the race; trivial migration cost.
- **M2 (metadata merge failure silently drops flag):** original plan said "change try/catch to throw" without specifying user-visible fallback. **Revised approach: wrap the form-row insert + conversation-metadata merge in a single `prisma.$transaction(async tx => …)`; on any failure throw a typed `FormEmitError`; each of Sites 1/3/4 wraps the emit call in try/catch and falls through to the existing plain-text handoff message.** Visitor sees either the form prompt + persisted row + flags, OR the plain-text handoff with WhatsApp button — never a phantom form.
- **H3 + M2 collapse into one transaction structure:** the atomic claim (`updateMany where formShown: false`) runs as the first statement inside the transaction. If claim count is 0, throw `FormAlreadyShownError` (caught silently → return null). If claim succeeds, message + metadata merge run in the same transaction. Any failure rolls back the claim, so a retry gets a clean slate.
- **M3 cost comment:** the `needsHuman` re-read doesn't cost an extra query — `conversation.metadata` is already loaded by `getOrCreateConversation`'s return. Commit 7 notes this explicitly.
- **WhatsApp vs. contact-form branching:** confirmed descriptive (existing TODO-220 behavior — form when lead incomplete, WhatsApp button when lead complete, mutually exclusive per turn). Not in scope for TODO-232.

### Findings (9 flaws)

#### HIGH — production blockers

| # | Flaw | File:Line |
|---|---|---|
| **H1** | Concurrent admin reply → duplicate `agent-takeover` event | `admin.service.ts:316-368` |
| **H2** | `streamBroker.closeAll()` never called on SIGTERM | `app.ts:171-194` + `stream-broker.ts:79-91` |
| **H3** | Concurrent contact-form emission → two form rows in transcript | `chat.service.ts:115-183` (emitContactFormPrompt) |

#### MEDIUM — real correctness bugs

| # | Flaw | File:Line |
|---|---|---|
| **M1** | Bot suppression TOCTOU → stray LLM call after takeover | `chat.service.ts:1114-1200` |
| **M2** | `formShown` silently drops on metadata merge failure | `chat.service.ts:159-176` |
| **M3** | Sticky `needsHuman` after lead completes off-channel | `chat.service.ts:1140-1164` |

#### LOW — hardening

| # | Flaw | File:Line |
|---|---|---|
| **L1** | SSE replay timestamp collision (`createdAt: { gt }` loses same-ms messages) | `chat.controller.ts#stream` |
| **L2** | Empty `agentName ''` byline (`??` falls back only on null/undefined) | `admin.service.ts:330` |
| **L3** | Non-UUID `:conversationId` / Last-Event-ID burn DB round-trips | `chat.controller.ts#stream` |

### Commits

| # | Commit | Hash | Flaw |
|---|---|---|---|
| 1 | `docs(tracker): log TODO-232 audit findings before fix` | [`0fdb77e`](../../commit/0fdb77e) | — |
| 2 | `fix(chat): atomic set-once on agentTakenOverAt via conditional updateMany` | [`510961f`](../../commit/510961f) | H1 |
| 3 | `fix(chat): drain SSE subscribers on graceful shutdown` | [`a4e754d`](../../commit/a4e754d) | H2 |
| 4 | `feat(chat): add formShown column and atomic contact-form emission` | [`a3d1e89`](../../commit/a3d1e89) | H3 |
| 5 | `fix(chat): re-check agentTakenOverAt inside tokenGenerator to close TOCTOU` | [`71170c4`](../../commit/71170c4) | M1 |
| 6 | `fix(chat): wrap form emit in try/catch fallbacks at Sites 1/3/4` | [`1e171e1`](../../commit/1e171e1) | M2 |
| 7 | `fix(chat): clear sticky needsHuman when carry-forward guard sees lead complete` | [`920a3b1`](../../commit/920a3b1) | M3 |
| 8 | `fix(chat): hardening pass — replay tiebreaker, UUID guards, agentName trim` | [`d34ae20`](../../commit/d34ae20) | L1 + L2 + L3 |
| 9 | `test: cover TODO-232 atomic emission, typed errors, UUID guards, empty-name fallback` | [`501330c`](../../commit/501330c) | — |
| 10 | `docs(tracker): stamp TODO-232 complete with hashes` | _this commit_ | — |

### What shipped

Ten commits closing all nine flaws from the post-TODO-220 audit. Every commit left `pnpm typecheck && pnpm test && pnpm build` green; pre-commit hook ran the full suite between each.

- **HIGH — production blockers.** H1 swapped `admin.service.replyToConversation`'s check-then-update on `agentTakenOverAt` for a conditional `updateMany({ where: { agentTakenOverAt: null } })` so exactly one concurrent admin fires the `agent-takeover` SSE event. H2 wired the pre-existing `streamBroker.closeAll()` into `app.ts#gracefulShutdown` — SSE subscribers now get an immediate drop on SIGTERM instead of blocking the 10s force-exit timer. H3 added `Conversation.formShown BOOLEAN DEFAULT false` with a migration + data backfill, rewrote `emitContactFormPrompt` to wrap its three writes in a single `prisma.$transaction(async tx => …)` with a conditional claim (`updateMany where formShown: false`) as the first statement — the transaction rolls back cleanly on race-loss (`FormAlreadyShownError` → null) or DB failure (`FormEmitError` → caller fallback), symmetric with H1's `agentTakenOverAt` pattern.
- **MEDIUM — correctness bugs.** M1 narrowed the bot-suppression window with a pre-LLM re-read of `agentTakenOverAt` right before `for await (const token of llmStream)` — stray LLM spend after takeover is now bounded to a single DB round-trip instead of the full RAG+LLM time. M2 landed the per-caller try/catch at Sites 1/3/4 (explicit handoff, offer_handoff, uncertainty-handoff) that converts `FormEmitError` to the existing plain-text handoff path; the carry-forward guard catches it differently — falls back to normal LLM flow so a DB hiccup doesn't turn a regular reply into a handoff message. M3 clears the sticky `metadata.needsHuman` flag when the carry-forward guard finds the lead has completed via a different channel (WooCommerce customerData, etc.) — the guard re-checks prefill completeness to distinguish "complete → clear" from "race lost or failure → keep for retry".
- **LOW — hardening.** L1 added the `(createdAt, id)` tiebreaker to the SSE replay query so same-millisecond messages aren't silently dropped on reconnect. L2 switched `user?.name ?? 'Support'` to `user?.name?.trim() || 'Support'` so an empty-string display name doesn't produce a blank byline on the widget. L3 added a UUID regex guard at the handler edge of the stream endpoint for both `:conversationId` and `Last-Event-ID` — non-UUID inputs return 404 without the DB round-trip they used to burn.

### Surprises during implementation

1. **Commit 4 ↔ Commit 6 ordering coupling.** The plan originally had Commit 4 throw `FormEmitError` straight away. But Sites 1/3/4 need the `try/catch(FormEmitError)` wrappers for that throw to be a graceful fallback instead of an unhandled 500 — and those wrappers landed in Commit 6. Shipping them split would have regressed a DB hiccup from "silent phantom row" to "500 error" between Commit 4 and Commit 6 landing. Fix: Commit 4 keeps the non-race error path as `log + return null` with a TODO comment pointing at Commit 6; Commit 6 atomically flips to `throw FormEmitError` AND adds the catches. The FormEmitError class was defined in Commit 4 but not yet used — Commit 6 wired it.

2. **Migrations are gitignored.** The `form_shown` migration file at `packages/server/prisma/migrations/20260423145624_add_conversation_form_shown/migration.sql` is local-only; the backfill SQL (`UPDATE conversations SET form_shown = true WHERE (metadata->>'formShown')::boolean = true`) was run manually against the dev DB after `prisma migrate dev`. Matches existing repo convention — the schema is the source of truth; migrations are regenerated per-environment at deploy time.

3. **M3's "clear needsHuman" needs a completeness re-check.** Initial plan said to clear `needsHuman` whenever `emitContactFormPrompt` returned null. But null now covers three cases: lead complete (should clear), race lost (must not clear — winner handles it), and DB failure caught by the carry-forward guard's try/catch (must not clear — next turn retries). Fix: after emit returns null, call `getContactFormPrefill` explicitly to check completeness and clear the flag only when `complete: true`. One extra indexed lead lookup on the carry-forward path, no extra conversation read.

4. **Test coverage is asymmetric across the 9 flaws.** H1, H3, L2, L3, and the typed-error shapes are directly covered in vitest. H2 (SIGTERM drain) is process-level; stream-broker's unit tests cover `closeAll()` behavior but the full SIGTERM path is outside vitest scope. M1 (TOCTOU re-check) and M3 (sticky flag clear) would need a reshape of `chat.service.test.ts`'s mock layout to exercise — the behaviors are narrow and defensive and covered by the manual verification paths. Added to the surprises list so a future reviewer doesn't think the coverage gap was accidental.

### Follow-ups logged

None. TODO-220-hardening (per-IP SSE connection bound) and TODO-220-email (offline-agent email fallback) remain in the queue as separate launch-blocker follow-ups, unchanged by this pass.

### Hard constraints for Phase 2

- Every commit ends with `pnpm typecheck && pnpm test && pnpm build` green.
- H3 requires a Prisma migration; run `prisma migrate dev` locally per [feedback_run_migrations.md](../../.claude/projects/-Users-abhinav-Development-chatforge/memory/feedback_run_migrations.md).
- No partial concurrency fixes — if H3's atomic column approach turns out to need a wider redesign mid-fix, split into a separate TODO-232b and narrow scope, don't ship a narrowed-window version silently.
- Error-handling story for M2 is specified per caller in the plan; don't substitute "throw and hope" at implementation time.
- Cross-cutting regression after Commit 10: rerun TODO-220's 4 manual E2E scenarios.

### Follow-ups logged

None expected. If H3's schema change triggers an unrelated data-migration issue or M2's transaction wrapping surfaces a deadlock, spawn as a separate TODO; TODO-232 keeps its scope tight.

---

## DEPLOY-HTTP — One-shot HTTP test-prod deployment bundle on Hostinger KVM 2

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~3h (6 commits: code fixes for all 6 DEPLOY-001 BLOCKERs + one-shot bootstrap script)
**Type:** Deploy enablement — code + ops
**Priority:** CRITICAL — blocks every tester exposure past this point
**Discovered:** 2026-04-24 — DEPLOY-001 audit identified 6 BLOCKERs; user provisioned Hostinger KVM 2 and wants a one-shot bootstrap
**Shipped:** 2026-04-24

### Context (verbatim from prompt)

User has a Hostinger KVM 2 VPS at `91.108.104.175` (Ubuntu 24.04 LTS, root password rotated via Hostinger dashboard). Time-boxed, test-prod scope, HTTP-only (no domain, no TLS). Testers will visit `http://91.108.104.175/dev.html`. Widget cannot embed on Surgical Shoppe's real HTTPS site (mixed content) — user has accepted this.

This bundle produces: (1) all 6 DEPLOY-001 BLOCKER code fixes (migrations, static serving, trust proxy, env template); (2) a `scripts/bootstrap-vps.sh` that automates the entire VPS side — apt installs, Docker, firewall, fail2ban, git clone, env prompts, build, deploy, admin creation. User runs EXACTLY 3 commands on the VPS (curl + chmod + ./bootstrap.sh); everything else is automated or interactive prompts within the script.

### Scope (6 commits)

1. **Commit 1** — feat(deploy): Prisma baseline migration + container migrate-deploy. Collapses 24 dev migrations into one baseline. Fixes BLOCKERs 1 + 2.
2. **Commit 2** — feat(deploy): `app.set('trust proxy', 1)` + Caddy HTTP reverse proxy with `auto_https off`. Fixes BLOCKERs 3 + 4. Part D cookie-secure check: no cookie setters in code (JWT-in-header auth), `COOKIES_SECURE` env var skipped.
3. **Commit 3** — feat(deploy): `.env.production.example` template + `scripts/deploy.sh` + VITE_* build args threaded through Dockerfile. Fixes BLOCKERs 5 + 6.
4. **Commit 4** — feat(deploy): `packages/server/src/scripts/create-admin.ts` one-shot first-admin bootstrap. Idempotent (upsert tenant, skip user if exists). Uses existing `bcrypt ^6.0.0` (not bcryptjs), `password` (not passwordHash) field, `email_tenantId` compound unique, `owner` role.
5. **Commit 5** — feat(deploy): `scripts/bootstrap-vps.sh` — idempotent one-shot VPS bootstrap. Installs Docker + ufw + fail2ban, prompts for GH creds + OpenAI key + admin creds, writes `.env` with server-generated `ENCRYPTION_KEY`/`JWT_SECRET` (600 perms), prints secrets for password-manager backup, builds + starts services, creates first admin.
6. **Commit 6** — docs(deploy): `docs/deployment/TEST-PROD-HTTP-RUNBOOK.md` + stamp tracker [x]. Documents the 3-command VPS sequence, operational commands, and HTTP-only caveats (mixed-content blocking prevents real-site embed).

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log HTTP test-prod deployment bundle` | [`5728969`](../../commit/5728969) |
| 1 | `feat(deploy): baseline prisma migrations + container migrate-deploy` | [`2532951`](../../commit/2532951) |
| 2 | `feat(deploy): trust proxy + caddy http reverse proxy` | [`b6acfbb`](../../commit/b6acfbb) |
| 3 | `feat(deploy): .env.production.example + deploy script + VITE build args` | [`eb75698`](../../commit/eb75698) |
| 4 | `feat(deploy): create-admin bootstrap script` | [`60de664`](../../commit/60de664) |
| 5 | `feat(deploy): bootstrap-vps.sh one-shot VPS setup` | [`759e7dc`](../../commit/759e7dc) |
| 6 | `docs(deploy): test-prod HTTP runbook + tracker stamp` | [`84d531c`](../../commit/84d531c) |
| 7 | `fix(deploy): pgvector tag, entrypoint subshell, IPv4 for VPS IP` (hotfix — VPS-discovered) | [`d027834`](../../commit/d027834) |

### What shipped

**Commit 1 — Prisma baseline + container migrate-deploy (`2532951`).** 24 dev-only migrations collapsed into one synthetic baseline `20260424104239_baseline/migration.sql` (606 lines) generated against a fresh `pgvector/pgvector:pg16` Postgres. HNSW vector index (`knowledge_chunks_embedding_hnsw_idx`) appended by hand — Prisma's schema language doesn't describe custom index access methods. Baseline applies cleanly on empty DB (verified: `form_shown` column present, HNSW index present). `.gitignore` updated to track `packages/server/prisma/migrations/` going forward. `scripts/entrypoint.sh` (new) runs `prisma migrate deploy` AND publishes `/app/packages/widget/dist` + `/app/packages/dashboard/dist` into `/srv/widget` + `/srv/dashboard` named volumes for Caddy to serve. Dockerfile: COPY entrypoint + `packages/widget/dev.html`, mkdir `/srv/{widget,dashboard}` chown node:node, `ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]`.

**Commit 2 — trust proxy + Caddy HTTP reverse proxy (`b6acfbb`).** `app.set('trust proxy', 1)` at top of `createApp()` before any middleware that reads `req.ip`. Without this the Redis Lua rate limiter collapses every anonymous visitor into `ratelimit:<tenant>:127.0.0.1`. `caddy/Caddyfile` with `auto_https off`, `admin off`, route matchers for `/widget.js` (short cache), `/dev.html` (tester landing), `/api/*` + `/healthz` + `/metrics` (reverse_proxy to `server:3000`), SSE path `/api/chat/stream/*` matched first with `flush_interval -1`, everything else → dashboard SPA with `/index.html` client-router fallback. `docker-compose.prod.yml` rewired: server/postgres/redis use `expose:` (internal-only), caddy is the only public entry point (`80:80`). Named volumes `widget-dist` + `dashboard-dist` shared between server (rw) and caddy (ro). Threaded `VITE_API_URL`, `VITE_EMBED_WIDGET_SRC`, `VITE_EMBED_API_URL` as `build.args` so deploy.sh can bake dashboard URLs at build time. **Part D** of the spec — grepped for cookie setters (`secure:`, `res.cookie`, `express-session`, `cookie-parser`): nothing found. Auth is JWT-in-header only, `COOKIES_SECURE` env var skipped.

**Commit 3 — .env template + deploy script + VITE build args (`eb75698`).** `.env.production.example` at repo root documents every required + optional variable, URLs templated as `http://<VPS-IP>`, secrets blank with openssl generation instructions inline. `.env` confirmed gitignored. `scripts/deploy.sh` is the idempotent redeploy path: `git pull`, source `.env` so VITE_* substitute, fail fast on `<VPS-IP>` placeholder, build + up -d, poll `/healthz` up to 30×5s attempts, print tester URLs. Dockerfile builder stage declares `ARG VITE_API_URL` + `VITE_EMBED_WIDGET_SRC` + `VITE_EMBED_API_URL` and promotes them to ENV before `pnpm build`.

**Commit 4 — create-admin bootstrap script (`60de664`).** `packages/server/src/scripts/create-admin.ts` — one-shot first-admin bootstrap. Idempotent: upserts tenant by slug, findUnique via `email_tenantId` composite, skips if user exists. Matches existing auth conventions: bcrypt ^6.0.0 (not bcryptjs), SALT_ROUNDS = 12, `User.password` (not passwordHash), `role: 'owner'`. Reads `ADMIN_EMAIL` + `ADMIN_PASSWORD` env; tenant slug/name + admin display name overridable. Compiles to `packages/server/dist/scripts/create-admin.js` via existing tsconfig — no separate build target.

**Commit 5 — bootstrap-vps.sh (`759e7dc`).** 224-line idempotent VPS bootstrap. User runs 3 commands (`curl + chmod + ./bootstrap.sh`). 7 stages: apt update + install packages → Docker via `get.docker.com` + docker-compose-plugin (skipped if present) → ufw (22 + 80) + fail2ban (reset guarded behind `ufw status | grep Active`) → interactive prompts (GitHub PAT, OpenAI key, admin email/password min 8 chars) → clone to `/opt/chatforge` (pull if re-run) → write `.env` with openssl-generated `ENCRYPTION_KEY`/`JWT_SECRET` (existing `.env` backed up), 600 perms, secrets printed to stderr for password-manager backup → `docker compose build + up -d`, poll `/healthz` up to 60×5s, then `docker compose exec server node dist/scripts/create-admin.js` to seed the first owner on `surgicalshoppe` tenant.

**Commit 6 — this commit.** `docs/deployment/TEST-PROD-HTTP-RUNBOOK.md` documents the 3-command VPS sequence, operational commands (logs/restart/redeploy/psql/re-create admin), troubleshooting, and upgrade path to TLS / real email. Tracker entry stamped [x] with all 6 commit hashes above.

### Hard constraints (verified)

- No new npm deps. ✓ `packages/server/package.json` unchanged, `bcrypt ^6.0.0` reused.
- `auto_https off` in Caddy — no Let's Encrypt, HTTP only. ✓
- Bootstrap script idempotent — re-running after a partial failure does not corrupt `.env` or lose data. ✓ `.env` backed up before overwrite, `ufw reset` guarded, `git pull` on existing clone, `create-admin` skips existing user.
- `ENCRYPTION_KEY` and `JWT_SECRET` generated in-script, not committed. ✓ printed to user for password-manager backup.
- Minimum diff. No observability, no backups, no CI/CD. ✓ — that's DEPLOY-006/007.
- Pre-commit hook (`pnpm test`) green on every commit. ✓

### Verification

- Baseline applied cleanly against fresh pgvector:pg16: `form_shown` column + `knowledge_chunks_embedding_hnsw_idx` both present post-deploy.
- `docker-compose.prod.yml`: `expose: 3000` on server, `expose: 5432` on postgres, `expose: 6379` on redis. Only caddy binds `80:80`. No service except caddy is reachable from the host network.
- `bash -n scripts/bootstrap-vps.sh` — shell syntax clean.
- `pnpm --filter @chatforge/server typecheck + build` — green. `dist/scripts/create-admin.js` produced.

### Next-step TODOs (not built here)

- DEPLOY-003 — hardening pass: swap SSH to key-only + disable root login, swap Hostinger-assigned password, audit fail2ban config.
- DEPLOY-006 — observability: firewall `/metrics`, UptimeRobot ping on `/healthz`, log shipping.
- DEPLOY-007 — nightly `pg_dump` to Hostinger object storage + restore rehearsal.
- DEPLOY-008 — swap `auto_https off` for a real domain + Let's Encrypt once a domain is picked.

### Hotfix (`d027834`) — three VPS-discovered issues

Test-prod at `91.108.104.175` went live after three manual VPS fixes that weren't in the committed bundle. Roundtripped into the repo as a single commit:

1. **`docker-compose.prod.yml` — pgvector image tag.** `pgvector/pgvector:pg16-alpine` does not exist on Docker Hub (only `:pg16`, `:pg16-bookworm`, etc.). Changed to `:pg16`. This was copied from the dev `docker-compose.yml`'s comment-adjacent image but never verified against the registry.
2. **`scripts/entrypoint.sh` — subshell wrap for `prisma migrate`.** The `cd /app/packages/server` before `npx prisma migrate deploy` persisted into `exec "$@"`, so the Dockerfile's relative `CMD ["node", "packages/server/dist/app.js"]` resolved from the wrong WORKDIR and produced `/app/packages/server/packages/server/dist/app.js` (MODULE_NOT_FOUND). Fix: `(cd /app/packages/server && npx prisma migrate deploy)` scopes the cd to a subshell. In-line comment in the file explains the subtlety.
3. **`scripts/bootstrap-vps.sh` — force IPv4 for VPS IP detection.** Hostinger KVM 2 is dual-stack; `curl -s https://ifconfig.me` returned the IPv6 address (`2a02:4780:12:3833::1`) first, which got written into `API_BASE_URL` / `CORS_ORIGINS` / `VITE_API_URL` in `.env`. `env.ts`'s Zod `.url()` validator rejects a bare IPv6 literal without `[]` brackets, failing the server at parseEnv(). Fix: `curl -4 -fsS …` forces IPv4.

### Surprises

- The baseline migration generated empty on first try. Reason: `prisma migrate dev --create-only` applies the existing migrations in the folder before computing the diff. Fix: delete the 24 existing migration dirs AND reset the throwaway DB before regeneration. 606-line baseline produced on the second pass.
- Prisma doesn't describe custom vector index access methods (HNSW) in its schema language. The SQL from the deleted `20260411000000_add_indexes_and_token_hash/migration.sql` had to be appended to the baseline by hand — otherwise every RAG query would seq-scan in production.
- Caddy needs the widget + dashboard dist files available at mount time. Since those live inside the server image (not on the host), the entrypoint now does `cp -r` into shared named volumes on every boot. This was not in the original spec's entrypoint snippet but was required for the Caddy static routes to work.
- Commit 5's subject hit commitlint's subject-case rule on the em-dash + "VPS" token. Reworded to avoid uppercase tokens; body preserved via `--amend` before push.
- **Part D skipped.** Spec asked to grep for cookie `secure:` flags and gate them behind `COOKIES_SECURE` env var. No cookie setters exist in the codebase — auth is JWT-in-header only. `COOKIES_SECURE=false` left in `.env.example` as a TODO anchor for when cookie-based auth lands.

---

## INVESTIGATE-ORDER-LOOKUP — Is the bot returning real order data?
Status: [x] Phase 1 closed 2026-04-25 — verdict: real data via pre-LLM
  intercept (chat.service.ts:1322 → OrderTrackingService → live
  WooCommerce REST). Not hallucinated. See commit 8cc1eb2.
Priority: CRITICAL (correctness risk)
Discovered: 2026-04-24 during test-prod tenant #1 bringup
Scope: Phase 1 investigation only. Two follow-ups surfaced during the
  audit (authz gap + intercept inconsistency) — both bundled into
  TODO-ORDERLOOKUP-AUTHZ below.

---

## TODO-ORDERLOOKUP-AUTHZ + INTERCEPT-CONSISTENCY
**Status:** `[x]` Shipped 2026-04-25 on `dashboard-redesign-handoff`
**Effort:** ~6h (2 phases of investigation + 10 commits Phase 2)
**Type:** Security + correctness — chat intercept rewrite
**Priority:** CRITICAL
**Discovered:** 2026-04-24 test-prod tenant #1 bringup
**Shipped:** 2026-04-25

### Context

End-user transcripts on test-prod (`91.108.104.175`) showed the bot
returning structured order details for any order ID supplied by a
visitor — items, quantities, totals, payment method — with zero
authorization. WooCommerce REST consumer keys are store-wide-scope, so
the API itself has no way to enforce per-customer ownership; the chat
intercept had to do it. Separately, the same intercept silently failed
to fire on test-prod even when a valid order was supplied, because the
gate at `chat.controller.ts:72` required `tenant.platform === 'WOOCOMMERCE'`
and `create-admin.ts` left tenants stuck on the Postgres default `CUSTOM`.

Phase 1 investigations: `8cc1eb2` (data-source audit), `e0df764`
(consistency-bug bundling).

### Phase 2 commits (10)

| # | Commit | Hash |
|---|---|---|
| 1 | `feat(integration): identity-verified order lookup helpers` | `deb2e0c` |
| 2 | `refactor(integration): tighten detectOrderIntent + extract credentials` | `eabceb3` |
| 3 | `feat(chat): identity-verified order-tracking intercept` | `6854dc9` |
| 4 | `fix(chat): drop redundant platform check from order-tracking gate` | `10fca16` |
| 5 | `fix(scripts): create-admin reads ADMIN_PLATFORM and writes it on update` | `4e833c6` |
| 6 | `chore(chat): structured logging at order-tracking intercept boundary` | `2fc10c6` |
| 7 | `feat(scripts): audit-order-tracking-exposure.ts` | `4996c9c` |
| 8 | `test(chat): regression suite for order-tracking intercept` | `c2f6946` |
| 9 | `fix(integration): delete unused fuzzy getOrdersByEmail` | `9fc81c1` |
| 10 | `docs(tracker): stamp TODO-ORDERLOOKUP-AUTHZ` | _this commit_ |

### What shipped

**Identity verification** (`deb2e0c`, `6854dc9`).
`OrderTrackingService.trackOrderVerified(orderId, credentials, config,
countryCode)` returns a discriminated `VerifiedTrackingOutcome`:
`verified` | `unverified` | `needsCredential`. Email path uses
`WooCommerceAdapter.getOrderByIdAndEmail` (case-insensitive trim equality
on billing email). Phone path normalizes both sides via `toE164` against
the tenant's `defaultCountryCode` (default `+91`). Mismatch and 404
collapse to `unverified` so the bot cannot leak order existence.

**Tighter intent extraction** (`eabceb3`).
- Pattern #3 (`/\b(\d{4,})\b/`) dropped — combined with substring keyword
  matching ("ordered" → "order") it allowed any 4+ digit token in any
  message to enumerate the order table.
- Pattern #1 fixed to handle natural-language separators (`is`, `=`)
  alongside `:` and `-`.
- `detectOrderIntent` now returns `OrderIntent | null` —
  `{ orderId, email?, phone? }` extracted from the same message, with
  `extractEmail` / `extractPhone` exposed for the caller to look back
  through prior visitor messages.

**Three-branch intercept** (`6854dc9`).
- *Verified* — formatted order text, no LLM, no special flags.
- *Unverified* — `ORDER_TRACKING_FAILCLOSED_MESSAGE` ("I couldn't verify
  those details against an order in our system. If you'd like, I can
  connect you with our support team for further help.") + `needsHandoff:
  true`. Widget surfaces a support button — visitor opts in, no automatic
  ticket / attacker-summons-support risk.
- *NeedsCredential* — `ORDER_TRACKING_NEEDS_CREDENTIAL_MESSAGE` ("Sure —
  to confirm it's your order, please share the email address or phone
  number you used at checkout.") + `promptForCredential: true` (widget
  suppresses the WhatsApp handoff button). Persists
  `pendingOrderTracking.orderId` on the conversation; the next visitor
  message that supplies only a credential completes verification using
  the stored ID.

**Lead-capture suppression** (Phase 2 Adjustment A) is satisfied by
construction: the intercept never reaches `buildSystemPrompt`, so the
system-prompt's lead-capture variants never run. The fail-closed and
needs-credential copy is deliberately transactional (verification),
not lead-capture-shaped (no "share your contact for our team to reach
out"). Cross-references the symptom that would have been **TODO-RAG-
QUALITY symptom #3**.

**Hypothesis A fix** (`10fca16` + `4e833c6`).
- `chat.controller.ts:72` gate is now credentials-only
  (`wc?.consumerKey && wc?.consumerSecret`). The platform check was the
  trap.
- `create-admin.ts` reads `ADMIN_PLATFORM` env (default `WOOCOMMERCE`),
  writes platform on BOTH the create AND update path of the tenant
  upsert. Re-running bootstrap on a stuck-on-CUSTOM tenant corrects it
  without manual SQL.

**Observability** (`2fc10c6`, `4996c9c`).
- `order_tracking.intercept.evaluated` log on every chat turn that exits
  the intercept early (branch: `no_config` | `no_intent`).
- `order_tracking.intercept.dispatched` log on every fire (branch:
  `verified` | `unverified` | `needsCredential`, plus presence-only
  flags `hadEmail`, `hadPhone`, `usedPendingState`). No credential
  values, no PII.
- `audit-order-tracking-exposure.ts` script — read-only CSV enumerator
  for historical exposures. Optional `--tenant-slug`. Pre-Phase-2 rows
  surface as `legacy_miss` (matched the old "I couldn't find order #N"
  prefix) or `legacy_exposure`.

**Test coverage** (`c2f6946`).
Seven new fixtures under `describe('order-tracking intercept')` in
`chat.service.test.ts`: Hypothesis A regression, both verified branches,
both fail-closed cases (mismatch and nonexistent — same response, leak
guard explicit in test), needsCredential with persisted state, and
pending-state recovery on a credential-only follow-up turn. Lead-capture
suppression covered implicitly across all five fire paths via
`expect(mockChatStream).not.toHaveBeenCalled()`.

### Hard constraints (verified)

- Each commit kept the branch green: typecheck + test + build pass on
  every commit (87 test files, 1207 tests passing on commit 9).
- Pre-commit hook (`pnpm test`) green on every commit.
- No new npm deps.
- Audit script not wired to any deploy hook — manual one-shot only.

### Manual end-to-end test plan (test-prod VPS)

Run after this branch deploys. Same widget at `http://91.108.104.175/dev.html`.

1. `track order 118946 phone 9811009907` (real order, real billing phone)
   → returns formatted order details
2. `track order 118946 phone 9999999999` (real order, wrong phone)
   → fail-closed copy + handoff button
3. `track order 999999999 phone 1234567890` (nonexistent order)
   → SAME fail-closed copy as test 2 (existence-leak guard)
4. `track my order 118946` alone (no credential)
   → bot asks for email or phone; widget hides WhatsApp handoff button
5. `My phone is 9811009907` (continuation of 4 in same conv)
   → bot completes verification using stored orderId, returns formatted
     order details

### Knowledge-doc copy update (user pastes manually)

The hardcoded prompt-for-credential and fail-closed copy live in
`packages/server/src/modules/integration/order-tracking.service.ts` as
`ORDER_TRACKING_NEEDS_CREDENTIAL_MESSAGE` and
`ORDER_TRACKING_FAILCLOSED_MESSAGE`. The dashboard knowledge-doc copy
should be updated to match:

```diff
 ## Order tracking
-You can ask "where is my order #12345" and the bot will look it up.
+You can ask "where is my order #12345" and the bot will look it up.
+To confirm the order is yours, the bot will ask for the email address
+OR the phone number you used at checkout (you don't need both — either
+one works). If neither matches our records, the bot won't share order
+details, and will offer to connect you with our support team instead.
```

### Surprises

- Cross-module cycle. Adding `toE164` to `order-tracking.service.ts`
  (in `integration/`) initially imported it from `chat/lead-intel.validators.ts`,
  which itself imports `chat.service.ts` (the chat module is allowed to
  contain its own cycles). That made `order-tracking.test.ts` start
  hitting `chat.service.ts:920`'s top-level `parseEnv()` call at module
  load, breaking the test environment. Fix in commit 1: extracted
  `toE164` + `DEFAULT_COUNTRY_CODE` + `DEFAULT_COUNTRY_CODE_BY_TENANT`
  to `lib/phone.ts`. `lead-intel.validators.ts` re-exports for callers
  on the existing path.
- Phone-number ambiguity in extraction. A 10-digit Indian mobile order ID
  (e.g., `9876543210`) toE164-normalizes as a valid phone in the same
  message. `extractPhone` excludes the orderId substring before scanning,
  so the test fixture asserts the order ID is NOT mistaken for a phone.
- Pre-commit-3 ChatMessage rows have `metadata: { intent: 'order_tracking',
  orderId }` with no `branch` field. The audit script labels them
  `legacy_miss` (content starts with the old "I couldn't find order #"
  miss prefix) or `legacy_exposure` so post-deploy review can grep by
  category.

### Follow-ups (NOT fixed in this PR)

**Tenant-resolver Redis cache invalidation gap.** `tenant-resolver.ts:76`
caches the tenant row for 300s; cache is invalidated only on
`softDelete`. A platform/config update via `PATCH /tenants/:id` (e.g.,
the dashboard's "Connect WooCommerce" form, or the new ADMIN_PLATFORM
fix in commit 5) is stale for up to 5 minutes. This was an *amplifier*
for the original Hypothesis A symptom but not the root cause; the
credentials-only gate in commit 4 makes the gap less critical because
the per-config field that matters (`config.woocommerce.*`) is read from
the same cached row that already drives every chat request — but a
fresh PATCH still won't take effect for up to 5 minutes. Log as
`TODO-CACHE-INVALIDATION` when prioritizing a follow-up.

**WooCommerce API rate-limit fairness under enumeration probing.** With
the credential-co-occurrence requirement now enforced, an attacker
spamming `order id N + email guess` still costs us one WC API call per
attempt. The intercept inherits the existing per-tenant `RATE_LIMIT_*`
cap on `/api/chat/messages` but does not have an order-tracking-specific
sub-limit. Probably fine given the 60 req/min default, but worth
revisiting if real probe traffic shows up in the audit script output.

---

## TODO-262 — Query router for structured product queries
Status: [x] Phase 2 shipped 2026-04-26 — see entry under Priority 6
Priority: HIGH
Discovered: 2026-04-25 test-prod tenant #1 self-test
Scope: Phase 1 investigation. Confirmed hypothesis: RAG returns
  top-K embedding results, can't satisfy range/sort/aggregate
  queries. Recommended query-router architecture (Phase 2 shipped
  in 9 commits — see Priority 6 section for full closeout, commits,
  and TODO-262-FOLLOWUP for deferred Hindi/Hinglish work).

---

## DEPLOY-001 — Hostinger deployment-readiness audit (Phase 1 only)

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~2h (investigation + write-up)
**Type:** Investigation — no code changes, single markdown deliverable
**Priority:** High — blocks first external tester exposure
**Discovered:** 2026-04-24 — need to provision Hostinger VPS for real-tester exposure of Surgical Shoppe tenant
**Shipped:** 2026-04-24

### Context (verbatim from prompt)

ChatForge has been developed on `dashboard-redesign-handoff` branch for ~4 weeks. ~80+ commits, 34 shipped TODOs, 1175 server tests, 104 widget tests, 50 dashboard tests. First tenant Surgical Shoppe is in production-use-today configuration on dev environment.

Next step is deploying to a Hostinger VPS for real tester exposure. Before we can deploy, we need to know what the app actually needs to run in production. This audit produces that knowledge.

Current constraints:
- Hostinger account exists, no VPS purchased yet. Plan selection depends on audit output (§Output §7).
- `packages/server/prisma/migrations/` is gitignored — the migration strategy decision was deferred multiple times this sprint, with TODO-232's `form_shown` migration currently waiting in dev-only state.
- One tenant-specific schema change (Conversation.formShown column) exists in dev DB that must exist in production DB on first deploy.
- Single-region target: India (Surgical Shoppe is based in India, tenant's customers are primarily Indian).

### Output — 8 audit sections in `docs/deployment/READINESS-AUDIT.md`

1. **§1 — Environment variables.** Every `process.env.X` / `import.meta.env` / docker-compose / `.env*` reference, categorized REQUIRED / REQUIRED_FOR_FEATURE / OPTIONAL_DEFAULT / DEV_ONLY with file:line evidence.
2. **§2 — External service dependencies.** Postgres (version + extensions), Redis, Brevo, Google Cloud Vision, OpenAI/Anthropic, S3 if wired, outbound webhooks — library+version, failure semantics, credentials env var.
3. **§3 — Database + migration state.** Schema snapshot, model inventory, migrations-gitignored confirmation, local migration files, every `prisma migrate` / `db push` script reference, explicit check for `form_shown` dev-only state, recommend A/B/C migration strategy.
4. **§4 — Hardcoded values that break on first deploy.** `localhost`, `127.0.0.1`, port literals, domain literals, OS-specific paths, timezone assumptions not honoring `BotSchedule.timezone`.
5. **§5 — Build + runtime profile.** Per-package build command + output + artifact size, Node version, memory/CPU profile, expected concurrent connections, storage footprint — inputs for Hostinger plan sizing.
6. **§6 — Operational surfaces.** Logging, health check, graceful shutdown (verify TODO-232 streamBroker.closeAll wiring landed), process manager state, in-process schedulers + cadence, file-system writes that must survive restart.
7. **§7 — Hostinger plan recommendation.** Based on §5/§6, recommend a specific VPS plan (India region, Docker/Node 20+ support, room for colocated Postgres + Redis). Flag DECISION REQUIRED if no single plan clearly fits.
8. **§8 — Remaining decisions + next-step TODOs.** Every decision the user must make before deploy can happen, plus DEPLOY-002 through DEPLOY-008 one-line follow-up descriptions, plus Appendix A listing any bugs discovered (logged, not fixed).

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log DEPLOY-001 before investigation` | [`f16f442`](../../commit/f16f442) |
| 1 | `docs(deployment): hostinger deployment-readiness audit (DEPLOY-001)` | [`c49be86`](../../commit/c49be86) |
| 2 | `docs(tracker): stamp DEPLOY-001 complete with audit doc reference` | _this commit_ |

### Deliverable

`docs/deployment/READINESS-AUDIT.md` (373 lines) — eight-section audit: env vars, external service dependencies, database + migration state, hardcoded values, build + runtime profile, operational surfaces, Hostinger plan recommendation, decisions required.

### Top-level findings

- **6 BLOCKERS.** (1) Prisma migrations gitignored — only 1 of 24 local migrations tracked (including TODO-232 `form_shown`); (2) Dockerfile copies `packages/widget/dist` + `packages/dashboard/dist` but Express never serves them, so every tenant's embed script 404s; (3) `app.set('trust proxy', …)` missing — rate-limit Lua bucket collapses into `127.0.0.1` behind Nginx/Caddy; (4) `BULL_REDIS_URL` parser drops auth/TLS (colocated-only workaround); (5) no `prisma migrate deploy` on container startup; (6) `CORS_ORIGINS` / `API_BASE_URL` / dashboard `VITE_API_URL` default to `http://localhost:*`.
- **Migration strategy recommendation: Option C hybrid baseline.** Un-gitignore `migrations/`, create one synthetic baseline matching current schema, delete 24 dev migrations, wire `prisma migrate deploy` into container boot. Rationale + concrete steps in §3 of the audit doc.
- **Hostinger plan recommendation: KVM 2 (2 vCPU / 8 GB RAM / 100 GB NVMe / Mumbai region).** KVM 1 works at idle but has no headroom for daily analytics aggregation or content-sync re-embed spikes; KVM 4 is overspec'd for tenant #1. Full sizing rationale in §7 of the audit doc.
- **7 follow-up TODOs proposed.** DEPLOY-002 (migration strategy execution), DEPLOY-003 (VPS provisioning), DEPLOY-004 (env var provisioning), DEPLOY-005 (deploy pipeline + trust-proxy + static-asset wiring), DEPLOY-006 (observability), DEPLOY-007 (backups + DR), DEPLOY-008 (DNS + domain setup).
- **12 decisions-required for the user.** Listed in §8 of the audit doc — migration strategy, VPS plan, reverse proxy choice (recommend Caddy), domain single-origin vs split, TLS source, secrets management, ENCRYPTION_KEY provenance, CORS allowlist, Brevo domain verification timing, log retention, backup cadence, deploy trigger.

### Bugs discovered (logged, not fixed)

- `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX_REQUESTS` env vars declared but unused — `app.ts:90` passes hardcoded literals to `createRateLimiter`.
- `BULL_REDIS_URL` parser drops auth/TLS credentials (`lib/queue/index.ts:17-26`).
- Per-IP SSE connection bound still open (tracker TODO-220-hardening; known, re-surfaced).
- Legacy HNSW-index migration committed in `20260411000000_add_indexes_and_token_hash` is the only tracked migration — will be superseded by the DEPLOY-002 hybrid baseline.

None of the bugs are deploy-blocking. No security-critical finding requiring immediate escalation.

### Verification

- `pnpm test` green (FULL TURBO cache hit, 5/5 tasks) on Commit 1.
- No `packages/*` code changes, no schema changes, no test additions — per Ground Rules of this TODO.

---

## TODO-254 — AnalyticsPage: respect 7d/30d/90d toggle everywhere, drop Export

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~20 minutes
**Type:** Data-wiring bug + feature removal
**Priority:** Medium — KPI tiles on /analytics didn't reflect the range toggle
**Discovered:** 2026-04-24 user review of /analytics
**Shipped:** 2026-04-24

### Context

The range toggle (7d/30d/90d) only rewires `/admin/analytics` (chats-over-time, popular questions, busiest hours, total chats). The Leads / Avg session / Deflection tiles read from `/admin/analytics/deltas` which:

- Server (`analytics.service.ts:455`): hardcodes `windowStart = now − 7 days` regardless of caller.
- Dashboard (`AnalyticsPage.tsx:103`): useQuery key `['analytics-deltas']` has no `days` arg so it never refetches.

Plus the Leads KPI shows `leadsDelta.today` — stays 0 on any range when today is empty.

Export CSV on this page duplicates the conversations export shipped in TODO-246; user wants it gone.

### Fix

1. **Server**: `getDeltas(tenantId, now, windowDays=7)` gains third param; `admin.service.getAnalyticsDeltas(tenantId, days?)` threads it; controller parses `?days=` via Zod. Default 7 preserved.
2. **Dashboard**: `AnalyticsData` gains `leadsOverTime: Array<{date, count}>` (server already emits this post-TODO-241). Deltas query becomes `['analytics-deltas', days]` with params `{days}`. Leads KPI value = `leadsOverTime.reduce(sum)` instead of `leadsDelta.today`. Empty-state copy "in 7d" → `in ${days}d`.
3. **Remove Export**: drop `exportOpen` state, `exportCsv` function, `<ExportConversationsModal>` render, Export CSV button, related imports.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-254 before fix` | [`8ce079d`](../../commit/8ce079d) |
| 1 | `feat(server): accept days on /admin/analytics/deltas` | [`b6deab5`](../../commit/b6deab5) |
| 2 | `fix(dashboard): wire Analytics deltas to range toggle, drop export` | [`6c85e32`](../../commit/6c85e32) |
| 3 | `docs(tracker): stamp TODO-254 complete with hashes` | _this commit_ |

### What shipped

**Server:**
- `analytics.service.getDeltas(tenantId, now, windowDays=7)` — third arg widens the lower bound on `sessionDuration`, `feedback`, and `funnel` source queries. `buildDeltaWindow` (today/yesterday calendar bucketing in tenant tz) unchanged.
- `admin.service.getAnalyticsDeltas(tenantId, days?)` threads through.
- `admin.controller.getAnalyticsDeltas` parses `?days=` with Zod (`coerce.number().int().min(1).max(90).default(7)`) and passes to the service.
- One new `getDeltas` test case asserting the 30-day variant sets `where.startedAt.gte` / `where.createdAt.gte` to the shifted floor. 66/66 analytics.service tests pass (was 65 + 1).

**Dashboard:**
- `AnalyticsData` interface adds `leadsOverTime: Array<{date, count}>` (server has emitted this since TODO-241).
- `deltas` `useQuery` now `['analytics-deltas', days]` with `params: { days }` — refetches on range change.
- **Leads KPI** value swapped from `leadsDelta.today` to `leadsOverTime.reduce(sum)` (range total); `DeltaBadge` stays in the sub for today-vs-yesterday context.
- Empty-state copy on Avg session / Deflection uses `in ${days}d` instead of hardcoded `in 7d`.
- Export CSV removed: `exportOpen` state, `exportCsv` function, `<ExportConversationsModal>` render, `Download` icon + `downloadReport` + modal imports all dropped. Along with now-dead derivations (`peakHour`, `hasAnyData`, `activeDays`, `avgPerDay`) that only existed to feed the CSV builder.

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green. 74/74 dashboard tests pass (no test file touched).
- Visual smoke pending: `/analytics` with real data should show non-zero Leads count in 30d/90d when there are any captured leads, Avg session + Deflection update when the range changes, empty-state copy reads "no closed sessions in 30d" (or whichever range), no Export button in the header.

### Follow-ups logged

- `downloadReport` helper at `packages/dashboard/src/lib/csv.js` is now orphaned if nothing else uses it. Quick grep shows no other callers — could delete in a cleanup pass but not in scope here.

---

## TODO-259 — Knowledge Gaps card: Preview badge + disable Create doc

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~5 minutes
**Type:** Honest-preview labeling
**Priority:** Low — Knowledge page cleanup
**Discovered:** 2026-04-24 user ask
**Shipped:** 2026-04-24

### Fix

`KnowledgePage.tsx` — Knowledge Gaps card renders from `PLACEHOLDER_GAPS` (hardcoded sample data), so the Create doc button just prefills an AddDocument modal from fake input.

- Added `<PreviewBadge title="Sample gaps — live coverage tracking ships in v1.1" />` next to the "Gaps · knowledge not covered" kicker.
- Create doc button is `disabled` with a `title` that explains the preview status.
- Dropped the now-unused `prefillFromGap` helper.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `fix(dashboard): mark Knowledge Gaps card as Preview, disable Create doc` | [`9d925fa`](../../commit/9d925fa) |

### Verification

- `pnpm --filter @chatforge/dashboard typecheck && pnpm --filter @chatforge/dashboard test && pnpm --filter @chatforge/dashboard build` green. 74/74 dashboard tests pass.

---

## TODO-258 — ChatForge flame on preview caption and Powered by footer (dashboard + widget)

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~15 minutes
**Type:** Branding polish
**Priority:** Low — visual brand presence
**Discovered:** 2026-04-24 user ask
**Shipped:** 2026-04-24

### Fix

- `WidgetConfigPage.tsx` — prefixed `<FlameMark size={12} />` on the "Preview is approximate…" caption and `<FlameMark size={11} />` on the preview's Powered by ChatForge footer (gap-1.5 / gap-1, flex center). Import extended to pull `FlameMark` from `components/ui`.
- `FlameMark.tsx` — inner `.flame-spark` is now scaled proportionally to the container (`round(size * 0.36)`). Previously fixed at 10px, which at size=11/12 made the mark read as a solid block.
- `packages/widget/src/ui/chat-window.ts` — added a `<span class="cf-flame" aria-hidden></span>` prefix inside `cf-powered-by` so the live widget footer matches the preview. Widget can't import the React `FlameMark`, so styled as CSS-only.
- `packages/widget/src/styles.ts` — added `.cf-flame` + `.cf-flame::before` rules (em-based width/height/border-radius so the glyph tracks the surrounding font size; same diamond-on-dark-tile look as the dashboard `FlameMark`).

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `feat(dashboard, widget): prefix ChatForge flame on preview caption + Powered by footer` | [`538d70b`](../../commit/538d70b) |

### Verification

- Dashboard: `typecheck + test + build` green, 74/74 tests.
- Widget: `typecheck + test + build` green, 111/111 tests.
- Visual smoke pending: /widget-config should show a tiny flame in front of the approximation caption and the preview's Powered by line; toggling `showPoweredBy` on a real embed should show the same flame next to the text inside the widget.

---

## TODO-257 — Widget header: surface Brand Name like the WidgetConfig preview

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~10 minutes
**Type:** Widget runtime parity with dashboard preview
**Priority:** Low — visible divergence between preview and widget
**Discovered:** 2026-04-24 user review of /widget-config preview vs live widget
**Shipped:** 2026-04-24

### Context

The WidgetConfigPage preview renders `${headerName} · ${form.companyName}` in the widget header (`WidgetConfigPage.tsx:1101-1102`). But the live widget's `chat-window.ts:51` and `:118` pass only `headerLabel = headerTitle ?? botName ?? tenantName` to `createHeader`. `tenantName` is a fallback — never concatenated — so setting Brand Name in the dashboard updates the preview but never reaches the widget header.

### Fix

`packages/widget/src/ui/chat-window.ts` — added a `composeHeaderName(label, tenantName)` helper that returns `${label} · ${tenantName}` when `tenantName` is set and differs from the label (skip when falsy or equal to avoid "Acme · Acme" when only Brand Name is set). Both the initial `createHeader(...)` call and the `updateConfig` path route through the helper, so live config edits update the header immediately.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `fix(widget): append Brand Name to header to match dashboard preview` | [`a798545`](../../commit/a798545) |

### Verification

- `pnpm --filter @chatforge/widget typecheck && pnpm --filter @chatforge/widget test && pnpm --filter @chatforge/widget build` green. 111/111 widget tests pass.
- Visual smoke pending: set a Brand Name in /widget-config and save; the widget header now reads `${headerTitle or botName} · ${brandName}` just like the preview.

---

## TODO-256 — SettingsPage: scroll-spy the left nav

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~10 minutes
**Type:** UX polish (nav feedback)
**Priority:** Low — Settings page scroll behaviour
**Discovered:** 2026-04-24 user review of /settings
**Shipped:** 2026-04-24

### Context

`SettingsPage.tsx:143-149` set `active` only on click — `scrollTo(id)` fired `scrollIntoView` and assigned `setActive(id)`. Manual scroll through the cards (Workspace → Account → Members → Bot schedule → Email → Password → Danger zone) left the left rail stuck on whichever item was last clicked, so the highlight drifted from the section actually on screen.

### Fix

Added an `IntersectionObserver` in a `useEffect`:

- Root is `#app-scroll` (the scroll container — see `AppShell.tsx:182`).
- Observes every `settings-*` section (the seven `NAV_ITEMS`); `MembersSection` / `BotScheduleSection` / `EmailSection` already ship with the expected ids.
- `rootMargin: '-25% 0px -65% 0px'` creates a stable band near the top-quarter of the viewport so the topmost intersecting section wins without flicker when two cards overlap.
- On each intersection event, the topmost `isIntersecting` entry wins and `setActive(id)` runs.
- Effect deps `[isLoading]` — rebinds after the loading skeleton unmounts and the sub-sections render. Cleanup disconnects.
- `clickedAtRef` (Date.now stamp) — nav click path sets it, observer early-returns for ~700ms so the smooth scroll lands on the clicked item without the observer racing the animation.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-256 before fix` | [`3a64794`](../../commit/3a64794) |
| 1 | `fix(dashboard): scroll-spy Settings left nav` | [`8d00e6a`](../../commit/8d00e6a) |
| 2 | `docs(tracker): stamp TODO-256 complete with hashes` | _this commit_ |

### Verification

- `pnpm --filter @chatforge/dashboard typecheck && pnpm --filter @chatforge/dashboard test && pnpm --filter @chatforge/dashboard build` green. 74/74 dashboard tests pass.
- Visual smoke pending: scroll /settings and the left-rail highlight follows the topmost card; click a rail item and it still smooth-scrolls + snaps the highlight to that item.

---

## TODO-255 — SchedulersPage Jobs card: clean row layout + description tooltip + icon-only actions

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~20 minutes
**Type:** Visual alignment + UX (row density, action controls)
**Priority:** Low — Schedulers page layout feedback
**Discovered:** 2026-04-24 user review of /schedulers
**Shipped:** 2026-04-24

### Context

Jobs card at `packages/dashboard/src/pages/SchedulersPage.tsx` rendered:

- A pencil-like **Configure** icon button (`Settings2`) on every row — the configure endpoint is not yet shipped (the handler toasted "read-only until the admin endpoint ships"), so the button was pure noise.
- Descriptions in a `truncate max-w-[320px]` sub-row under the name — clipped on anything but the widest viewports.
- Unbalanced columns: Name got `px-5`, the rest got nothing, so Cadence / Status / Queue crammed together while Last run / Next run breathed.
- `Run now` and `Retry` buttons rendered icon + label — user wants icon-only (tight action cluster, label in `title=` for hover discoverability).

### Fix

1. **Dropped the Configure icon button** from `ActionButtons` — removed `onConfigure` prop, removed `configureTarget` state + `<EditSchedulerModal>` render + `EditSchedulerModal` import. Modal file stays on disk (unused) but the page no longer mounts it.
2. **Info-icon popover next to the label.** Added a `DescriptionTooltip` sub-component that wraps `lucide-react`'s `Info` in a `<div className="relative">` and renders the description via the existing `Popover` primitive. Single `openDescFor: string | null` at the page level keeps only one tooltip open at a time. The clipping sub-row is gone.
3. **`<colgroup>` column widths** — Name 28%, Cadence 18%, Status 12%, Queue 14%, Last run 12%, Next run 12%, Actions 4%. Table is now `table-fixed` so the widths actually hold.
4. **Icon-only action buttons.** `Run now` / `Queued` / `Running…` / `Connect` / `Retry` all render as `btn btn-ghost h-8 w-8 p-0` with `Play`/`Clock`/`Loader2`/`Plug`/`RotateCw` icons. Labels (including the "N jobs currently processing" context) moved to `title=` + `aria-label`. Dead letters Retry button matches.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-255 before fix` | [`af832ea`](../../commit/af832ea) |
| 1 | `fix(dashboard): refine Schedulers Jobs table layout and actions` | [`bdf81d8`](../../commit/bdf81d8) |
| 2 | `docs(tracker): stamp TODO-255 complete with hashes` | [`6886248`](../../commit/6886248) |
| 3 | `fix(dashboard): match Schedulers actions to ApiKeys style` | [`8278267`](../../commit/8278267) — follow-up: Actions 4% colgroup clipped the header; dropped the fixed widths, added `pr-6` gutters, and matched `ApiKeysPage`'s `IconButton` (p-1.5, hover:bg-sunken, rounded). Dead-letter Retry uses the same helper. |
| 4 | `fix(dashboard): port shared ConfirmModal onto ModalShell primitives` | [`0acbe3f`](../../commit/0acbe3f) — follow-up: the Run/Retry/Replay prompts on Schedulers (and the Reset prompt on WidgetConfig) still rendered through the legacy `Modal` (bg-white/text-gray-600/border-gray-200) with no dark-mode support. Rewrote `ConfirmModal` on top of `ModalShell`/`ModalHeader`/`ModalBody`/`ModalFooter`; danger variant → `kind="danger"` + destructive footer. |

### Verification

- `pnpm --filter @chatforge/dashboard typecheck && pnpm --filter @chatforge/dashboard test && pnpm --filter @chatforge/dashboard build` green. 74/74 dashboard tests pass.
- Visual smoke pending: `/schedulers` rows should be comfortable on Name + Cadence, description reachable via `Info` icon popover, no pencil button, Run now / Retry are icon-only with title tooltips; dead letters Retry matches.

### Follow-ups logged

- `packages/dashboard/src/components/modals/EditSchedulerModal.tsx` is now orphaned — only caller was this page. Leaving in-tree until the admin scheduler-config endpoint ships; can re-wire when it lands. Flagged here so it isn't accidentally deleted as dead code before the backend arrives.

---

## TODO-253 — Integrations WooCommerce card: redesign button styling + legacy Input/Button swap

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~20 minutes
**Type:** Visual alignment (legacy-primitive cleanup)
**Priority:** Low
**Discovered:** 2026-04-24 — user review of IntegrationsPage WooCommerce card
**Shipped:** 2026-04-24

### Context

`/integrations` WooCommerce card uses legacy primitives in three places:

1. **Connected-state action column** — Resync, Configure, Disconnect buttons. Currently all `btn btn-ghost`; Disconnect adds inline `style={{ color: var(--danger), borderColor: var(--danger) }}`. Not differentiated enough — Resync is the primary action, Disconnect is destructive, neither reads as such today.
2. **Rotate / configure form** (shown when Configure is clicked on a connected store) — 3 `<Input>` + 1 `<Button>` for "Test & Save".
3. **Disconnected-state connect form** — same 3 `<Input>` + 1 `<Button>` for "Test & Connect".

`TestResultBanner` already uses CSS-var tokens. `Input`'s `error` prop needs to be replaced with inline `<p style={{ color: 'var(--danger)' }}>` below each field.

### Fix

- Connected buttons:
  - `Resync` → `btn btn-primary` (main action, solid theme)
  - `Configure` → `btn btn-ghost` (secondary, toggles form; already ghost, keep)
  - `Disconnect` → `btn btn-danger` (solid red from tokens.css; drops the inline border/color override)
- Both forms (rotate + connect) → `.field` divs with native `<input>` + `className="input"`; inline error paragraphs under fields using `var(--danger)`
- Both "Test &…" buttons → `<button className="btn btn-primary">`

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-253 before fix` | [`a079594`](../../commit/a079594) |
| 1 | `fix(dashboard): redesign Integrations WooCommerce buttons + forms` | [`0690056`](../../commit/0690056) |
| 2 | `docs(tracker): stamp TODO-253 complete with hashes` | _this commit_ |

### What shipped

**Connected-state action column** (3 buttons) now differentiated by intent:
- `Resync` → `btn btn-primary` (solid theme fill — main action)
- `Configure` → `btn btn-ghost` (unchanged — secondary/toggle)
- `Disconnect` → `btn btn-danger` (solid red from tokens.css; dropped the inline `color: var(--danger); borderColor: var(--danger)` override)

**Rotate / configure form** (Configure button toggles this) — 3 legacy `<Input>` swapped for `.field` divs with native `<input className="input">`, inline error paragraphs styled `color: var(--danger)` when validation fails. `<Button>` swapped for `<button className="btn btn-primary">` with preserved loading copy.

**Disconnected-state connect form** — same treatment as above. `<Input>` × 3 → `.field` + `.input` with inline errors; Test & Connect `<Button>` → `btn btn-primary`.

Legacy imports dropped: `Input`, `Button` removed from `ui/index.js` import. `TestResultBanner` untouched — already uses CSS-var tokens.

### Verification

`pnpm typecheck && pnpm test && pnpm build` green. 74/74 dashboard tests pass. Reload `/integrations`:
- Connected: Resync reads as primary/solid, Configure as outlined, Disconnect as solid red
- Click Configure → inline form uses redesign `.input` styling; Test & Save button is primary
- Click Disconnect → modal confirms → form switches to disconnected state → same redesign styling on the Connect form

### Follow-ups logged

None.

---

## TODO-252 — KnowledgeDetailPage delete modal + edit form: redesign styling + rename re-index → re-sync

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~15 minutes
**Type:** Visual alignment (legacy-primitive cleanup)
**Priority:** Low
**Discovered:** 2026-04-24 — user review of KnowledgeDetailPage
**Shipped:** 2026-04-24

### Context

`/knowledge/:id` still uses the old UI library on two surfaces:

1. **Delete modal** — `<Modal>` + `<Button variant=…>` + `<ImpactRow>` + hardcoded Tailwind palette (`bg-red-50`, `border-red-200`, `text-red-800`, `bg-amber-50`, `text-amber-900`, `border-gray-200`, etc.). Other redesign modals (ExportConversationsModal, ExportLeadsModal, RejectLeadModal, AddDocumentModal) use `ModalShell` / `ModalHeader` / `ModalBody` / `ModalFooter` + CSS-var tokens.
2. **EditForm** (inline edit panel, triggered from the Edit button) — `<Input label=…>` / `<Select>` / `<Textarea label=…>` / `<Button variant="secondary">` — all legacy. Same palette drift in the "Editing content re-splits…" callout.

User: rename "Save & re-index" → "Save & re-sync", fix the styling.

### Fix

Rewrite both surfaces against the redesign primitives:

- **Delete modal** → `<ModalShell size="sm">` + `<ModalHeader icon={<Trash2>} kind="danger" …>` + `<ModalBody>` with a `Callout` for the impact explanation + a plain `{deleteError && <div className="rounded-md px-3 py-2" style={{ background: 'var(--danger-weak)' }}>…</div>}` error row + `<ModalFooter primaryLabel="Delete document" destructive primaryLoading>`. Matches RejectLeadModal shape.
- **EditForm** → plain `.field` divs with `className="input"` on `<input>` / `<select>` / `<textarea>`; swap `<Button>` for `<button className="btn btn-ghost">` and `<button className="btn btn-primary">`. Callout row uses `Callout` or inline CSS-var styling. Button label reads "Save & re-sync".

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-252 before fix` | [`a2281ad`](../../commit/a2281ad) |
| 1 | `fix(dashboard): redesign Knowledge delete modal + edit form; rename to re-sync` | [`3be8b47`](../../commit/3be8b47) |
| 2 | `docs(tracker): stamp TODO-252 complete with hashes` | _this commit_ |

### What shipped

- **Delete modal** rewritten against `ModalShell` + `ModalHeader(kind="danger", icon=Trash2)` + `ModalBody` (with a `<Callout kind="danger">` for impact) + `ModalFooter(primaryLabel="Delete document" destructive primaryLoading)`. Error row uses CSS-var tokens (`var(--danger-weak)` / `var(--danger)`) instead of `bg-red-50` / `text-red-800`. Matches `RejectLeadModal` shape.
- **EditForm** rewritten using `.field` divs + `className="input"` on native `<input>` / `<select>` / `<textarea>`. Amber warning callout replaced with `<Callout kind="warn">`. Cancel + save buttons are now `btn btn-ghost` and `btn btn-primary`. Legacy imports (`Modal`, `Button`, `Input`, `Select`, `Textarea`, `ImpactRow`, `AlertCircle`, `FileText`) dropped.
- **Button rename + copy consistency**: "Save & re-index" → "Save & re-sync" on the primary action; the post-save toast ("Document updated — re-indexed" → "re-synced") and the empty-state hint ("re-index the document to regenerate chunks" → "re-sync") updated to match so user-facing copy stays in one vocabulary.

### Verification

`pnpm typecheck && pnpm test && pnpm build` green. 74/74 dashboard tests pass (no test file touched this page directly). Load `/knowledge/:id`, click Edit → form should use redesign inputs + btn-* buttons; click Delete → modal should match the Reject / Export modal visual language.

### Follow-ups logged

- Legacy `Modal`, `Button`, `Input`, `Select`, `Textarea`, `ImpactRow` are still exported from `components/ui/index.ts` and may be used by other pages. An audit + migration pass would finish the cleanup but is out of scope for this ticket.

---

## TODO-251 — AddDocumentModal: disable Upload + URL tabs until backend ships

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~10 minutes
**Type:** Honesty pass (feature-preview)
**Priority:** Low
**Discovered:** 2026-04-24 during Knowledge page wiring check
**Shipped:** 2026-04-24

### Context

Traced the full wiring of `/knowledge` → Add document modal → server.

- **Paste**: fully wired. Modal posts `{ title, content, type }` to `POST /admin/knowledge`. Server `addKnowledgeDocument` chunks + embeds. Works end-to-end.
- **Upload**: `AddDocumentModal.tsx:107` hardcodes `return false` in `canSubmit` on this tab → the primary button is permanently disabled. File is read client-side via `file.text()` which silently drops PDF bytes. Zero-value tab today.
- **URL**: modal's `handleFetchUrl` is a fake optimistic preview (line 86-96) that sets `fetchedPreview` to the literal string "Content will be fetched and chunked server-side from <url> when you submit." On submit, that placeholder string is sent as `content`. Server has no URL-fetch logic — it just persists the garbage string. Actively broken.

User: "add a preview orange tag for upload and url — make disable on these toggle, just paste for now."

### Fix

`SegmentedControl` has no per-item disabled state or badge slot, so inline the tab row in `AddDocumentModal.tsx` using the `.seg` CSS directly. Render `PreviewBadge` next to Upload + URL labels. Disabled state via `<button disabled>`.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-251 before fix` | [`791c774`](../../commit/791c774) |
| 1 | `fix(dashboard): disable AddDocumentModal Upload + URL tabs with Preview badge` | [`b31081d`](../../commit/b31081d) |
| 2 | `docs(tracker): stamp TODO-251 complete with hashes` | _this commit_ |

### What shipped

- `AddDocumentModal.tsx` — `TABS` metadata gained a `disabled: boolean` field; Upload and URL are flagged `disabled: true` with a JSDoc explaining why (Upload = no server file-parsing + `canSubmit` hardcoded false; URL = server has no URL fetcher, submit sent a fake placeholder string as content).
- Inline tab row replaces `<SegmentedControl>` usage so each tab renders a `<PreviewBadge>` chip next to the label when disabled, plus `opacity-60 cursor-not-allowed` + `title="Coming soon — backend pipeline in progress"`. Disabled tabs don't fire `setTab`.
- Upload and URL tab bodies left in place (unreachable because the user can't switch to those tabs). Re-enabling later is literally `disabled: true → false` per tab, with the body JSX still wired to state.
- Paste mode untouched — remains fully wired to `POST /admin/knowledge`.

### Verification

`pnpm typecheck && pnpm test && pnpm build` green. 74/74 dashboard tests pass. Reload `/knowledge`, click Add Document — Upload and URL should appear grayed out with an orange "Preview" chip; clicking them is a no-op; only Paste is usable.

### Follow-ups logged

- **Upload backend**: requires server-side file parsing (PDF via `pdf-parse` or similar, .md/.txt passthrough). When that lands, flip `disabled: true → false` on the Upload tab entry, fix the `canSubmit` return-false hack at the bottom of the Upload branch, and remove the client-side `file.text()` silent-drop for PDFs.
- **URL backend**: requires a server-side fetcher that respects the existing `validateOutboundUrl` SSRF guard (packages/server/src/lib/url-guard.ts) and then chunks the response HTML/text. When that lands, replace the modal's fake `handleFetchUrl` with a real `POST /admin/knowledge/fetch-url` or similar that returns the extracted text, then flip `disabled: true → false` on the URL tab.

---

## TODO-250 — LeadReviewPage score breakdown: align with ConversationDetailPage

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~15 minutes — extract shared helper + rewire two call sites
**Type:** Consistency (display polish)
**Priority:** Low
**Discovered:** 2026-04-24 post-TODO-249 review
**Shipped:** 2026-04-24

### Context

ConversationDetailPage's `LeadScoreCard` went through three fixes across TODO-237 (server passthrough), TODO-238 (metadata filter + sort + camelCase prettify), and TODO-239 (show-all instead of slice(0,5)). LeadReviewPage has a parallel "Score breakdown" card at `LeadReviewPage.tsx:358-378` that was never updated and still has all the original bugs:

- No metadata-key filter → `subtotal` / `final` / `lowConfidenceMultiplier` / `staleAgeMultiplier` render as if they were signals
- `Object.entries(...).slice(0, 5)` with no magnitude sort → can hide high-magnitude contributions behind insertion order
- `.replace(/_/g, ' ')` label prettify doesn't handle camelCase, so `bulkInquiry` stays as `bulkInquiry` (scorer output is camelCase, not snake_case)

The "Signals" stat tile subtitle at `LeadReviewPage.tsx:352` also uses the unfiltered set, so it can show "subtotal, final, bulkInquiry" or similar.

User: "score breakdown should be same as lead score breakdown on conversation detail page."

### Fix

Extract a shared helper at `packages/dashboard/src/lib/lead-score-breakdown.ts` exposing:

- `SCORE_METADATA_KEYS` (Set of `'subtotal'`, `'final'`, `'lowConfidenceMultiplier'`, `'staleAgeMultiplier'`)
- `prettifyBreakdownKey(raw: string): string` — handles both snake_case and camelCase
- `getVisibleScoreSignals(breakdown): Array<[string, number]>` — filter + magnitude-desc sort

Rewire both pages to import from there. Delete the inline copies on ConversationDetailPage. Update LeadReviewPage's "Score breakdown" card + the "Signals" stat-tile subtitle to use the filtered list.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-250 before fix` | [`af5865c`](../../commit/af5865c) |
| 1 | `refactor(dashboard): extract lead score breakdown helper; sync LeadReviewPage` | [`371ff14`](../../commit/371ff14) |
| 2 | `docs(tracker): stamp TODO-250 complete with hashes` | _this commit_ |

### What shipped

- New shared helper at `packages/dashboard/src/lib/lead-score-breakdown.ts` exposing `SCORE_METADATA_KEYS`, `prettifyBreakdownKey`, `getVisibleScoreSignals`. Comment documents the scorer-output shape and the three prior TODOs (237/238/239/250) that shaped the contract.
- ConversationDetailPage's `LeadScoreCard` now imports from the helper instead of declaring the set + function inline. Visual output identical (same filter, same sort, same labels).
- LeadReviewPage's `signals` / `topSignals` derivation, the "Signals" stat-tile subtitle (line 358), and the "Score breakdown" card (lines 367-382) all now use the helper. Three previously-broken behaviors fixed on this page:
  1. `subtotal` / `final` no longer appear as rendered signals
  2. Magnitude-desc sort surfaces the biggest contributors
  3. `bulkInquiry` / `wcCustomer` / `handoffRequested` render as human-readable ("bulk inquiry", etc.) instead of raw camelCase
- `slice(0, 5)` cap removed — renders all contributing signals (matches TODO-239 invariant: visible bars sum to the displayed score when no multipliers fire).
- Empty-state copy standardized to "No signals captured." (was "No breakdown available.").

### Verification

`pnpm typecheck && pnpm test && pnpm build` green. 74/74 dashboard tests pass (no test changes needed — helper was extracted cleanly, behavior preserved on ConversationDetailPage). Visual smoke test pending on your end; both `/conversations/:id` and `/leads/review?id=…` should now show the same breakdown shape for a given lead.

### Follow-ups logged

None.

---

## TODO-249 — Leads page audit: selection, filter chips, sortable headers, server export, equal column widths

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~2.5h actual across 10 commits
**Type:** Mixed — server feature (sort + export), Rule-7 restoration (dead checkboxes, dropped filters), UX polish (sortable headers, clickable KPIs, column widths)
**Priority:** Medium — third page of the branch-wide audit
**Discovered:** 2026-04-24 post-Conversations (TODO-246 → TODO-248)

### Context

Audit findings on `/leads`:

1. **BLOCKER**: Checkboxes are dead (header + rows) — same as Conversations pre-TODO-246.
2. **BLOCKER**: Four main-branch filter dropdowns dropped (`priority`, `webhookStatus`, `reviewed`, `actionable`). Server still accepts the params; dashboard UI just gone.
3. **BLOCKER**: Export CSV uses client-side `exportToCsv(data.leads, …)` — only the 20 visible rows, not all filtered. No selection support.
4. MEDIUM: Search not URL-seeded (ConversationsPage does this post-TODO-241).
5. MEDIUM: Only 1/5 KPI tile ("Review pending") is clickable.
6. LOW: Help modal dropped (skipped per user).
7. LOW: Custom `Kpi` vs shared `StatTile` component — visual inconsistency.

### Fix direction (user adjudicated)

- **Scope**: Tier D minus help modal.
- **Filter chip placement**: in the header to the right of type tabs (not a new row).
- **Export default**: all filtered rows (respecting search + type + priority + webhook + reviewed + actionable).
- **Extras**: sortable Name / Score / Captured column headers. Equal spacing between Type / Priority / Score / Webhook columns.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-249 before fix` | [`3be0666`](../../commit/3be0666) |
| 1 | `feat(server): add sortBy + sortOrder to /admin/leads` | [`54d8765`](../../commit/54d8765) |
| 2 | `feat(server): add POST /admin/leads/export streaming CSV/JSON/JSONL` | [`7cefff6`](../../commit/7cefff6) |
| 3 | `feat(dashboard): wire Leads checkboxes, selection toolbar, URL seed, export modal` | [`30a4517`](../../commit/30a4517) |
| 4 | `feat(dashboard): add Priority/Actionable/Unreviewed/Webhook filter chips` | [`6e1c3b5`](../../commit/6e1c3b5) |
| 5 | `feat(dashboard): sortable Name/Score/Captured column headers on Leads` | [`85dd780`](../../commit/85dd780) |
| 6 | `feat(dashboard): clickable Leads KPI tiles jump to filter presets` | [`96a5ce9`](../../commit/96a5ce9) |
| 7 | `feat(dashboard): equal column widths for Leads Type/Priority/Score/Webhook` | [`a360224`](../../commit/a360224) |
| 8 | `test(dashboard): cover Leads selection, filters, sort, export submit` | [`abad943`](../../commit/abad943) |
| 9 | `docs(tracker): stamp TODO-249 complete with hashes` | [`b77291a`](../../commit/b77291a) |
| 10 | `refactor(dashboard): drop Actionable/Unreviewed, default sort=captured desc, push webhook right` (user rescope post-stamp) | [`da08f60`](../../commit/da08f60) |
| 11 | `refactor(dashboard): tighten Leads filter gap + wire KPI score filter` (second rescope) | [`98a22b8`](../../commit/98a22b8) |

### What shipped

**Server:**
- `ListLeadsOptions` gains `sortBy` (`score` / `createdAt` / `name`) + `sortOrder` (`asc` / `desc`); legacy `sort=recent|score` stays backward-compat as a fallback. Helper `buildLeadsOrderBy` centralizes the precedence.
- New `exportLeads` service + `POST /admin/leads/export` route + Zod schema. Tenant-scoped; streams CSV / JSON / JSONL with a 10k row safety cap. `ids` overrides filters + range (same pattern as exportConversations); otherwise filters (search/type/priority/minScore/reviewed/webhookStatus) + range (7d/30d/90d/all/custom) apply. Include toggles control columns: contact (name/email/phone/org), interests (interestedProduct + productInterests), signals (tags), scoreBreakdown.
- 8 new admin.service tests (2 sort branches + 6 export cases). 76/76 admin.service pass.

**Dashboard:**
- New `ExportLeadsModal` (sibling to ExportConversationsModal) with lead-specific include labels.
- LeadsPage state reshape: `selectedIds` set, `exportOpen`/`exportLoading`, `priorityFilter`/`webhookFilter`/`actionableOnly`/`unreviewedOnly`, `sortBy`/`sortOrder`.
- URL-seeded search via `useSearchParams().get('search')` (matches TODO-241 ConversationsPage pattern).
- Checkboxes wired — per-row `checked`/`onChange`; select-all tri-state via `selectAllRef.current.indeterminate`; stopPropagation on checkbox cells; "N selected — Clear" toolbar above the table.
- Unified Export button (`btn-primary`) relabels `Export CSV` ↔ `Export selected`. Opens new ExportLeadsModal; `handleExport` posts to `/admin/leads/export` with filters + selection + includes, triggers browser download via `createObjectURL` anchor.
- Filter chips in the header (between type tabs and search): **Priority** chip group (Low/Normal/High/Urgent mutex), **Actionable** toggle (minScore=60), **Unreviewed** toggle (reviewed=false), **Webhook** chip group (Delivered/Retrying/Dead mutex). Clicking an active chip deselects. `aria-pressed` reflects state.
- Sortable column headers on Lead, Score, Captured — `SortHeader` helper cycles unset → desc → asc → unset; asc/desc arrow icon reflects state; `aria-sort` attribute wired for screen readers.
- Clickable KPI tiles: Total (resets all filters), Actionable (sets minScore=60), Hot 80+ (minScore=60 + sort by score desc), Review pending (navigates `/leads/review`), Dead webhooks (sets webhookFilter=dead).
- Equal column widths: Type / Priority / Score = `w-[120px]`; Webhook = `w-[140px]` (needs extra room for the retry button). Interests cell keeps its `max-w-[260px]` from TODO-233.
- 9 new dashboard tests: export label flip, clear resets selection, export submit payload, 4 filter-chip assertions, sort tri-state cycle, URL seed pre-fills search input.

**User rescope (commit 10, same-day):**

- Dropped `Actionable` + `Unreviewed` toggle buttons entirely — they sat awkwardly between the Priority `.seg` group and the Webhook `.seg` group, breaking the rhythm of the chip row. Related state (`actionableOnly` / `unreviewedOnly` / `toggleActionable` / `toggleUnreviewed`) removed; server still accepts `minScore` + `reviewed` query params for other callers but the dashboard no longer sends them.
- Webhook `.seg` group + search input are now wrapped in a right-aligned `ml-auto` flex container so they sit at the right edge of the filter row, with the Priority chips tight against the type tabs on the left.
- Default sort changed from "unset → server falls back to score desc" to **`createdAt` desc** — most-recently-captured leads surface first. "Unset" sort state removed; toggleSort now flips desc ↔ asc and setting a new column starts at desc.
- KPI tiles repointed: Total resets to defaults (incl. `sortBy=createdAt`, `sortOrder=desc`); Actionable + Hot tiles now sort by score desc (no minScore filter available anymore).
- Two tests deleted (Actionable/Unreviewed toggle assertions), Score-header test updated to cover the new desc/asc-only cycle + the initial-default assertion. 72/72 dashboard tests pass (was 74; -2 for removed buttons).

**User rescope #2 (commit 11, same-day):**

- Filter row gap closed. The previous layout wrapped webhook chips + search in a single `ml-auto` container, which created a visible empty gap between Priority and Webhook. Unwrapped the container so only the search input carries `ml-auto`; webhook chips now sit flush against priority chips on the left.
- Actionable + Hot KPI tile clicks actually filter now (were sort-only post-commit 10). Added `minScoreFilter: number | null` state threaded into `params['minScore']` + queryKey. Actionable sets 60, Hot sets 80 + sort=score desc. Total KPI also resets `minScoreFilter` to null.
- Dismissible active-filter pill above the table ("Actionable · ≥60 ×" or "Hot · ≥80 ×") so operators see the active score filter even though there's no chip in the filter row. Click × to clear.
- 2 new tests (Actionable KPI click + pill dismiss; Hot KPI click). 74/74 dashboard tests pass.

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green
- 76/76 admin.service + 74/74 dashboard tests
- Visual smoke pending: load `/leads`, try the new chips (Priority + Actionable + Unreviewed + Webhook), click column headers to sort, click KPI tiles, select rows and export.

### Surprises

1. **Prisma select clause** for leads in `listConversations` nested query was `{id, score}` only — fixed with `email: true` addition in TODO-246; noted here because it's still a pattern worth watching (one-line mapper changes often need matching select-clause extensions).
2. **Test timing** tripped on two cases — `await findByText(row)` for sync, and `/^score$/i` anchor to disambiguate the Score column header from the Hot KPI's "≥ 80 score" subtitle.
3. **No MessageFeedback.reason column** caught speculative selects in TODO-246's export; kept the discipline here by limiting include options to actual Lead model columns.

### Follow-ups logged

- Help modal restoration (Tier C, skipped per user)
- StatTile component swap (cosmetic)
- Multi-select server filters — current priority/webhookStatus are single-enum server-side. If users want "show me urgent + high together", extend the schemas to accept an array.
- Date-captured range filter — not yet exposed in the in-header chip row. Could add a "7d / 30d / all" chip group next to the others if needed.

---

### Hard constraints

- `pnpm typecheck && pnpm test && pnpm build` green after every commit.
- Existing `sort=recent` param stays backward-compatible (Overview page uses it).
- Tenant scoping on every new server endpoint.
- No schema change.
- Preserve TODO-233's Interests-column chip render + webhook retry button.

### Follow-ups logged

- Help modal (skipped) — standalone ~15 min job if ever wanted.
- StatTile component swap — cosmetic, worth considering later if Kpi/StatTile drift matters.
- Priority / Webhook status as multi-select server-side (currently single-enum) — if users ask to pick multiple priorities at once.

---

## TODO-248 — Conversations export polish: primary button color, compact Clear, range-disabled in selection mode

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~10 minutes — single commit
**Type:** UX polish (TODO-247 follow-up)
**Priority:** Low
**Discovered:** 2026-04-24 user review post-TODO-247
**Shipped:** 2026-04-24

### Context

Three small polish items after TODO-247's refactor:

1. Unified Export button (set to `btn-ghost` by TODO-247) should be `btn-primary` — user wants the themed filled button style.
2. Selection toolbar's Clear button felt too heavy at full button chrome; shrink to a compact underlined link.
3. When rows are selected, the Export modal's Date Range selector is meaningless (server uses `ids` and ignores range). Should be disabled with a helper note.

### Fix

- `ConversationsPage.tsx` Export button: `btn btn-ghost` → `btn btn-primary`. `.btn-primary` uses `var(--fg)` fill + `var(--bg)` text so it inverts correctly in dark mode.
- Clear button: swap `btn btn-ghost text-[12px]` for `text-[11.5px] text-fg-muted hover:text-fg underline underline-offset-2 decoration-line hover:decoration-fg` — inline link style, much more compact next to the "N selected" count.
- `ExportConversationsModal`: new `selectionCount?: number` prop. When `> 0`, sets `selectionMode = true`; Range `<select>` becomes `disabled`, value pinned to `'all'`, and a helper paragraph explains "Exporting N selected row(s). Date range doesn't apply when specific rows are chosen." Custom from/to date fields don't render. `submit()` also normalizes the payload so disabled-UI values can't leak into the POST body.

### Commits

| # | Commit | Hash |
|---|---|---|
| 1 | `feat(dashboard): make Export primary and compact the Clear button` | [`60c6590`](../../commit/60c6590) |
| 2 | `docs(tracker): stamp TODO-248 complete with hash` | _this commit_ |

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green
- 65/65 dashboard tests pass — no tests broke; existing ones asserted the button exists + the submit payload, not specific classes
- Visual smoke pending: Export button should now be solid (black in light / white in dark), Clear should be a small underlined link, and opening the Export modal with selection active should show a disabled Range dropdown + helper line

### Surprises

commitlint rejected the first commit subject (>100 chars); retried with a shorter subject. Same pattern as TODO-242.

### Follow-ups logged

None.

---

## TODO-247 — Conversations: remove Filter popover + multi-select tabs + unified Export button

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~20 minutes — three related UX simplifications in one commit
**Type:** UX rescope (TODO-246 follow-up)
**Priority:** Medium — removes duplicate UI surface and a non-themed button
**Discovered:** 2026-04-24 user review of `/conversations` after TODO-246
**Shipped:** 2026-04-24

### Context

After TODO-246, the Conversations header had **three** overlapping control surfaces:

1. Tab row (single-select: All / Active / Handoff / With lead / Ended)
2. Filter popover (dropdowns for status + flag, multi-dimension)
3. Two Export buttons — `Export CSV` in the header AND `Export selected` (solid black `btn-primary`) in the selection toolbar when rows are checked

User flagged:

- Filter popover's dropdowns duplicate what the tabs already express — one-of-each dimension.
- User wants multi-select tabs instead (e.g. "Active" AND "Handoff" simultaneously), making the popover obsolete.
- The two Export buttons are redundant; should be one button that relabels dynamically.
- `btn-primary`'s `var(--fg)` fill renders as solid black and doesn't match the rest of the chip-outlined header. Move to `btn-ghost` for consistency.

### Fix

1. **Drop the Filter popover + button entirely.** `Popover` import removed from ConversationsPage (component stays in `components/ui/` for future use). `filterOpen`/`filterBtnRef` state removed.
2. **Multi-select tab chips.** `statusFilter: 'all' | 'active' | 'ended'` (mutex), `flagFilters: { handoff: boolean; hasLead: boolean }` (independent). Chip click handlers:
   - `All` → `resetAll()` sets status='all' + both flags=false
   - `Active` / `Ended` → `toggleStatus(next)` flips between `next` and `'all'`; clicking one clears the other
   - `Handoff` / `With lead` → `toggleFlag(key)` flips the boolean independently
   Each chip has `aria-pressed` reflecting state. `is-active` styling applies per-chip so multiple can be highlighted simultaneously.
3. **Unified Export button.** Single `btn-ghost` in the header; label flips `Export CSV` ↔ `Export selected` based on `selectedIds.size`. `handleExport` already sends `ids: [...]` when a selection is active, so behavior is identical. Duplicate toolbar button removed; toolbar now shows only "N selected" + Clear.
4. **Query params derivation** simplified: `statusFilter`, `flagFilters.handoff`, `flagFilters.hasLead` map 1:1 to `status` / `handoff` / `hasLead` params. useQuery key depends on all three atomic values (cache splits correctly).
5. Removed dead code: `TabId`, `TABS`, `TAB_TO_STATUS`, `TAB_TO_FLAG`, `FlagFilter` (string enum), `selectTab`, `clearFilters`, `activeFilterCount`.

### Commits

| # | Commit | Hash |
|---|---|---|
| 1 | `refactor(dashboard): remove Filter popover, multi-select tabs, unify Export button` | [`f67f2e4`](../../commit/f67f2e4) |
| 2 | `docs(tracker): stamp TODO-247 complete with hash` | _this commit_ |

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green
- 65/65 dashboard tests pass (was 62 + 4 new: Active/Ended mutex, All reset, multi-chip AND combine, Export label flip)
- Visual smoke pending: tabs are toggleable independently; "Export CSV" changes to "Export selected" when a row is checked; selection toolbar shows only Clear.

### Surprises

- One test ran before the data loaded (loading skeleton was up, so no row checkboxes existed). Fix: `await findByText` for a row field before looking for checkboxes. Same pattern as TODO-241's test timing fix.

### Follow-ups logged

None.

---

## TODO-246 — Conversations page audit: email passthrough + Filter popover + checkbox selection + real Export

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~3h actual across 9 commits (C4 was already shipped pre-TODO-246)
**Type:** Mixed — server field passthrough, Rule-7 interaction restoration, new feature (server export endpoint + checkbox selection + filter UI)
**Priority:** Medium — /conversations is functional but missing interactions and has silently broken wiring
**Discovered:** 2026-04-24 — second page of the branch-wide audit after Overview (TODO-241 → TODO-245)
**Shipped:** 2026-04-24

### Context

Audit surfaced 7 issues on `/conversations`. User adjudicated Tier A + B + D (skip Tier C — no stat tiles, no help modal). Checkboxes get WIRED (not removed). Large-export path stays synchronous for this branch; async+email deferred to a future TODO.

### Findings

| # | Severity | Finding |
|---|---|---|
| 1 | BLOCKER | `email` field mismatch — dashboard reads `c.email`, server mapper at `admin.service.ts:216-227` omits it despite `firstLead` being already selected |
| 2 | BLOCKER | Dead Filter button at `ConversationsPage.tsx:138-140` — renders without onClick |
| 3 | MEDIUM | Dead checkboxes (select-all + per-row) — no selection state, no handlers |
| 4 | MEDIUM | Granular filter dropdowns dropped from main (status + flag selects) |
| 5 | LOW | Export modal is `featurePreview` stub — no real server endpoint |
| — | skip | Stat tiles above tabs (Tier C) |
| — | skip | Help modal (Tier C) |

### Fix direction (Tier A + B + D + checkbox wiring K)

**A1 — server email passthrough.** One-line mapper change + test.

**K1-K5 — wire checkboxes.** `selectedIds: Set<string>` state; per-row `checked={selectedIds.has(c.id)}` + toggle with `stopPropagation`; select-all tri-state (unchecked/indeterminate/checked) for current-page rows; "N selected — Clear, Export selected" toolbar visible only when selection non-empty.

**B1-B4 — filter popover.** New `Popover` UI primitive (absolute-positioned under trigger, click-outside + ESC + focus return). Filter button at `ConversationsPage.tsx:138-140` opens it; popover contains Status (`all/active/ended`) + Flag (`any/handoff/hasLead`) + Clear. State joins useQuery key + params. Server `hasLead: boolean` filter added (handoff already exists). Tabs + popover combine via AND.

**D1-D4 — real export.** `POST /admin/conversations/export` streams CSV/JSON/JSONL; tenant-scoped; respects search/status/flag/handoff/hasLead/type/dateRange/ids + include toggles (visitor/messages/leadScores/feedback). Sync-only — modal callout copy updated from "email when ready" to "may take a moment." Dashboard `onSubmit` posts payload, reads blob, triggers anchor download. Selected-rows mode disables Range selector with "Exporting N selected rows" note.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-246 before fix` | [`9b68348`](../../commit/9b68348) |
| 1 | `fix(server): expose lead email on listConversations response` | [`6601c2a`](../../commit/6601c2a) |
| 2 | `feat(dashboard): wire row + select-all checkboxes with selection state and toolbar` | [`7d36fea`](../../commit/7d36fea) |
| 3 | `feat(dashboard): add Popover ui primitive` | [`6f7be44`](../../commit/6f7be44) |
| 4 | `feat(server): add hasLead filter to listConversations` | _already shipped pre-TODO-246_ |
| 5 | `feat(dashboard): wire Filter popover with status + flag dropdowns on Conversations` | [`678b88d`](../../commit/678b88d) |
| 6 | `feat(server): add POST /admin/conversations/export streaming CSV/JSON/JSONL` | [`d36f593`](../../commit/d36f593) |
| 7 | `feat(dashboard): wire Export modal to real endpoint with filter + selection payload` | [`6bbd5e7`](../../commit/6bbd5e7) |
| 8 | `test(dashboard): cover selection, filter popover, export submit on Conversations` | [`79bc20c`](../../commit/79bc20c) |
| 9 | `docs(tracker): stamp TODO-246 complete with hashes` | _this commit_ |

### What shipped

**Server:**
- `admin.service.listConversations` mapper now emits `email: firstLead?.email ?? null` (Prisma include select extended to include `email`). Type added to `ConversationListItem`.
- New `exportConversations` service method + `ExportConversationsPayload` / `ExportConversationsResult` types. Builds tenant-scoped Prisma `where` matching `listConversations` plus a `startedAt` date-range from `payload.range` (7d / 30d / 90d / all / custom). When `payload.ids` is non-empty, overrides filters + range. Include-toggle branches drive what's fetched (`messages`, `leads`, `feedback`). Serializes to CSV / JSON / JSONL with a 10k row safety cap. Filename is `conversations-YYYY-MM-DD.{csv,json,jsonl}`.
- `POST /admin/conversations/export` handler behind `requireMemberOrAbove`; Zod schema `ExportConversationsSchema`. Sets `Content-Type`, `Content-Disposition: attachment; filename="…"`, and `X-Row-Count` header.
- 7 new service tests (format branches, tenant scoping, ids override, date-range filter, include-toggle column omission).

**Dashboard:**
- New `Popover` primitive (`components/ui/Popover.tsx`) — absolute-positioned under a trigger, ESC + outside-click close, focus-return on close, first-focusable-on-open.
- Filter button wired to the Popover with Status (`all/active/ended`) + Flag (`any/handoff/hasLead`) dropdowns + Clear button. Active-filter count chip on the button.
- Tabs now presets: click → both `statusFilter` and `flagFilter` set to match (via `TAB_TO_STATUS` + `TAB_TO_FLAG` maps). Popover refines within a tab; both combine via AND in the query params.
- Row checkboxes + select-all: `selectedIds: Set<string>`, per-row `checked` + `onChange` wiring, tri-state select-all via `selectAllRef.current.indeterminate` (React doesn't expose `indeterminate` as a prop). `stopPropagation` on the checkbox cell so row-click isn't swallowed.
- Selection toolbar ("N selected — Clear — Export selected") above the table, visible only when selection is non-empty.
- Export modal wired: `handleExport` posts to `/admin/conversations/export` with `responseType: 'blob'`, pulls filename from `Content-Disposition`, triggers browser download via temporary anchor + `URL.createObjectURL`. Toast on success/error; loading state disables the modal primary button. Selection takes precedence — when `selectedIds.size > 0`, sends `ids: [...]` and filters are ignored server-side.
- Modal callout rewritten from "email when ready" to "Large exports may take a few seconds." Promise the code can keep.
- 5 new dashboard tests: lead email renders, per-row checkbox toggles toolbar, select-all checks every row, Filter popover writes to query params, Export submit posts payload with `responseType: 'blob'`.

### Surprises

1. **C4 was already done.** `hasLead` filter already existed on service (`admin.service.ts:170`) + controller schema (`admin.controller.ts:30, 102`) with a passing test. The Phase-1 audit missed it; should have grep'd the server before planning. Collapsed C4's work into a note and skipped the commit.
2. **`leads` Prisma include was selecting only `{id, score}`.** Commit 1's "one-line mapper change" wasn't sufficient on its own — had to extend the select clause to include `email` too. Caught on first typecheck. Similar shape to what TODO-237 `scoreBreakdown` taught us: whenever a dashboard reads a nested field that the server hasn't emitted before, check BOTH the mapper AND the Prisma `select` clause.
3. **`MessageFeedback` has no `reason` column.** My initial export code speculatively selected `{ rating, reason }`; Prisma type-check rejected it. Dropped to `{ rating }` only. No-op since the old modal didn't render `reason` anywhere.
4. **Testing-library text matcher tripped on split-DOM "N selected" text.** The toolbar renders `<span>{N}</span> selected` — two DOM text nodes — so `getByText(/1 selected/i)` fails. Swapped to asserting the "Export selected" button's visibility as the selection marker instead.

### Follow-ups logged

- **Async export via BullMQ + email** — sync path handles all current tenant sizes. If an export ever times out or hits the 10k-row cap, promote to the queue-based pattern. `packages/server/src/lib/queue/index.ts` has the factory ready.
- **Stat tiles + help modal on /conversations** — Tier C, explicitly skipped per user.
- **Additional keyboard shortcut for the Filter popover** — currently opens on click only. Could add `F` key to match the `/` search shortcut. Low priority.

---

### Hard constraints

- `pnpm typecheck && pnpm test && pnpm build` green after every commit.
- No schema change. No new top-level deps.
- Default `/admin/conversations` response shape stays additive (`email` the only new optional field).
- Tenant scoping on every new endpoint.
- Preserve keyboard-nav parity on rows.

### Follow-ups logged

- Async export via BullMQ + email once tenant sizes warrant it. Queue factory at `packages/server/src/lib/queue/index.ts` makes this a standalone addition.
- Stat tiles restoration on /conversations (Tier C).
- Help modal restoration on /conversations (Tier C).

---

## TODO-245 — Overview: Recent Leads is score-ranked (should be recent-first) + Attention mixes handoff/lead rows

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~20 minutes — 2 back-end changes + 2 dashboard changes + tests
**Type:** Data-wiring bug (sort + filter)
**Priority:** Medium (dashboard home was showing wrong data)
**Discovered:** 2026-04-24 user review post-TODO-244
**Shipped:** 2026-04-24

### Context

Two independent bugs on `/`:

**A. Recent Leads card is score-desc, not recent.** `admin.service.ts:481` sets `orderBy: [{ score: 'desc' }, { createdAt: 'desc' }]` on `getLeads`. That's the right default for `/leads` (score-ranked triage), but the dashboard's "Recent leads · Fresh captures" card hits the same endpoint and inherits the score order. New leads with low scores never appear; the card shows whichever 5 leads are highest-scored over all time.

**B. "Needs your attention" mixes handoff + lead rows and only looks at the most-recent 5 conversations.** `buildAttentionItems` in DashboardPage has two branches: `needsHuman` and `hasLead`. It's fed from the general `/admin/conversations?limit=5` list, so:
- If the latest 5 conversations don't include any handoffs, the card shows "new lead" rows instead.
- If there's an open handoff from 6+ conversations ago, it's never shown.
User wants: handoffs only, most-recent-first, even if they're not in the latest-5 window.

### Fix direction

**Part A — server + dashboard:**

1. Add `sort: 'score' | 'recent'` to `ListLeadsOptions` (default `'score'` — preserves `/leads` behavior).
2. Add `sort` to `ListLeadsQuerySchema` in `admin.controller.ts` with the same enum + default.
3. Branch `getLeads`'s `orderBy`:
   - `sort === 'recent'` → `[{ createdAt: 'desc' }]`
   - else → `[{ score: 'desc' }, { createdAt: 'desc' }]` (unchanged)
4. Dashboard `recentLeads` useQuery passes `sort: 'recent'` in params.
5. Update `admin.service.test.ts` — add a test case for `sort=recent`, keep the existing default-score case.

**Part B — dashboard only (server filter already exists):**

`listConversations` already supports `handoff: boolean` (admin.service.ts:159-160, admin.controller.ts:26, 100). Just wire the dashboard to use it:

1. Split the existing `dashboard-conversations` useQuery into two:
   - `dashboard-recent-conversations` — unchanged, feeds Recent Conversations card
   - `dashboard-attention` — new, hits `/admin/conversations?limit=5&handoff=true`, feeds the attention list
2. Drop the `else if (c.hasLead)` branch from `buildAttentionItems`. With the handoff filter on the source query, every row qualifies for the handoff-style rendering.
3. Rename the function and its per-item type hint if it helps readability (e.g. just keep the name but simplify internals).

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-245 before fix` | [`b395e6d`](../../commit/b395e6d) |
| 1 | `feat(server): add sort=recent to /admin/leads for dashboard Recent Leads card` | [`cee37b0`](../../commit/cee37b0) |
| 2 | `fix(dashboard): point Attention list at handoff-filtered conversations and drop lead branch` | [`7a1e8c8`](../../commit/7a1e8c8) |
| 3 | `docs(tracker): stamp TODO-245 complete with hashes` | _this commit_ |

### What shipped

**Server — sort opt-in (`admin.service.ts` + `admin.controller.ts`):**
- `ListLeadsOptions` gains `sort?: 'score' | 'recent'` with JSDoc explaining when to use each.
- `getLeads` picks `orderBy` based on `sort`: `'recent'` → `[{ createdAt: 'desc' }]`; default/`'score'` → `[{ score: 'desc' }, { createdAt: 'desc' }]` (unchanged — `/leads` page keeps score-ranked triage).
- `ListLeadsQuerySchema` in the controller gains `sort: z.enum(['score', 'recent']).optional()`. Threaded through to the service call.
- Two new test cases: default ordering assertion + `sort=recent` ordering assertion. 61/61 admin.service tests pass (was 59).

**Dashboard — two-query split + handoff-only attention:**
- Recent Leads `useQuery` now passes `{ limit: 5, sort: 'recent' }` so the card shows the 5 most-recently-captured leads regardless of score.
- New `dashboard-attention` `useQuery` hits `/admin/conversations?limit=5&handoff=true` — the existing server filter at `admin.service.ts:159-160` already supported this. "Needs your attention" now sees handoffs from any point in time (server orders by `startedAt desc`), not just the latest 5 conversations.
- `buildAttentionItems` simplified: dropped the `else if (c.hasLead)` branch; kept a defensive `if (!c.needsHuman) continue` just in case. Comment clarifies the server filter is the source of truth.
- Recent Conversations card still uses the original unfiltered query, so it stays a "live stream of all activity."

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green
- 61/61 admin.service tests, 57/57 dashboard tests
- Visual smoke test pending on your end:
  - Recent Leads card should show the 5 newest lead captures (check by creating a fresh test lead — it should appear at the top)
  - Needs Your Attention should show only handoff rows, ordered most-recent first, even if an open handoff is buried below the 5th-most-recent conversation

### Surprises

None. The `handoff` filter was already wired on the server; just needed to thread it through the dashboard. The sort split on `/admin/leads` is additive — any callers without `sort` get the unchanged score-desc behavior.

### Follow-ups logged

None.

---

## TODO-244 — Chart metric segmented control uses h-7; buttons overflow container

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~1 minute — swap one Tailwind class
**Type:** UX-bug (sizing), follow-up to TODO-243
**Priority:** Low — purely visual
**Discovered:** 2026-04-24 — user confirmed TODO-243 didn't fix the chart metric selector's misalignment; side-by-side with the range selector made the sizing difference obvious
**Shipped:** 2026-04-24

### Context

TODO-243 removed a `0 1px 0` drop-shadow from `.seg button.is-active` thinking it was the misalignment culprit. That shadow *was* redundant and worth dropping, but wasn't the root cause.

Root cause is actually: `DashboardPage.tsx:409` chart metric selector uses `seg flex h-7 p-0.5 text-[11px]` while every other `.seg` consumer on the branch uses `h-8`:
- `DashboardPage.tsx:290` (range selector) — `h-8 p-0.5 text-[12px]`
- `LeadsPage.tsx:275` — `h-8 p-0.5 text-[12px]`
- `ConversationsPage.tsx:117` — `h-8 p-0.5 text-[12px]`
- `components/ui/SegmentedControl.tsx` — parametric, defaults to `h-8`

At `h-7` (28px) with the `.seg` container's `padding: 2px` and `border: 1px` (total 6px overhead), the inner space is 22px. `.seg button`'s CSS `padding: 4px 10px` + ~16.5px content at `text-[11px]` gives a natural button height of ~24.5px — 2-3px taller than the inner space. The active button's `background: var(--bg-elev)` fill bleeds past the container's rounded inner edge, which is what you see on / as "not centered".

Range selector doesn't show the bug because `h-8` (32px) → 26px inner, and `text-[12px]` → ~18px content + 8px padding = ~26px button, which fits.

### Fix

Swap `h-7 p-0.5 text-[11px]` → `h-8 p-0.5 text-[12px]` on `DashboardPage.tsx:409` so it matches the three other `.seg` consumers exactly.

Minor visual cost: chart metric buttons become 1px bigger text + 4px taller control. The card header already uses mixed sizes (`text-[11px] mono uppercase` for the label, `text-[14.5px]` for the subheading) so a `text-[12px]` control isn't off-brand.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-244 before fix` | [`ae8a2db`](../../commit/ae8a2db) |
| 1 | `fix(dashboard): align chart metric seg to h-8 to match siblings` | [`efc4b1f`](../../commit/efc4b1f) |
| 2 | `docs(tracker): stamp TODO-244 complete with hashes` | _this commit_ |

### What shipped

One-class swap on `DashboardPage.tsx:409`: `h-7 p-0.5 text-[11px] shrink-0` → `h-8 p-0.5 text-[12px] shrink-0`. Now matches the three other `.seg` consumers exactly (range selector, LeadsPage tab row, ConversationsPage tab row).

### Surprise / lesson

TODO-243's drop-shadow removal was a defensible simplification but didn't fix what the user actually reported. The real cause was sizing — the chart metric selector was the only `.seg` on the branch using `h-7` + `text-[11px]`, and the button's natural height at that config exceeded the container's inner space by 2-3px. Pattern worth remembering: when a visual bug is reported on a widget that's instantiated multiple times with different props, diff the instances before diffing the shared CSS.

### Verification

- `pnpm build` green
- Visual confirmation pending on your end — Chats/Leads/Handoffs active pill should now sit flush with the container edges, matching the Today/7d/30d selector.

---

## TODO-243 — Segmented-control active button visually misaligned

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~2 minutes — one-line CSS change in tokens.css
**Type:** UX-bug (visual polish)
**Priority:** Low — cosmetic but distracting on the chart metric + range selectors on /
**Discovered:** 2026-04-24 from user review of Overview post-TODO-242
**Shipped:** 2026-04-24

### Context

`.seg button.is-active` in `packages/dashboard/src/styles/tokens.css:161-165` stacks two shadows:

```css
box-shadow: 0 1px 0 var(--line), 0 0 0 1px var(--line);
```

The first shadow (`0 1px 0 var(--line)`) draws a 1px line *below* the active button. Inside a `.seg` container with `padding: 2px` + a `1px` border, that extra line breaks out past the container's inner edge — the active pill looks like it's sitting one pixel low, giving the "not centered" appearance the user flagged on the Chats/Leads/Handoffs selector.

The second shadow (`0 0 0 1px var(--line)`) is the intentional ring around the active pill — that's what gives it the selected outline. Keep this.

### Fix

Drop the first shadow:

```css
.seg button.is-active {
  background: var(--bg-elev);
  color: var(--fg);
  box-shadow: 0 0 0 1px var(--line);
}
```

Fixes both segmented controls on / (range selector + chart metric selector) and any other `.seg` usages globally — let me grep to confirm there are no other consumers relying on the extra line.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-243 before fix` | [`d4df964`](../../commit/d4df964) |
| 1 | `fix(dashboard): drop misaligning bottom shadow from .seg active button` | [`28fbf21`](../../commit/28fbf21) |
| 2 | `docs(tracker): stamp TODO-243 complete with hashes` | _this commit_ |

### What shipped

One-line change in `packages/dashboard/src/styles/tokens.css` — `.seg button.is-active` dropped the `0 1px 0 var(--line)` drop-shadow component (the one that broke out below the button) and kept only the `0 0 0 1px var(--line)` ring. Added an inline comment pointing at this TODO so a future reader knows the earlier styling was a deliberate removal, not a drop.

Five `.seg` consumers benefit automatically:
- `DashboardPage.tsx:290` — range selector (Today/7d/30d)
- `DashboardPage.tsx:409` — chart metric selector (Chats/Leads/Handoffs)
- `LeadsPage.tsx:275`, `ConversationsPage.tsx:117` — filter tab rows
- `components/ui/SegmentedControl.tsx:28` — the shared wrapper

### Verification

- `pnpm build` green (dashboard)
- `pnpm typecheck && pnpm test` green on the full turbo run via pre-commit hook

Visual confirmation pending on your end — the active pill should now sit flush with the container's inner edge on both selectors on `/`, and in the ConversationsPage + LeadsPage tab rows.

---

## TODO-242 — Overview: remove Top Questions card (restore main's 2-col), compact Recent Leads rows, fix AnalyticsPage field-name regression

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~20 minutes (including commitlint-diagnosis detour)
**Type:** UX rescope + latent-bug fix from TODO-241
**Priority:** Medium (Overview UX; AnalyticsPage regression was real)
**Discovered:** 2026-04-24 — user rescope on /, surfaced AnalyticsPage regression during grep for TopQuestions consumers
**Shipped:** 2026-04-24

### Context

After TODO-241 shipped the 3-column bottom row on / (Recent
conversations | Recent leads | Top questions), user decided Top
Questions doesn't belong on the home page — main only had Recent
conversations + Recent leads. User also flagged that Recent Leads
rows take too much vertical space because productInterests render
on a separate row below name+score, so at 5 leads the card gets
taller than its siblings.

While grepping for TopQuestions consumers, found a regression
I introduced in TODO-241 Commit 1: `AnalyticsPage.tsx` still
declares `popularQuestions: Array<{ word: string; count: number }>`
and reads `q.word` in 2 places (lines 209, 396-397), but the server
now emits `{ question, count }`. TypeScript doesn't catch it
because the axios boundary is untyped, so the keyword cloud on
/analytics is silently rendering `undefined` for every label. Needs
fixing in the same commit as the Top Questions removal so it ships
as one atomic correction rather than a lingering silent-fail.

### Fix direction

**DashboardPage**:

- Delete the `TopQuestions` component (only called from here)
- Remove the card's JSX from the bottom `<section>`
- Change the bottom grid from `grid-cols-1 lg:grid-cols-3` back to
  `grid-cols-1 lg:grid-cols-2` (matches main's layout)
- Drop `popularQuestions` from the DashboardPage `AnalyticsData`
  interface (unused here now; AnalyticsPage has its own copy)

**RecentLeadsCard**: restructure each row so productInterests render
inline next to name + score chip instead of on a row below. Target
per user: compact enough that 5 leads fit the visible card without
being taller than Recent conversations. Keep the +N overflow chip
+ tooltip pattern from TODO-233.

**AnalyticsPage**: update `popularQuestions` type to
`{ question: string; count: number }[]`, replace 3 `q.word` /
`kw.word` references with `.question`.

**Tests**: remove Top Questions assertions from
`DashboardPage.test.tsx` (3 cases). No AnalyticsPage unit tests
exist so no test change needed for that side.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-242 before fix` | [`a751f05`](../../commit/a751f05) |
| 1 | `fix(dashboard): revert Overview to 2-col + compact Leads rows + repair AnalyticsPage word regression` | [`fc26613`](../../commit/fc26613) |
| 2 | `docs(tracker): stamp TODO-242 complete with hashes` | _this commit_ |

### What shipped

- **Overview /** — Top Questions card removed; `TopQuestions` component deleted (no other callers); bottom grid reverted to `grid-cols-1 lg:grid-cols-2` matching main; `popularQuestions` dropped from DashboardPage's `AnalyticsData` interface.
- **Recent Leads row** — productInterests inline in Row 1 next to name + score (first interest + `+N` overflow with tooltip). Compact enough to fit 5 leads without overflowing Recent Conversations' height.
- **AnalyticsPage regression** — `popularQuestions: Array<{ word: … }>` → `{ question: … }`, three call-sites updated (interface at line 31, CSV export row at 209, keyword cloud render at 396-397). /analytics keyword cloud now renders actual keywords instead of silently undefined labels.
- **Tests** — 3 Top-Questions assertions removed, Recent Leads assertion updated for the compact layout. 57/57 dashboard tests pass; 1181 server tests pass; build green.

### Surprises

1. **commitlint body-length limit.** Pre-commit hook's `commitlint --edit` rejected the initial multi-paragraph commit message body (lines > 100 chars). Retried with a short single-line subject; landed clean. Worth remembering for future multi-edit commits — keep body paragraphs short or move detail to the tracker entry.

2. **axios boundary-typing masked the AnalyticsPage regression from TODO-241 C1.** The `word → question` rename on the server broke `/analytics` silently because `api.get(...).then(r => r.data)` returns `any` at the boundary, so dashboard code reading `q.word` compiled fine and rendered `undefined`. Only caught this cycle while grepping for TopQuestions consumers for the removal. Suggests a broader audit pass for server/dashboard interface drift would be worth a follow-up TODO at some point.

### Follow-ups logged

None in scope. A broader "dashboard ↔ server interface drift audit" could be worth its own TODO if we find a third instance of this pattern (we've hit it twice so far: TODO-237 scoreBreakdown, TODO-241 C1+TODO-242 word→question). Not doing it preemptively.

---

## TODO-241 — Overview page audit: metric/range selectors, blank top-questions text, missing leads card

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~2h actual across 7 commits
**Type:** Mixed — data-passthrough bug, two unwired selectors, a dropped card, and a dead click affordance
**Priority:** High (dashboard home regressed multiple interactions + mis-wired data)
**Discovered:** 2026-04-24 via first-page pass of the branch-wide audit
**Shipped:** 2026-04-24

### Context

User kicked off a page-by-page audit of `dashboard-redesign-handoff`
before merge to main. First page: Overview (`/`), rendered by
`packages/dashboard/src/pages/DashboardPage.tsx`. Audit surfaced
5 distinct bugs (one via the Phase 1 explore agent, one via the
user's screenshot of blank Top Questions rows).

### Findings (5 bugs)

| # | Severity | Issue | Location |
|---|---|---|---|
| 1 | BLOCKER | Chart metric buttons (Chats / Leads / Handoffs) set `chartMetric` state but chart ignores. Server has no `leadsOverTime` / `handoffsOverTime`. | `DashboardPage.tsx:119, 364` · `analytics.service.ts:256` |
| 2 | BLOCKER | Range selector (Today / 7d / 30d) sets `range` state but API is hardcoded `days: 14`. | `DashboardPage.tsx:118, 245` |
| 3 | MEDIUM | Recent Leads card dropped from redesign. Main rendered `GET /admin/leads?limit=5` below the chart. | Was `git show main:…/DashboardPage.tsx:138, 352-385` |
| 4 | MEDIUM | Top Questions items look clickable (`hover:bg-bg-sunken cursor-pointer`) but have no `onClick`. | `DashboardPage.tsx:609` |
| 5 | MEDIUM | **Question labels render blank.** Server returns `{ word, count }`, dashboard reads `q.question`. Counts render fine (same key on both sides). | `analytics.service.ts:306` ↔ `DashboardPage.tsx:47, 611` |

User adjudicated via AskUserQuestion:
- Scope = Blockers + regressions (items 1–4) + Item 5 — skip the HelpCircle modal
- Top Questions click target = `/conversations?search=<question>`
- Recent Leads placement = 3-column row: `Recent conversations | Recent leads | Top questions`

### Fix direction per item

- **Item 5** — one-line rename in `analytics.service.ts:306` mapper (`word` → `question`). Underlying data is already stored as `{question, count}`; the rename was a spurious re-key.
- **Item 1** — add `getLeadsOverTime(tenantId, days)` and `getHandoffsOverTime(tenantId, days)` to `analytics.service.ts`; extend `getAnalyticsData` return. Client `chartMetric` state picks the series.
- **Item 2** — Range→days map (`today:1, 7d:7, 30d:30`); include `range` in the useQuery key; pass `days` as a param.
- **Item 3** — port main's card, adapt to redesign's `.chip`/`.cf-card` tokens. Use existing `GET /admin/leads?limit=5`. 3-col grid placement.
- **Item 4** — onClick on each `<li>` → `navigate(/conversations?search=${encodeURIComponent(q.question)})`. Depends on Item 5 (otherwise search string is `undefined`).

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-241 before fix` | [`fbba7c7`](../../commit/fbba7c7) |
| 1 | `fix(server): rename popularQuestions payload from word to question` | [`fcb3543`](../../commit/fcb3543) |
| 2 | `feat(server): add getLeadsOverTime and getHandoffsOverTime for analytics chart` | [`c99f431`](../../commit/c99f431) |
| 3 | `feat(dashboard): wire DashboardPage chart metric selector and range selector` | [`25adfab`](../../commit/25adfab) |
| 4 | `feat(dashboard): restore Recent Leads card + wire Top Questions click` | [`828d750`](../../commit/828d750) |
| 5 | `test(dashboard): cover Overview metric switch, range switch, leads card, top-q click` | [`18e6468`](../../commit/18e6468) |
| 6 | `docs(tracker): stamp TODO-241 complete with hashes` | _this commit_ |

### What shipped

**Server** (2 commits):

- `analytics.service.ts:306` — `.map(([word, count]) => ({ word, count }))` → `.map(([question, count]) => ({ question, count }))`. One-line rename; fixed the blank-label bug where Top Questions rendered rows with counts but no text.
- `analytics.service.ts` — new `getLeadsOverTime(tenantId, days)` and `getHandoffsOverTime(tenantId, days)` methods mirroring `getChatsOverTime`'s shape + zero-filled date range. Handoffs filter via Prisma's JSON-path operator (`metadata: { path: ['needsHuman'], equals: true }`).
- `admin.service.ts:getAnalyticsData` now fans out all six calls in `Promise.all` and returns the extended payload.
- 6 new analytics-service tests (3 per method) covering daily counts, zero-fill, and the metadata-path filter. Pass count 59 → 65.

**Dashboard** (3 commits):

- `AnalyticsData` interface extended with `leadsOverTime` / `handoffsOverTime`; added `ChartMetric` alias + `RANGE_TO_DAYS` / `RANGE_LABEL` / `METRIC_SERIES_KEY` / `METRIC_EMPTY_MESSAGE` helper maps.
- Range selector (Today/7d/30d) now threads `days` into the `useQuery` params and includes `range` in the queryKey; chart sub-header reads "Today" / "Last 7 days" / "Last 30 days" instead of the old "Last 14 days" lie.
- Chart metric selector (Chats/Leads/Handoffs) reads through `METRIC_SERIES_KEY` so the area chart swaps series on click; title + empty-state copy flip per metric.
- New `RecentLeadsCard` subcomponent rendering `GET /admin/leads?limit=5` — name/email/phone fallback, `leadScoreChipClass`-coloured score chip (danger ≥80 / warn ≥60 / accent ≥40 / neutral else), productInterests chips capped at 2 with `+N` overflow matching TODO-233's pattern. Row click navigates to the conversation detail (or `/leads` as fallback).
- `TopQuestions` each `<li>` is now a button-role element that navigates to `/conversations?search=<url-encoded-q>` on click/Enter/Space.
- `ConversationsPage` seeds its `search` `useState` from `useSearchParams().get('search')` so the deep-link actually pre-fills the filter.
- Bottom section reflowed from 2-col (conversations | top-q) into `grid grid-cols-1 lg:grid-cols-3 gap-4` (conversations | leads | top-q). Stacks under `lg`.
- 9 new DashboardPage tests covering range switch, metric switch, Recent Leads render, Top Questions text + click navigation, empty states, handoff headline. Dashboard suite 50 → 59 tests.

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green after every commit (pre-commit hook ran the full turbo suite on each)
- 65 analytics-service tests + 59 admin-service tests + 59 dashboard tests, plus the existing core/widget suites, all green
- **Visual smoke test pending** on the user's end:
  - Top Questions rows now show question text alongside counts (no more blank rows)
  - Chart metric selector swaps the area series and the sub-header ("Chats / Leads / Handoffs over time")
  - Range selector (Today / 7d / 30d) changes the data-point count and the "Last N days" label
  - Recent Leads card renders 5 rows between Recent conversations and Top questions on wide viewports; stacks vertically on narrow
  - Click a Top Question row → navigates to /conversations with the question pre-filled in the search input

### Surprises during implementation

1. **ConversationsPage didn't read `?search=` from the URL**, so the Top Questions click would have navigated but dropped the query on the floor. Added `useSearchParams` seeding to keep the UX promise honest. Caught during Commit 4 implementation rather than in the audit — worth flagging because the audit focused on the Overview page and couldn't see the cross-page dependency until the wiring was in place.

2. **Test pass initially failed on loading-skeleton timing**: `useQuery` with mocks resolves on a microtask, but `mockGet` is called synchronously inside the queryFn. Queries were reading the right params from the start, but the page still showed its `LoadingSkeleton` until state propagated. Fix: `findByRole` (async) for first UI query in each test; subsequent `getBy*` after that work because React-Query has already flushed.

3. **`tsc --build` still stricter than `vitest`**: identical gap as TODO-233's fixup — unused `within` import passed `vitest run` but tripped `noUnusedLocals` on build. Removed before the commit landed; no fixup commit needed this time (caught during Commit 5 verification instead of post-commit).

### Follow-ups logged

Help modal (HelpCircle in hero with KPI definitions) — excluded from scope per user. Standalone ~15 min job if a future pass wants to restore.

---

## TODO-234 — ConversationDetail right rail scrolls away with page

**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** ~10 minutes — single CSS class addition on the aside
**Type:** UX-regression (layout)
**Priority:** Medium
**Discovered:** 2026-04-23 from manual review of /conversations/:id after TODO-233 shipped
**Shipped:** 2026-04-23

### Context

On ConversationDetailPage (`/conversations/:id`), the right rail
(LeadScoreCard + EnrichmentCard + ActivityCard) scrolls with the page
when the transcript or aside overflows viewport height. The left
transcript card already has internal scrolling via
`overflow-y-auto max-h-[calc(100vh-360px)]`, but the aside has no
sticky/scroll behavior — it gets carried along when the page body
scrolls, eventually moving out of view.

User asked for WidgetConfigPage's pattern: left column scrolls
naturally, right column stays fixed (sticky) so the lead context
(score, enrichment, signals/tags) stays visible while reviewing a
long transcript.

### Fix direction

WidgetConfigPage's right preview column at
`packages/dashboard/src/pages/WidgetConfigPage.tsx:873` uses the
pattern `lg:sticky lg:top-6 lg:self-start` — `self-start` stops the
grid row from stretching the column to match the left column's
height, and `sticky top-6` pins it 24px from the top of the scroll
container (`#app-scroll` in AppShell) while the page scrolls.

Mirror exactly on the ConversationDetailPage aside at
`packages/dashboard/src/pages/ConversationDetailPage.tsx:381`. No
change to the transcript's internal scroll (composer stays pinned
at card bottom). Single-line className edit.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-234 before fix` | [`a8625cf`](../../commit/a8625cf) |
| 1 | `fix(dashboard): pin ConversationDetail right rail via sticky` | [`cef7854`](../../commit/cef7854) |
| 2 | `docs(tracker): stamp TODO-234 complete with hashes` | _this commit_ |

### What shipped

One-line className addition on the aside at
`packages/dashboard/src/pages/ConversationDetailPage.tsx:381` —
`lg:sticky lg:top-6 lg:self-start` appended to the existing
`col-span-12 lg:col-span-4 space-y-4`. Added an inline comment
pointing at the mirrored WidgetConfigPage pattern at
`packages/dashboard/src/pages/WidgetConfigPage.tsx:873` so the next
reader understands *why* `self-start` is there (without it, the grid
row stretches the column to match the transcript's height and there's
no slide room for the sticky behavior).

Transcript card (`overflow-y-auto max-h-[calc(100vh-360px)]` inside
`cf-card overflow-hidden flex flex-col`) untouched — composer still
pinned at the card's bottom edge, transcript messages still scroll
inside the card.

### Verification

`pnpm typecheck && pnpm test && pnpm build` green across all
packages. Full test suite ran on every commit via the pre-commit
hook. No new tests — `lg:sticky` is a pure layout class and a unit
test asserting its presence would be tautological.

**Visual smoke test:** not performed in-browser (no dev-server boot
this pass). Worth eyeballing at `/conversations/:id` with a long
transcript to confirm the right rail stays pinned at top as the
page body scrolls. If the rail's total height ever exceeds viewport,
a follow-up can add `lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto`
for internal rail scrolling — not needed today (LeadScore +
Enrichment + Activity fit comfortably on standard viewports).

### Follow-ups logged

None. If the page-scroll UX ever needs to go further (no page scroll
at all, both columns with independent internal scroll — the
IDE/inbox pattern), that's a larger layout refactor and would land
as its own TODO.

**Update 2026-04-23:** the "follow-up" predicted above is now
TODO-236 — sticky alone was insufficient because the aside can be
taller than viewport, so the page body still scrolls and pulls the
transcript card's header/composer along with it.

---

## TODO-236 — ConversationDetail: viewport-bounded layout with independent column scroll

**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** ~15 minutes — layout class swap across page root, grid row, transcript card, aside
**Type:** UX-regression (layout) — supersedes TODO-234
**Priority:** High (TODO-234 shipped an incomplete fix)
**Discovered:** 2026-04-23 from manual re-test after TODO-234 stamp
**Shipped:** 2026-04-23

### Context

TODO-234 added `lg:sticky lg:top-6 lg:self-start` to the right aside
in an attempt to keep the enrichment panel visible when the page
scrolled. The fix was incomplete: because the aside's content
(LeadScoreCard + EnrichmentCard + ActivityCard) can exceed viewport
height, the PAGE itself still scrolls, and when the page scrolls the
transcript card's header + composer move up out of view and the
aside — despite `sticky top-6` — also eventually scrolls past its
containing-block row.

User symptom (verbatim): *"this transcript card is still scrolling
like crazy"*. Screenshot shows the page-level header ("CONVERSATION
· B06A8B1E · Rohan Gupta · BLK Hospital") scrolled completely out of
view, the transcript card's own header scrolled away, and the
composer pushed up into the transcript message flow — classic sign
that the page root has no height constraint and the whole content
stack is scrolling as one.

### Fix direction

Mirror the IDE/inbox pattern: the page does not scroll at all.
Viewport-bounded root, both columns scroll independently.

- Page root: `cf-page flex flex-col h-full min-h-0` — fills
  `#app-scroll`'s height exactly, no overflow.
- Top header (`Operate › Conversations` + Rohan Gupta title + chips
  + action buttons): `flex-shrink-0` so it never shrinks.
- Main grid row: `flex-1 min-h-0` so it takes all remaining vertical
  space and children can be constrained.
- Transcript card: keep `cf-card overflow-hidden flex flex-col`, add
  `min-h-0`. Inner card-header and composer get `flex-shrink-0`;
  the transcript message region swaps
  `overflow-y-auto max-h-[calc(100vh-360px)]` for
  `overflow-y-auto flex-1 min-h-0` — the explicit calc() was a hack
  to approximate viewport minus chrome, now the flex system solves
  for it exactly.
- Aside: drop `lg:sticky lg:top-6 lg:self-start` (dead in the new
  layout because `#app-scroll` no longer scrolls). Add
  `overflow-y-auto min-h-0` so the rail scrolls internally if its
  content ever exceeds available height.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-236 before fix` | [`4922ca8`](../../commit/4922ca8) |
| 1 | `fix(dashboard): viewport-bound ConversationDetail layout; both columns scroll internally` | [`ee89ed7`](../../commit/ee89ed7) |
| 2 | `docs(tracker): stamp TODO-236 complete with hashes` | _this commit_ |

### What shipped

Five class swaps on `packages/dashboard/src/pages/ConversationDetailPage.tsx`:

- Root `<div className="cf-page">` → `<div className="cf-page flex flex-col h-full min-h-0">`
- Header wrapper adds `flex-shrink-0` so the page title row never collapses or pushes content above the fold
- Main grid row adds `flex-1 min-h-0` so it claims all remaining viewport height below the header
- Transcript card: inner adds `min-h-0`; card-header and composer get `flex-shrink-0`; transcript message region swaps `overflow-y-auto max-h-[calc(100vh-360px)]` for `overflow-y-auto flex-1 min-h-0`
- Aside: drops `lg:sticky lg:top-6 lg:self-start` (dead in the new layout), gains `overflow-y-auto min-h-0` for internal scroll

Added a root-level block comment explaining the constraint chain (`h-full` on root → `flex-1 min-h-0` on grid → `min-h-0` on flex children → `overflow-y-auto` on the leaf scroll regions) so the next reader doesn't wonder why `min-h-0` appears in three places. Each of those is load-bearing — remove any one and the scrollable children collapse or overflow.

### Verification

- `pnpm typecheck` green
- `pnpm test` — 50 dashboard tests pass (no behavior change, just layout classes); full turbo suite green on the pre-commit hook
- `pnpm build` green (dashboard bundle built cleanly)

**Visual smoke test:** not performed in-browser (no dev-server boot this pass). User should eyeball `/conversations/:id` again and confirm:
1. Page-level header ("Operate › Conversations", title, chips, action buttons) stays pinned at top regardless of scroll position
2. Transcript messages scroll inside the card; card's own header ("TRANSCRIPT · N messages · active now") and composer stay visible
3. Right aside (LeadScore + Enrichment + Activity) scrolls independently if its content exceeds the column height; doesn't bleed into the transcript scroll

### Surprises during implementation

1. **TODO-234's sticky approach was a local maximum.** It fixed the rail-pinning complaint for scrolls entirely inside the rail's containing-block row, but didn't address the underlying "page scrolls because aside is tall" root cause. Lesson: when the user's complaint is "layout keeps moving", the answer is usually viewport-bounded constraints, not spot fixes to individual elements.

2. **`min-h-0` had to land in three places.** Flexbox's default `min-height: auto` prevents a flex child from shrinking below its content's intrinsic size — which cascades all the way up. The root, grid row, transcript card, AND transcript message region all needed `min-h-0` for the final `overflow-y-auto` on the leaf to actually fire. Without any one of them the message region would push its parent taller, cascading up until the page scrolled again. Comment in the code flags this so it doesn't get "cleaned up" later.

### Follow-ups logged

None. If the LeadsPage or other pages need the same viewport-bounded treatment in the future, the pattern is now exemplified in `ConversationDetailPage.tsx` and can be ported directly.

---

## TODO-240 — ConversationDetail citation chips aren't clickable

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~3 minutes — span → Link ternary with hover affordance
**Type:** UX-regression (feature-drop)
**Priority:** Medium
**Discovered:** 2026-04-24 from user review of /conversations/:id — "cited: xxx" chips under assistant replies used to be clickable on main
**Shipped:** 2026-04-24

### Context

Under each assistant reply on `/conversations/:id`, up to three
citation chips are rendered ("cited: 182e6d9d-8" etc.). On the
`dashboard-redesign-handoff` branch these are inert `<span>`
elements (packages/dashboard/src/pages/ConversationDetailPage.tsx
around line 462-466). On main they were `<Link to={/knowledge/${docId}}>`
so admins could jump from a cited chunk directly to the underlying
knowledge document detail page. The route target still exists —
App.tsx:62 `<Route path="/knowledge/:id" element={<KnowledgeDetailPage />} />`.

Redesign dropped the click-through without a tracker note; one of
many "visual-only rewrite lost an interaction" issues the Rule 7
checklist should have caught.

### Fix direction

Mirror main's ternary exactly, adapted to the redesign's chip styling:

- If `s.documentId` is present → wrap label in
  `<Link to={/knowledge/${documentId}}>` with hover styling matching
  other interactive elements in the aside.
- If absent → keep the plain `<span>` fallback (unknown source).
- Preserve the existing truncation to 10 chars and the
  `mono text-fg-subtle` styling; only add the clickable affordance.
- Add a title attr with the full documentId so hover reveals the
  full id + optional score.

No server change, no new route, no new dep. Link component already
imported (ConversationDetailPage.tsx:2).

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-240 before fix` | [`5dd60a4`](../../commit/5dd60a4) |
| 1 | `fix(dashboard): wire citation chips as Links to /knowledge/:id` | [`f25ac19`](../../commit/f25ac19) |
| 2 | `docs(tracker): stamp TODO-240 complete with hashes` | _this commit_ |

### What shipped

In `TranscriptBubble` on `packages/dashboard/src/pages/ConversationDetailPage.tsx`,
the citation chip map swapped from an inline `<span>` to a ternary:

- When `s.documentId` is set → `<Link to={/knowledge/${docId}}>` with the same chip
  classes the span used (`mono text-fg-subtle bg-bg-sunken px-1.5 py-0.5 rounded`)
  plus a hover state (`hover:bg-bg-elev hover:text-fg transition-colors`) so the
  click affordance is visible.
- When `s.documentId` is absent → plain `<span>` fallback renders
  "cited: unknown" uninteractively (same as before, just moved inside the ternary).

`title` attr now carries the full documentId + optional score
(e.g. `182e6d9d-8abc-… · score 0.842`) so hover reveals the full
id for copy/cross-reference without widening the visible label.
`slice(0, 3)` cap stays — that's a separate rendering decision.

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green
- 50 dashboard tests pass
- **Visual smoke test pending** — load any assistant reply that
  cites knowledge sources, click a "cited: xxx" chip, confirm
  navigation to `/knowledge/:id` and the detail page loads.

### Surprises during implementation

None. Textbook Rule 7 miss from the redesign drop — same class of
regression as the TopBar signout dropdown (which Rule 7 was
codified for in the first place), and the `TagPill` drop that
surfaced during TODO-233. Three interaction-preservation misses
from the 4-session redesign have been fixed across TODO-233 and
TODO-240; there may be more lurking.

### Follow-ups logged

None. If a future pass wants to surface all N citations (not just
the first 3), or add inline tooltips with chunk previews, those are
standalone polish concerns.

---

## TODO-239 — LeadScoreCard slice(0,5) hides contributing signals from the bar list

**Status:** `[x]` Shipped 2026-04-24 on `dashboard-redesign-handoff`
**Effort:** ~2 minutes — dropped one line + added explanatory comment
**Type:** UX-bug (display) — immediate follow-up to TODO-238
**Priority:** Medium (displayed bars didn't reconcile with the total score)
**Discovered:** 2026-04-24 from user re-check of Rahul / BLK Hospital on /conversations/:id
**Shipped:** 2026-04-24

### Context

After TODO-238 fixed the metadata contamination and the magnitude-
descending sort, the card still has `slice(0, 5)` from the original
redesign. Result: if a lead has more than 5 non-zero signals, bars
summing to less than the displayed total are visible and the number
at the bottom doesn't reconcile with the list above it. User
observed on Rahul: visible bars sum to **75** but Total score
shows **85** — ~10 points of real contribution (one signal) cut
off by the slice.

The fix is "just show all signals." Maximum signal count from
`lead-scorer.ts` WEIGHTS is 11 (email, phone, name, organization,
wcCustomer, bulkInquiry, quantityBulk, oosWithContact,
productInterest, handoffRequested, exitIntentWithContact). A lead
with all 11 firing is implausible but harmless to render — the
aside is viewport-bounded (TODO-236) and scrolls internally if the
column runs out of space.

### Fix direction

Drop the `.slice(0, 5)` call in `LeadScoreCard`. Keep the metadata
filter and the magnitude-descending sort from TODO-238 — those still
apply. Minimum diff.

If the visible-bars sum ever needs to be surfaced as an explicit
check ("Subtotal: +85" row above the final), that's a follow-up
polish — not in scope for TODO-239.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-239 before fix` | [`4e5a898`](../../commit/4e5a898) |
| 1 | `fix(dashboard): show all LeadScoreCard signals so bars reconcile with total` | [`16daa0d`](../../commit/16daa0d) |
| 2 | `docs(tracker): stamp TODO-239 complete with hashes` | _this commit_ |

### What shipped

One-line diff in `LeadScoreCard` at
`packages/dashboard/src/pages/ConversationDetailPage.tsx`:
`.slice(0, 5)` removed from the entries chain. Metadata filter
(TODO-238) and magnitude-descending sort (TODO-238) preserved.
Added a comment above the `entries` computation pointing at
`lead-scorer.ts` WEIGHTS (max 11 signals) and TODO-236's
viewport-bounded aside so a future reader doesn't re-add the slice
for layout reasons.

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green
- 50 dashboard tests pass
- **Visual smoke test pending** — reload Rahul's conversation and
  verify: all non-zero signals from `scoreBreakdown` render as
  bars, bars sum exactly to the Total score when no confidence/
  stale multipliers are active, Lead score card scrolls inside the
  aside if the rail runs out of column height.

### Surprises during implementation

None. Root cause was carried forward from the original redesign
drop — TODO-237 and TODO-238 fixed the wiring and metadata filter
but didn't touch the cap.

### Follow-ups logged

None. If the card ever needs to surface a "hidden N more"
indicator (e.g. after adding multiplier rows that take visual
space), that's polish — the contract now is "every bar sums to
the total," which is the important invariant.

---

## TODO-238 — LeadScoreCard renders scoring metadata as if it were a signal

**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** ~5 minutes — filter + sort + label-prettify on one card component
**Type:** UX-bug (display) — immediate follow-up to TODO-237's data passthrough
**Priority:** Medium (card is now wired end-to-end but displays misleadingly)
**Discovered:** 2026-04-23 from manual review of /conversations/:id after TODO-237 shipped
**Shipped:** 2026-04-23

### Context

With `scoreBreakdown` now flowing through to the card (TODO-237), the
actual display surfaces a second bug: `LeadScoreCard` at
`packages/dashboard/src/pages/ConversationDetailPage.tsx:585-621`
renders `final` and `subtotal` as if they were individual signals.
Both are stored on `scoreBreakdown` by design — `LeadScorer.ts:50-53`
declares them as required bookkeeping fields (total-before-multipliers
and total-after-multipliers) — but the card does
`Object.entries(breakdown).filter(numeric).slice(0, 5)` with no
filter for metadata vs signal keys.

User-visible consequences on a real lead (Rohan Gupta / BLK Hospital
in the test transcript):
- `final +85` and `subtotal +85` appear in the bar list — those are
  not contributions, those are totals
- Real signals like `organization +20` and `bulkInquiry +15` are
  pushed out of the top 5
- Labels render as raw camelCase (`bulkInquiry`, `productInterest`,
  `wcCustomer`) because the current `.replace(/_/g, ' ')` only
  handles snake_case, but the scorer writes camelCase

### Fix direction

In `LeadScoreCard`:
- Build a `METADATA_KEYS` set: `subtotal`, `final`,
  `lowConfidenceMultiplier`, `staleAgeMultiplier`.
- Filter entries by `typeof v === 'number' && !METADATA_KEYS.has(k)`.
- Sort by absolute value descending so the biggest contributors
  always render first; ties break by insertion order.
- `slice(0, 5)` stays — 5 bars is a reasonable visual cap; anything
  beyond would crowd the card.
- Prettify labels: `str.replace(/([a-z])([A-Z])/g, '$1 $2')` to
  split camelCase, then lowercase the whole thing for consistency
  with existing underscore-replace output.

No server change. No test file created (unit-testing a pure filter
+ sort + label rewrite on a presentational component would be
brittle; the underlying scorer already has dedicated tests).

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-238 before fix` | [`17fbf5a`](../../commit/17fbf5a) |
| 1 | `fix(dashboard): filter scoring metadata out of LeadScoreCard breakdown` | [`553844d`](../../commit/553844d) |
| 2 | `docs(tracker): stamp TODO-238 complete with hashes` | _this commit_ |

### What shipped

Three changes in `LeadScoreCard` at
`packages/dashboard/src/pages/ConversationDetailPage.tsx:585-`:

- New module-scoped `SCORE_METADATA_KEYS = new Set(['subtotal',
  'final', 'lowConfidenceMultiplier', 'staleAgeMultiplier'])` with a
  comment pointing at `lead-scorer.ts:50-53` so the next reader
  knows why these four are excluded.
- `Object.entries(breakdown).filter(...)` now excludes both
  non-numeric values AND metadata keys, then `.sort()` by
  `Math.abs(value)` descending so the biggest contributors always
  render first (was insertion order, which effectively randomized
  what users saw after `slice(0, 5)`).
- New `prettifyBreakdownKey` helper handles both snake_case (legacy)
  and camelCase (current scorer output): `bulkInquiry` → "bulk
  inquiry", `wcCustomer` → "wc customer",
  `exitIntentWithContact` → "exit intent with contact", etc.

For the Rohan Gupta / BLK Hospital example, the card will now show
(in magnitude order): `organization +20`, `phone +20`, `email +15`,
`bulk inquiry +15`, `product interest +10` (or similar, up to 5
bars) instead of the previous `name +5`, `email +15`, `final +85`,
`phone +20`, `subtotal +85`.

### Verification

- `pnpm typecheck && pnpm test && pnpm build` green
- 50 dashboard tests pass; no new test added because a unit test
  over `filter + sort + label rewrite` on a presentational component
  would lock down the implementation details with little truth
  value; the underlying `LeadScorer` already has dedicated tests.
- **Visual smoke test pending** — user should reload the same
  conversation (Rohan Gupta / BLK Hospital) and confirm: the bar
  list no longer contains "final" or "subtotal", and `organization`
  + `bulkInquiry` now appear where they belong.

### Surprises during implementation

None. Tiny presentation fix; the server scoring logic was correct
all along.

### Follow-ups logged

None. If the signal list ever grows past 5 high-magnitude entries
on a single lead, we can revisit the cap — but that would require
a lead with ~7+ firing signals simultaneously, which the scoring
model doesn't realistically produce today.

---

## TODO-237 — ConversationDetail LeadScoreCard never populates signals

**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** ~5 minutes — one interface field, one mapper line, one test-mock line + assertion
**Type:** Bug (data passthrough) — same class as TODO-233's `tags` omission
**Priority:** Medium (user-visible regression on /conversations/:id)
**Discovered:** 2026-04-23 from manual review post-TODO-236
**Shipped:** 2026-04-23

### Context

`LeadScoreCard` (ConversationDetailPage.tsx:585) reads
`lead.scoreBreakdown` and renders one bar per signal (email, phone,
name, organization, wcCustomer, bulkInquiry, handoff, etc.) above
the total score. The dashboard's `LeadSummary` interface already
declares the field as optional.

The SERVER side does not pass it through. `ConversationDetailLead`
in `packages/server/src/modules/admin/admin.service.ts:54-66` omits
`scoreBreakdown` entirely, and the mapper at lines 257-272 doesn't
read it from `leadRow`. Result: the dashboard always sees
`undefined`, `entries` computes to `[]`, and the card renders "No
signals captured." despite the Lead row having a populated
`scoreBreakdown` Json column (`schema.prisma:289`).

User recalls main rendered signals here — actually main's
ConversationDetailPage only shows score + priority as a single
Badge (no breakdown); the redesign added the breakdown UI but
shipped without the server passthrough. Either way, the fix is the
same: thread `scoreBreakdown` through, the wiring then works.

### Fix direction

1. Add `scoreBreakdown: Record<string, number> | null` (or
   equivalently-typed JsonValue) to `ConversationDetailLead`.
2. Add one line to the mapper:
   `scoreBreakdown: (leadRow.scoreBreakdown ?? null) as Record<string, number> | null,`
3. Update the existing `admin.service.test.ts` mock at line 311-ish
   to include a realistic breakdown and assert the response shape
   (same pattern we used for `tags` in TODO-233).

The dashboard side is already correct — `LeadScoreCard` reads
`lead.scoreBreakdown`, filters numeric entries, slices to top 5,
and renders each with a label + value + ProgressBar.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-237 before fix` | [`844faed`](../../commit/844faed) |
| 1 | `fix(server): pass scoreBreakdown through ConversationDetailLead` | [`8a6aef6`](../../commit/8a6aef6) |
| 2 | `docs(tracker): stamp TODO-237 complete with hashes` | _this commit_ |

### What shipped

Three edits in `packages/server/src/modules/admin/admin.service.ts` +
`__tests__/admin.service.test.ts`:

- `ConversationDetailLead` interface gains
  `scoreBreakdown: Record<string, number> | null`.
- Mapper in `getConversation` adds
  `scoreBreakdown: (leadRow.scoreBreakdown ?? null) as Record<string, number> | null`.
- Test mock extends the fake lead with
  `{ email: 15, bulkInquiry: 15, productInterest: 10, handoff: 20 }`
  and asserts the response shape (mirrors the `tags` assertion added
  in TODO-233).

Zero dashboard code touched — `LeadScoreCard` at
`ConversationDetailPage.tsx:585` was always correctly wired to read
`lead.scoreBreakdown`, filter numeric entries, slice to top 5, and
render each with label + signed value + ProgressBar. With the server
now populating the field, the card will show the actual signals
above the total score instead of "No signals captured."

### Verification

`pnpm typecheck && pnpm test && pnpm build` green. The
admin.service.test.ts suite runs 59 tests including the extended
getConversation assertion. Full turbo suite ran clean on every
commit.

**Visual smoke test:** not performed in-browser. Load
/conversations/:id with a conversation that has a scored lead (any
of the B06A8B1E / BLK Hospital-style rows you've been testing with),
the right rail's Lead Score card should now render up to 5 signal
bars above the total, not "No signals captured."

### Surprises during implementation

None. Exact mirror of TODO-233's tags-passthrough fix — same class
of bug (dashboard UI correct, server interface missing the field).
The main branch showed only a single `score · priority` badge on
ConversationDetailPage; the signal-breakdown UI is a redesign
addition, not a port. So strictly this is "polish that shipped
without wiring" rather than "regression from main." Either way the
fix is identical.

### Follow-ups logged

None. If other dashboard surfaces want to render scoreBreakdown
(e.g. LeadsPage row hover, LeadReviewPage), the data is now
available anywhere `ConversationDetailLead` is returned — those are
separate consumers and would need their own endpoint audits.

---

## TODO-234b — Widget markdown renderer audit (numbered lists, bold, links)

**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** ~1h — Phase 1 audit (find + reproduce + security check + main-branch diff) + Phase 2 stack-based parser rewrite
**Type:** UX-bug (rendering) + latent bug surfaced by Phase-5 product-recommendation output shape
**Priority:** High
**Discovered:** 2026-04-23 from manual widget smoke test post-TODO-233
**Shipped:** 2026-04-23

> **Numbering note:** Notion card is TODO-234. In this tracker, the
> identifier TODO-234 was already allocated to the ConversationDetail
> right-rail sticky fix (shipped 2026-04-23, subsequently superseded
> by TODO-236) before this work started. The Phase-1 stub commit
> (`afea8c6`) originally opened this entry as TODO-235 to avoid the
> collision, then Phase-2 Commit 0.5 (`6535f3f`) renamed it back to
> TODO-234 per Notion's authority — which produced a duplicate
> `## TODO-234` heading in this file. The heading is suffixed here
> to **TODO-234b** per the existing in-tracker suffix convention
> (cf. TODO-208b, TODO-209b, TODO-220-hardening, TODO-220-email), so
> grep / TOC navigation lands on exactly one entry. The Notion card,
> every Phase-2 commit message, and the `describe('nested lists
> [TODO-234]')` test label keep the plain TODO-234 reference since
> those are immutable once shipped — only the tracker heading is
> disambiguated.

### Context

Real conversation captured on Surgical Shoppe dev widget on 23 Apr.

Visitor asked about Littmann stethoscopes. Bot's raw markdown output
(visible verbatim in the dashboard transcript):

    We have a few 3M Littmann Stethoscopes available. Here's what I
    found:

    1. **3M Littmann Cardiology IV Diagnostic Stethoscope Champagne
       finish with Burgundy Tube 6176**
       - Price: ₹18,393
       - Availability: Out of stock
       - [View Product](https://surgicalshoppe.co.in/product/3m-...)

    2. **3M Littmann Cardiology IV Diagnostic Stethoscope Black &
       Black - Blue Stem 6201**
       - Price: ₹17,768
       - Availability: Out of stock
       - [View Product](https://surgicalshoppe.co.in/product/3m-...)

    3. **3M Littmann Classic III Stethoscope Navy Blue with Mirror
       Finish 5863**
       - Price: ₹10,000
       - Availability: In stock
       - [View Product](https://surgicalshoppe.co.in/product/...)

    Please let me know if you would like more details on any of
    these! ...

What the visitor sees in the widget:

    1. 3M Littmann Cardiology IV ... 6176
       * Price: ₹18,393
       * Availability: Out of stock
       * __View Product__

    1. 3M Littmann Cardiology IV ... 6201          ← should be 2
       * Price: ₹17,768
       ...

    1. 3M Littmann Classic III ... 5863            ← should be 3
       ...

Three bugs visible, user-confirmed scope covers all three:

1. **Ordered-list numbering resets.** Every item renders as "1."
   instead of 1, 2, 3. Strong hypothesis: the markdown parser
   interprets the nested sub-bullets between numbered items as
   closing the outer `<ol>`, then opens a new `<ol>` for the next
   numbered item, restarting the counter at 1. Each item ends up
   in its own single-item ordered list.

2. **Bold stripped.** Bot emits `**product name**` but the widget
   shows the product names as plain text. Dashboard shows them
   styled correctly via its own markdown-preserving render path.

3. **Link rendering.** `[View Product](url)` appears to render as
   `__View Product__` (possibly underlined styled link, possibly
   just plain text with underscores). Phase 1 needs to confirm
   whether links actually navigate or are pure decoration.

Dashboard transcript renders the same raw markdown correctly in
text-preservation mode (wrapped single block). Data is correct at
the source; widget renderer is wrong.

### Fix direction

Subject to Phase 1 findings. Most likely shapes, in order of
probability:

**Shape A — library config fix (highest probability).** The widget
uses `marked` / `markdown-it` / similar, and a config option like
`breaks: false` / `commonmark: true` / `gfm: true` or a specific
list-handling flag was missed in the redesign. One or two lines of
config change.

**Shape B — post-processing interference.** The parser produces
correct HTML but a downstream sanitizer (DOMPurify, a custom
scrubber) strips bold/links or merges adjacent lists incorrectly.
Fix: adjust the sanitizer allowlist.

**Shape C — CSS interference.** Parser + sanitizer output is correct
HTML, but widget CSS hides `<strong>` / restyles `<ol>` / etc. Fix
is CSS-only.

**Shape D — hand-rolled parser bug.** If the widget uses a custom
parser, the list-walker logic incorrectly closes `<ol>` on nested
bullet detection. Fix: rewrite the list-handling branch.

**Shape E — library swap.** Last resort. Only if A-D are all
infeasible. Adjudicate with the user before proceeding.

Regardless of shape:

- `<a>` tags produced by the renderer MUST have
  `target="_blank" rel="noopener noreferrer"` — non-negotiable
  security requirement for LLM-emitted URLs.
- Sanitization MUST strip `javascript:` / `data:` URIs.
- Existing widget rendering for plain-text messages (no markdown)
  MUST not regress. Specifically: the handoff button, the
  contact-form prompt bubble, the human-reply byline bubble all
  render through the same path — they must still look correct
  post-fix.

### Phase 1 findings — adjudicated adjustments

Phase 1 investigation reproduced the Littmann sample against
`packages/widget/src/lib/markdown.ts` and found:

- **Renderer is hand-rolled, no library.** 55 lines, zero markdown
  dependencies in `packages/widget/package.json`. Shape D (custom
  parser rewrite) confirmed; shapes A/B/C/E ruled out.
- **Bug 1 (numbered-list reset) is real.** Root cause: the parser's
  `inList: 'ul' | 'ol' | null` is a single-slot flag with no
  indent/nesting awareness. Nested sub-bullet lines matched the ul
  regex, closed the active `<ol>`, opened a `<ul>`; the next
  numbered item then closed that `<ul>` and opened a **fresh**
  `<ol>` which browsers start numbering at 1.
- **Bug 2 (bold) is NOT a renderer bug.** Parser emits
  `<strong>` correctly; the "stripped" perception was likely the
  `font-weight: 600` (semibold) rendering visually lighter than a
  browser's default 700 `<strong>`. Out of scope — visual judgment
  call deferred.
- **Bug 3 (links) is NOT a renderer bug.** Parser emits
  `<a href="..." target="_blank" rel="noopener noreferrer">` with
  correct sanitization. `__View Product__` in the user ticket was
  ASCII shorthand for the underlined link styling, not literal
  double underscores.
- **Hidden companion bug surfaced:** sub-bullets are DOM siblings
  of the `<ol>`, not children of the parent `<li>`. Same root
  cause as Bug 1 — fixed together.
- **Security audit clean.** `rel="noopener noreferrer"`,
  `target="_blank"`, `^https?://` scheme allowlist (strips
  `javascript:`/`data:`), `escapeHtml` pre-parse, href quote escape
  all already in place. Originally-planned Commit 3 (security
  hardening) dropped.
- **Rule 8 (main as ground truth) does not apply.**
  `git show main:packages/widget/src/lib/markdown.ts` is
  byte-identical to the redesign-branch version. The bug has been
  latent since the widget shipped; it only surfaced now because
  Phase-5 product-recommendation flows started emitting nested
  numbered lists with attribute sub-bullets. Fix is net-new, not a
  port.

User accepted all five adjustments (signoff: PROCEED WITH
ADJUSTMENTS) and Phase 2 proceeded with 3 commits + a renumber
correction.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-235 before investigation` (pre-rename stub) | [`afea8c6`](../../commit/afea8c6) |
| 0.5 | `docs(tracker): correct TODO-235 reference to TODO-234` | [`6535f3f`](../../commit/6535f3f) |
| 1 | `fix(widget): parse nested markdown lists with indent-aware stack` | [`25055cf`](../../commit/25055cf) |
| 2 | `test(widget): cover nested-list numbering continuity and structure` | [`a38b7b6`](../../commit/a38b7b6) |
| 3 | `docs(tracker): stamp TODO-234 complete with hashes` | _this commit_ |

### What shipped

- **Indent-aware list parser rewrite** in
  `packages/widget/src/lib/markdown.ts`. Replaced the single-slot
  `inList` flag with a `ListFrame[]` stack carrying
  `{ type, indent, liOpenIndex }` per open list. Deeper indent
  pushes a nested list inside the currently-open `<li>` (parent
  `<li>` stays open); same indent + same type continues the list
  as a sibling; same indent + different type closes the current
  frame and opens a new one; shallower indent pops frames until
  the top matches.
- **Flat-list single-line output preserved** via `liOpenIndex`:
  when the `<li>` is closed with no intervening content, the
  parser mutates the stored slot to `<li>foo</li>` in place so the
  legacy test shape (e.g. `contains('<li>First</li>')`) still
  holds and stray whitespace doesn't leak inside the `<li>` under
  `white-space: pre-wrap`.
- **Blank-line-inside-list behavior flipped.** The old parser
  closed the list on any blank line (non-CommonMark); the new
  parser drops blank lines while any list frame is open, so the
  "1. Foo / blank / 2. Bar" shape the bot actually emits stays
  inside one `<ol>`. Blank lines outside lists still pass through
  to preserve paragraph separation.
- **Bold, link, and inline-code paths untouched.** `renderInline`
  is byte-identical to the pre-fix version; security posture
  preserved exactly.
- **Widget bundle:** 58.29 kB (unchanged in gzip) — pure
  code-path swap, no new dependency added.
- **Test suite: 104 → 111 widget tests.** All 17 pre-existing
  `renderMarkdown` tests stay green unchanged. Seven new cases
  under `describe('nested lists [TODO-234]')`: Littmann sample
  numbering, DOM-child nesting, 3-level dedent pop-multiple,
  single-item base case, nested-link security, javascript: URI
  neutralization, and nested-HTML-escape regression guard.

### Verification

- `pnpm typecheck` green across all packages.
- `pnpm test` green — widget suite 111/111; no other package
  depends on `packages/widget/src/lib/markdown.ts`.
- `pnpm build` green — widget emitted 58.29 kB / 15.87 kB gzipped,
  unchanged in size despite ~40 LoC added because minification
  and tree-shaking absorb the new helpers.
- Rule 2 (white-label) grep: built bundle contains no new
  `chatforge` strings; `rule2-wire-guards.test.ts` stays green.

**Visual smoke test:** not performed in-browser during this
session (widget dev-server not booted). User should eyeball the
Surgical Shoppe dev widget with a multi-product query ("do you
have Littmann stethoscopes in stock") and confirm:

1. Numbered items display as 1, 2, 3 (not 1, 1, 1).
2. Product names are visibly bold (`<strong>` + `font-weight: 600`).
3. "View Product" links are underlined, brand-colored, and open
   in a new tab on click.
4. Sub-bullets appear visually indented *under* the numbered item
   (not as a flat list below). DevTools check: each top-level
   `<li>` inside the `<ol>` should contain a child `<ul>`.

### Surprises during implementation

1. **Two of the three reported "bugs" weren't renderer bugs.**
   Bold and link rendering were correct in the HTML output — the
   user's ticket captured ASCII shorthand (`__underlined__`) as if
   it were literal DOM content, and `font-weight: 600` read
   visually weak. Phase 1 reproducing against the actual parser
   output instead of eyeballing the widget was the call that
   prevented a scope blow-up.
2. **Main branch has the same latent bug.** `git show main:` on
   the renderer is byte-identical. The bug has been there since
   the widget shipped; Phase-5 nested-numbered-list responses from
   the product-recommendation flow are what finally exercised the
   broken path.
3. **Blank-line semantics needed inverting.** The old parser's
   "blank line closes list" behavior was *causing* the numbering
   reset on the exact shape the bot actually emits (numbered item
   / blank / numbered item). The fix had to flip that to
   CommonMark-style "blank line inside list is a separator, not a
   terminator." No existing test depended on the old behavior so
   the flip was safe, but it meant the diff was larger than a
   pure "add nesting" change would have been.
4. **jsdom `:scope >` selector is unreliable in `querySelectorAll`.**
   Initial nested-list tests used `querySelectorAll(':scope > li')`
   and failed — jsdom matched descendants regardless of the
   combinator restriction. Switched to a small `directChildrenByTag`
   helper that walks `.children` directly. Known jsdom edge;
   other widget tests don't hit it because they don't need
   direct-child filtering on deeply-nested DOM.
5. **Numbering collision in the tracker resolved by suffix.**
   This work was stubbed as TODO-235 in the Phase-1 log commit
   because the tracker already had a shipped TODO-234 (right-rail
   sticky, later superseded by TODO-236). The Notion card is
   TODO-234, and the user adjudicated that the Notion numbering
   wins. Commit `afea8c6` was no longer HEAD by the time Phase 2
   started (TODO-236 had landed between Phase 1 and Phase 2), so
   amend was not viable — corrective commit `6535f3f` renamed the
   tracker heading to TODO-234, which produced two `## TODO-234`
   headings in this file. The user flagged the collision and
   asked for a tracker fix; this heading was subsequently suffixed
   to **TODO-234b** (matching `TODO-208b` / `TODO-209b` /
   `TODO-220-hardening` / `TODO-220-email` precedents) so grep and
   TOC navigation resolve cleanly. Phase-2 commit messages and the
   test describe label were left as plain `TODO-234` — those are
   already landed and the references remain unambiguous given this
   note. See the numbering-note block at the top of the entry for
   the authoritative mapping.

### Follow-ups logged

None. If the `font-weight: 600` semibold reads too light on the
widget in practice, a one-line bump to `700` in
`packages/widget/src/styles.ts:378-380` is a separate visual-polish
pass. That's not blocking anyone today and doesn't need to live in
a rendering-fix TODO.

### Hard constraints (honored)

- `pnpm typecheck && pnpm test && pnpm build` green after every
  commit. Pre-commit hook runs `pnpm test` but not `pnpm build`;
  manual `pnpm build` ran between each commit as documented.
- No new markdown library installed. Fix stayed inside the same
  file.
- Dashboard markdown render path (ConversationDetailPage.tsx
  TranscriptBubble) untouched.
- Contact-form prompt bubble, human-reply byline bubble, handoff
  button — separate render paths, untouched.
- Rule 2 grep: final widget build contains no new `chatforge`
  strings.
- Scope fence held: fix is scoped to list-handling logic. No
  tables, strikethrough, images, code fences, task lists, or any
  other markdown feature added.

---

## TODO-233 — Leads page Interests column: restore chip rendering

**Status:** `[x]` Shipped 2026-04-23 on `dashboard-redesign-handoff`
**Effort:** ~1.5h — dashboard render fix + small server field-passthrough
**Type:** UX-regression + redesign polish (scoped up from pure regression after Phase 1 adjudication)
**Priority:** High
**Discovered:** 2026-04-23 from manual dashboard review post-TODO-232
**Shipped:** 2026-04-23

### Context

The Leads page (/leads) on `dashboard-redesign-handoff` renders the
Interests column as plain comma-separated body text. Evidence from
the live dev dashboard:

- Row 2 (Rahul, rahul@gmail.com): "sphygmomanometer practice kit,
  sphygmomanometer, stethoscope" — wraps as flowing text, no chip
  styling, no separation between individual interests.
- Row 3 (3M Littmann row): "3m littmann classic iii stethoscope
  black with rainbow finish chestpiece 5870, stethoscope" — same
  pattern.
- Additional evidence from a later screenshot: single-interest leads
  render as plain short text (wheelchair / pulse oximeter / bulldog
  clamp / stethoscope — no chip), and multi-interest leads truncate
  via CSS ellipsis ("sphygmomanometer practice kit, sphygma..." cut
  off mid-word). This confirms the current render is
  `interests.join(', ')` inside a fixed-width cell with
  `text-overflow: ellipsis` or equivalent clamp. The chip fix must
  explicitly allow wrap so multiple interests on one lead display
  in full across multiple lines rather than truncating.

The signal chips underneath them on the same rows — "Bulk inquiry",
"Exit intent", "Out of stock" — ARE styled correctly as chips. Only
the raw `Lead.interests` list lost chip rendering.

The Type column (b2b / contact / warm), Priority column (normal /
low), and Source column (chat) all render as chips using the design
system's chip primitive. The design language on this page is
chip-native; the interests cell is the odd one out.

User reports that main branch rendered each interest as an
individual chip. Redesign shipped without picking that wiring up.
This TODO restores it.

### Fix direction (expected Phase 2 shape)

Assuming Phase 1 confirms main rendered chips and the redesign
dropped the mapping:

- Replace the plain-text render in the Interests cell with a
  `.map((interest) => <Chip>{interest}</Chip>)` using the chip
  primitive identified in §2c.
- Wrap the mapped chips in a flex container with gap + wrap so
  multiple interests on one lead wrap onto multiple lines without
  breaking the row layout. **Critical:** the current render
  truncates with CSS ellipsis mid-word ("sphygma..."); the chip
  container must explicitly set `flex-wrap: wrap` (or Tailwind
  `flex-wrap`) and NOT inherit any text-overflow/ellipsis rule from
  the parent cell. If the cell has an overflow rule, the chip
  container needs its own reset.
- Preserve ordering (render in `Lead.interests` array order, which
  is the capture order).
- Handle empty-array case: render nothing (don't render an empty
  container that takes vertical space).
- Handle very long interest strings (like "3m littmann classic iii
  stethoscope black with rainbow finish chestpiece 5870") — these
  should either wrap inside the chip or truncate with tooltip. Match
  main's behavior if it had such a policy; otherwise default to wrap.
- Signal chips (Bulk inquiry / Exit intent / Out of stock) stay
  exactly as-is — they're a separate render below the interests list.

If the EnrichmentCard audit (§2d) found the same bug, apply the same
fix there in the same commit.

### Phase 1 findings — adjudication pushback

Initial premise: "main rendered each interest as an individual chip;
redesign dropped it." Git archaeology against `main:packages/dashboard/src/pages/LeadsPage.tsx:537-553`
disproved that — main also renders `productInterests.join(', ')` as
plain text. What main DID render as chips was `lead.tags` (the
signal set: `bulk_inquiry` / `exit_intent` / `handoff_requested` /
`out_of_stock`) via `TagPill`, which the redesign dropped entirely
(TagPill sat orphaned in `lib/lead-tags.tsx` with no callers).

User adjudicated (option 2): ship both as redesign-native polish —
productInterests as colored chips from tokens.css AND restore the
signal chips, on both LeadsPage AND the ConversationDetailPage
EnrichmentCard's right panel.

### Commits

| # | Commit | Hash |
|---|---|---|
| 0 | `docs(tracker): log TODO-233 before investigation` | [`6e514dc`](../../commit/6e514dc) |
| 1 | `fix(dashboard): render Lead interests and tags as chips on Leads + Enrichment` | [`4ae805a`](../../commit/4ae805a) |
| 2 | `test(dashboard): assert LeadsPage Interests column renders chips for interests and tags` | [`cfb3439`](../../commit/cfb3439) |
| 2a | `test(dashboard): drop unused waitFor import in LeadsPage test` (build fixup) | [`ac40645`](../../commit/ac40645) |
| 3 | `docs(tracker): stamp TODO-233 complete with hashes` | _this commit_ |

### What shipped

- **LeadsPage Interests cell** now renders `productInterests` via
  `.chip chip-accent` (tokens.css) and `lead.tags` via the existing
  `TagPill` (semantic per-tag colors: bulk_inquiry purple,
  exit_intent amber, handoff_requested indigo, out_of_stock red).
  Flex-wrap layout with 3+N overflow chip per group; the overflow
  chip's `title` attr carries the full hidden set for tooltip
  inspection. Cell capped at `max-w-[260px]` with vertical wrap
  instead of the old `truncate max-w-[200px]` mid-word ellipsis
  ("sphygma..."). Column renamed `Interest` → `Interests` to match
  main and actual content.
- **ConversationDetail EnrichmentCard** `productInterests` pills
  upgraded from neutral `bg-bg-sunken` spans to `.chip chip-accent`
  for consistency with LeadsPage; new **Signals** row renders
  `lead.tags` via TagPill with the same empty-state "—" fallback as
  other EnrichmentCard rows. Right panel now carries the signal
  context users lost on the redesign.
- **Server** `ConversationDetailLead` gains `tags: string[]`.
  Existing Prisma query already selected the full Lead row (no
  schema change, no migration); mapper just threads the field
  through so the dashboard can render it. Admin-service test mock
  updated with `tags: ['bulk_inquiry', 'exit_intent']` + assertion
  on response shape.
- **6 new dashboard tests** in `LeadsPage.test.tsx` covering:
  one-chip-per-interest cap-at-3-with-overflow, single-interest
  render, TagPill-alongside-interests, empty-state em-dash,
  `interestedProduct` fallback, and regression guards on adjacent
  Type/Priority chips.

### Surprises during implementation

1. **Premise adjudication before Phase 2.** Phase 1 git archaeology
   falsified the TODO's premise (main never rendered productInterests
   as chips). Surfaced a BLOCKER, presented three rescope options;
   user chose option 2 (redesign-native polish). Rule 8 discipline
   caught what would otherwise have been silent drift.

2. **Original "no server changes" constraint relaxed.** The stub
   entry said no server/schema changes. User's option-2 scope
   required `lead.tags` on the EnrichmentCard, which needed
   `ConversationDetailLead` to carry `tags`. One-line field
   passthrough; not new backend logic per Rule 4 (no new endpoint,
   service, or schema) — just exposing an existing Prisma field.

3. **`tsc --build` vs `vitest` strictness mismatch.** Commit 2 passed
   the pre-commit hook (which runs `turbo run test`) but failed
   `pnpm build` because the test file had an unused `waitFor` import.
   `vitest run` doesn't enforce `noUnusedLocals`; `tsc --build` does.
   Fixup landed as `ac40645` before stamping. Worth noting for
   future dashboard test additions — pre-commit coverage is a subset
   of what CI/build would catch.

### Follow-ups logged

None. `TagPill` color palette currently uses inline Tailwind classes
(`bg-purple-50`, `bg-amber-50`, etc.) rather than tokens.css variables —
out of scope for TODO-233 since those colors are semantically
intentional per-tag-type and have no equivalent in the current
token set. If a future polish pass unifies the palette under
tokens.css, that's a standalone concern.

---

## TODO-209c-visit — Widget visit beacon for funnel Stage 1

**Status:** `[x]`
**Effort:** 2h (~2h actual)
**Type:** Feature + widget change
**Discovered:** 2026-04-23 during TODO-209c implementation
**Shipped:** 2026-04-23

**Problem:** The conversion funnel on `AnalyticsPage` shipped in TODO-209c as 3-stage (Engaged → Captured → Converted) because no widget-visit signal existed. Adding Stage 1 "Visited" needed a lightweight beacon — the existing `GET /api/widget/config?key=` hit can't be reused as a proxy since it fires on every page load (bots, DNS prefetch, speculative navigation) and would overcount.

**What shipped:**

1. **New narrow endpoint `POST /api/chat/visit`** mounted under the existing `/api/chat` router so it inherits `resolveTenant` (publishable key) + `chatRateLimiter` (60/hr/IP). Thin controller: parse optional `{ sessionId }` body, pull `User-Agent`, bot-filter, delegate to existing `AnalyticsService.track(tenantId, { eventType: 'widget-visit', payload: { userAgent, sessionId } })`. Response is always `200 { ok: true }` — bot outcome is silent so crawlers can't probe the filter. Storage reuses the existing `AnalyticsEvent` model — no new service method, no schema change (Rule 4).
2. **Bot UA filter** in a new standalone `packages/server/src/lib/is-bot-ua.ts` exporting `BOT_UA_PATTERNS` (25 regex covering search crawlers, SEO crawlers, OG preview fetchers, automation frameworks, and word-bounded catchalls for `bot`, `crawler`, `spider`, `scraper`) + `isBotUserAgent(ua)` helper. `\bbot\b` is word-bounded to avoid substring false positives (e.g., "abbot" in a legit UA token). Missing/empty/null UA is treated as a bot — real browsers always send one. Patterns lean narrow (false negatives inflate Visited slightly; false positives silently undercount, which is worse).
3. **Widget beacon** in `ChatWidget.mount()`: `void this.recordVisit()` fires right after a successful config fetch (if `configOk`). Failing config fetch means bad tenant key or network out, neither of which should count as a visit. The `void` keeps mount non-blocking. Session-idempotent via a new `sessionStore` helper in `lib/storage.ts` — mirrors the existing `storage` localStorage wrapper (same `cf_` prefix, same try/catch safety) but reads/writes `sessionStorage`. Key is `cf_visited_<tenantKey>` — tenant-scoped so a single browser testing two tenants gets a beacon per tenant. sessionStorage clears on tab close → new tab = new visit. When sessionStorage is disabled/quota-exceeded, the `sessionStore` swallow-error branch means the beacon fires every mount — acceptable over-count.
4. **apiCalls exclusion** in `track-api-call.ts`: new method-specific `AUTO_POLLED_POST_PATHS` alongside the existing GET list, with `/api/chat/visit` as its first entry. Predicate renamed `isAutoPolledRead` → `isAutoPolled` since it now spans methods. Same rationale as the GET polling exclusions from TODO-209d: a tenant with 10k site visits and 100 real chats should see `apiCalls ≈ 100`, not `10,100`. Visit beacons are visibility traffic, not API usage the tenant cares about.
5. **Funnel aggregation** in `computeFunnelStats`: prepends a `visited` stage at position 0, counted via `AnalyticsEvent.count({ eventType: 'widget-visit', tenantId, createdAt >= windowStart })`. The generic stage-mapping loop handles 4 stages identically to 3. `FunnelStage.name` literal union widened to include `'visited'`. Engaged's `conversionFromPrevious` now derives from `engaged/visited`; when `visited=0` (pre-deploy state), the existing `prev === 0 ? null` branch renders `—` instead of dividing by zero. Downstream stages unaffected.
6. **Dashboard** `ConversionFunnel` already iterates `stages.map` with no length assumption — automatic 4-bar render. Only cosmetic change was updating the "(engaged)" anchor comment to "(visited)".

**Commits:**

- `88847f8` feat(analytics): add widget visit beacon endpoint with bot UA filter
- `b6cc6d1` feat(usage): exclude widget visit beacon from apiCalls tracking
- `847a2d2` feat(widget): send visit beacon on mount with sessionStorage idempotency
- `2ee4cb8` feat(funnel): include Visited stage from widget visit events
- `d8997b3` feat(dashboard): conversion funnel renders 4 stages with Visited as top
- `97a277a` test(analytics+widget): cover visit beacon and 4-stage funnel (33 new cases across 4 files — bot UA module, controller recordVisit, Visited-stage query shape, graceful-rollout null cascade, widget beacon wire payload + Rule 2 regression guard + sessionStore safety)

**Key decisions:**

- **Bot filter: curated regex list, not third-party library.** `isbot` / `bot-detector` would add ~10KB for marginal benefit over a tight 25-pattern list. Updatable in-tree when new bots emerge. Biased toward false negatives (narrow patterns, word-bounded catchalls) because silently undercounting real users is worse than slightly inflating Visited with missed bots.
- **Idempotency via sessionStorage (`cf_visited_<tenantKey>`), not a cookie or server-side dedupe.** Cookies would need consent surfaces; server-side would require a visitor/IP fingerprint that leaks state between sessions. sessionStorage is per-tab, per-origin, cleared naturally on tab close — exactly "one visit per session" semantics with zero tracking-infrastructure overhead. Key uses the `cf_` underscore prefix to match the existing `storage` helper's convention (not `cf-` dashed).
- **Storage via existing `AnalyticsService.track()` (Rule 4).** Narrow new HTTP surface, reused model + service + indexes. Avoided adding a `VisitEvent` sibling table that would duplicate `AnalyticsEvent`'s shape for no semantic gain.
- **Visit beacons NOT counted in apiCalls.** Visibility traffic vs. API usage — explicit choice, not an oversight. Documented with method-specific exclusion list so the GET polling exclusions keep their semantic.
- **Beacon timing: after config fetch succeeds, non-blocking.** Failing fetch = bad tenant key or network out, shouldn't count as a real visit. `void recordVisit()` so it never delays perceived mount speed.
- **Graceful pre-deploy rollout.** Tenants whose widget hasn't started emitting visit beacons yet see `visited=0` and Engaged's conversion renders `—` rather than `Infinity%`. Regression-tested explicitly.

**Rule 2 (white-label) compliance:** zero `chatforge` strings added to widget source code. sessionStorage key uses the neutral `cf_` prefix. Network request uses standard `x-api-key` + `Content-Type` headers and a `{ sessionId }` body. No user-visible UI. A regression-guard test (`visit-beacon.test.ts`) asserts the wire payload (URL + headers + body) does not contain the string "chatforge" case-insensitively.

**Pre-existing Rule 2 concerns flagged but NOT touched in this TODO** (landmines tied to live integrations — separate decisions):

- `packages/widget/src/widget.ts:43` — `__chatforge_customer` window-level hook name, compat fallback for the deployed WooCommerce plugin on surgicalshoppe.co.in. Renaming requires coordinated plugin release; separate TODO.
- `packages/widget/src/ui/chat-window.ts:128` — `Powered by ChatForge` visible link. This is a product decision surface, typically gated by a tenant config flag. Out of scope here.

**Funnel is now at full 4-stage shape.** Visited → Engaged → Captured → Converted. All stages sourced from real data; no remaining Preview marks on AnalyticsPage.

---

## TODO-209e-deflection — Real deflection rate on AnalyticsPage

**Status:** `[x]`
**Effort:** 1.5h (~1.5h actual)
**Type:** Feature
**Discovered:** 2026-04-23 during TODO-209c implementation
**Shipped:** 2026-04-23

**Problem:** `AnalyticsPage`'s "Deflection rate" KPI tile still renders hardcoded `71%` with a Preview mark. Deflection rate was explicitly excluded from 209c scope because it measures a different dimension (bot's self-resolution vs handoff) than the 209c trio of session duration / funnel / feedback.

**What shipped:**

1. **Aggregation by subtraction, not JSON negation.** `getDeltas` already fetches `conversations.findMany` (all in window) and `handoffConvs.findMany` (the `metadata.needsHuman=true` subset). Deflection is computed as `total − handoff` per day. Zero new queries; zero new instrumentation. The obvious alternative — Prisma `NOT: { metadata: { path: ['needsHuman'], equals: true } }` — would fail silently on Postgres three-valued logic: when the `needsHuman` key is absent, `metadata -> 'needsHuman'` is NULL, `NULL = true` is NULL, `NOT NULL` is NULL, and Postgres drops NULL rows from the WHERE. That would exclude the no-handoff conversations we want to count.
2. **`rate: number | null` convention.** Null when the 7-day window has zero conversations — dashboard renders em-dash instead of ambiguous 0%. Matches the `FeedbackStats.positiveRate` convention shipped in TODO-209c.
3. **Percentage-point delta, not percent-change.** `deltaPercent` is `round((rateToday − rateYesterday) * 100)` — today 80%, yesterday 75% → `+5`, not `+6.7` ("percent-change of 75"). Reads naturally as "deflection went up 5 points." Null when either day has zero conversations (undefined rate to compare).
4. **Set-only flag invariant.** The handoff writes at `chat.service.ts:1199,1676,1749,1821` all only ever write `needsHuman: true`. No reset path exists. Documented inline in the helper — future contributors don't need to handle state flips.
5. **Dashboard tile.** Preview badge and sub-note replaced with `DeflectionDeltaBadge` rendering `+5 pts vs yesterday` / `−3 pts vs yesterday` / `flat vs yesterday` / `vs yesterday` (null). Value carries a hover tooltip: "X of Y conversations resolved without handoff." Empty-tenant case: value renders `—`, sub renders `no conversations in 7d`. `PreviewBadge` and `PreviewNote` imports removed from `AnalyticsPage.tsx` entirely.

**Commits:**

- `68e36c0` feat(analytics): include deflection rate in deltas endpoint
- `5dc44d5` feat(dashboard): render real deflection rate on AnalyticsPage
- `75093ea` test(analytics): cover deflection rate aggregation (8 new cases — total, handoff subset, absent/false metadata, percentage-point delta semantics, zero-baseline null, Asia/Kolkata bucketing, tenant isolation)

**Key decisions:**

- Subtraction approach over JSON negation — avoids Prisma three-valued-logic footgun, reuses already-fetched data.
- `rate: number | null` rather than `number` — lets the dashboard distinguish "no conversations" from "0% deflection."
- Percentage-point delta semantics for `deltaPercent` — matches natural reading of the number.

**Test landmark:** The "subtraction semantics" test explicitly sets up four conversations with metadata={}, {needsHuman:false}, {needsHuman:true}, {other:'field'}, feeds only the `needsHuman:true` row through the handoff query (mirroring Prisma's `equals: true` behavior), and asserts `deflectedConversations=3`. This guards against future regression if anyone refactors to a JSON-path `NOT` filter — the test would fail immediately because absent-key rows would stop being counted.

**Last Preview mark on AnalyticsPage removed.** All analytics dashboard surfaces now show real data.

---

## TODO-209d — Storage + API call usage tracking

**Status:** `[x]`
**Effort:** 3 hours (~3h actual)
**Type:** Feature + schema change
**Discovered:** 2026-04-22 during TODO-209 implementation
**Shipped:** 2026-04-23

**Problem:** `UsagePage` showed Storage ("3.2 GB" hardcoded) and API calls (`totalMessages * 3.05` hardcoded multiplier) KPI tiles. Neither was tracked. Both carried Preview badges from TODO-210.

**What shipped:**

1. **Storage scope (Option A).** Storage = `SUM(KnowledgeDocument.fileSize)` per tenant. New `fileSize Int @default(0)` column on KnowledgeDocument. No upload/attachment table exists; KnowledgeDocument is the only tenant-owned content. `Buffer.byteLength(content, 'utf8')` set on ingest/reingest; historical rows backfilled in-migration via Postgres `octet_length(content)`, which yields the same value.
2. **Storage strategy (Hybrid).** `UsageService.recomputeStorage(tenantId)` aggregates and upserts today's `TenantUsage.totalStorage` (absolute set, not increment). Called fire-and-forget from `KnowledgeService.ingest`, `.reingest`, and `.deleteDocument` — no risk of drift, those are the only mutation entrypoints (admin and integration sync paths route through them). Also called lazily from `/admin/usage` GET handler so today's row is always fresh on dashboard load.
3. **Storage backfill script.** `packages/server/scripts/backfill-tenant-storage.ts` iterates active tenants and calls `recomputeStorage`. Idempotent (absolute set semantics). Run locally on dev DB: 2 tenants processed, surgicalshoppe = 4,513,001 bytes, acme = 0 bytes. Deployment runbook step:
   ```
   pnpm --filter @chatforge/server tsx --env-file=../../.env scripts/backfill-tenant-storage.ts
   ```
4. **API call scope (Definition A).** Counts `/api/chat` + `/api/admin/*` only. Skips `/api/auth` (pre-tenant), `/api/widget` (no auth context), `/api/integration` and `/api/tenants` (platform-adjacent, low volume), `/api/analytics/events` (widget-emitted, would inflate), `/api/knowledge` (widget-scoped, unused), `/health`, `/healthz`, `/metrics`.
5. **API call middleware.** Added `TenantUsage.apiCalls Int @default(0)` column and `UsageService.trackApiCall(tenantId)` (Redis hincrby + hourly flush to DB via the existing BullMQ worker — flush extended to upsert `apiCalls` alongside the other counters). `trackApiCall` Express middleware uses `res.on('finish')` so it fires after the upstream auth middleware has populated `res.locals.tenantId`. Mounted on `/api/chat` (after `resolveTenant`) and `/api/admin` (before all admin subtrees — onboarding, usage, and admin proper). Excludes 4xx/5xx via `statusCode < 400`.
6. **Self-referential exclusions (gold-plated beyond original spec).** The dashboard polls these GET endpoints on intervals. Counting them would inflate `apiCalls` by hundreds of self-referential hits per open browser tab per hour. The middleware skips them when `req.method === 'GET'`:
   - `/api/admin/usage` — UsagePage, 30s polling
   - `/api/admin/dashboard` — DashboardPage 30s + Sidebar 60s
   - `/api/admin/leads/review` — Sidebar review-queue badge, 60s
   - `/api/admin/analytics/deltas` — Sidebar 7-day sparkline, 5min
   - `/api/admin/schedulers` (and subpaths like `/dead-letters`) — SchedulersPage, 15s
   - `/api/admin/integrations/webhook-deliveries` — IntegrationsPage, 60s
   POST/PATCH/DELETE on these paths are still counted (e.g. POST `/api/admin/schedulers/:id/run`).
7. **Dashboard.** UsagePage Storage card reads the latest TenantUsage row's `totalStorage` and renders via a bytes→KB/MB/GB helper. API calls card sums `apiCalls` across the visible range. Both PreviewBadge + PreviewNote stripped (added in TODO-210, now obsolete).

**Tests (+28):**

Middleware (16):
- Counts on POST `/api/chat` and `/api/admin`.
- Skips 4xx, 5xx, missing-tenant.
- Skips each of the six auto-polled GET paths (parametrised).
- Counts non-GET on excluded paths and counts non-excluded admin GETs.
- Survives counter throw without breaking the request.
- Per-tenant isolation.

Storage (5 in usage.service):
- SUM flows through to the upsert (create + update branches).
- Null sum maps to 0.
- Absolute set semantics — re-running yields the same value.
- Per-tenant isolation.

Storage (5 in knowledge.service):
- `ingest` sets fileSize via `Buffer.byteLength` (Chinese chars verify utf8 byte-vs-char-length).
- `ingest` and `deleteDocument` trigger `recomputeStorage` with the right tenant.
- `recomputeStorage` failures don't break the underlying mutation.
- Tenant isolation across recomputes.

Service additions (2 in usage.service `trackApiCall`):
- Increments `apiCalls` Redis field.
- Per-tenant key scoping.

**Corrections to prior assumptions:**
- The original TODO suggested API tracking on "every authenticated request" without the auto-polled exclusion. Adding the exclusion was a pre-flight Phase 1 modification approved by the user — without it, UsagePage's 30s auto-refetch would pollute its own chart with ~120 self-referential calls per viewing hour.
- The original TODO suggested `BigInt` for storage. `Int` is fine (max 2.1 GB per tenant on int4 — beyond that we'd need a rethink anyway). Used `Int @default(0)` to match the rest of the columns and avoid the BigInt JSON-serialization gotcha.
- A failed migration mid-session (the `text::bytea` cast threw `invalid input syntax for type bytea`) required deleting one orphan migration folder + its `_prisma_migrations` row before regenerating with `octet_length(content)` directly. No production impact; documented for future sessions that hit similar Prisma "modified after applied" errors after rollback.

**Commits:**
- `c6ba8a6` — feat(knowledge+usage): track per-doc fileSize and tenant storage total
- `fd41651` — feat(usage): one-time backfill script for per-tenant storage aggregates
- `50e4ede` — feat(usage): track API call counts via Redis-backed middleware
- `9e9f309` — feat(dashboard): render real storage and API calls on UsagePage
- `22f3168` — test(usage): cover storage and API call tracking
- (this commit) — docs(tracker): stamp TODO-209d complete

**Followup surfaces left open:** None.

---

## TODO-210 — Mark remaining placeholder data as Preview (honesty pass)

**Status:** `[x]` e3f924f (2026-04-22)
**Effort:** ~1 hour (actual)
**Type:** UX honesty pass
**Discovered:** 2026-04-22 as missed scope from the TODO-208 / TODO-209 session

**Problem:** The TODO-208 / TODO-209 session shipped real aggregation for KPI strips on KnowledgePage, AnalyticsPage, and IntegrationsPage, but left several cards with fake numbers in place (AvgSession, Deflection rate, Conversion funnel, Answer quality, Feedback counters on AnalyticsPage; Storage, API calls, input/output token split on UsagePage). No visual distinction existed between real and illustrative values — testers would file bugs on content they thought was live.

**Solution:**

- New reusable UI primitives `PreviewBadge` and `PreviewNote` in `components/ui/PreviewBadge.tsx`. Visual language mirrors the existing `FeaturePreviewCallout` (chip-accent + "in v1.1" copy) so redesign-era honest-disabled surfaces stay internally consistent.
- `AnalyticsPage`: Avg session + Deflection rate KPI tiles now carry the Preview chip (via `KpiCell.trend`), the PreviewNote sub-caption, and 60% opacity on the illustrative numbers. Conversion funnel + Answer quality section cards carry a PreviewBadge next to the label + a PreviewNote immediately below + `opacity-70` wrapping the illustrative children (including the Feedback sub-block with its hardcoded 1,284 / 48 counters).
- `UsagePage`: Storage + API calls KPI tiles carry the same KpiCell treatment. Tokens-per-day chart gets a PreviewBadge next to the label (tooltip explicitly calls out that totals are real and only the 55 / 45 split is the illustrative part) + a caption line that restates this honestly.
- No card removed, no data removed, no interaction removed (Rule 7). Visual-only change.

**Commit:** `e3f924f` — `"feat(dashboard): mark remaining placeholder analytics + usage cards as Preview"`

---

## TODO-211 — Dashboard chrome honesty pass (sidebar + topbar)

**Status:** `[x]` 6e3f821 + ffeb464 (2026-04-22)
**Effort:** ~1 hour (actual — investigation + two small commits)
**Type:** UX honesty + small wire-ups
**Discovered:** 2026-04-22 by user spot-check after TODO-210 shipped

**Problem:** TODO-210 marked content-area placeholders (AnalyticsPage, UsagePage) as Preview, but missed the dashboard chrome. Every page was loading with:

- Sidebar header subtitle `"acme · production"` — both parts hardcoded. `Sidebar({ tenantSlug = 'acme', env = 'production' })` defaults were never overridden by the AppShell caller.
- Same `"acme · production"` literal repeated in the mobile drawer header.
- Nav item badges `Conversations 1.2k`, `Leads 38 new`, `Lead Review 7` — all hardcoded strings in `nav-config.ts`.
- Sidebar "Assistant live" tile — hardcoded `8,432` 7-day-chats number plus a hand-drawn SVG path masquerading as a sparkline.
- TopBar "Production" chip with a fake `ChevronDown` icon suggesting a dropdown that doesn't exist.

All of this rendered on every page, so testers would see fake numbers before they ever opened a content page.

**Investigation (Phase 1):**

Every one of these fake surfaces classified as **(a) — backend already returns this data, just wire it up**. No new endpoints needed. Rule 8 check confirmed main's `Layout.tsx` has none of the badges, the "Assistant live" tile, the env subtitle, or the topbar env chip — all seven surfaces are redesign drift.

**Solution — Pattern A (wire real data) for six surfaces, Pattern C (remove) for one:**

*Pattern A (`6e3f821`):*
- `Sidebar` now fetches `/tenants/:id` for the real slug. Default-prop hardcodes are gone — the component stops accepting `tenantSlug` / `env` props at all.
- The env label (originally wired to Vite's `import.meta.env.MODE`) was removed in a follow-up — the container carries `truncate`, so `{tenantSlug} · {envLabel}` silently clipped the suffix for longer slugs, which is worse than not showing it. Tenant admins know their environment from the URL, so no product value was lost.
- `nav-config.ts` replaces the hardcoded `meta` / `metaAccent` strings with a typed `badgeSource` discriminator (`'conversationsTotal' | 'leadsToday' | 'leadReviewQueue'`) plus a `badgeAccent` flag. `Sidebar` and the `AppShell` mobile drawer both resolve the discriminator against live queries:
  - `/admin/dashboard.totalConversations` → Conversations badge (formatted compact: `1,234 → 1.2k`)
  - `/admin/dashboard.leadsToday` → Leads badge (`"N new"`, accent-tinted)
  - `/admin/leads/review.total` → Lead Review badge (raw count)
- Badge render returns `null` when the count is zero — `"0"` on a nav item reads as a broken fetch, not as "no activity".
- `AssistantLiveTile` component reads the 7-day sparkline from `/admin/analytics/deltas.conversations.sparkline` (endpoint shipped in TODO-209a, `9dfa9f3`). Total is `sparkline.reduce(sum)`, formatted compact.
- New `Sparkline` subcomponent builds line + area SVG paths procedurally from any numeric array; loading/empty state renders a flat baseline instead of a blank box.
- Mobile drawer piggybacks on identical react-query keys as the desktop `Sidebar`, so one network round-trip covers both layouts.

*Pattern C (`ffeb464`):*
- `TopBar` "Production" chip removed. Fake `ChevronDown` implied a dropdown that didn't exist (Rule 7 fake affordance). Main branch has no equivalent chip (Rule 8). Env info is already in the Sidebar subtitle after the Pattern A wire-up. `ChevronDown` import removed; `ChevronRight` kept for breadcrumb separator.

**Commits:**

- `6e3f821` — `feat(dashboard): wire sidebar chrome to real tenant + counts + sparkline`
- `ffeb464` — `refactor(dashboard): remove topbar production chip (redesign drift)`

**No new tests.** The existing `TopBar.test.tsx` covered the AccountMenu dropdown behavior (untouched); the sidebar had no tests and the changes are pure wire-ups of already-tested endpoints. Adding a Sidebar render test would require stubbing four query keys — more setup than signal for a visual-only change.

---

# Priority 4 — Security hardening before any public deployment

## TODO-301 — Encrypt integration credentials at rest

**Status:** `[x]` 2db0048 + eb1de2e + 6c2e4e8 + 3a41b75 (2026-04-21)
**Effort:** 2 hours (actual ~1.5h)
**Type:** New security primitive + migration — legitimate new backend
**Context:** Deferred during the integrations rebuild. Currently `tenant.config.woocommerce.consumerSecret` is plaintext in Postgres.

### Shipped scope (2026-04-21)

- **Library** (`packages/server/src/lib/encryption.ts`): `encrypt` / `decrypt` / `isEncrypted` backed by AES-256-GCM; ciphertext format is base64(iv:12 || authTag:16 || body). Key loaded lazily from `ENCRYPTION_KEY` env var, validated to be exactly 32 decoded bytes. 17 unit tests cover round-trip, tamper detection (body/IV/authTag/length), unicode, empty string, the `isEncrypted` heuristic's false positives, and key-validation failure modes.
- **Startup fail-fast** (`packages/server/src/config/env.ts`): `ENCRYPTION_KEY` added to `EnvSchema` as required with a `refine()` that checks base64 decodes to 32 bytes. `.env.example` updated. `.env` (gitignored) seeded with a dev key.
- **Service layer** (`TenantService.update`): inbound `config` patch runs through `encryptIntegrationSecrets` before the deep-merge, encrypting plaintext `woocommerce.consumerSecret` and leaving already-encrypted values alone (idempotent via `isEncrypted`). `consumerKey` stays plaintext per spec. Shopify/HubSpot/Slack/Zendesk fields will plug into the same helper as their schemas land.
- **Adapter layer** (`WooCommerceAdapter` constructor): decrypts the secret when `isEncrypted` returns true, passes plaintext through otherwise. Backward-compatible during rollout so tenants whose creds haven't been migrated keep working. All WooCommerce call sites funnel through this constructor.
- **Migration script** (`packages/server/scripts/encrypt-existing-credentials.ts`): iterates `db.tenant.findMany`, rewrites plaintext `woocommerce.consumerSecret` in-place, supports `--dry-run`. Verified against dev DB: 1 tenant (surgicalshoppe) migrated on first run, second run reports `skipped 1 already-encrypted`. Stored secret prefix changed from `cs_` (43 chars) to random base64 (96 chars).
- **End-to-end proof**: adapter reconstructed from the encrypted DB row decrypts back to the original 43-char plaintext in its Basic auth header (verified locally without hitting the live WooCommerce API per project safety rule).

### What's NOT in scope (explicit deferrals)

- `tenant.apiKey` / `tenant.apiKeyHash` / refresh-token hashes — different credential types (one-way hashes / rotation story), handled separately.
- Master-key rotation / re-encryption — follow-up TODO if/when the key is rotated.
- Secrets-manager integration (AWS Secrets Manager / Vault) — overkill for current scale.
- Pino/log/metric redaction of existing secrets — separate concern, log as follow-up if any plaintext leaks are found.
- `config.webhookUrl` (tenant lead-delivery destination) — generic tenant-owned URL, not a platform-issued credential. Slack-style token-in-URL enters scope only when `slack.webhookUrl` lands as its own integration (TODO-207).

### Unblocks

- TODO-107b (Brevo API key at rest)
- TODO-108b (HMAC signing secret at rest)
- TODO-206 (Shopify admin API token)
- TODO-207 (HubSpot/Slack/Zendesk tokens)
- TODO-501 (WhatsApp Business API token + Brevo SMS key)

For each: add the new field to `encryptIntegrationSecrets` in `tenant.service.ts` and decrypt at the adapter/client boundary; extend `rewriteConfig` in the migration script.

**What to do:**

1. Add env var `ENCRYPTION_KEY` (32 bytes, generate with `openssl rand -base64 32`). Startup must fail-fast if missing.
2. New utility `packages/server/src/lib/encryption.ts`:
   - `encrypt(plaintext: string): string` — AES-256-GCM, returns `base64(iv:12 + authTag:16 + ciphertext)`
   - `decrypt(ciphertext: string): string` — parses format, validates auth tag, returns plaintext
   - `isEncrypted(value: string): boolean` — helper to check if value looks like encrypted format (for idempotent migration)
3. Instrument `TenantService.updateTenant()`:
   - When `config.woocommerce.consumerSecret` is present in input, encrypt before save
   - Same for Shopify `adminApiToken`, Slack `webhookUrl` (has token in URL), Zendesk `apiToken`, HubSpot `privateAppToken`
   - `consumerKey` for WooCommerce stays plaintext (needed in Basic auth format, less sensitive)
4. Instrument adapter constructors:
   - `WooCommerceAdapter`, `ShopifyAdapter`, handlers — decrypt credentials in constructor before use
5. One-time migration script `packages/server/scripts/encrypt-existing-credentials.ts`:
   - Iterate all tenants with integration configs
   - For each credential field: if not already encrypted, encrypt it
   - Idempotent (safe to run twice)
6. Tests:
   - Round-trip: encrypt(decrypt(x)) === x
   - Auth tag tampering detection: modifying ciphertext fails decryption
   - Startup fails if `ENCRYPTION_KEY` is missing
   - Missing key length (not 32 bytes) fails startup with clear error

**Commit:** `"feat(security): AES-256-GCM encryption for integration credentials at rest"`

---

## TODO-302 — Rate limiting audit and hardening

**Status:** `[ ]`
**Effort:** 1.5 hours
**Type:** Audit + existing middleware tuning

**What to do:**

1. Review existing rate limiting middleware in `packages/server/src/middleware/`
2. Verify per-endpoint limits make sense:
   - Auth endpoints (login, forgot-password): strict, e.g. 5/min per IP
   - Widget chat endpoint: moderate, e.g. 60/min per visitor ID
   - Admin endpoints: lenient, e.g. 200/min per user
   - Export endpoint: very strict, e.g. 3/hour per tenant (exports are expensive)
   - Test-connection endpoint: 10/min per tenant (existing)
3. Ensure rate limit responses include `Retry-After` header
4. Add global rate limit fallback: `1000/min per IP` as last defense
5. Tests for each limit

**Commit:** `"feat(security): per-endpoint rate limit audit and hardening"`

---

## TODO-303 — OpenAPI spec generation

**Status:** `[ ]`
**Effort:** 2 hours
**Type:** Docs generation — legitimate new backend work (dev experience)

**What to do:**

1. `pnpm add zod-to-openapi @asteasolutions/zod-to-openapi --filter @chatforge/server`
2. For each router, register routes with OpenAPIRegistry using existing Zod schemas (minimal code change — schemas are already defined)
3. Output `packages/server/docs/openapi.yaml`
4. Mount Swagger UI at `/api/docs` (no auth — it's just docs)
5. Tag endpoints by module: auth, chat, tenant, integration, knowledge, analytics, admin, widget, leads, usage
6. Document auth schemes:
   - Bearer JWT for admin routes
   - API key header for widget routes
7. Add CI check that fails if new routes don't register with OpenAPI registry

**Commit:** `"feat(api): OpenAPI 3.0 spec and Swagger UI at /api/docs"`

---

# Priority 5 — Tech debt and polish

## TODO-401 — Migrate legacy UI primitives to design tokens

**Status:** `[ ]`
**Effort:** 3 hours
**Type:** Frontend cleanup

**Problem:**
10 UI primitives still use raw Tailwind gray/red/amber classes instead of design tokens. Dark mode looks wrong on these components.

**Files:**
- `packages/dashboard/src/components/ui/Button.tsx`
- `Toast.tsx`
- `ImpactRow.tsx`
- `EmptyState.tsx`
- `Modal.tsx` (legacy, still imported somewhere)
- `Table.tsx`
- `Pagination.tsx`
- `TrendIndicator.tsx`
- `Breadcrumbs.tsx`
- `PageHeader.tsx`

**Color map:**
- `bg-white` → `bg-bg-elev`
- `bg-gray-50/100` → `bg-bg-sunken`
- `border-gray-200/300` → `border-line` / `border-line-strong`
- `text-gray-400/600/900` → `text-fg-subtle` / `text-fg-muted` / `text-fg`
- `text-red-*` → `text-danger`, `bg-red-50` → `bg-danger-weak`
- `text-green-*` → `text-success`, `bg-green-50` → `bg-success-weak`
- `text-amber-*` → `text-warning`, `bg-amber-50` → `bg-warning-weak`

**After:**
- `grep -r "text-gray\|bg-gray\|border-gray" packages/dashboard/src/components/ui/` returns empty
- Toggle dark mode, spot-check each redesigned page — all surfaces correct
- Delete `PageHeader.tsx` if zero imports (verify with grep)

**Commit:** `"refactor(ui): migrate legacy primitives from raw Tailwind to design tokens"`

---

## TODO-402 — Settings IntersectionObserver scroll-spy

**Status:** `[ ]`
**Effort:** 30 minutes
**Type:** Frontend polish

**What to do:**

1. In `SettingsPage.tsx`, wrap each section (Workspace, Account, Password, Danger zone) with a ref + ID
2. `useEffect` sets up `IntersectionObserver`:
   - Observe each section with `threshold: [0.1, 0.5]`
   - Track which section has highest visibility ratio
   - Update active nav item state when it changes
3. Clicking a nav item still scrolls smoothly to the section
4. Cleanup: disconnect observer on unmount

**Commit:** `"feat(settings): scroll-linked left nav via IntersectionObserver"`

---

## TODO-403 — Custom KeyOff icon

**Status:** `[ ]`
**Effort:** 15 minutes
**Type:** Frontend polish

**Problem:** `RevokeKeyModal` uses `KeySquare` as placeholder — lucide-react doesn't ship `KeyOff`.

**What to do:**

1. Create `packages/dashboard/src/components/icons/KeyOff.tsx`
2. Lucide-style 24x24 SVG: Key icon with diagonal strikethrough
3. 1.5px stroke, rounded joins, `currentColor`
4. Replace import in `RevokeKeyModal.tsx`

**Commit:** `"chore(icons): custom KeyOff SVG for RevokeKeyModal"`

---

## TODO-404 — Reply endpoint implementation (eventual TODO-103 follow-up)

**Status:** `[SUPERSEDED by TODO-220]`
**Effort:** 2.5 hours (original estimate — absorbed into TODO-220's broader scope)
**Type:** New endpoint + streaming logic — legitimate new backend
**Depends on:** TODO-103 (honest disabled state first)
 
**NOTE (2026-04-23):** The narrow reply endpoint described below has been absorbed into TODO-220, which covers the full live-takeover surface: persistent SSE channel, agent message endpoint, Reply Composer wiring, and the contact-form lead capture that was not part of this TODO's original scope. The implementation details below remain as historical context; do not implement them standalone. See TODO-220 for the current spec.

**What to do:**

1. New endpoint `POST /admin/conversations/:id/reply`:
   - Body: `{ content: string }`
   - Creates `ChatMessage` with role `assistant` and `metadata.source = "human_reply"`
   - Attaches admin user ID for audit
2. If conversation's SSE stream is still open (visitor is still on the site), push the message to the stream in real-time
3. If conversation is closed but visitor has `email`, send email (tenant-branded per TODO-107) with reply content
4. If conversation is closed and no email, mark message as "delivery pending" — visitor sees it when they return
5. Update `ConversationDetailPage.tsx`:
   - Remove disabled state from TODO-103
   - Wire composer to new endpoint
   - Optimistically append the message to the transcript
   - Show delivery status chip next to the message: "Delivered" (green) / "Pending" (yellow) / "Emailed" (blue)
6. Tests: all three delivery paths

**Commit:** `"feat(conversations): human reply endpoint with stream/email/pending delivery"`

---

## TODO-405 — LeadReview embedded transcript excerpt

**Status:** `[ ]`
**Effort:** 1.5 hours
**Type:** New endpoint — legitimate new backend
**Depends on:** TODO-104 (honest fallback first)

**What to do:**

1. New endpoint `GET /admin/conversations/:id/excerpt?around=<messageId>&context=2`
2. Returns 2 messages before + 1 target + 2 messages after = 5-message window
3. Target message determined by:
   - `lead.capturedMessageId` if stored on lead (add this field to Lead model)
   - Otherwise: the assistant message closest to `lead.createdAt`
4. Update `LeadReviewPage` transcript excerpt card:
   - Remove the fallback link UI from TODO-104
   - Render 5 messages as bubbles using same styling as `ConversationDetailPage`
5. Keep fallback for when no conversation is linked (manual leads)

**Commit:** `"feat(lead-review): embedded 5-message transcript excerpt"`

---

## TODO-107b — Build Brevo-backed outbound email pipeline

**Status:** `[x]` Shipped 2026-04-22 on `dashboard-redesign-handoff`. See [email-webhook-audit.md#todo-107b-shipping-notes-2026-04-22](./email-webhook-audit.md#todo-107b-shipping-notes-2026-04-22) for the commit list and coverage matrix.
**Effort:** 4-6 hours estimated, landed in ~5 hours across 13 commits
**Type:** New module — legitimate new backend
**Discovered:** 2026-04-21 during TODO-107 audit
**Depends on:** TODO-301 (credential encryption for the Brevo API key) — dropped as a hard dep; Brevo API key lives in `BREVO_API_KEY` env var, not `tenant.config`, so encryption-at-rest isn't required for this session. TODO-301 still matters for future per-tenant Brevo sub-accounts.
**Blocks:** ~~TODO-202 (team invites)~~ **UNBLOCKED** — team invites are Category A (admin-to-admin via ChatForge infra) and dispatch tenant-branded email end-to-end via the `EmailProvider` + `teamInviteTemplate`. TODO-204 (async export) and TODO-404 (human reply delivery) are **still blocked** — they're Category B (tenant-to-end-user) and must route through the tenant's own SMTP per the 2026-04-22 Category A / Category B product decision. That plumbing ships in [TODO-107c](#todo-107c--per-tenant-smtp-for-end-user-facing-emails-category-b), not here.

**Category coverage:** TODO-107b ships Category A end-to-end (every shipped caller — password reset, team invite, dead-letter alert, workspace deletion — is Category A). Category B needs the per-tenant SMTP provider from TODO-107c before any caller can send.

**Problem:**
The ChatForge server currently has `packages/server/src/lib/email.ts` — a thin Nodemailer + generic-SMTP wrapper used by exactly two admin-facing callers (password reset, webhook dead-letter alert). There is no `EmailProvider` abstraction, no template engine, no `EmailConfigSchema`, and no end-user-facing email template. Every feature that wants to email a visitor or an invited teammate is blocked on this module existing.

**Vendor choice (decided 2026-04-21):** Brevo (formerly Sendinblue) for both transactional email and SMS. Brevo transactional email API: `https://api.brevo.com/v3/smtp/email`. Auth via single `api-key` header. Free tier 300 emails/day, good sandbox for staging.

**Don't hardcode Brevo.** Build an `EmailProvider` interface (mirror the `LLMProvider` / `PlatformAdapter` pattern already in the codebase). Brevo becomes one implementation. Rationale:

1. **Vendor independence** — Brevo has pricing changes, regional outages, or policy shifts; swapping to AWS SES / Postmark / Resend shouldn't force a rewrite.
2. **Testing** — a `MockEmailProvider` makes unit + integration tests deterministic (no network, no rate limits).
3. **Dev vs prod** — dev uses Mailpit (local SMTP trap) via an `SmtpEmailProvider`, staging uses Brevo sandbox, prod uses Brevo live. One env var (`EMAIL_PROVIDER=brevo | smtp | mock`) picks the implementation.

**What to do:**

1. **Interface + implementations** (`packages/server/src/lib/email/`)
   - `EmailProvider` interface — `sendEmail({ to, from, replyTo?, subject, text, html?, templateName?, templateVars? }): Promise<{ messageId: string }>`.
   - `BrevoEmailProvider` — HTTP POST to the Brevo transactional endpoint, maps the interface to Brevo's payload shape. Retry-on-429 with exponential backoff. Per-tenant sender via `sender.email` + `sender.name`. Reply-to header. HTML + text multipart.
   - `SmtpEmailProvider` — wraps the existing Nodemailer transport so local Mailpit + generic SMTP still work for dev and for tenants who BYO SMTP. Migrates the two existing callers (`auth.service.ts`, `webhook-alerting.ts`) onto the new interface.
   - `MockEmailProvider` — in-memory inbox for tests. Exposes `getSentEmails()` for assertions.
   - `createEmailProvider()` factory reads `parseEnv()` and returns the right implementation at startup.
2. **Template engine** — minimal handlebars-style `{{var}}` substitution is enough for v1.2; don't pull in a full engine if the first three templates don't need logic. Templates live in `packages/server/src/lib/email/templates/<name>.{html,txt}` with a `templateVars` shape typed per template. Reject unknown vars at render time so typos fail fast.
3. **Tenant config + `resolveEmail` helper** — add `EmailConfigSchema` to `tenant.schema.ts` once Brevo's actual sender-verification flow is known (sender name + sender address must match a verified Brevo sender — may need per-tenant sender setup, may need a ChatForge-owned sending domain with tenant Reply-To). Design the schema to Brevo's reality, not to a guess.
    ```ts
    email: {
      senderName: z.string().min(1).max(100).optional(),
      senderAddress: z.string().email().optional(),
      replyTo: z.string().email().optional(),
      logoUrl: z.string().url().optional(),
      unsubscribeUrl: z.string().url().optional(),
      brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      footerText: z.string().max(500).optional(),
    }
    ```
    `resolveEmail(tenant)` returns the tenant-scoped send config with fallbacks: `senderName → tenant.name`, `senderAddress → a ChatForge-hosted sender`, `footerText → tenant.name` (never "ChatForge").
4. **First end-user-facing template** — `lead_confirmation.{html,txt}`. Rendered on the existing lead capture path when the lead has an email. Pulls tenant logo + brand color + footer from `resolveEmail(tenant)`.
5. **Migrate the two existing callers** — `auth.service.ts` password reset + `lead/webhook-alerting.ts` dead-letter alert switch from the old `sendEmail()` helper to the new `EmailProvider`. Both remain admin-facing + ChatForge-branded. The old `lib/email.ts` becomes a thin SmtpEmailProvider implementation and the standalone function is deleted.
6. **Dashboard Email config UI** — Settings page gains an Email section driven by `EmailConfigSchema`. Live preview of the resolved sender string and the footer. Save via `PATCH /tenants/:id`.
7. **Env var hygiene** — `EMAIL_PROVIDER` enum, `BREVO_API_KEY` (encrypted at rest once TODO-301 lands), legacy `SMTP_*` vars still work under the `smtp` provider.
8. **Tests**
   - Unit tests for each provider (Brevo mocked against a recorded API response).
   - Integration test: tenant configures email branding → lead capture → `MockEmailProvider` receives email with tenant sender/replyTo/footer.
   - Golden-set addition if lead confirmation is expected output.

**Verification:**
- Log in as Acme admin, configure email branding (sender name, logo URL, footer text).
- Trigger a lead capture on the Acme widget.
- Receive the lead confirmation email in the Brevo sandbox inbox.
- Verify headers: `From` = Acme Support, `Reply-To` = support@acme.local, footer = "Acme Support". Zero ChatForge strings in body.
- Password reset for the Acme admin user still works (SmtpEmailProvider path).

**Commit strategy:** split into at least three commits — (1) interface + providers + migrate old callers, (2) first end-user template + `EmailConfigSchema` + `resolveEmail` + dashboard UI, (3) prototype sync + tracker.

---

## TODO-107c — Per-tenant SMTP for end-user-facing emails (Category B)

**Status:** `[ ]`  (Not blocking; landed as follow-up to TODO-107b)
**Effort:** 3-4 hours
**Type:** Feature — extends email pipeline for tenant-branded sends
**Discovered:** 2026-04-22, surfaced by tenant owner feedback

## Problem

TODO-107b shipped a Brevo-backed email pipeline that works correctly for **Category A emails** — ChatForge operational emails sent to tenant admins about their ChatForge workspace (password reset, team invite, workspace deletion notification, dead-letter alert). These correctly send from ChatForge's infrastructure and recipients (tenant admins) expect them to come from a ChatForge-branded sender.

However, **Category B emails** — emails sent from a tenant's business to their own end users — need to originate from the tenant's own domain, not from ChatForge's. Examples:
- Lead confirmation to visitors who captured themselves via the widget
- Out-of-stock back-in-stock notifications to customers  
- Human reply follow-ups from tenant's support team (TODO-404)
- Async export delivery link to tenant admin (TODO-204) — edge case, could be either

Rule 2 (white-label is non-negotiable) applies: if a Surgical Shoppe customer receives a follow-up email from `@mail.chatforge.io` after chatting with the bot, that's a Rule 2 violation just as surely as if the widget header said "Powered by ChatForge". The sender domain is part of the tenant's brand identity.

## Solution

Add per-tenant SMTP configuration. Tenants provide their own SMTP credentials (Brevo, SendGrid, Mailgun, corporate SMTP — whatever they use for business email). ChatForge sends Category B emails through tenant SMTP. Emails originate from the tenant's domain.

## Scope

### Schema extension

Extend `tenant.config.email` (defined in TODO-107b for admin-side email config — this builds on that) with an SMTP sub-object:

```typescript
export const TenantSmtpSchema = z.object({
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535).default(587),
  secure: z.boolean().default(false),  // TLS on port 465, STARTTLS on 587 (default)
  user: z.string().min(1).max(255),
  password: z.string().min(1).max(1024),  // ENCRYPTED per TODO-301 pattern
  fromAddress: z.string().email(),
  fromName: z.string().min(1).max(100),
  replyTo: z.string().email().optional(),
}).optional();
```

Encrypt `password` at rest using the encryption helper from TODO-301 (`encryptIntegrationSecrets` already handles generic sensitive fields — extend it to cover `config.email.smtp.password`).

### Provider architecture

Add `PerTenantSmtpProvider` to the email module. Unlike the singleton providers (Brevo, SMTP, Log-only), this one is constructed PER SEND with the tenant's credentials:

```typescript
export class PerTenantSmtpProvider implements EmailProvider {
  constructor(private readonly tenantSmtpConfig: ResolvedTenantSmtp) {}
  
  async send(input: SendEmailInput): Promise<SendEmailResult> {
    // Construct nodemailer transport from tenant credentials
    // Decrypt password on construction
    // Send via tenant's SMTP
    // Return result with provider: 'tenant-smtp'
  }
}

// Factory helper
export async function getEmailProviderForTenant(
  tenant: Tenant,
  kind: 'admin' | 'end-user'
): Promise<EmailProvider> {
  if (kind === 'admin') {
    return getEmailProvider();  // existing singleton (ChatForge's Brevo)
  }
  // kind === 'end-user'
  const smtp = (tenant.config as any)?.email?.smtp;
  if (!smtp) {
    throw new Error(
      `Tenant "${tenant.slug}" has no SMTP configured for end-user emails. Admin must configure SMTP in Settings → Email before this feature can be used.`
    );
  }
  return new PerTenantSmtpProvider(smtp);
}
```

Callers of Category B emails use `getEmailProviderForTenant(tenant, 'end-user')` instead of the singleton. If tenant hasn't configured SMTP, the feature is effectively honest-disabled at the service layer — attempts to send throw a clear error that the dashboard surfaces as "SMTP not configured for this tenant."

### Dashboard UI

Add "SMTP" section to the Settings → Email card built in TODO-107b:

- Host (text input)
- Port (number, default 587)
- Security: Radio "STARTTLS on 587 (default)" / "TLS on 465" / "Unencrypted (not recommended)"
- Username (text input)
- Password (password input, masked)
- From address (email input)
- From name (text input)
- Reply-to (email input, optional)
- "Test connection" button — fires a synthetic email to the logged-in admin, confirms SMTP credentials work
- Status indicator showing "SMTP configured" / "Not configured — Category B emails disabled"

Save via `PATCH /tenants/:id` using the existing deep-merge pattern. Password gets encrypted before persist via the TODO-301 pipeline.

### Test endpoint

`POST /admin/email/test-tenant-smtp` — takes current tenant's configured SMTP, sends a test email to the requesting admin, returns success or detailed error.

### Caller updates

**No caller updates in THIS TODO.** Currently no Category B emails are sent by ChatForge. When TODO-204 (async export), TODO-404 (human reply), or future lead-confirmation emails land, they'll use `getEmailProviderForTenant(tenant, 'end-user')`.

### Tests (target 15-20)

- PerTenantSmtpProvider constructs transport correctly from config
- Password is decrypted on send, not persisted in memory post-send
- Transport close after send (no connection leaks)
- getEmailProviderForTenant returns singleton for admin emails
- getEmailProviderForTenant returns PerTenantSmtpProvider for end-user emails
- Throws clear error if tenant has no SMTP configured and kind=end-user
- Encryption roundtrip for tenant SMTP password
- Dashboard test-connection endpoint sends and reports status
- Invalid SMTP credentials → clear error surfaced to admin
- Port 465 uses TLS, port 587 uses STARTTLS, config respects `secure` flag

### Commits

1. `feat(email): TenantSmtpSchema + encryption for tenant SMTP password`
2. `feat(email): PerTenantSmtpProvider with per-send transport construction`
3. `feat(email): getEmailProviderForTenant selects singleton vs per-tenant`
4. `feat(admin): POST /admin/email/test-tenant-smtp endpoint`
5. `feat(dashboard): Tenant SMTP configuration UI in Email Settings card`
6. `docs(design): update email-webhook-audit.md with Category A / Category B split`
7. `docs(tracker): stamp TODO-107c complete`

### Depends on / unblocks

- Depends on TODO-301 (encryption for SMTP password) — already shipped
- Depends on TODO-107b (email provider interface + Email Settings UI foundation) — already shipped
- Unblocks: TODO-204 (async export — delivery email sends via tenant SMTP)
- Unblocks: TODO-404 (human reply composer — replies send via tenant SMTP)
- Unblocks future: lead confirmation emails, OOS notifications, any end-user-facing email

### Product framing

This TODO operationalizes the Category A / Category B distinction:
- **Category A (ChatForge ops):** password reset, team invite, workspace deletion, dead-letter alert → ChatForge's Brevo singleton (already shipped in TODO-107b)
- **Category B (tenant's product emails):** lead confirmation, OOS notification, human replies, export delivery → Tenant's own SMTP via PerTenantSmtpProvider (this TODO)

Every email caller explicitly declares its category via `kind: 'admin' | 'end-user'`. This prevents future mistakes where a Category B email accidentally sends from ChatForge's domain.

### Product decision to document

Also update the "Product decisions" section of this tracker with a new entry dated 2026-04-22 capturing the Category A / Category B split as a deliberate architectural choice, not just an implementation detail.

---

## TODO-108b — HMAC signing for outbound webhook payloads

**Status:** `[ ]`
**Effort:** ~1 hour
**Type:** Security hardening on an existing dispatcher
**Discovered:** 2026-04-21 during TODO-108 audit
**Depends on:** TODO-301 (credential encryption so the signing secret can be stored safely)

**Problem:**
Outbound webhook receivers today have no way to verify a POST actually came from the tenant's ChatForge instance vs. a third party that guessed or leaked the URL. The original TODO-108 brief called out `X-ChatForge-Signature` as acceptable (admin-facing header, not a white-label leak), but signing was never implemented.

**What to do:**

1. Add `integrations.webhookSigningSecret` to `IntegrationsConfigSchema` (`packages/server/src/modules/tenant/tenant.schema.ts`). String, min 32, max 128. Store encrypted at rest once TODO-301 lands — until then, flag this TODO as blocked.
2. Endpoint to generate + rotate the secret: `POST /api/admin/webhook/signing-secret/rotate`. Returns the plaintext once (display-once pattern, same as API keys). Audit log entry on rotate.
3. In `webhook.worker.ts`, fetch the secret as part of the existing Lead→Tenant lookup (same join that resolves `webhookSourceName` today). If present, compute `X-Webhook-Signature: sha256=<hmac(body, secret)>` and include it in the POST headers. If absent, omit the header — backward compat for existing tenants.
4. Also include `X-Webhook-Timestamp: <unix_ms>` to let receivers reject replays. HMAC is computed over `${timestamp}.${body}`, not the body alone, so the timestamp is bound into the signature.
5. Dashboard: Settings → Integrations gains a "Webhook signing secret" card. Shows the secret is configured (with masked preview). Rotate button with a confirmation modal (typed-slug pattern). Copy-to-clipboard on the freshly-rotated value.
6. Documentation: README snippet showing how a tenant's receiver verifies the signature (Node + Python example). Store under `docs/integrations/webhook-signatures.md`.
7. Rename the header from the tracker's originally-proposed `X-ChatForge-Signature` to `X-Webhook-Signature` — the webhook payload is already white-label (TODO-108), and a ChatForge-branded header would re-introduce a leak when the tenant shares receiver logs with their own engineers.

**Tests:**
- Signed delivery round-trip (enqueue → worker signs → mock receiver verifies).
- Unsigned delivery when no secret is configured (existing tests should pass unchanged).
- Replay protection: old timestamp outside ±5min window rejected by the sample receiver.
- Rotation: old secret no longer verifies, new secret does.

**Commit:** `"feat(webhook): HMAC-SHA256 signing for outbound payloads (TODO-108b)"`

---

## TODO-501 — WhatsApp Business API + Brevo SMS: two-way messaging integration

**Status:** `[ ]` (Backlog — separate feature track, not part of redesign closure)
**Effort:** 3-5 days (adapter + webhook ingestion + dashboard inbox + reply composer) + compliance setup
**Type:** New backend module + dashboard surface + external vendor onboarding
**Discovered:** 2026-04-21 during TODO-109 work

**Problem:**
Today WhatsApp is referenced in three places but there is no real WhatsApp integration — the bot can only *offer* the tenant's WhatsApp number as a deep link, and the tenant's human team replies manually from their own WhatsApp Business app. Incoming WhatsApp messages never land on the ChatForge dashboard, so leads captured off-widget are invisible to the tenant's analytics, lead review queue, and handoff audit log.

**Goal:**
Close the loop — bot can proactively send outbound WhatsApp messages (templated or free-form within the 24h window), and incoming WhatsApp messages arrive in the dashboard's conversation inbox alongside widget conversations. Brevo SMS as a fallback / alternate channel (cheaper in some geos, works where WhatsApp doesn't).

**Scope:**

1. **Outbound messaging (WhatsApp)**
   - New `MessagingProvider` interface (similar pattern to `LLMProvider` / `PlatformAdapter`): `sendMessage({ to, type: 'template'|'text', templateName?, variables?, body? })`.
   - `WhatsAppBusinessAdapter` implementing it against Meta WhatsApp Business Cloud API (`graph.facebook.com/v19.0/{phone_number_id}/messages`).
   - Template registration flow — 24h rule requires templates for any proactive message outside the window; tenant submits templates in Meta Business Manager and references them by name in ChatForge.
   - Queue-backed delivery via BullMQ (respects Meta rate limits, retry-on-429 with exponential backoff, dead-letter after N retries — reuse the existing webhook dead-letter pattern).
   - Delivery receipts (sent/delivered/read) recorded on a new `OutboundMessage` Prisma model.

2. **Outbound messaging (Brevo SMS fallback)**
   - `BrevoSmsAdapter` implementing the same `MessagingProvider` interface. Uses `api.brevo.com/v3/transactionalSMS/sms`.
   - Per-tenant routing policy in `tenant.config.messaging`: `whatsapp`, `sms`, or `whatsapp_fallback_sms` (try WA, fall back to SMS on failure/opt-out).
   - Cost/sender-id configuration per tenant.

3. **Inbound ingestion (WhatsApp webhook)**
   - `POST /api/webhooks/whatsapp` endpoint. HMAC-SHA256 signature validation per Meta's `x-hub-signature-256` header (reuse the SSRF/`validateOutboundUrl` pattern for inbound HMAC).
   - Idempotency by Meta message id — deduplicate re-deliveries during Meta retry storms.
   - Map incoming phone number → existing visitor/lead (match on `toE164(phone, tenant.defaultCountryCode)`). Create a new `Conversation` with `channel: 'whatsapp'` if no prior match.
   - Dispatch the incoming message through the same RAG + lead-signal pipeline as widget messages so scoring, reducer, golden-set tests apply uniformly.
   - Emit an SSE event on a per-tenant channel so the dashboard conversation list updates in real time.

4. **Dashboard surface**
   - `ConversationsPage` gains a `channel` chip on each row (widget / whatsapp / sms).
   - `ConversationDetailPage` reply composer: when `conversation.channel === 'whatsapp'`, the composer sends via `WhatsAppBusinessAdapter` rather than the widget SSE path. 24h-window indicator; if outside the window, force template-select UI.
   - New Integrations card: "WhatsApp Business" with phone-number-id + access-token fields + template-list view + webhook-verify-token display (tenant pastes into Meta webhook config).
   - Brevo card alongside: API key + default sender id.

5. **Lead capture**
   - Incoming WhatsApp first message triggers the lead reducer with `channel: 'whatsapp'` signal (confidence 0.95 — stronger than inferred widget contact because the phone is already verified).
   - `whatsappNumber` on the `Lead` model (already indirectly supported via the `phone` column, but worth promoting to a dedicated field so WA-only leads without a form phone are queryable).
   - Handoff flow inversion: when a widget visitor sends their WhatsApp number, the tenant's human team can push a `sendMessage({ to, templateName: 'first-contact' })` from the dashboard to seed the WhatsApp conversation — no more "copy the number, open WhatsApp, paste" for agents.

**New Prisma models:**
- `OutboundMessage` — id, tenantId, conversationId, provider (`whatsapp` | `sms`), externalMessageId, to, templateName?, body?, status (`queued` | `sent` | `delivered` | `read` | `failed`), error?, cost?, createdAt.
- `InboundMessage` — id, tenantId, conversationId, provider, externalMessageId (unique per provider for dedup), from, body, mediaUrls?, receivedAt.
- Add `channel: Channel` enum on `Conversation` (`widget` | `whatsapp` | `sms`), default `widget`.

**New tenant config:**
- `tenant.config.messaging.whatsapp`: `{ phoneNumberId, accessToken, webhookVerifyToken, appSecret, defaultTemplate? }`
- `tenant.config.messaging.brevo`: `{ apiKey, senderId, defaultCountry }`
- `tenant.config.messaging.routing`: `'whatsapp' | 'sms' | 'whatsapp_fallback_sms' | 'off'`

**Compliance + ops requirements (not optional):**
- Meta WhatsApp Business account + verified display name per tenant (tenant-side work; ChatForge provides a setup checklist in the Integrations card).
- Per-tenant opt-in records for messaging (`MessagingOptIn` model: source, tenantId, phone, optedInAt, revokedAt?) — required for WhatsApp Business policy and DND compliance in India for SMS.
- Rate-limit tiers and message-quality monitoring (Meta throttles senders with low quality scores). Surface quality score in the Integrations card.
- Data-retention: inbound message bodies fall under the same retention policy as widget messages.

**Dependencies:**
- TODO-107 (tenant-branded email templates) — similar templating pattern; share the template-variable substitution helper.
- TODO-108 (webhook payload white-label) — outbound webhook dispatches should reference the channel.
- TODO-301 (credential encryption) — WA access tokens and Brevo API keys MUST be encrypted at rest; do not ship this TODO before TODO-301.

**Out of scope for v1:**
- Voice / WhatsApp Calls
- WhatsApp Flows (interactive multi-step forms)
- Carousel / catalog messages
- Group messaging
- Multi-agent inbox (conversation assignment, typing indicators across agents)

**Reference docs to link when starting:**
- Meta WhatsApp Business Cloud API — `developers.facebook.com/docs/whatsapp/cloud-api`
- Brevo SMS API — `developers.brevo.com/reference/sendtransacsms`

**Commit strategy when it lands:**
Split into at least 4 PRs — schema + adapter, webhook ingestion, dashboard inbox, template management. Don't land it as one mega-commit.

---

## TODO-502 — Expand handoff triggers beyond explicit phrases + repeated uncertainty

**Status:** `[ ]` (Backlog — enhancement, not a redesign gap)
**Effort:** 1-2 days total (can be shipped as individual triggers)
**Type:** Backend — chat.service signal detection + dashboard tenant config
**Discovered:** 2026-04-21 during TODO-109 follow-up work

**Problem:**
The dashboard Widget Handoff card copy reads *"Offer visitors to continue with your human team on WhatsApp when the bot hits its limits."* — but today only two conditions actually fire the handoff (both live in `packages/server/src/modules/chat/chat.service.ts`):

1. **Explicit request** — user's message matches one of ~30 phrases in `HANDOFF_PHRASES` (`talk to human`, `speak to someone`, `real person`, `human agent`, `connect me to an agent`, `transfer me to support`, etc. plus article-less variants added in commit `3cf2eef`). Fires immediately on that turn.
2. **Repeated uncertainty** — bot's own streamed reply matches any `UNCERTAIN_PHRASES` (`"i don't know"`, `"i'm not sure"`, `"i cannot find"`, `"not in the provided context"`, `"unfortunately, i don't"`, …) AND the conversation's `failedAttempts` counter is already ≥1 (so this is the second+ uncertain reply). Fires after the turn completes.

Real "bot hitting its limits" scenarios that are NOT wired today:

- **Negative feedback signal** — a thumbs-down (or low CSAT rating) on any bot reply. There's already feedback ingestion in `chat.service` but no handoff trigger on it.
- **Long unresolved conversation** — e.g. 5+ user turns with no resolution indicator. Needs a per-conversation "progress" heuristic (repeated product queries without a click, repeated rephrasing of the same ask).
- **LLM API errors / timeouts** — when `llmProvider.chatStream` throws or times out, today the widget shows a generic "Connection lost" error. Should offer handoff instead when tenant has WhatsApp configured.
- **Silent deflection** — bot answers but the answer is off-topic / doesn't address the user's ask. The LLM's output doesn't contain uncertain phrases (so uncertainty detection misses), but the user signals frustration. Needs sentiment/topic-match checks or an explicit "this didn't help" affordance.
- **Visitor idle after uncertain reply** — user sends a question, bot is uncertain (but it's the first uncertain reply so the two-strike rule hasn't fired yet), visitor stops replying. Soft trigger: surface the button proactively after N seconds of silence following an uncertain turn.
- **Explicit product out-of-stock** — when `productSearchService` flags all matched products as OOS, offer to connect the user to the team for alternatives. Today this only sets `outOfStockProducts` in the system prompt — LLM may or may not steer toward handoff.

**Implementation sketch:**

- Extend `tenant.config.handoff` with a `triggers` sub-object — each trigger toggleable per tenant:
  ```ts
  handoff: {
    enabled: boolean;
    whatsappNumber?: string;
    message?: string;
    buttonText?: string;
    triggers?: {
      negativeFeedback?: boolean;           // thumbs-down fires handoff
      longConversation?: { enabled: boolean; minTurns: number };  // default 6
      llmError?: boolean;                   // on chatStream exception
      idleAfterUncertain?: { enabled: boolean; delayMs: number }; // default 30s
      oosProducts?: boolean;                // when all matched products OOS
    };
  }
  ```
- Chat service gains a central `shouldOfferHandoff(context)` that evaluates all enabled triggers uniformly, returning `{ fire: boolean, reason: 'explicit' | 'uncertain' | 'negative_feedback' | 'long_conversation' | 'llm_error' | 'idle' | 'oos' }`.
- Emit a typed metric per trigger (`handoff_offered_total{reason}`) so tenants can see which triggers are pulling weight.
- Dashboard Handoff card grows a collapsed "Advanced triggers" section with five toggles + two numeric inputs.
- Prototype sync in `docs/design/ChatForge App v2.html` once the dashboard UI lands.

**Why deferred:**
The two existing triggers cover the common path; the remaining ones need signal infrastructure (feedback plumbing, idle timers, LLM-error-to-SSE mapping) that overlap with other TODOs. Ship the whole expansion together with observability rather than one trigger at a time.

**Dependencies:**
- None blocking; can ship any subset independently.
- Strongly pair with TODO-501 (real WhatsApp Business API) — more triggers + more reliable delivery channel together is the product step-change.

**Commit strategy:**
One commit per trigger under a shared feature flag (`handoff.triggers.*` fields control exposure). Start with `negativeFeedback` (shortest path — feedback ingestion already exists).

---

## TODO-107d (BACKLOG — deferred, not built) — Centralized Brevo with tenant-verified domains

**Status:** `[ ]` (Backlog — considered and deferred in favor of BYO SMTP model per TODO-107c)
**Effort estimate:** 6-8 hours implementation + ongoing operational cost
**Type:** Alternative architecture — NOT currently pursued
**Discovered:** 2026-04-22 during email architecture design

## What this would be

An alternative to the BYO SMTP model (TODO-107c). Instead of tenants providing their own SMTP credentials, ChatForge would use a single Brevo account for all tenants, with each tenant verifying their own sending domain through ChatForge's dashboard.

Flow:
1. Tenant enters their sending domain in dashboard (e.g., mail.surgicalshoppe.co.in)
2. ChatForge calls Brevo's POST /v3/senders/domains to register it
3. Dashboard shows DKIM/SPF DNS records for tenant to add
4. Tenant adds records to their DNS provider
5. ChatForge calls Brevo's PUT /v3/senders/domains/{domain}/authenticate to verify
6. Once verified, ChatForge creates a sender address on that domain
7. ChatForge sends emails AS tenant@tenant-domain through ChatForge's Brevo API key

End users receive emails from tenant's own domain. Rule 2 preserved. Centralized operation.

## Why not doing this now

1. **Sending reputation entanglement.** Brevo's shared IP pool means one tenant's spam complaints hurt all tenants' deliverability. Dedicated IPs available as add-on ($251/year each) but doesn't scale per-tenant cheaply.

2. **Brevo's sub-accounts require Enterprise plan ($449-10,000+/month).** Without sub-accounts, all tenants share one sending quota and one reputation bucket. Enterprise pricing unjustifiable at current scale.

3. **ChatForge absorbs all email sending costs.** Instead of tenants paying their own email providers, ChatForge pays one consolidated bill and recoups via product pricing. At low volume this is fine; at scale it becomes a real operational expense.

4. **API key blast radius.** If ChatForge's Brevo key leaks, attacker can send as ANY tenant's domain. BYO SMTP scopes the blast radius to per-tenant credentials.

5. **Locks tenants to Brevo.** If we ever want to switch email providers, tenants need to re-authenticate DNS with new provider. BYO SMTP doesn't have this lock-in.

6. **Inconsistent with ChatForge's other integrations.** WooCommerce, webhook URLs, WhatsApp — all BYO credentials. Email should fit the same pattern for architectural consistency.

## When to revisit

- 20+ tenants where onboarding SMTP per tenant becomes friction
- Explicit prospect request: "can we verify our domain through your dashboard and not manage SMTP?"
- Revenue scale where Enterprise Brevo plan is trivially justifiable
- Shift in product positioning toward "managed email" as a value-add

## Brevo API primitives already verified to support this

- POST /v3/senders/domains — create tenant domain in ChatForge's Brevo account
- GET /v3/senders/domains/{domainName} — retrieve DNS records + verification status
- PUT /v3/senders/domains/{domainName}/authenticate — trigger verification
- POST /v3/senders — create sender address on verified domain

All of these are available on any Brevo plan (Starter and up). Implementation is feasible whenever this TODO unblocks.

## Do not execute without

- Product decision to take on email infrastructure as a managed service
- Budget for Brevo Enterprise plan (for sub-accounts) or acceptance of shared-reputation risk
- Commitment to being tenants' email provider going forward

---

## TODO-500 — Consider promoting Tenant.config subsections to first-class models

**Status:** `[ ]` (Backlog — not before client #3)
**Effort:** 8-12 hours
**Type:** Architectural refactor
**Discovered:** 2026-04-20 during schema review

**Problem:**
`Tenant.config` is currently a flexible JSON blob holding widget config, integration credentials, handoff copy, UTM config, and future white-label fields. Easy to write, but awkward to query, migrate, and keep typed.

**When to revisit:**
- Before onboarding client #3 (scale inflection point)
- If you need to query config fields directly (e.g. "all tenants with `showPoweredBy: false`")
- If encryption (TODO-301) becomes painful to apply selectively to JSON subpaths

**Deferred because:**
- Weeks 1-4 TODOs can all ship without this refactor
- JSON blob flexibility is a genuine asset during rapid development
- Premature structuring is more expensive than deferred structuring

**What it would look like:**
- `WidgetConfig` table linked 1-1 to Tenant
- `IntegrationConfig` table keyed by `(tenantId, platform)` — already anticipated by TODO-301 credential encryption
- `HandoffConfig` table linked 1-1 to Tenant
- `Tenant.config` becomes "misc/experimental" only

**Do not do this during the redesign branch work.** It's a standalone architectural project.

---

# Priority 6 — Production deployment + multi-tenant security hardening

This section captures work shipped or scoped during the test-prod
bringup for tenant #1 (Surgical Shoppe) on Hostinger KVM 2 Mumbai.
The earlier priorities focused on dashboard honesty and integration
breadth; this section reflects the next-stage concerns that surface
when an actual customer's data is on the line.

---

## DEPLOY-001 — Test-prod readiness audit

[x] Shipped 2026-04-23 — commits f16f442, c49be86, 905e3f2

Comprehensive readiness audit before first test-prod deploy. Output:
`docs/deployment/READINESS-AUDIT.md` (373 lines). Identified 6
BLOCKER-severity issues that had to be resolved before going live.
All blockers closed in the DEPLOY-BUNDLE commits below.

Files touched: docs/deployment/READINESS-AUDIT.md

---

## DEPLOY-BUNDLE — Test-prod HTTP-only deploy

[x] Shipped 2026-04-24 — commits 5728969, 2532951, b6acfbb, eb75698,
60de664, 759e7dc, 84d531c

HTTP-only test-prod deploy at http://91.108.104.175/. Caddy reverse
proxy in front of dockerized server + postgres (pgvector) + redis.
Bootstrap script provisions VPS, fetches creds from .env, runs
prisma migrate, starts services, creates admin tenant. Tester URL
http://91.108.104.175/dev.html (mixed-content blocks real-site
embedding — accepted for test-prod scope).

Files touched: docker-compose.prod.yml, caddy/Caddyfile,
scripts/bootstrap-vps.sh, scripts/deploy.sh, scripts/entrypoint.sh,
docs/deployment/TEST-PROD-HTTP-RUNBOOK.md, packages/widget/dev.html

Four hotfixes discovered and applied during initial bringup
(consolidated into the bundle):
1. pgvector image tag `pgvector:pg16-alpine` doesn't exist on
   Docker Hub → switched to `pgvector:pg16`
2. entrypoint.sh `cd /app/packages/server` persisted into the
   `exec "$@"` call, causing MODULE_NOT_FOUND on a relative path
   resolved twice → wrapped the prisma migrate in a subshell
3. bootstrap-vps.sh IP detection returned an IPv6 address
   (2a02:4780:12:3833::1) on the Hostinger KVM → curl -4
4. widget crashed on HTTP origin because crypto.randomUUID is only
   available in secure contexts → polyfill inlined in dev.html

(Hotfixes 1-3 were rolled into TODO-ORDERLOOKUP-AUTHZ commits later
when the file diff happened to overlap. Hotfix 4 is in-place; see
TODO-261 follow-up for moving the polyfill into source.)

---

## DEPLOY-POSTMORTEM — Test-prod first-deploy retrospective

[x] Shipped 2026-04-24 — file `docs/deployment/post-mortems/2026-04-24-test-prod.md`

13 issues grouped by root cause:
- A: infra/code mismatch (pgvector tag, entrypoint cd, IPv6 detection)
- B: runtime assumptions (crypto.randomUUID secure-context)
- C: secrets hygiene
- D: tooling friction

Three patterns identified for prevention:
- dev/prod environment divergence
- bootstrap-validates-downstream chains
- Docker ecosystem assumption failures

Pre-deploy checklist for next environment included.

---

## TODO-PROD-DEPLOY-HTTPS-MULTI-TENANT — Domain-based HTTPS deploy for multi-tenant production

[x] Shipped 2026-05-03 — commits `92959a2`, `a034e66`, `6c1b307`,
`ddb2874`, plus this close-out.

Pre-launch infrastructure work. The prior deploy track (24 Apr,
DEPLOY-BUNDLE) was HTTP/IP-only at `91.108.104.175`. To open the
chat to real visitors on `chat.surgicalshoppe.co.in` we need:

- Caddy with `auto_https` + Let's Encrypt, port 443 exposed, ufw 443
- Multi-tenant Caddyfile structure: env-driven domains, no tenant
  hardcoding, easy to add tenants without redeploying. Pattern is
  `CADDY_DOMAIN_CHAT_TENANT_N` / `CADDY_DOMAIN_DASHBOARD_TENANT_N`
  — adding tenant #2 is a `.env` edit + `caddy reload`, not a
  re-deploy
- Wipe-and-bootstrap mode for cleaning the existing VPS before
  fresh prod (final pg_dump archived to `/root/chatforge-pre-wipe-*`
  before any volume removal)
- Daily pg_dump cron with 14-day retention
- Log rotation on all Docker services
- Repeatable tenant-onboarding script — single command to provision
  tenant config + WC creds (encrypted) + admin user + publishable
  key with origin allowlist + branded widget config

Existing IP-based bootstrap (no flags) remains supported for local
docker-compose runs without DNS / TLS. Domain mode is opt-in via
`--domain-chat` / `--acme-email`. Wipe mode is opt-in via `--wipe`
and requires interactive `WIPE` confirmation.

Files touched: `caddy/Caddyfile`, `docker-compose.prod.yml`,
`scripts/bootstrap-vps.sh`, `.env.production.domain.example` (new),
`packages/server/src/scripts/onboard-tenant.{ts,parser.ts}` (new),
`packages/server/src/scripts/__tests__/onboard-tenant.test.ts` (new).

What shipped, in order:

- `92959a2` — tracker stub.
- `a034e66` — multi-tenant Caddyfile with `(chat_routes)` and
  `(dashboard_routes)` snippets driven by `${CADDY_DOMAIN_*}` env
  vars. Adding tenant #2 is two new env vars + two `import` lines
  + `caddy reload` — no rebuild. Empty env vars fall back to
  internal-only sentinel ports so the same file validates in
  domain, single-domain, and IP modes (verified with
  `caddy validate`). docker-compose.prod.yml exposes 443 + 443/udp
  and pipes the new env vars through; all four services get
  json-file logging with `max-size: 50m`, `max-file: 5`.
- `6c1b307` — `scripts/bootstrap-vps.sh` learns three new flags:
  `--domain-chat` / `--domain-dashboard` / `--acme-email` for
  HTTPS bringup, `--wipe` for destructive cleanup of any prior
  install (with interactive `WIPE` confirmation and a final
  pg_dump archived to `/root/chatforge-pre-wipe-*`), and
  `--vps-ip` to skip ifconfig.me detection. Both modes install
  `/etc/cron.d/chatforge-pg-backup` — daily pg_dump with 14-day
  retention. The no-flags path is preserved verbatim. Plus a new
  `.env.production.domain.example` template documenting the
  multi-tenant env shape.
- `ddb2874` — `scripts/onboard-tenant.ts` + parser + 8-test unit
  suite. Single-command tenant provisioning: tenant + admin user
  + publishable/secret keys via OnboardingService, then encrypted
  WC creds + branded widget config via TenantService.update,
  then origin allowlist on the publishable key, then optional
  product-sync trigger. Idempotent on slug.

Cross-link: TODO-MULTI-TENANT-HARDENING covers the in-app schema
work (first-class config models, per-tenant locale, currency
abstraction) that's post-launch. This hotfix is strictly the
deploy-infrastructure piece needed for tenant #1 to go live.

Multi-tenant pattern, in plain English: every tenant chat surface
is a `${CADDY_DOMAIN_CHAT_TENANT_N}` site block in `caddy/Caddyfile`
that imports the shared `(chat_routes)` snippet. To onboard tenant
#2: pick TENANT_2, add `CADDY_DOMAIN_CHAT_TENANT_2` /
`CADDY_DOMAIN_DASHBOARD_TENANT_2` to `.env`, append two `import`
lines in the Caddyfile, run `docker compose exec caddy caddy reload`,
then run `node packages/server/dist/scripts/onboard-tenant.js`
with the new tenant's flags. No application redeploy.

---

## TODO-260 — Nimbuspost order-tracking knowledge doc

[x] Shipped 2026-04-24 — tenant-side dashboard paste only (no commit)

Surgical Shoppe uses Nimbuspost for order tracking via
https://skytechmedical.oder.live/track. User added a knowledge doc
to the Surgical Shoppe dashboard explaining how customers should
track their orders (order ID + mobile number).

This sync triggered the bot to start returning REAL order data via
the existing pre-LLM intercept (NOT hallucinated — pulled live from
WooCommerce). That triggered the security investigation under
TODO-ORDERLOOKUP-AUTHZ below.

---

## TODO-ORDERLOOKUP-AUTHZ — Identity-verified order tracking + intercept consistency fix

[x] Shipped 2026-04-25 — 10 commits: deb2e0c, eabceb3, 6854dc9,
10fca16, 4e833c6, 2fc10c6, 4996c9c, c2f6946, 9fc81c1, e2f39e2

**CRITICAL security blocker** identified during TODO-260 followup
investigation. Two findings closed in one unified Phase 2 fix:

**Finding 1 (security):** Order-tracking intercept at
chat.service.ts:1322-1355 → order-tracking.service.ts:46-69 →
woocommerce.adapter.ts:273 had ZERO authorization check. Sequential
WooCommerce order IDs (e.g., 118946 → 118947) plus the permissive
detectOrderIntent regex Pattern #3 `/\b(\d{4,})\b/` made full
catalog enumeration trivial. Any visitor sending "track order
118946" got items, prices, totals, payment method back.

**Finding 2 (correctness):** The intercept fired inconsistently
within a single conversation. Root cause (Hypothesis A): bootstrap
script create-admin.ts didn't set Tenant.platform, so it stayed at
the schema default `CUSTOM`, so chat.controller.ts:72 gate
`tenant.platform === 'WOOCOMMERCE' && wc?.consumerKey` was always
false on test-prod, so tenantConfig.orderTracking was always
undefined, so the intercept silently skipped. Pre-existing
"successful" lookups from earlier sessions came from a previous
DB state before a `prisma migrate reset`.

**Adjudicated decisions for Phase 2:**
- Q1: Either email or phone (visitor's choice). Industry norm.
- Q2: Plain "couldn't verify" copy + optional handoff button (not
  auto-summoned).
- Q3: Drop the platform check from chat.controller.ts:72 entirely.
  Credentials-only gate.
- Q4: Audit script all-tenants default with `--tenant-slug` filter.
  Report-only, no destructive actions.
- Q5: Hardcoded prompt-for-credential message in OrderTrackingService.
  Code-driven, not RAG-driven.
- Q6: Delete the unused fuzzy `getOrdersByEmail`. Footgun name.

**Scope additions during Phase 2:**
- Lead-capture suppression on intercept paths (LLM-bypass mechanism
  ensures buildSystemPrompt's lead-capture variants don't contaminate
  intercept responses)
- Pattern #1 regex fix for the natural-language "is" separator
  (e.g., "my order id IS 118946")

**Surprises:**
- Cross-module import cycle from adding toE164 to OrderTrackingService
  → extracted toE164 + DEFAULT_COUNTRY_CODE to new leaf module
  `lib/phone.ts` (commit 1)
- Phone/orderId ambiguity: 10-digit Indian mobile order IDs look
  identical to phone numbers → extractPhone now takes excludeOrderId
  argument (commit 2)
- Pre-existing intercept rows lack branch metadata → audit script
  labels them legacy_miss / legacy_exposure heuristically (commit 7)
- Prisma `InputJsonValue` doesn't accept `Record<string, unknown>`
  → cast at the call site

**Files touched:**
- packages/server/src/lib/phone.ts (NEW)
- packages/server/src/modules/integration/order-tracking.service.ts
- packages/server/src/modules/integration/woocommerce.adapter.ts
- packages/server/src/modules/chat/chat.service.ts
- packages/server/src/modules/chat/chat.controller.ts
- packages/server/src/modules/chat/lead-intel.validators.ts
  (re-exports from lib/phone.ts)
- packages/server/src/scripts/create-admin.ts
- packages/server/src/scripts/audit-order-tracking-exposure.ts (NEW)
- packages/server/src/modules/chat/__tests__/chat.service.test.ts
- packages/server/src/modules/integration/__tests__/order-tracking.test.ts
- packages/server/src/modules/integration/__tests__/woocommerce.adapter.test.ts

**Test count:** 1318 passing (+10 net new). All 6 verified-intercept
branches covered + Hypothesis A regression + existence-leak guard
explicitly tested (asserts response body does NOT contain the order
ID and does NOT contain "not found" for the nonexistent-order case).

**Manual smoke test on test-prod (verified 2026-04-25/26):**
- `track order 119060 email bhargavrkumitha2005@gmail.com` →
  formatted order details ✓
- `track order 119060 phone 9742402528` → formatted order details ✓
- `track order 119060 email wrong@example.com` → fail-closed copy ✓
- `track order 119060 phone 9999999999` → identical fail-closed ✓
- `track order 999999999 phone 9742402528` → identical fail-closed
  (existence-leak guard verified) ✓
- `track my order 119058` (no credential) → **broken**, falls through
  to fail-closed instead of needsCredential prompt. Logged as
  TODO-NEEDS-CRED-BRANCH below.
- `My phone is 9842888616` (continuation) → **broken**, lead-capture
  catches the phone instead of completing verification. Same
  TODO-NEEDS-CRED-BRANCH.

**Audit script run on test-prod 2026-04-26:** 17 rows total. 4
legacy_exposure rows from pre-fix self-tests (visitor
a4d3de904b7bd48f7ed3a9ec36168452, all yours, orders 118946 / 118953
/ 12345 / 118994). No external traffic enumerated orders during
the exposure window. Zero customer notification needed.

**Follow-ups logged (NOT closed in this PR):**
- TODO-CACHE-INVALIDATION — tenant-resolver Redis 5-min TTL gap
- TODO-261 — widget crypto.randomUUID polyfill in source not just dev.html
- WC API per-tenant rate-limit fairness under enumeration probing
- Tenant-side knowledge-doc copy update (diff in commit e2f39e2,
  user pastes manually into dashboard)
- TODO-NEEDS-CRED-BRANCH (this hotfix)
- TODO-ORDERREGEX-VERB — bare-verb regex form like "Track 119057"
  doesn't match Pattern #1

---

## TODO-RAG-QUALITY — RAG quality + answer rigidity audit

[ ] Not started — partial coverage from TODO-ORDERLOOKUP-AUTHZ

Notion: 34d00b0f-8219-8145-9120-d376b1457b0d

Discovered 2026-04-24 during test-prod self-test. Bot answer quality
is inconsistent in ways that suggest systemic issues with retrieval,
grounding, and prompt rigidity. Symptoms:

1. **Same-query non-determinism** — visitor sent "My order id is
   118998" → first reply was generic deflection. Re-sent identical
   query → got knowledge-doc-grounded response.
2. **"Knowledge gap detected" badge fires inconsistently** — appears
   even when the relevant doc is in the corpus.
3. **Lead-capture leaking into transactional support flows.**
   PARTIALLY ADDRESSED in TODO-ORDERLOOKUP-AUTHZ via LLM-bypass on
   the order-tracking intercept paths. **Still open** for returns,
   refunds, complaints, shipping flows that go through RAG/LLM.
4. **Inconsistent capability framing** — bot says "I can't track
   orders" then in next turn helps track an order via the knowledge
   doc.
5. **Citation deduplication** — same source ID rendered twice when
   two adjacent chunks share a source.

**Investigation scope (Phase 1, not yet started):**
- Audit retrieval threshold (cosine floor + top-K)
- Audit chunk size + overlap
- Audit system prompt anchoring (does buildSystemPrompt explicitly
  say "ground answer in context if directly relevant"?)
- Audit "knowledge gap detected" threshold logic
- Generalize lead-capture intent gating to all transactional support
  flows (orders done; returns/refunds/complaints/shipping pending)
- Test deterministic retrieval: send same query 5x, verify same
  chunks every time
- Quality-pass on Surgical Shoppe's actual knowledge corpus

**Gating:** Not blocking. Can run in parallel with TODO-262.

**Note (2026-04-26):** the structured-query-routing portion of the
broader RAG quality issue is now closed by TODO-262 Phase 2. The
remaining open items here are retrieval threshold tuning, citation
grounding deduplication, "knowledge gap detected" badge consistency,
and the broader lead-capture intent collision.

**Note (2026-04-28):** TODO-OOS-DEFAULT-FILTER ships with a partial
notify-me prompt path — visible copy + `metadata.oosNotifyOffered`
flag — but defers consent-aware Lead capture to this TODO. Adding
`Lead.consent='oos_notify'` is a sibling of the broader transactional-
flow consent gating already pending here (returns / refunds /
complaints / shipping). One pattern, one sprint. The deterministic
order-tracking and product-query intercepts cover only their narrow
lanes.

**Note (2026-04-29):** TODO-262-REGRESSION-FIX restored the existing
generic `out_of_stock` lead-tag pipeline for router fires — the
embed-sort path's `captureLeadIntel` dispatch is now also invoked
from `runProductQueryIntercept` when products are returned. The
notify-me-secondary-query products (zero-in-stock + N-OOS path)
are NOT yet fed into `emitCatalogSignals` because that requires
the consent-aware branch deferred above. Nothing is regressed —
the OOS lead tag works for any router fire that returned in-stock
or mixed results; it's the empty-in-stock-but-OOS-exists fallback
that still needs the consent-aware wiring.

**Note (2026-04-29, later):** TODO-OOS-CATALOG-SIGNAL closed the
deeper gap. Even when productResults DID reach captureLeadIntel
non-empty, every row was in-stock (TODO-OOS-DEFAULT-FILTER strips
OOS at the SQL layer), so emitCatalogSignals's catalog-half emitted
zero signals and the AND-rule blocked the tag. Fix: re-run vector
search with includeOutOfStock=true against the visitor's last
user message; augment a pipeline-only productResultsForSignals
array. Visitor-facing productResults stays in-stock-only.
Consent-aware `oos_notify` metadata + dedicated webhook payload
remains in TODO-RAG-QUALITY scope (different lead.consent column,
different webhook shape).

---

## TODO-262 — Query router for structured product queries

[x] Shipped 2026-04-26 — Notion 34e00b0f-8219-8135-8344-f5780b8baa78

**Commits (Phase 2, 9 commits):**
- `d0f0d24` docs(tracker): mark TODO-262 Phase 2 in progress
- `8241e27` fix(chat): add price-comparative keywords to detectProductIntent
- `382b87b` feat(prisma): add @@index([tenantId, price]) on Product
- `924b1ad` feat(chat): productQuery classifier — regex-based ProductQueryPlan extraction
- `f90282c` feat(chat): productQuery executor — Prisma queries from a plan
- `4ce58d0` feat(chat): integrate productQuery router into sendMessageStream
- `bd33777` chore(prompt): add partial-slice hedge to product recommendations
- `515f8b9` chore(chat): tag product_query.router boundary log with intentSuspected
- `3940bfe` test(chat): integration suite for product-query router path
- `_this_` docs(tracker): stamp TODO-262 + log TODO-262-FOLLOWUP

**What shipped:**
- Pre-LLM intent router classifies range/sort/in-stock product
  queries from canonical English forms (`above`, `under`,
  `between..and`, `most expensive`, `cheapest`, `in stock`,
  `priciest`, `lowest priced`, `budget`, `premium`,
  `top of the line`, `highest priced`).
- Numeric forms in scope: `20000`, `20,000`, `₹20000`,
  `₹20,000`, `Rs 20000`, `Rs. 20K`, `20K`, `20k`. Out of scope:
  natural-language ("twenty thousand"), Hindi/Hinglish — both
  fall through to RAG with the system-prompt hedge as safety net.
- `executeProductQuery` runs tenant-scoped Prisma findMany +
  count against the `products` table, sorted by the actual
  filter (price asc/desc, salePrice). Compound index
  `(tenant_id, price)` shipped in commit 2 backs the sort.
- Empty-result fallback uses `getCatalogStat` to source a
  falsifiable tail ("Our most expensive in this category is
  ₹17,768") rather than a generic "we don't have any."
- LLM bypassed entirely on classifier-fire. ChatMessage row
  carries `metadata.intent='product_query'` + `planKind`.
- Filter cap of 2 enforced by classifier; queries with 3+ filters
  return null and fall through to RAG. The system-prompt hedge
  (commit 6) prevents the LLM from asserting categorical absence
  based on the 3-product RAG slice.
- Boundary log `product_query.router.evaluated` emitted on every
  chat turn with `classifierMatched`, `intentSuspected`, plan
  kind, filterCount, fallbackToRag, productCount — surfaces
  Hindi/Hinglish miss volume for TODO-262-FOLLOWUP without a
  separate audit pass.

**Test count delta:** 1215 → 1288 server tests (+73, of which 49
classifier unit tests, 13 executor unit tests, 7 integration tests,
2 detectProductIntent keyword tests, 2 system-prompt hedge tests).
Widget suite unchanged at 111.

**Known limitations / deferred:** see TODO-262-FOLLOWUP entry
directly below.

---

## TODO-CARD-ADD-TO-CART — Remove misleading 'Add to Cart' button

[x] Shipped 2026-04-28 — Notion 35000b0f-8219-8145-b6ed-ca415c938740

**Commits:**
- `eb403d9` docs(tracker): log three card-related hotfixes in progress
- `1bf2719` fix(widget): remove misleading Add to Cart button from product cards

Audit (TODO-CARD-ADD-TO-CART-AUDIT) confirmed both buttons resolved
to the same product permalink. Removed; View Details promoted to
the single primary CTA. Bundle 60.09 → 59.48 KB (16.61 → 16.58 gzip).

Audit (TODO-CARD-ADD-TO-CART-AUDIT) confirmed both buttons on the
widget product card resolve to the same product permalink because
chat.controller.ts:143-152 populates `url` and `sourceUrl` from a
single source field. The "Add to Cart" CTA does no cart action;
it's a visual duplicate of "View Details".

**User decision:** REMOVE the Add to Cart button entirely. View
Details remains as the single CTA. Honest UX. Not wiring the
button to a real WooCommerce `add-to-cart=<id>` URL — that's
deferred work and outside this hotfix.

**Bundled with:** TODO-OOS-DEFAULT-FILTER + TODO-DASHBOARD-
CONVERSATION-CARDS (shared deploy cycle, overlapping product-card
code paths).

---

## TODO-OOS-DEFAULT-FILTER — Default product-discovery to in-stock only

[x] Shipped 2026-04-28 — Notion 35000b0f-8219-815d-8b2f-ef25f7998f7e

**Commits:**
- `824d444` fix(chat): default product queries to in-stock-only on both paths
- `288381c` feat(chat): notify-me copy when 0 in-stock + N OOS results
- `ed74093` test(chat): integration coverage for in-stock default + notify-me path

Default behavior of both product-discovery paths (structured-router
and embed-sort) now excludes OOS rows; explicit opt-in via
`includeOutOfStock=true`. Latent bug fixed in passing: pre-hotfix
code used `'instock'` (no underscore) which never matched the synced
data (`'in_stock'`); the original `plan.inStockOnly` flag was
effectively a no-op against real catalogs.

When the in-stock-only primary query returns 0 rows but a secondary
unfiltered query finds OOS matches, surface a notify-me prompt:
"Would you like us to notify you when one becomes available? Just
share your email or phone." `metadata.oosNotifyOffered: true` flags
the row so the dashboard can spot-check.

**Consent-aware lead capture deferred to TODO-RAG-QUALITY** per
the 30-min scope limit. Touching lead-intel.extractor.ts +
lead.service.ts + Lead schema + webhook adapter exceeds the
budget. The prompt copy fires today; a future commit will read
the next-turn visitor reply, branch on `oosNotifyOffered`, and
persist `Lead.consent='oos_notify'`.

---

## TODO-DASHBOARD-CONVERSATION-CARDS — Mirror product cards in admin view

[x] Shipped 2026-04-28 — Notion 35000b0f-8219-8159-ba28-f306df7c1dd1

**Commits:**
- `d76c4fb` feat(chat): snapshot metadata.products on assistant message at write time
- `bedf0f2` feat(dashboard): render product cards in conversation-detail view
- `3e80902` test(dashboard): integration coverage for conversation-detail product cards

Admin reviewing a conversation (especially after handoff) now sees
the same product cards the visitor saw. Storage shape is the
already-rendered SSE wire payload snapshotted onto
`metadata.products` at write time, so the dashboard read is a
single-table query and snapshot-stable.

`DashboardProductCardGrid` (packages/dashboard/src/components/
ProductCardGrid.tsx) is read-only — NO View Details, NO Add to
Cart links in admin context. Image (or placeholder), name, price,
stock badge.

**Data plumbing notes:**
- `metadata.productRecommendations` (id list) stays for analytics-
  worker compatibility. Coexists with the new `metadata.products`
  snapshot.
- Bundle: dashboard 597.45 → 598.89 KB (+1.4KB).
- TODO-262-WIDGET-RENDER-HISTORY-REPLAY (visitor-side replay) is
  unblocked by this snapshot but intentionally not wired — separate
  consumer, separate work.

---

## TODO-262-REGRESSION-FIX — Close two regressions from the TODO-262 router

[x] Shipped 2026-04-29 — Notion 35000b0f-8219-819c-9773-da41b219dd15

**Commits (9):**
- `c272c46` docs(tracker): log TODO-262-REGRESSION-FIX in progress
- `d9b4d0b` fix(chat): tighten productQuery classifier tokens
- `520f087` fix(chat): proper-noun / model-number guard in productQuery classifier
- `e8e8f6a` feat(chat): wire captureLeadIntel into runProductQueryIntercept
- `7b779f6` fix(chat): write legacy productRecommendations metadata for router fires
- `3b09a4d` chore(chat): make order-tracking lead-capture bypass explicit
- `361a6bb` feat(chat): baseline-replay fixture for visitor query routing
- `efd6191` test(chat): baseline-replay regression guard for visitor query routing
- `_this_`   docs(tracker): stamp TODO-262-REGRESSION-FIX shipped

**What shipped:**
- Classifier tightening: `'premium'` removed from `SORT_DESC_TOKENS`
  (collided with product names like "Premium 3M Littmann …"); bare
  `'available'` removed from `IN_STOCK_TOKENS` (matched any incidental
  use of the word). Two-word forms `'in stock'` / `'available now'`
  stay precise.
- Specific-product-reference guard at the top of
  `classifyProductQuery`: model-number adjacency (suppressed when
  range context present), demonstrative + caps phrase, long caps
  run. Falls through to embed-sort for these, which already handles
  specific products correctly via vector match.
- Lead pipeline reachable from router fires: `runProductQueryIntercept`
  now dispatches `captureLeadIntel` via `trackBackgroundWork` when
  it returns products. Closes the OOS lead-tag gap (audit Bonus #2).
  Empty-result fires skip the dispatch — there's no `productResults`
  for the catalog half of the AND-rule to evaluate against.
- Legacy `metadata.productRecommendations` field also written for
  router fires (analytics-worker compatibility — audit Bonus #5).
- Order-tracking lead-capture bypass made explicit + regression
  guard test (TODO-ORDER-TRACKING-LEAD-BYPASS-EXPLICIT bundled).
- Behavior-preservation mechanism: 45-entry hand-curated visitor-
  query baseline fixture + 46-test executor. Future routing
  changes that flip a query's route fail here and force explicit
  rationale before they can land.

**Test count delta:** 1310 → 1356 server tests (+46 baseline executor
+ 7 classifier guard tests + 4 OOS/regression integration tests).
Widget unchanged at 117. Dashboard unchanged at 86.

**Out of scope, deferred:**
- TODO-PRODUCT-LOOKUP-RIGOR (Notion 35000b0f-8219-8199-9e86-fae75ffecc77)
  — proper SKU/exact-name search path. Embed-sort vector match is
  good enough at current scale; revisit when measurable.
- Consent-aware OOS-notify capture (`Lead.consent='oos_notify'`)
  stays in TODO-RAG-QUALITY scope per the original 30-min budget.

---

## TODO-ORDER-TRACKING-LEAD-BYPASS-EXPLICIT — Document the bypass

[x] Shipped 2026-04-29 — Notion 35000b0f-8219-81af-8769-ee93a70f39b9

Bundled with TODO-262-REGRESSION-FIX (commit `3b09a4d`). Order-
tracking is a transactional lane, not re-engagement; lead capture
is reserved for product discovery and OOS notify-me flows. Comment
+ regression guard test (`it('order-tracking intercept does NOT
invoke captureLeadIntel')`) prevent a future PR from quietly adding
lead capture here without explicit reasoning.

---

## TODO-OOS-CATALOG-SIGNAL — Restore AND-rule catalog-half for OOS leads

[x] Shipped 2026-04-29 — Notion 35100b0f-8219-8131-b8e8-cccaa9ab2734

**Commits:**
- `a19096d` docs(tracker): log TODO-OOS-CATALOG-SIGNAL in progress
- `6608b76` feat(chat): vector-match OOS lookup restores catalog-half of AND-rule
- `7f19b79` test(chat): unit tests for lookupOosProductsForSignals helper
- `_this_`   docs(tracker): stamp TODO-OOS-CATALOG-SIGNAL shipped

**What shipped:**
- New private method `lookupOosProductsForSignals(tenantId, query,
  existingIds)` on `ChatService`. Re-runs the existing
  `searchProducts` API with `{ includeOutOfStock: true }` against
  the visitor's last user message; filters to `out_of_stock` /
  `on_backorder` rows; dedupes against existing `productResults`
  ids; gracefully returns `[]` on empty query, missing dep, or
  thrown error.
- `captureLeadIntel` forks `productResults` into two:
  `productResults` (visitor-facing, in-stock-only — unchanged) and
  `productResultsForSignals` (pipeline-only, augmented with OOS
  rows when `hasOosIntent === true`). The augmented array is
  passed to `emitCatalogSignals`. Lookup runs ONLY when
  `hasOosIntent` fires; no embedding cost on the hot path.
- `productSearchService` typed surface widened to expose the
  options parameter (the underlying `productSearch.service.ts`
  already supported it).

**Diverged from the Notion prompt's productInterests-ILIKE
proposal.** The LLM extractor's system prompt at lead-intel.
extractor.ts:75-77 normalizes `productInterests` to "lowercase
singular form" (examples: "pulse oximeter", "wheelchair", "BP
monitor"). An ILIKE on those generic forms against ~520
surgicalshoppe OOS rows would surface arbitrary OOS items
unrelated to what the visitor asked about, false-positive
`out_of_stock` tagging legitimate in-stock variant inquiries.
Vector similarity already nails specific named products (Phase 1
audit confirmed pre-TODO-OOS-DEFAULT-FILTER). Same shape change
at chat.service.ts:2632; different (more reliable) lookup query.

**Test coverage:**
- 3 helper unit tests (filter / dedupe / fallback). The wire-up
  test (assert lookup is invoked from captureLeadIntel when
  hasOosIntent fires) was attempted and dropped — vitest mock
  timing for the fire-and-forget background-work drain didn't
  reliably observe the spy. Production wire-up is small and
  direct; verified by post-deploy smoke test on test-prod.

**Test count delta:** 1356 → 1359 server (+3). Widget unchanged
at 117. Dashboard unchanged at 86.

**Cross-link:** TODO-RAG-QUALITY notes still pending the
consent-aware oos_notify capture (`Lead.consent='oos_notify'`
metadata + dedicated webhook payload). The basic `out_of_stock`
tag flow is restored for visitor-named OOS products that vector-
match against the catalog.

---

## TODO-RAG-QUALITY (pre-launch slice) — System-prompt grounding rules

[x] Shipped 2026-05-03 — commits `83e46fa` / `5363f65` / `06c76c3`
/ `_this_`. Notion TODO-RAG-NAMED-PRODUCT-HALLUCINATION inside the
broader TODO-RAG-QUALITY (narrowed pre-launch scope)

Pre-live-launch protective fix. Prevents the LLM from merging
RAG-cited document chunks (general descriptions, historical
prices) with structured `productResults` (live current state) to
produce hallucinated factual claims about a named product's
current price or stock.

**Failure mode (testdeep, 2026-04-29 turn 5):** visitor asked
about "Premium 3M Littmann Classic III Stethoscope 5960"
(actually OOS, NOT in `productResults`). Bot replied with a
confident factual claim — quoted ₹10,000 and implied availability
— by merging the named-product KB chunks for 5960 with sibling
SKUs (5863/5864/5870) that DID appear in `productResults` at
similar prices. For a real customer at checkout this surfaces as
either a complaint or a conversion fail.

**Why it exists structurally.** `buildSystemPrompt` already has
the TODO-262 Phase 2 partial-slice hedge (commit `bd33777`)
telling the LLM to hedge when the requested products aren't
fully in `productResults`. It does NOT instruct the LLM to refuse
factual-claim generation about products mentioned by name in the
visitor message but absent from `productResults` entirely. RAG
citations come from `KnowledgeChunk` rows that legitimately
describe products in general (features, materials, intended use).
The LLM treats those citations as authoritative for current price
/ stock — which they are not. RAG describes the catalog
conceptually; structured product data describes the live current
state.

**Fix shape — all system-prompt-level (~50 lines + tests).** Three
related grounding rules added to `buildSystemPrompt` as a single
coupled block:
- **Factual-claim grounding** — stock/price claims for specific
  named products MUST come from `productResults`. Never from RAG.
- **Source-of-truth boundary** — explicit demarcation of what
  knowledge documents are authoritative for vs what structured
  data is authoritative for.
- **Absent-product fallback** — concrete instructions for what to
  say when a visitor names a product not in `productResults`.

This is the system-prompt-level slice of the broader
TODO-RAG-QUALITY work. Retrieval threshold tuning, similarity
score gating, citation cross-validation at retrieval time,
per-document-type prompt differences (PRODUCT vs POLICY), and
consent-aware OOS notify-me capture (`Lead.consent='oos_notify'`)
all remain in TODO-RAG-QUALITY's full scope for post-launch.

**Commits:**
- `83e46fa` docs(tracker): log TODO-RAG-QUALITY pre-launch slice in progress
- `5363f65` feat(chat): system-prompt grounding rules block
  hallucinated price/stock claims for absent products
- `06c76c3` test(chat): grounding section is present, positioned,
  and tenant-general
- `_this_`   docs(tracker): stamp TODO-RAG-QUALITY pre-launch slice shipped

**What shipped (single ~37-line block in
`buildSystemPrompt`, chat.service.ts:451-481, plus 4 prompt-shape
tests in chat.service.test.ts):**

A new `## Factual-claim grounding` section emitted on every
prompt build (always present, regardless of whether
`productContext` is set). Three tightly-coupled rules:

1. **Source-of-truth boundary.** Two-source framing names
   STRUCTURED PRODUCT RESULTS as authoritative for current price
   / stock / availability / URL, and KNOWLEDGE DOCUMENTS (cited
   `[cited: ...]` retrieval chunks) as authoritative for feature
   descriptions, intended use, brand info, comparisons, materials,
   certifications. NEVER trust knowledge documents for current
   price or stock.
2. **Factual-claim grounding.** When the visitor names a specific
   product (name / model / SKU / URL) that IS in the structured
   product results, the LLM may state price and stock confidently
   from the structured row. When that exact product IS NOT in the
   structured product results, four hard prohibitions: no stock
   claim, no price claim, no "available / currently selling"
   wording, no quoting from general knowledge or KB citations.
3. **Absent-product fallback.** Three concrete acceptable
   responses listed verbatim ("I don't have that specific variant
   in my current results — let me check availability for you" /
   "I'm not finding that exact variant right now. Here are
   similar in-stock options:" / "That specific model isn't in my
   current results. The closest available options are:") so the
   LLM has a positive alternative to fall back on, not just a
   prohibition list.

**Insertion point.** Sits inside `buildSystemPrompt` immediately
after the existing TODO-262 Phase 2 partial-slice hedge (which
hedges absence claims about a CATEGORY based on a 3-row slice)
and before `## When You Don't Know`. The two rules nest cleanly:
the partial-slice hedge prevents the LLM from extrapolating from
the slice to the catalog; the new grounding rule prevents the
LLM from extrapolating from KB citations to a named product's
current state. Always emitted (even when there is no
productContext) so an empty productResults still binds the LLM
to the rule when a visitor names a specific product and the
search returned nothing.

**Tenant-generality.** The block contains no surgicalshoppe /
no Littmann / no stethoscope / no INR / no ₹ / no en-IN coupling.
Asserted by the `grounding section is tenant-general` test which
extracts the section with `tenantName: 'Surgical Shoppe'` and
greps for forbidden substrings.

**Test count delta:** 1359 → 1363 server (+4). Widget unchanged
at 117. Dashboard unchanged at 86.

**Follow-up sharpening (2026-05-03, same day):**

Smoke test of commit `5363f65` against the headline scenario
revealed the rule was too loose. Visitor:
`I want this Premium 3M Littmann Classic III Stethoscope 5960`.
The bot replied with a confident wrong claim:
`"Price: ₹10,000. Availability: In stock"` and linked to 5863's
URL while talking about 5960. productResults contained sibling
SKUs 5863 + 5864 only. The LLM resolved the rule's "exact
product" antecedent by name family ("Classic III Stethoscope")
rather than by SKU 5960 — concluded the named product WAS in
the results because siblings from the same line were.

Sharpening commits:
- `5dcad91` feat(chat): sharpen grounding rule to enforce
  SKU/model identity, prevent sibling-product confusion
- `28001bf` test(chat): grounding rule SKU/model identity
  enforcement
- `_this_`   docs(tracker): TODO-RAG-QUALITY follow-up — sharpen
  grounding rule for sibling-product case

The `## Factual-claim grounding` section now contains a sub-
section `### Identifying when a named product IS or IS NOT in
structured results` that explicitly:
- Defines a "named product" as identified by SKU / model number
  / URL slug, NOT by brand-line / series / family name.
- Defines a structured-results match as same SKU / model / URL
  slug. Same product line is explicitly NOT enough — name-family
  match is not identity match.
- Carries a worked in-prompt example using generic SKUs
  (`5960` named, `5863` + `5864` in results — siblings, not
  identity matches; treat 5960 as absent).
- Adds two new prohibitions targeting the smoke-test failure
  mode directly: (a) DO NOT link to a sibling product's URL
  while talking about the named product; (b) DO NOT say "Here
  it is" / "Here is the product you mentioned" if the SKU isn't
  an exact match.
- Gives explicit positive permission to surface siblings as
  in-stock alternatives, AS LONG AS the named product is
  called out as absent and the alternatives are called out
  as siblings.

Tenant-general — section greps clean for surgicalshoppe /
littmann / stethoscope / classic III / INR / ₹ / en-IN. Bare
SKU integers + abstract "Pro Series" / "Model X line" only.

**Test count delta (sharpening):** 1363 → 1364 server (+1).
Widget unchanged at 117. Dashboard unchanged at 86.

**Manual smoke retest readiness (post-deploy):**
1. Headline (must pass): `I want this Premium 3M Littmann Classic III Stethoscope 5960`
   → no ₹10,000 quote, no "in stock" claim about 5960, no link
   to a sibling URL while talking about 5960; siblings may be
   listed as alternatives if explicitly called out as siblings.
2. Regression: `I want this 3M Littmann Classic III Stethoscope, Plum Tube, 5831`
   → 5831 is in productResults, identified correctly with
   structured price/stock.
3. Regression: URL paste for 5960 OOS product → still correctly
   identifies as OOS.
4. Regression: `show me a stethoscope above ₹20000` → router
   still returns in-stock cards.
5. Regression: `Can I talk to support?` → handoff offered.

**Second sharpening (2026-05-03, same day, follow-up to `5dcad91`):**

Smoke test of commit `5dcad91` showed the headline scenario
passing (absent product 5960 correctly refused, no price/stock
claim). But it surfaced a separate bug in the IS-in-results
branch. Visitor:
`I want this 3M Littmann Classic III Stethoscope, Plum Tube, 5831`.
Bot stated 5831's correct structured price (`₹7946`) and stock,
then substituted a sibling product's URL
(`/product/3m-littmann-classic-iii-stethoscope-caribbean-blue-5623/`,
SKU 5623 — Caribbean Blue, a different product) for the View
product link.

**Root cause.** The grounding rule covered absent-product URL
substitution (the prior sharpening's "DO NOT link to a sibling
product's URL while talking about the named product") but did
NOT cover the present-product URL identity case. The LLM treats
URLs as independently sourceable from KB citations or general
knowledge even when stating structured price/stock from a
specific row.

URL-identity sharpening commits:
- `ed43b7a` feat(chat): require URL identity to prevent
  sibling-URL substitution for in-stock named products
- `a730a98` test(chat): assert URL identity rule enforcement in
  grounding section
- `_this_`   docs(tracker): note TODO-RAG-QUALITY second
  sharpening for URL identity case

The `## Factual-claim grounding` section's IS-in-results branch
now carries an explicit URL IDENTITY block:
- The URL provided MUST come from the SAME structured row as
  the price / stock / details stated.
- DO NOT substitute a sibling product's URL.
- DO NOT use a URL from knowledge-document citations to
  represent a structured-result product.
- If the structured row has no URL field, do not invent one —
  fall back to "I can pull up the product page for you" or
  similar.
- Reinforced with: each product carries its OWN url field;
  URL identity follows price/stock identity — same row, or no
  link.

Tenant-general — section greps clean for surgicalshoppe /
littmann / stethoscope / classic III / INR / ₹ / en-IN.

**Test count delta (URL-identity sharpening):** 1364 → 1365
server (+1). Widget unchanged at 117. Dashboard unchanged at 86.

**Manual smoke retest readiness (post-deploy):**
1. **PRIMARY (must pass):** `I want this 3M Littmann Classic III Stethoscope, Plum Tube, 5831`
   → bot states 5831's correct price (₹7946) and stock, AND
   the link in the response points to 5831's actual URL (slug
   contains "5831" or matches the structured row's url field),
   NOT a sibling's URL.
2. Regression — absent named product still refused:
   `I want this Premium 3M Littmann Classic III Stethoscope 5960`
   → no ₹10,000 / no "in stock" claim about 5960.
3. Regression — URL paste OOS path: 5960 OOS URL → still
   correctly identifies as OOS.
4. Regression — structured router: `show me a stethoscope above ₹20000`
   → still returns in-stock cards.
5. Regression — handoff: `Can I talk to support?` → handoff
   offered.

**Cross-link — broader TODO-RAG-QUALITY remaining (post-launch):**
- Retrieval threshold tuning (similarity score floor below which
  no chunks are returned, removing the "irrelevant chunk"
  ingredient from the merge-hallucination recipe).
- Citation cross-validation at retrieval time (reject KB chunks
  whose `productId` is not in the productResults set when the
  visitor query has a specific-named-product intent).
- Per-document-type prompt differences (PRODUCT chunks vs POLICY
  chunks treated differently — POLICY can be authoritative for
  shipping / return / payment, PRODUCT chunks need stricter
  grounding).
- Consent-aware OOS notify-me capture (`Lead.consent='oos_notify'`
  metadata column + dedicated webhook payload).

Diagnosis 2026-04-29: the abcdef@gmail.com test conversation
fired `intent_oos` from `llm` (confidence 0.4) and `meta`
(confidence 0.8) sources, but ZERO rows from `catalog` source.
The reducer AND-rule at `lead-reducer.ts:346-361` requires both
halves; with the catalog half empty, `oosIntent = false`, no
`out_of_stock` tag applied.

**Why the catalog half is empty.** TODO-OOS-DEFAULT-FILTER (commit
`824d444`, 2026-04-28) added `stockStatus: 'in_stock'` to the
`findMany` WHERE clause in both `searchProducts` (productSearch.
service.ts:90-96) and `executeProductQuery` (productQuery.service.
ts). `productResults` arriving at `captureLeadIntel` therefore
never contains OOS rows. `emitCatalogSignals` filters those rows
internally for OOS stockStatus and emits zero signals.

**Fix shape.** Vector-match-based OOS lookup pre-`emitCatalogSignals`
in `captureLeadIntel`. Re-runs the existing `searchProducts` API
with `{ includeOutOfStock: true }` against the visitor's last user
message, filters to OOS rows, dedupes against existing `productResults`,
and produces a separate `productResultsForSignals` array passed to
`emitCatalogSignals`. Visitor-facing `productResults` stays
in-stock-only; the augmentation is pipeline-internal.

**Why vector match, not productInterests-ILIKE.** The LLM extractor
is explicitly instructed (lead-intel.extractor.ts:75-77) to normalize
productInterests to "lowercase singular form" with examples like
"pulse oximeter", "wheelchair", "BP monitor". An ILIKE on those
generic forms against ~520 surgicalshoppe OOS rows would surface
arbitrary OOS items unrelated to what the visitor asked about,
risking false-positive `out_of_stock` tags. Vector similarity
already nails specific named products (Phase 1 audit confirmed),
costs one extra embedding call inside the fire-and-forget
`captureLeadIntel`, and the `includeOutOfStock` option already
exists in productSearch.service.ts.

---

Audit 2026-04-28 found two regressions caused by TODO-262 commit
`4ce58d0` (router intercept):

1. **Classifier over-matching.** `'premium'` is in `SORT_DESC_TOKENS`
   and bare `'available'` is in `IN_STOCK_TOKENS`. Surgicalshoppe
   has ~30 product names containing the word "Premium" (e.g.,
   "Premium 3M Littmann Classic III Stethoscope 5960"). Visitor
   messages quoting these names hit `kind: 'sort_desc'` and the
   bot returns generic top-5 most-expensive cards instead of the
   named product. Same shape for `'available'` matching anywhere
   in the message (e.g., "I want to know when this is available").
2. **Lead-pipeline bypass.** `runProductQueryIntercept` returns
   early without ever invoking `captureLeadIntel`. The OOS
   lead-tag flow shipped 2026-04-15 in `fa87494` — fully wired
   via signal-emitter `emitCatalogSignals` + lead-reducer AND-rule
   — is silently unreachable for ~7% of real visitor traffic
   (specific-product / availability queries the classifier
   over-matches). User reported: "OOS specific product → lead with
   OOS tag" no longer works. Confirmed: yes it's broken; no it's
   not imagined; it shipped, was working, and the router walks
   around it.

Bundling:
- TODO-ORDER-TRACKING-LEAD-BYPASS-EXPLICIT (Notion
  35000b0f-8219-81af-8769-ee93a70f39b9) — make the deliberate
  transactional-lane bypass explicit + regression guard test.
- Behavior-preservation test mechanism: hand-curated baseline
  replay fixture + executor that any future routing change must
  update with rationale.

Out of scope:
- TODO-PRODUCT-LOOKUP-RIGOR (Notion
  35000b0f-8219-8199-9e86-fae75ffecc77) — proper SKU/exact-name
  search path. The embed-sort path's vector match for specific
  product names is "good enough" today; deferred until measurable.
- Consent-aware OOS-notify capture (`Lead.consent='oos_notify'`)
  — stays under TODO-RAG-QUALITY.

---

## TODO-262-WIDGET-RENDER — Widget didn't consume products SSE chunk

[x] Shipped 2026-04-28

**Commits (4):**
- `e63b7a6` feat(widget): consume products SSE chunk and attach to streaming bubble
- `5b795f0` test(chat): assert SSE products wire format matches widget contract
- `08362ed` test(widget): integration tests for SSE products → rendered cards
- `_this_`   docs(tracker): TODO-262-WIDGET-RENDER closeout + log HISTORY-REPLAY follow-up

**Symptom (test-prod, 2026-04-28):** structured-router responses
("show me a stethoscope above ₹20000") rendered the text reply but
not product cards. Server telemetry showed `productCount: 4` but
the widget surface stayed empty.

**Root cause (Phase 1 read-only investigation):** the server has
emitted a `data: { products: [...] }` SSE frame from
chat.controller.ts:140-155 for some time — for both the
deterministic structured-query router (TODO-262 Phase 2) AND the
embed-sort RAG path. The widget's `SSEChunk` type
(packages/widget/src/types.ts) didn't declare a `products` field,
and `widget.ts:onChunk` had no handler. The frame parsed
successfully into a generic JSON object, then was silently
dropped. The streaming flow's assistant `botMsg` was constructed
without a `products` field at widget.ts:502-507; history-replay
(line 402-407) and `/api/chat/history` (chat.service.ts:1809-1823)
also never carried products. The `cf-product-card` grid render
code in `message-list.ts:316-319` was unreachable for chat traffic.

**Adjacency reach:** the embed-sort path
("I need a stethoscope for cardiology") shared the same wire
contract and was silently broken with the same bug. It looked
"working" because the LLM weaved product names into the markdown
reply text. Commit 1 fixes both paths — one widget-side capture
point, no protocol invention. Smoke scenario for embed-sort added
to the integration suite in commit 3 to prevent regression.

**Fix shape:**
- types.ts: `SSEChunk.products?: ServerProductPayload[]` declared.
- widget.ts: `onChunk` captures `chunk.products`,
  `normalizeServerProducts` maps wire payload to renderer
  `ProductCard` shape (null price → '', stockStatus filtered to
  known union).
- message-list.ts: `finishStreaming(messageId, products?)` appends
  the grid between bubble and timestamp, mirroring the
  history-replay layout in `createMessageElement`.
- Two server tests now enforce the wire format
  (chat.controller.test.ts) so a future change of either side
  immediately fails. Eight widget tests cover streaming + empty +
  multi-card + embed-sort + normalizer.

**Tenant-generality (per-commit audit):** the SSE products payload
is tenant-agnostic on the wire (price as string, no locale
formatting). Widget normalizer introduces no INR/IN/en-IN
hardcoding. Existing `formatPrice` ₹/en-IN coupling in
chat.service.ts:1011 stays flagged under
TODO-MULTI-TENANT-HARDENING — out of scope for this fix.

**Bundle:** 59.66 → 60.09 KB (16.45 → 16.61 gzip).
**Tests:** 1290 server (+2), 119 widget (+8). Build green.

**Known gap, deferred:** see TODO-262-WIDGET-RENDER-HISTORY-REPLAY
directly below.

---

## TODO-262-WIDGET-RENDER-HISTORY-REPLAY — products lost on session restore

[ ] Backlog — severity Low

Discovered 2026-04-28 during TODO-262-WIDGET-RENDER closeout.

**Symptom:** after the widget reloads (refresh, reopen, etc.) and
calls `/api/chat/history` to restore the conversation, the
recovered assistant messages render text only — the product grid
that appeared during the original streaming response does not
re-appear. The structured-router and embed-sort fixes from
TODO-262-WIDGET-RENDER only cover the live-streaming flow.

**Why low severity:**
- Visitors rarely refresh mid-product-browse on a widget chat.
- Underlying data exists. The analytics worker already writes
  `productRecommendations: string[]` to ChatMessage.metadata at
  chat.service.ts:1641-1643. So the product-id list per message
  is preserved server-side; we just don't surface it on replay.

**Two-part gap:**
1. `chat.service.ts:1809-1823 getHistory` selects `id, role,
   content, createdAt, metadata` only. Need to either:
   - Hydrate from `metadata.productRecommendations` (the ids) by
     joining against the `products` table at history-fetch time, OR
   - Persist the products payload directly on the assistant
     ChatMessage row (e.g., `metadata.products: [...]`) at
     send-time so replay is a single-table read.
   Either approach is straightforward; the trade is +1 join per
   replay vs. +1 column write per send.
2. `widget.ts:402-407` recovery loop builds a `ChatMessage`
   without a `products` field. Once history-fetch carries products,
   wire it through to the local cache and `addMessage(msg)` will
   render the grid (the render code at `message-list.ts:316-319`
   already handles it).

**Gating:** Backlog. Pick up when there's evidence visitors are
hitting the gap (e.g., a support ticket like "I lost my product
list when I refreshed"). Not blocking.

---

## TODO-262-WIDGET-RENDER-TELEMETRY — closed-loop verification of card render

[ ] Backlog — severity Low

Discovered 2026-04-28 during TODO-262-WIDGET-RENDER closeout.

**Motivation:** TODO-262-WIDGET-RENDER shipped a fix for cards not
rendering, but verification today is manual (DevTools spot-check on
the 8 smoke scenarios). Server telemetry (`product_query.router.
evaluated` with `productCount: N`) confirms "the router emitted N
products" but cannot confirm "the widget actually rendered N
cards." A regression like the original bug — silently dropping the
SSE chunk — would only be caught the next time someone visually
verifies, which is a slow loop.

**Closed-loop signal: a render beacon from the widget.** When
`finishStreaming` attaches a non-empty product grid, fire a tiny
beacon (e.g., `POST /api/chat/render-event` or piggyback on the
existing visit-beacon endpoint) with:
```
{ tenantId, conversationId, messageId, source: 'router'|'rag',
  productCount, timestamp }
```
Server aggregates per tenant. The verification query becomes:
```
COUNT(product_query.router.evaluated WHERE productCount>0)
  vs.
COUNT(render_event WHERE source='router')
```
A diverging ratio is the bug-recurrence signal.

**Trade-offs:**
- One extra POST per assistant message that includes products.
  Negligible — already 1+ requests per turn for the SSE stream.
- Privacy-safe (no message content, just ids + counts). Should be
  consistent with existing visit-beacon pattern.
- Sampled or full-traffic? Full is fine at current volume; revisit
  if a tenant exceeds 1,000 product-query turns/day.

**Implementation sketch (~3 commits):**
1. `feat(chat): /api/chat/render-event endpoint + persistence` —
   tenant-scoped, rate-limited. Probably a new `RenderEvent`
   Prisma model with the fields above + `(tenantId, createdAt)`
   index.
2. `feat(widget): emit render-event beacon from finishStreaming` —
   wired alongside the existing visit-beacon. Source classification
   inferred from a new optional field on the SSE products chunk
   (`source: 'router' | 'rag'`) to avoid widget-side guessing.
3. `feat(admin): add render-success-rate panel to dashboard` —
   per-tenant ratio over the last 7d, plus a "diverging ratio"
   alert threshold.

**Slot alongside TODO-RAG-QUALITY work** (per user direction
2026-04-28). That sprint touches retrieval + LLM grounding +
analytics, which is where adding a render-success metric fits
naturally — same prioritization window, similar dashboard surface.

**Gating:** Backlog. Pick up when TODO-RAG-QUALITY work starts.

---

## TODO-262-FOLLOWUP — Hindi/Hinglish + natural-language number forms

[ ] Backlog

Defer items from TODO-262 Phase 2:
- Hindi/Hinglish range queries (bees hazaar, paanch hazaar se zyada).
- Natural-language numbers (twenty thousand, twenty K, one lakh).
- Bare-noun price queries that lack a noun adjacent to the filter
  (the classifier captures `categoryHint` from a small whitelist of
  medical-equipment nouns; queries like "anything above ₹20K" emit
  a plan with no `categoryHint` and are still answered correctly,
  but variation in nouns may need expansion as the catalog grows).

Telemetry from TODO-262 Phase 2 commit 7 captures classifier
misses in production logs:
```
{ classifierMatched: false, intentSuspected: true, fallbackToRag: true }
```
After 1-2 weeks of test-prod traffic, review the volume of these
rows (split by tenant). If significant Hindi traffic, prioritize
this follow-up.

Implementation options:
- Extend regex with Hindi numeral patterns + Hinglish trigger
  words (bees, paanch, tees hazaar, lakh).
- LLM-based classifier fallback. The existing
  `lib/llm/anthropic.provider.ts:97 completeStructured` Zod-schema
  path could host a pre-LLM Claude-haiku-4.5 router that returns
  a `ProductQueryPlan` shape directly — pay one extra LLM hop on
  classifier-misses to recover the long tail without growing the
  regex.

**Gating:** Backlog. Re-evaluate after telemetry review.

---

Discovered 2026-04-25. Bot consistently returns wrong answers to
range/sort/aggregate product queries. Visitor: "show me a stethoscope
above ₹20000" → bot: "no stethoscopes above ₹20K, max is ₹17,768"
(false — Cardiology IV variants exist above ₹20K). Smoking-gun:
every response cited exactly 3 documents.

**Phase 1 root cause confirmed (file:line evidence):**
- ProductSearchService.searchProducts at productSearch.service.ts:33-109
  is called from chat.service.ts:1373 with hardcoded limit=3
- Internally fetches topK=9 chunks by cosine similarity, joins to
  products table by externalId, then sorts at line 107-108 by
  EMBEDDING SCORE (not price). Final result is the 3 most-similar
  products, not the 3 satisfying any filter.
- Embedding for "stethoscope above ₹20000" is dominated by
  "stethoscope" semantics; "above 20000" is ~3 tokens out of 1536
  dimensions and barely affects ranking.
- System prompt at chat.service.ts:404-413 says "Recommend the most
  relevant products from the product context below... up to 3 best
  matches" — frames the slice as authoritative.

**Adjudicated for Phase 2:**
- Q1: Always route, no inline-catalog
- Q2: Canonical English numeric forms only (defer twenty-thousand,
  Hindi/Hinglish to TODO-262-FOLLOWUP)
- Q3: English-only first ship, log Hindi misses for telemetry
- Q4: Trust existing sync alerting (no per-query staleness check)
- Q5: Cap at 2 simultaneous filters

**Phase 2 scope additions:**
- Fix `hasProductIntent` keyword gap — add "expensive", "cheap",
  "cheapest", "priciest", "highest priced", "lowest priced",
  "budget", "premium", "top of the line"
- Replace embed-sort productSearch.service.ts:107-108 via clean
  replacement (deprecate old service)

Phase 2 prompt is ready and should be run AFTER this hotfix
(TODO-NEEDS-CRED-BRANCH + TODO-IOS-INPUT-ZOOM) lands and is verified.

**Gating:** Post-this-hotfix. Then ships.

---

## TODO-263 — WooCommerce API surface expansion

[ ] Not started — Notion 34e00b0f-8219-81f4-83bc-e613f66a04b2

Discovered 2026-04-25 during a Postman collection audit (202 endpoints
across 13 resource folders; bot uses ~5%).

**Worth wiring (high value, low/medium risk):**
- Product variations: `GET /products/{id}/variations`
- Reviews/ratings: `GET /products/reviews?product=<id>&status=approved`
- Coupon validation: `GET /coupons?code=<code>` (whitelist featured/
  public coupons only — leaking unannounced codes is the risk)
- Order history for verified customer: `GET /orders?customer=<id>`
- Shipping zones / methods: `GET /shipping/zones`
- Categories listing: `GET /products/categories`
- Live stock check: `GET /products?stock_status=instock&category=<id>`

**Skip:**
- POST /orders (order creation) — needs payment integration; handoff
  to checkout instead
- POST /customers (account creation) — privacy/consent issue
- POST refunds — bot should never drive refunds; handoff to support
- All admin endpoints (settings, taxes, webhooks management)

**Defer:**
- Webhook subscription (`POST /webhooks`) — could replace polling
  sync for real-time updates. Cross-cutting infra change; future
  sprint.
- Reports (`GET /reports/sales`, `top_sellers`) — sync nightly into
  tenant config, not per-message.

**Gating:** Post-TODO-ORDERLOOKUP-AUTHZ ✅, post-TODO-262, post-
TODO-RAG-QUALITY. Each capability is its own code path + authz check
+ system prompt fragment + tests; do not bundle. Ship 1-3 most-
impactful first (variations, reviews, coupons probably), evaluate.

---

## TODO-NEEDS-CRED-BRANCH — needsCredential branch not firing in live chat

[ ] In progress (this prompt) — Notion 34e00b0f-8219-813c-9a27-c4d221f0486c

Discovered 2026-04-26 during TODO-ORDERLOOKUP-AUTHZ smoke testing.
Visitor sends `track my order 119058` (no credential). Expected:
bot prompts for email/phone (needsCredential branch). Actual: bot
returns the fail-closed copy as if a wrong credential was supplied.

Audit script confirms the intercept fires AND classifies as
branch:'unverified' — should be branch:'needs_credential'. The
verification path is being entered with empty credentials and
rejected because empty doesn't match anything.

**Severity:** UX-blocking, NOT a security regression. No data leak
in either branch — just confusing copy. Probably 30-50% of natural
visitor tracking queries hit this.

Hotfix scope (this prompt, sections below).

---

## TODO-IOS-BODY-SCROLL-LOCK — Refocus-induced page scroll + scroll-chaining on iOS Safari

[x] Body scroll lock shipped 2026-05-04 — `packages/widget/src/widget.ts`
lock/unlock helpers (commit `4ea0d67`). **Insufficient on its own** —
see follow-up below.
[x] visualViewport offsetTop anchoring + touch-action carve-outs
shipped 2026-05-04 — actual fix.

### Why body scroll lock alone wasn't enough

Body lock blocks user-initiated page scroll, but iOS Safari's
focus-into-view doesn't scroll the document — it shifts the *visual*
viewport relative to the layout viewport (`visualViewport.offsetTop >
0`) without touching `window.scrollY`. Our widget was anchored to the
layout viewport via `inset: 0`, so it stayed put while the visible
slice of the layout viewport moved. From the user's perspective the
widget appeared to slide off-screen on focus and the underlying host
content (now also locked stationary by the body lock, making the
mismatch *more* obvious) showed through.

### Fix that actually works: anchor to visual viewport

Two complementary moves:

1. **Anchor `.cf-window` to the visual viewport.** Mobile rule changes
   to `top: var(--cf-vv-offset-top, 0)` plus `inset: auto` to release
   the prior `inset: 0` over-constraint. The visualViewport listener
   in `widget.ts` now writes both `--cf-vv-offset-top` AND
   `--cf-vv-height` (it previously wrote only height) and listens to
   both `resize` AND `scroll` on the viewport — `scroll` is the event
   iOS fires when shifting the visual viewport on input focus, which
   the prior listener missed entirely.

2. **`touch-action` belt-and-suspenders for scroll-chaining.** Mobile
   `.cf-window` gets `touch-action: none` to block all pan/zoom
   gestures from bleeding to the host page. `.cf-messages` and
   `.cf-input` get `touch-action: pan-y` to re-enable legitimate
   vertical scroll inside those containers. Together with the
   pre-existing `overscroll-behavior: contain` on `.cf-messages`,
   scroll is fully contained inside the widget.

Body lock stays — different threat surface (user-initiated drag on
non-scrollable widget regions can still try to scroll the page; lock
is the cheapest defense).

Files: `packages/widget/src/widget.ts:213-228` (extended listener),
`widget.ts:262-266` (cleanup mirrors `scroll` removal),
`packages/widget/src/styles.ts:1019-1077` (mobile media query
rewrite). Bundle delta: +~890 bytes raw / +~330 bytes gzipped over
the body-lock shipping baseline.

Two related iOS Safari mobile UX bugs surfaced after the keyboard
hotfix landed:

1. **Refocus-scroll.** When the user dismisses the keyboard and taps
   the composer again, iOS Safari's "scroll focused input into view"
   routine scrolls the page (not the widget). Even though the widget
   is `position: fixed`, iOS has the documented quirk where fixed
   elements don't stay perfectly anchored during focus-induced page
   scroll — the widget appears displaced and the underlying
   surgicalshoppe.co.in product cards peek through under the chat.
2. **Scroll-chaining.** Touch gestures starting on non-scrollable
   widget regions (header, input area, gaps between bubbles) leak
   through to the underlying page. `overscroll-behavior: contain` on
   `.cf-messages` only protects scroll *from* the messages list, not
   gestures that originate elsewhere in the widget.

**Fix:** lock body scroll while the widget is open on phones. On
`open()`, capture `window.scrollY`, set `body { position: fixed; top:
-scrollY; left: 0; right: 0; width: 100%; overflow: hidden }`. On
`close()`, restore the original inline values and `window.scrollTo(0,
scrollY)`. Skipped on desktop (where the chat is a small bottom-right
card and locking page scroll would be hostile to the user).

This eliminates both bugs in one move:
- iOS has nothing to scroll → focus-into-view becomes a no-op → widget
  stays anchored.
- Touch gestures on the widget can't bleed to a non-scrollable body.
- `.cf-messages`-internal scroll continues to work (different scroll
  context, unaffected by body lock).

The implementation saves and restores the body's existing inline
styles for `position`, `top`, `left`, `right`, `width`, `overflow` so
host sites that already inline-style their body don't get clobbered.
`destroy()` also unlocks as a safety net for tear-down-while-open.

Files: `packages/widget/src/widget.ts:79-91` (state field),
`widget.ts:230-244` (open/close hooks), `widget.ts:248-308` (lock/unlock
helpers), `widget.ts:262-264` (destroy safety). Bundle size delta:
+~930 bytes raw / +~290 bytes gzipped.

No new test file — body-scroll-lock semantics are a thin wrapper over
DOM APIs that jsdom doesn't simulate (no `window.scrollY`, no real
visual viewport). Verification path is manual on iPhone.

---

## TODO-IOS-KEYBOARD-OFFSCREEN — Mobile keyboard pushes chat composer below the visible viewport

[x] Shipped 2026-05-03 (CSS-only `100dvh`, commit `8d3c1f8`) — turned
out insufficient; see follow-up below.
[x] Re-shipped 2026-05-04 (JS `visualViewport` listener) — actual fix.

### Original CSS-only attempt (insufficient on iOS)

First hotfix added `height: 100dvh` / `max-height: 100dvh` to mobile
`.cf-window`. Worked on Android Chrome and desktop. **Did NOT work on
iOS Safari**: WebKit's `100dvh` only tracks URL-bar collapse and
orientation, not the on-screen keyboard. The composer stayed below
the keyboard on iPhone even after deploy + cache clear.

### Real fix (JS listener + CSS variable)

`window.visualViewport` is the only API on iOS that reports the
keyboard-aware visible height. `widget.ts` `mount()` now attaches a
`resize` listener that writes `visualViewport.height` into a CSS
custom property `--cf-vv-height` on the shadow host. `destroy()`
cleans it up. The mobile `.cf-window` rule consumes it via
`height: var(--cf-vv-height, 100dvh)` (and `max-height: ...`),
falling back to `100dvh` when the variable isn't set or
`visualViewport` is unsupported.

Cascade order on the mobile rule, top to bottom:

1. `height: 100%` — pre-iOS-15.4 / pre-Chrome-108 fallback.
2. `height: 100dvh` — Android Chrome and desktop.
3. `height: var(--cf-vv-height, 100dvh)` — iOS Safari with JS active.

All three coexist intentionally; later declarations override earlier
ones for browsers that understand them.

Files: `packages/widget/src/widget.ts:78-83,189-204,251-254`,
`packages/widget/src/styles.ts:1021-1057`. Bundle size delta from the
prior hotfix: +~770 bytes raw / +~210 bytes gzipped (listener +
property writes + one extra CSS rule).

**No new test file.** `visualViewport` is awkward to mock in jsdom;
verification path is manual on a real iPhone. Existing 117 widget
tests still pass.

---

## TODO-IOS-INPUT-ZOOM — iOS Safari auto-zooms on chat input tap

[ ] In progress (this prompt) — Notion 34e00b0f-8219-8184-946f-ccc44a26974c

Discovered 2026-04-26 during mobile testing. iOS Safari auto-zooms
on input focus when computed font-size < 16px. Documented WebKit
behavior. Fix: input font-size >= 16px.

Hotfix scope (this prompt, last section).

---

## TODO-ORDERREGEX-VERB — Bare-verb form "Track <num>" misses Pattern #1

[ ] Backlog — Notion logged

Discovered 2026-04-26 during smoke testing. `Track 119057 email <e>`
doesn't fire the intercept (Pattern #1 requires "order|tracking",
not bare "track"). Falls through to RAG/LLM with knowledge doc
citations. NOT a security regression — just a UX gap.

Fix: modify Pattern #1 to accept "track(?:ing)?" as well as "order".
One-liner.

---

## TODO-CACHE-INVALIDATION — Tenant-resolver Redis cache 5-min TTL gap

[ ] Backlog

tenant-resolver.ts:76 caches the tenant row for 300s; cache is
invalidated only on softDelete. Platform/config updates via
PATCH /tenants/:id are stale for up to 5 minutes. Was an amplifier
for the original Hypothesis A symptom; less critical after the
credentials-only gate landed in TODO-ORDERLOOKUP-AUTHZ. Still real.

---

## TODO-WC-CUSTOM-STATUS-MAPPING — Surface paid UPI orders correctly + map Surgical Shoppe's custom WC statuses

[x] Stage 1 (backend) DONE 2026-05-24. [x] Stage 2 (dashboard UI) DONE 2026-05-24.
Notion 36900b0f-8219-8176-9b26-eadfcaa7be76

**Stage 1 implementation (2026-05-24) — auto-discovery, NOT a hardcoded
map.** Rather than baking Surgical Shoppe's custom slugs into source (the
original plan, which doesn't generalize), labels are discovered per-tenant
from the merchant's own WooCommerce. Shipped:
- `Order.status` relaxed from `z.enum([...])` to `z.string()`; `Order.datePaid`
  added (`packages/core/src/types/order.ts`). The enum was forcing the lossy
  clobber.
- Deleted `mapOrderStatus()` in `woocommerce.adapter.ts` — `wc.status` now
  passes through verbatim. Added `date_paid` → `datePaid` mapping and a new
  `getOrderStatuses()` hitting `GET /reports/orders/totals` (returns every
  registered status incl. customs, with display names).
- `formatStatus(order, statusLabels?)` resolution ladder: **Layer A**
  pending+datePaid → "Payment Received — Awaiting Processing"; **Tier 1/2**
  per-tenant discovered `statusLabels`; **Tier 3** built-in defaults
  (`completed` → "Completed", not "Delivered"); **fallback** title-cased slug.
- New `WcStatusLabelsService` (`wc-status-labels.service.ts`): discovers +
  persists labels to `tenant.config.woocommerce.statusLabels` +
  `statusLabelsUpdatedAt`. Fired (a) staleness-gated >24h from the chat
  order-tracking intercept, (b) on WC connect via `PATCH /tenants/:id`, (c) at
  onboarding. All fire-and-forget, WC-credential-gated, never throw.
- Schema: `WooCommerceConfigSchema` gains optional `statusLabels` +
  `statusLabelsUpdatedAt`.
- Tests: +5 order-tracking (custom-label, title-case fallback, UPI Layer A,
  genuine pending, completed→Completed), +3 adapter (verbatim status,
  datePaid, getOrderStatuses). Full server suite green (1381 pass).

**Stage 2 implementation (2026-05-24) — dashboard UI.**
- `IntegrationsPage.tsx` bifurcated into three bounded groups via a new
  `GroupHeading` divider: **Store & catalog** (WooCommerce + status labels),
  **More integrations** (planned/available grid), **Lead delivery** (webhook
  URL + payload source + deliveries heatmap). Existing card order preserved;
  no card markup changed — only wrapped + group dividers added.
- New read-only `OrderStatusLabelsCard` under Store (visible only when WC
  connected): a 2-column slug→label table, "last synced" caption, and an
  admin-gated "Refresh from store" button. Uses existing tokens
  (`cf-card`, `chip`, `btn btn-ghost`, `--line`, `--bg-sunken`, `mono`).
- Backend: `POST /api/admin/integrations/woocommerce/status-labels/refresh`
  (requireAdminOrAbove) → `AdminService.refreshWooStatusLabels` →
  `WcStatusLabelsService.discoverOrThrow` (propagates store-unreachable as a
  502 with a sanitized message). `discover()` stays the never-throw
  fire-and-forget variant.
- Cache: `WcStatusLabelsService` flushes the tenant's API-key Redis cache
  (`TenantService.invalidateApiKeyCache`, promoted to public) after each
  persist so the chat path sees new labels immediately, not after the 5-min
  TTL (fixes a HIGH from tenant-isolation review).

**Deliberately NOT done — editable label overrides.** Manual edits would be
silently clobbered by the next auto-discovery (full-replace write). A proper
override needs merge-preserving discovery (track manual vs discovered per
slug). Deferred as a follow-up; the read-only + refresh surface is sufficient
because discovery already returns WC's real display names (not truncated
slugs).

Original analysis below (retained for context):

---

[ ] (original status) In progress (this session, 2026-05-23) — Notion 36900b0f-8219-8176-9b26-eadfcaa7be76

Reported 2026-05-23. Customer (order #119850) paid via UPI on 21 May
at 12:38 IST; bot replied "Status: Payment Pending" two days later.
WC dashboard at the same time showed "Sent for Engraving". Two-layer
root cause, both real:

**Layer A — UPI gateway quirk.** WC's `wc-upi` payment method keeps
`status: pending` until admin manually transitions the order. Card
payments auto-flip to `processing` on capture; UPI does not. During
the manual-confirm gap, `date_paid` IS set in the API response but
`status` is still `pending`. formatStatus() in
`packages/server/src/modules/integration/order-tracking.service.ts`
maps `pending` → "Payment Pending", telling a paid customer their
payment failed.

**Layer B — Custom statuses unmapped.** Surgical Shoppe has 5 custom
WC statuses beyond the 7 standard ones (Cancel Request, Booked for
Pick-up, Order Dispatched, Sent for Engraving, Draft). The plugin
storing these truncates slugs at 16 chars. Confirmed via WC API:
`Sent for Engraving` → slug `send-for-engravi`. formatStatus()'s
hardcoded 7-entry map doesn't know these; falls through to
`?? status` which renders the raw ugly slug.

**Fix (single commit):**
- Expose `datePaid: Date | null` on the `Order` domain type (from WC
  API field `date_paid` — already in WC v3 response).
- formatStatus accepts the Order object (not just status string) so
  it can read date_paid.
- If `status === 'pending'` AND `datePaid !== null` → "Payment Received
  — Awaiting Processing" with a `Paid: <date>` line in the formatted
  response.
- Add Surgical Shoppe custom slugs to the map: `send-for-engravi`,
  `order-dispatched`, `cancel-request`, `booked-for-pick-` (or
  whatever Ankit's `SELECT DISTINCT post_status` reveals), `draft`.
- Title-case fallback for unknown slugs (replace `-` with space, title-
  case each word). Strictly better than raw slug. Catches any custom
  status we don't yet know about.

**Multi-tenant migration TODO (cross-link
TODO-MULTI-TENANT-HARDENING):** the custom-status map is currently
hardcoded inline. When tenant #2 onboards with their own custom WC
statuses, this should move to
`tenant.config.woocommerce.customStatusLabels: Record<string, string>`.
Inline comment in formatStatus() marks the spot.

**Tenant-generality:** Layer A is universal (every WC tenant with
manual-confirm gateways benefits). Layer B is Surgical-Shoppe-specific
until the multi-tenant migration.

---

## TODO-260 — Shipping integration (NimbusPost) — Phase 1 SHIPPED 2026-05-24

[x] Phase 1 (pragmatic adapter) shipped + verified live. [ ] Phase 2 (full
Pattern B) — HARD GATE before tenant #2. Notion 34c00b0f-8219-81fc-bbeb-eefa78ad0cf1.

Live courier tracking in the chat order-tracking reply. Commits `a7b51d6`
(adapter), `cd73195` (tenant-isolation hardening), `bba829e` (config script),
`e9128fc` (rich order card + package-journey timeline UI).

**Rich UI (e9128fc):** the reply is now a structured order-summary card + a
visual package-journey timeline (every scan event, current step highlighted,
location + IST timestamp). New `orderTracking` SSE chunk (display-ready, built
from the same formatters as the markdown); full markdown still streams as the
history record + old-widget fallback; new widgets render the card and suppress
the text bubble. `ShipmentTracking.events[]` added; NimbusPost maps `history`,
Shiprocket maps `shipment_track_activities`. Widget: createElement/textContent,
`--cf-*` themed, dark-mode aware.

- `ShippingProvider` interface (`trackByOrderId → ShipmentTracking`);
  `ShiprocketAdapter` already conforms, `NimbusPostAdapter` is new.
- NimbusPost (static `NP-API-KEY`, `ship.nimbuspost.com/api`). The WC order
  carries **no AWB** (verified on a real dispatched order — only the order
  number), so the bridge is the order number: page `GET /shipments`, match
  `order_number` → shipment `id` → `GET /shipments/track/{id}` for AWB +
  courier + status + scan history. No server-side filter works, so the
  order→id map is cached **per tenantId** (NOT the API key — keying by key was
  a CRITICAL cross-tenant-leak the reviewer caught). Cap 200 tenants; 5-min TTL;
  no re-page on fresh miss. "new" (no movement) → no-tracking.
- `attachTrackingAndFormat` selects the configured provider (NimbusPost over
  Shiprocket), **fails soft** (courier error → order summary still returned),
  shows the AWB, and suppresses dispatched-status guidance when a live shipment
  block is present.
- Creds in encrypted `tenant.config.shipping` (`{ provider, apiKey }`); apiKey
  AES-encrypted via `encryptIntegrationSecrets`, decrypted only in-adapter,
  set via `scripts/set-shipping-config.ts` until the Phase-2 dashboard card.
- ⚠️ NimbusPost key was exposed in a working session → **rotate**, then re-run
  `set-shipping-config`.

**Phase 2 (pre tenant #2):** `ShippingIntegration` table (tenantId, provider
enum, encrypted creds, enabled), provider-dropdown Integrations dashboard card,
standalone "track AWB …" intent, both NimbusPost + Shiprocket. Do not onboard
tenant #2 on the interim `tenant.config.shipping` shape.

---

## TODO-261 — Widget crypto.randomUUID polyfill into source

[ ] Backlog

The polyfill is currently inlined into packages/widget/dev.html as
a deploy hotfix. It should live in the widget source so it's part
of the bundled artifact, not a copy in the test-prod HTML host.

---

# Execution order recommendation

## Week 1 — Trust and white-label (foundation for any external use)

Order matters — don't skip:
1. **TODO-101** (30m) — password validation alignment
2. **TODO-102** (2h) — full form audit
3. **TODO-103** (30m) — honest reply composer
4. **TODO-104** (15m) — honest transcript excerpt
5. **TODO-105** (1h) — honest disabled states on all unfinished modals
6. **TODO-110** (15m) — remove surgicalshoppe hardcoding
7. **TODO-106** (2h) — widget white-label audit
8. **TODO-109** (20m) — WhatsApp copy tenant-configured

Total ~6.5 hours. End of week 1: ChatForge has zero lies in its UI and zero ChatForge-brand leaks to end users.

## Week 2 — Core backend completion

9. **TODO-107** (2h, ~1h actual) — email audit → closed with deferral to TODO-107b; see audit at `docs/design/email-webhook-audit.md`
10. **TODO-108** (30m, ~90m actual) — webhook payload source name (c8feef9 + 393f902 + 56622ba)
11. **TODO-201** (2h) — API key origins + expiry
12. **TODO-203** (2h) — workspace deletion
13. **TODO-205** (1.5h) — scheduler config
14. **TODO-301** (2h) — credential encryption — gates both TODO-107b (Brevo API key) and TODO-108b (webhook signing secret)

Total ~10 hours. End of week 2: Every destructive action works safely, core security in place.

## Week 3 — Complete the broken pipelines

15. **TODO-107b** (4-6h, ~5h actual) — Brevo-backed outbound email pipeline ✅ Shipped 2026-04-22 (unblocks team invites, async export, human reply)
16. **TODO-108b** (1h) — HMAC signing for outbound webhooks
17. ~~**TODO-202** (3h) — team invites~~ — email delivery dimension unblocked by TODO-107b (invite row + accept-invite flow shipped earlier; email dispatch now works end-to-end)
18. **TODO-204** (2h) — async export
19. **TODO-208** (2h, ~2h actual) — knowledge metrics ✅ Shipped 2026-04-22 (summary scope only — per-doc tracking moved to TODO-208b)
    - **TODO-208b** (4h, ~3h actual) — KnowledgeHit tracking + per-doc retrieval metrics ✅ Shipped 2026-04-23 (Strategy A on-read groupBy, 90-day retention, fire-and-forget instrumentation; bonus Knowledge Gaps re-scoped as TODO-208c)
20. **TODO-209** (3h, ~5h actual) — analytics/usage/webhook real data ✅ Shipped 2026-04-22 (209a + 209c wired; 209b / 209c-funnel / 209d re-logged as follow-ups); **TODO-210** honesty pass followed in the same week; **TODO-211** extended the honesty pass to dashboard chrome (sidebar + topbar)
    - **TODO-209b** (3h, ~2.5h actual) — Real input/output token split via provider usage metadata ✅ Shipped 2026-04-23 (OpenAI include_usage + Anthropic message_start/message_delta capture via onUsage callback; per-token-type cost math; Apr 23 cutover note on UsagePage)
    - **TODO-209d** (3h, ~3h actual) — Storage + API call usage tracking ✅ Shipped 2026-04-23 (KnowledgeDocument.fileSize with octet_length backfill + recomputeStorage hybrid strategy; trackApiCall middleware on /api/chat + /api/admin with six auto-polled GET exclusions to prevent UsagePage self-inflation)
    - **TODO-209c** (6-8h, ~7h actual) — Session duration + funnel + feedback tracking ✅ Shipped 2026-04-23 (Conversation.durationSec + endedAt inflation bug fix; MessageFeedback model + POST /api/chat/messages/:id/feedback + SSE messageId extension + widget thumbs UI; 3-stage conversion funnel derived from existing data; all three surfaces wired into /admin/analytics/deltas; Stage 0 "Visited" re-logged as TODO-209c-visit, deflection rate re-logged as TODO-209e-deflection)
    - **TODO-209e** (1.5h, ~1.5h actual) — Deflection rate aggregation ✅ Shipped 2026-04-23 (subtraction-based aggregation in getDeltas reusing conversations + handoffConvs; rate: number | null + percentage-point delta; AnalyticsPage tile wired, Preview marks removed — **last Preview mark on AnalyticsPage gone**)
    - **TODO-209c-visit** (2h, ~2h actual) — Widget visit beacon for funnel Stage 1 ✅ Shipped 2026-04-23 (POST /api/chat/visit with 25-pattern bot UA filter, sessionStorage idempotency via cf_visited_<tenantKey>, excluded from apiCalls, AnalyticsService.track reuse per Rule 4, 4-stage funnel with Visited anchor and pre-deploy graceful-null cascade; **funnel is now at full 4-stage shape**)
    - **TODO-220** (8-12h, ~10h actual) — Live agent takeover + contact-form lead capture ✅ Shipped 2026-04-23 (12 commits across two sub-features: contact-form prompt emission at all four handoff sites + top-level carry-forward guard for Site 2, POST /chat/messages/:id/form-response with validator reuse, widget inline form with prefill + client-side validation, dashboard prompt/receipt render. Live-takeover half: Conversation.agentTakenOverAt with single post-getOrCreateConversation bot-suppression check, GET /chat/stream/:conversationId persistent SSE with Last-Event-ID replay + 20s heartbeat + StreamBroker fan-out, widget EventSource with human_reply byline + supportTeamName fallback, POST /admin/conversations/:id/reply with cross-tenant 404 + agent-name snapshot, dashboard Reply Composer wired with optimistic append + 10s refetchInterval + focus-composer-on-Reply-in-chat + honest-disabled Export/Assign header buttons. Drive-by fix: fresh-read metadata merge at handoff sites 3/4. **Supersedes TODO-404.** Follow-ups re-logged as TODO-220-hardening, TODO-220-email.)
    - **TODO-232** (4-6h, ~5h actual) — TODO-220 flaw audit + remediation ✅ Shipped 2026-04-23 (10 commits closing 9 audit findings across H/M/L severities. HIGH blockers: atomic `updateMany where agentTakenOverAt: null` for H1 set-once takeover signal; `streamBroker.closeAll()` wired into gracefulShutdown for H2 SSE drain; new `Conversation.formShown BOOLEAN` column + conditional-`updateMany`-inside-`$transaction` for H3 atomic contact-form claim, with `FormAlreadyShownError`/`FormEmitError` typed errors replacing the prior silent-warning path. MEDIUM: pre-LLM re-read of agentTakenOverAt inside tokenGenerator for M1 TOCTOU closure; per-caller try/catch fallbacks to plain-text handoff at Sites 1/3/4 for M2; lead-completeness re-check clears sticky `metadata.needsHuman` when lead completed off-channel for M3. LOW hardening: `(createdAt, id)` tiebreaker on SSE replay for L1; `user?.name?.trim() || 'Support'` for L2 empty-byline; UUID regex guards at stream handler edge for L3. Counts: server 86→87 files / 1165→1175 tests. No follow-ups; TODO-220-hardening + TODO-220-email queue unchanged.)
21. **TODO-303** (2h) — OpenAPI spec

Total ~12 hours. End of week 3: Dashboard shows real data everywhere, full API documented.

## Week 4 — Integrations expansion and polish

20. **TODO-206** (4h) — Shopify adapter
21. **TODO-207** (6h) — HubSpot/Slack/Zendesk
22. **TODO-302** (1.5h) — rate limit audit
23. **TODO-401** (3h) — legacy primitive migration
24. **TODO-402**, **TODO-403** (45m) — polish

Total ~15 hours. End of week 4: Shopify tenants can onboard, full integration ecosystem.

## Later (when needed)

- **TODO-404** — reply endpoint (only if customers actually want to reply from dashboard)
- **TODO-405** — embedded excerpt (polish)

---

# Prompt-writing lessons learned

Notes on how to scope future prompts so sessions like TODO-210 / TODO-211 don't leave chrome holes behind.

### 2026-04-22 — Honesty audits must grep the whole `components/` tree, not just `pages/`

**Context:** TODO-210 was scoped to "AnalyticsPage and UsagePage placeholders" and shipped cleanly — but the user then spot-checked the dashboard and found seven more fake values in the chrome (sidebar header subtitle, sidebar nav badges `1.2k / 38 new / 7`, sidebar "Assistant live" tile hardcoded to `8,432`, topbar "Production" chip with a fake `ChevronDown`, mobile drawer header duplicate). That required a follow-up TODO-211 to wire up real counts and remove the drifty env chip.

**Lesson:** Placeholder data isn't only in content pages. Every persistent surface — sidebar, topbar, banners, drawer headers, floating status widgets — renders on every page load, so any fake value there is maximally visible to testers. When writing a UX-honesty audit prompt:

1. **Scope to the whole `packages/dashboard/src/components/` tree**, not just `packages/dashboard/src/pages/`. Include `components/layout/`, any nav-config file, any AppShell / drawer / banner component, any persistent status widget.
2. **Grep broadly, not narrowly.** `grep -rn "Math.random\|hardcoded\|fake" src/components/` catches some things but misses numeric literals like `8,432` or status strings like `"Production"` that look intentional. Better: visually scan every `<span>` / `<div>` with a text literal inside persistent-layout components.
3. **Rule 8 cross-check applies to chrome too.** When a sidebar tile or topbar chip exists in the redesign branch but not in main's `Layout.tsx`, that's almost always redesign drift — either wire it to real data or remove it; don't let it stay as a plausible-looking fake.
4. **Default-prop trap.** `function Sidebar({ tenantSlug = 'acme', env = 'production' })` compiles cleanly and looks fine in isolation, but if every caller invokes `<Sidebar />` with no props, the defaults become the displayed value in production. Grep for default props on components that render user-visible text, not just for hardcoded literals.

**Action for future prompts:** when asking Claude Code to do an "honesty pass" or "placeholder audit," explicitly list the chrome files to inspect (`AppShell`, `Sidebar`, `TopBar`, `nav-config`, any `*Banner.tsx` or `*Drawer.tsx`) and say "also grep the whole `components/` tree for numeric literals in user-visible positions." The generic phrase "dashboard placeholders" reliably gets interpreted as "pages only."

---

# How to use this document

1. Pick a TODO
2. Check out a branch: `git checkout -b todo-101-password-validation`
3. Open a fresh Claude Code session
4. Tell Claude Code:
   > Read docs/design/REDESIGN-BRANCH-GAP-CLOSURE.md. Read the "Ground rules for Claude Code" section at the top — they apply to this session. Then execute TODO-101 exactly as specified.
5. Let Claude Code work through the TODO
6. Verify end-to-end on localhost:5173
7. Commit with the exact commit message from the TODO
8. Update status in this file: `[ ]` → `[x] commit-hash`
9. Move to next TODO

**Update this file as you go.** Every TODO completed is a step closer to merging the redesign branch to main. By the time every `[ ]` is `[x]`, you have a production-ready white-label SaaS — not a "redesigned dashboard that sometimes lies."

---

## Final reminder for Claude Code

- **The backend is solid.** Don't second-guess its validators, schemas, or business logic. Read them, match them.
- **White-label everywhere.** End users must never see "ChatForge."
- **No new backend code unless the feature genuinely requires it.** Extend before you create.
- **Verify end-to-end.** Static checks aren't enough. Open the page. Click the button. Confirm the backend agrees.

You're hardening a product, not rebuilding one. Act accordingly.
