# Form validation audit — frontend ↔ backend alignment

**TODO:** [TODO-102](./REDESIGN-BRANCH-GAP-CLOSURE.md#todo-102--audit-every-frontend-form-against-its-backend-zod-schema)
**Branch:** `dashboard-redesign-handoff`
**Created:** 2026-04-20
**Methodology:** Read every frontend form in `packages/dashboard/src`, match it against the Zod schema on `packages/server/src`, list exactly what the backend enforces vs. what the frontend enforces. Gaps are either "frontend too loose" (will 400 on submit) or "frontend too strict" (blocks valid input).

> Per Ground Rule 1 (REDESIGN-BRANCH-GAP-CLOSURE.md), the backend is the source of truth. Where the frontend is looser than the backend, the fix is to tighten the frontend — not loosen the backend. Where the frontend is stricter than the backend in a way that locks out valid input, the fix is to relax the frontend (explicitly called out for each case below). Backend rules are only escalated to the user if they appear wrong — none were escalated in this pass.

---

## Summary table

| # | Form | Backend endpoint | Gap severity | Drift direction |
|---|------|------------------|--------------|-----------------|
| 1 | LoginPage — register branch | `POST /auth/register` | **High** | Frontend too loose |
| 2 | LoginPage — login branch | `POST /auth/login` | **Low** | Frontend too strict |
| 3 | ForgotPasswordPage | `POST /auth/forgot-password` | None | — |
| 4 | ResetPasswordPage | `POST /auth/reset-password` | None | — |
| 5 | ChangePasswordModal | `POST /auth/change-password` | **Low** | Prototype shows 6 hints, code shows 5 |
| 6 | CreateApiKeyModal | `POST /admin/api-keys` | Deferred (TODO-201) | Silent data loss (`allowedOrigins`, `expiry`) |
| 7 | RenameKeyModal | `PATCH /admin/api-keys/:id` | None | — |
| 8 | RotateKeyModal | `POST /admin/api-keys/:id/rotate` | None | No inputs |
| 9 | AddDocumentModal | `POST /admin/knowledge` | **Medium** | `sourceUrl` silently dropped |
| 10 | ManualLeadModal | `POST /chat/leads` | **High** | `interest` wrong key + no email format check |
| 11 | ConnectIntegrationModal (non-Woo) | No adapter yet | Deferred (TODO-206/207) | Not yet implemented; `toast.warning` is honest |
| 12 | IntegrationsPage — WooCommerce form | `PATCH /tenants/:id` with `config.woocommerce` | **Medium** | `consumerKey`/`consumerSecret` `min(10)` not enforced |
| 13 | SettingsPage — workspace form | `PATCH /tenants/:id` | None | — |
| 14 | WidgetConfigPage | `PUT /admin/widget-config` | None | — |

---

## 1. LoginPage — register branch (`LoginPage.tsx`)

**Backend schema** (`packages/server/src/modules/auth/auth.schema.ts`):

```ts
export const RegisterSchema = z.object({
  email: z.string().email(),
  password: strongPasswordSchema, // 12-128, lower, upper, number, symbol
  name: z.string().min(1),
  tenantSlug: z.string().min(1),
});
```

**Frontend validators:**

- `email` — `type="email"` + `required`
- `password` — `type="password"`, `minLength={8}` (looser than backend's 12+composition)
- `name` — `required`
- `tenantSlug` — `required`

**Gap:** Frontend lets the user submit an 8-character password with no composition rules. The backend rejects with 400 and a generic error toast. No visual hint list for what the server requires.

**Fix:** Add the 5-rule checklist (length, lower, upper, number, symbol — same component pattern as `ResetPasswordPage`) to the register branch, gate the submit button on `allRulesPass`, update placeholder from `Min. 8 characters` to `Min. 12 characters`.

**Prototype:** `PAGES.login` in `ChatForge App v2.html` does not render a distinct register view (the "Create workspace" footer link currently loops back to itself). No prototype update is required — the prototype is silent on register and nothing needs to be synced.

---

## 2. LoginPage — login branch (`LoginPage.tsx`)

**Backend schema:**

```ts
export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  tenantSlug: z.string().min(1),
});
```

Per TODO-101 commit `8193767`, login was deliberately loosened to `min(1)` so that legacy or short-password accounts still reach `bcrypt.compare` rather than leaking policy through a Zod 400.

**Frontend validators (login branch):**

- `password` — `type="password"`, `minLength={8}` (stricter than backend)

**Gap:** Stricter than backend in a way that defeats the backend's intent. An account with a short legacy password cannot sign in because the input element blocks submission.

**Fix:** Drop `minLength={8}` on the login branch only. Keep `required` (min 1). The register branch keeps its new strong-password gate (fix #1).

**Prototype:** Login prototype uses `type="password"` with only a placeholder — no minLength was shown. No prototype update required.

---

## 3. ForgotPasswordPage (`ForgotPasswordPage.tsx`)

**Backend schema:**

```ts
export const ForgotPasswordSchema = z.object({
  email: z.string().email(),
  tenantSlug: z.string().min(1),
});
```

**Frontend:** `email` with `type="email"` + `required`; `tenantSlug` with `required`. Matches backend.

**Gap:** None.

---

## 4. ResetPasswordPage (`ResetPasswordPage.tsx`)

**Backend schema:**

```ts
export const ResetPasswordSchema = z.object({
  token: z.string().min(1),
  newPassword: strongPasswordSchema,
});
```

**Frontend:** Token read from `?token=` query param (absent → "invalid link" alert). `newPassword` gated by the full 5-rule checklist from `password-rules.ts` (length 12-128, lower, upper, number, symbol). Confirm field must equal new password. All 5 rules shown as live hints.

**Gap:** None — synced during TODO-101.

---

## 5. ChangePasswordModal (`ChangePasswordModal.tsx`)

**Backend schema:**

```ts
export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: strongPasswordSchema,
});
```

In addition, `AuthService.changePassword` throws `SAME_AS_CURRENT` when `newPassword === currentPassword`.

**Frontend:** 5-rule hint list + separate conditional danger banner "New password must be different from current password" when the two match. Submit button disabled when any of (current empty, any rule fails, mismatch, `new === current`) is true.

**Prototype (`ChatForge App v2.html` line 1620-1630):** Shows **6 hints** — the 5 strong-password rules plus `• different from current password`.

**Gap:** Low — hint count diverges between code (5 hints + conditional banner) and prototype (6 hints as a permanent rule entry). Per TODO-102 guidance, the bullet list should match the prototype.

**Fix:** Add a 6th `PasswordRule` entry `Different from current password` driven by `newPassword.length > 0 && newPassword !== currentPassword` (neutral until new password is entered, green when satisfied, same state machine as the other rules). Remove the separate conditional danger banner (replaced by the rule toggling red).

---

## 6. CreateApiKeyModal (`CreateApiKeyModal.tsx`)

**Backend schema** (`packages/server/src/modules/api-key/api-key.schema.ts`):

```ts
export const CreateApiKeySchema = z.object({
  tenantId: z.string().uuid(),
  type: z.enum(['publishable', 'secret']),
  label: z.string().optional(),
});
```

(Controller injects `tenantId` from the auth context; request body carries `{ type, label }`.)

**Frontend:** Collects `type` + `label` (max 64) + `allowedOrigins[]` (publishable-only textarea) + `expiry` (enum). **`ApiKeysPage` submits only `{ type, label }`**:

```tsx
// ApiKeysPage.tsx
onSubmit={(payload) => {
  createMutation.mutate({ type: payload.type, label: payload.label });
}}
```

**Gap:** `allowedOrigins` and `expiry` are collected in the UI but silently dropped before the HTTP request. The backend model has no columns for them either. This is **TODO-201 scope** ("API key origins + expiry enforcement") — out of scope for TODO-102.

**Action this pass:** No code change. Logged here so it is not forgotten.

---

## 7. RenameKeyModal (inline in `ApiKeysPage.tsx`)

**Backend schema:**

```ts
export const RenameApiKeySchema = z.object({
  label: z.string().trim().max(64).nullable(),
});
```

**Frontend:** `<Input maxLength={64}>`; empty trimmed label sent as `null`. Matches.

**Gap:** None.

---

## 8. RotateKeyModal (inline in `ApiKeysPage.tsx`)

Confirmation-only, no body. No gap.

---

## 9. AddDocumentModal (`AddDocumentModal.tsx`)

**Backend schema** (`packages/server/src/modules/knowledge/knowledge.schema.ts`):

```ts
export const IngestDocumentSchema = z.object({
  title: z.string().min(1),
  content: z.string().min(1),
  type: z.enum(['PRODUCT', 'FAQ', 'POLICY', 'CUSTOM']).default('CUSTOM'),
  sourceId: z.string().optional(),
  sourceUrl: z.string().url().optional(),
  metadata: z.record(z.unknown()).default({}),
});
```

**Frontend:** Three tabs (Paste / Upload / URL). Collects `title`, `type`, `content`, `language`, `tags`, `indexImmediately`, `sourceUrl` (URL tab).

`KnowledgePage` submits:

```tsx
addMutation.mutate({
  title: payload.title,
  content: payload.content,
  type: payload.type,
});
```

**Gaps:**

1. `sourceUrl` is collected on the URL tab but never sent — backend can store it, we drop it. **In scope for TODO-102.**
2. `language`, `tags`, `indexImmediately` are collected but the backend has no columns for them. **Deferred** — not a validation gap, a product-scope question (future TODO).
3. The URL tab puts a placeholder string `"Content will be fetched and chunked server-side from …"` into `content`. The backend does not fetch URLs — it stores that placeholder literally. **This is TODO-105 territory (fake features should be honest).** Not fixed here.
4. Upload tab reads `.txt` / `.md` client-side and `.pdf` is silently skipped (the `catch` swallows the error). Also TODO-105 territory.

**Fix this pass:** Forward `sourceUrl` on submit when provided — a one-line wiring fix. Leave the larger URL/upload/language/tags scope for TODO-105.

---

## 10. ManualLeadModal (`ManualLeadModal.tsx`)

**Backend schema** (`packages/server/src/modules/chat/chat.schema.ts`):

```ts
export const CaptureLeadSchema = z.object({
  email: z.string().email().optional(),
  name: z.string().optional(),
  phone: z.string().optional(),
  conversationId: z.string().uuid().optional(),
  interestedProduct: z.string().optional(),
  visitorId: z.string().optional(),
  type: z.enum(['warm', 'contact', 'customer', 'b2b']).optional(),
  productInterests: z.array(z.string()).optional(),
});
```

**Frontend submits** (`LeadsPage.tsx`):

```tsx
api.post('/chat/leads', {
  name, email, phone,
  organization,        // ← silently dropped by backend
  interest,            // ← wrong key name (backend expects interestedProduct)
  source,              // ← silently dropped
  type, priority,      // priority silently dropped
  notes,               // ← silently dropped
  fireWebhook,         // ← silently dropped
})
```

**Gaps:**

1. **`interest` → `interestedProduct` key mismatch** — the user types into a field labeled "Interest" and the value is discarded because the key isn't recognized. **In scope for TODO-102.**
2. **No client-side email format check** — the form button is enabled with `name.trim() || email.trim()` only. An invalid email like `"abc"` passes local validation and gets rejected with a 400 from `z.string().email()` on the backend. **In scope for TODO-102.**
3. `organization`, `priority`, `source`, `notes`, `fireWebhook` are silently dropped — backend has no fields for them. This is either TODO-105 (honest UI) or a product decision to extend the schema. **Not fixed in this pass; documented for follow-up.**

**Fix this pass:**
- Rename the outgoing payload key `interest` → `interestedProduct`.
- When email is non-empty, validate against a simple regex before allowing submit; block with inline hint if invalid.

---

## 11. ConnectIntegrationModal (`ConnectIntegrationModal.tsx`) — non-WooCommerce

No backend adapter exists for Shopify / HubSpot / Salesforce / Slack / Zendesk / Webhook. The submit handler already shows a `toast.warning` stating the integration is planned and does not persist. This is honest per Rule 5 (though a more explicit "coming soon" banner would be a TODO-105 improvement).

**Gap this pass:** None (no backend schema to align to).

---

## 12. IntegrationsPage — WooCommerce connect/rotate form

**Backend schema** (`packages/server/src/modules/tenant/tenant.schema.ts`):

```ts
export const WooCommerceConfigSchema = z
  .object({
    url: z.string().url(),
    consumerKey: z.string().min(10),
    consumerSecret: z.string().min(10),
  })
  .nullable();
```

(Enforced via `UpdateTenantSchema.config` loose shape + explicit WooCommerce test-connection endpoint.)

**Frontend:** `IntegrationsPage.handleTestAndConnect` / `handleTestAndRotate` only check that each field is non-empty string. No URL validity check, no `min(10)` check.

**Gaps:**
1. `consumerKey` / `consumerSecret` shorter than 10 chars pass the client check and either (a) fail the live test endpoint with `invalid_credentials` or (b) save but produce empty/invalid config. **In scope for TODO-102.**
2. `siteUrl` is not validated client-side — a typo'd hostname hits the test endpoint for a slow failure.

**Fix this pass:** Tighten the `disabled` state on the primary button to gate on `isValidUrl(siteUrl) && consumerKey.trim().length >= 10 && consumerSecret.trim().length >= 10`. Show inline hints beneath each field explaining the requirement when the user types an invalid value. (Both connect and rotate forms.)

**Prototype:** `MODALS.connectIntegration` shows placeholder-only inputs with no visible validation rules for WooCommerce. No prototype update required.

---

## 13. SettingsPage — workspace form (`SettingsPage.tsx`)

**Backend schema:**

```ts
export const UpdateTenantSchema = z.object({
  name: z.string().min(1).optional(),
  domain: z.string().optional(),
  settings: z.record(z.unknown()).optional(),
  config: z.record(z.unknown()).optional(),
});
```

**Frontend:** `name` max 64 and trimmed non-empty required; `domain` validated client-side against a hostname regex (stricter than backend's `string()` with no format rule); `timezone` is from a fixed enum written into `config.timezone`.

**Gap:** None — frontend stricter in a safe direction (valid domain shape). Backend accepts anything, so stricter is fine.

**Note:** The "Reset all conversations" and "Delete workspace" buttons are already wired to informational toasts in v1.1 style — TODO-203 territory.

---

## 14. WidgetConfigPage (`WidgetConfigPage.tsx`)

**Backend schema:**

```ts
export const WidgetConfigSchema = z.object({
  tenantName: z.string().optional(),
  botName: z.string().optional(),
  companyName: z.string().optional(),
  darkMode: z.union([z.boolean(), z.enum(['auto','light','dark'])]).optional(),
  theme: z.object({
    primaryColor: z.string().optional(),
    secondaryColor: z.string().optional(),
    fontFamily: z.string().optional(),
    borderRadius: z.string().optional(),
  }).optional(),
  avatar: z.string().optional(),
  welcomeMessage: z.string().optional(),
  quickActions: z.array(z.string()).optional(),
  proactiveTrigger: z.object({
    message: z.string(),
    delayMs: z.number(),
  }).optional(),
});
```

**Frontend:** All fields match. Welcome message has a soft 200-char counter (not a hard limit) — backend accepts any length, so no blocker. `proactiveTrigger` is only included when the toggle is on AND the message is non-empty.

**Gap:** None.

---

## Deferred (backend endpoints don't exist yet — per TODO-102 instructions)

| Modal | Future TODO |
|-------|-------------|
| InviteTeammateModal | TODO-202 |
| DeleteWorkspaceModal | TODO-203 |
| ExportConversationsModal | TODO-204 |
| EditSchedulerModal | TODO-205 |

These are already wired to honest `toast.warning` / `toast.info` messages in the redesign and will get proper treatment in the linked TODOs.

---

## Action plan (fixes applied in subsequent commits)

1. **`fix(auth):`** LoginPage register branch — full password-rules checklist, new placeholder copy.
2. **`fix(auth):`** LoginPage login branch — drop `minLength={8}` to match backend `min(1)`.
3. **`fix(password-modal):`** ChangePasswordModal — add 6th "different from current" hint, drop the separate danger banner.
4. **`fix(lead-modal):`** ManualLeadModal / LeadsPage — rename outgoing `interest` → `interestedProduct`; validate email format before enabling submit.
5. **`fix(integrations):`** IntegrationsPage WooCommerce — gate primary button on URL validity + 10-char key/secret minimums; inline hints.
6. **`fix(knowledge-modal):`** AddDocumentModal — forward `sourceUrl` on submit when the URL tab is active.

Each lands as its own commit so any single fix can be reverted without disturbing the rest.

---

## Out of scope (logged for future TODOs)

- **TODO-201** — CreateApiKeyModal origins & expiry silent data loss
- **TODO-105** — AddDocumentModal URL-fetch and upload tabs behave as real features when they aren't
- **TODO-105** — ManualLeadModal silently drops `organization`, `priority`, `source`, `notes`, `fireWebhook`
- **TODO-206 / 207** — ConnectIntegrationModal for Shopify / HubSpot / Slack / Zendesk / Webhook / Salesforce

The gaps above are intentionally left untouched in this pass because fixing them requires backend work, not frontend validator alignment.
