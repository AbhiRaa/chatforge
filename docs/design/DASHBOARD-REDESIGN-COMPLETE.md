# ChatForge Dashboard Redesign — Project Record

**Completed:** 2026-04-20
**Duration:** 4 sessions, ~2–4 hours each on Claude Code Max

## Overview

Full visual and structural redesign of the ChatForge self-hosted dashboard. Executed across 4 sessions. Every page redesigned edge-to-edge, 15 modals built on a shared `ModalShell` system, design tokens unified under a single CSS-var source of truth wired through Tailwind v4's `@theme inline` block. No data-hook, mutation, or API-route changes — the swap is visual + structural only.

## Source documents

- `docs/design/dashboard-redesign-handoff.md` — complete handoff spec from design
- `docs/design/ChatForge App v2.html` — interactive visual prototype (source of truth)
- `docs/design/tokens.css` — design tokens reference (ported verbatim into `packages/dashboard/src/styles/tokens.css`)

## Session log

- `docs/design/session-1-summary.md` — Foundation: design tokens, Tailwind v4 `@theme inline` wiring, fonts, flame-mark, app shell (Sidebar/TopBar/CommandPalette/AppShell), `ModalShell` system, two reference modals (ChangePassword, RejectLead).
- `docs/design/session-2-summary.md` — Pages 1–5: Overview, Conversations, ConversationDetail, Leads, LeadReview + primitives `SectionHeader` and `ProgressBar`.
- `docs/design/session-3-summary.md` — Pages 6–15: Knowledge, KnowledgeDetail, Widget, Integrations, Analytics, Usage, Schedulers, Settings, ApiKeys, Auth × 3 + primitives `KpiCell` and `SegmentedControl`.
- `docs/design/session-4-summary.md` — 13 remaining modals, wiring, polish pass (dark-mode sweep, `/` shortcut rollout, error-banner tokenisation), dev-only `/dev/dialogs` gallery page.

## Final inventory

### Pages redesigned (16)

| # | Page | File |
|---|---|---|
| 1 | Dashboard (overview) | `packages/dashboard/src/pages/DashboardPage.tsx` |
| 2 | Conversations | `packages/dashboard/src/pages/ConversationsPage.tsx` |
| 3 | Conversation detail | `packages/dashboard/src/pages/ConversationDetailPage.tsx` |
| 4 | Leads | `packages/dashboard/src/pages/LeadsPage.tsx` |
| 5 | Lead review | `packages/dashboard/src/pages/LeadReviewPage.tsx` |
| 6 | Knowledge | `packages/dashboard/src/pages/KnowledgePage.tsx` |
| 7 | Knowledge detail | `packages/dashboard/src/pages/KnowledgeDetailPage.tsx` |
| 8 | Widget config | `packages/dashboard/src/pages/WidgetConfigPage.tsx` |
| 9 | Integrations | `packages/dashboard/src/pages/IntegrationsPage.tsx` |
| 10 | Analytics | `packages/dashboard/src/pages/AnalyticsPage.tsx` |
| 11 | Usage | `packages/dashboard/src/pages/UsagePage.tsx` |
| 12 | Schedulers | `packages/dashboard/src/pages/SchedulersPage.tsx` |
| 13 | Settings | `packages/dashboard/src/pages/SettingsPage.tsx` |
| 14 | API Keys | `packages/dashboard/src/pages/ApiKeysPage.tsx` |
| 15 | Login (+ Forgot / Reset auth pages, 3 pages using shared `AuthLayout`) | `packages/dashboard/src/pages/{LoginPage,ForgotPasswordPage,ResetPasswordPage}.tsx` |
| 16 | Dialogs (dev-only modal gallery) | `packages/dashboard/src/pages/DialogsPage.tsx` |

### Modals built (15)

All under `packages/dashboard/src/components/modals/`.

| # | Modal | Size | Kind |
|---|---|---|---|
| 1 | `CreateApiKeyModal` | default | form |
| 2 | `RevealKeyModal` | default | success-reveal |
| 3 | `RevokeKeyModal` | sm | danger (typed-slug) |
| 4 | `ChangePasswordModal` (Session 1) | sm | form |
| 5 | `AddDocumentModal` | default | form (3-tab segmented) |
| 6 | `ReindexKnowledgeModal` | sm | action |
| 7 | `ManualLeadModal` | lg | form (2-col grid) |
| 8 | `RejectLeadModal` (Session 1) | sm | danger (typed-slug) |
| 9 | `EditSchedulerModal` | default | form |
| 10 | `ExportConversationsModal` | default | form |
| 11 | `ConnectIntegrationModal` | lg | form (per-integration field map) |
| 12 | `DisconnectIntegrationModal` | sm | danger (typed-slug) |
| 13 | `InviteTeammateModal` | default | form (role radios) |
| 14 | `DeleteWorkspaceModal` | sm | danger (typed workspace slug) |
| 15 | `UpgradePlanModal` | xl | plans (4-card grid) |

### Shared primitives in `components/ui/`

**Layout**
- `AppShell` — wraps CommandPaletteProvider, Sidebar, TopBar, mobile drawer, and the route outlet.
- `Sidebar` — 232px nav rail with flame-mark header, jump-to search pill (⌘K), 4 nav sections, Assistant-live tile.
- `TopBar` — 56px header with breadcrumb, environment picker, theme toggle, avatar.
- `CommandPalette` — global ⌘K palette, Esc/Up/Down/Enter keyboard, actions section.
- `FlameMark` — 28px CSS-only flame tile, dark-mode aware, used as logo + bot avatar.

**Modal system**
- `ModalShell` — portal + scrim + size-clamp + Escape-to-close.
- `ModalHeader` / `ModalBody` / `ModalFooter` — layout primitives. Footer supports `foot-split` variant via an `extra` slot.
- `RadioCard` — 12px-padded selectable card with dot indicator and optional chip slot; used in CreateApiKey, AddDocument (implicitly via segmented), Reindex, ManualLead (indirectly), InviteTeammate, ExportConversations, UpgradePlan (implicitly).
- `Callout` — tinted accent / warn / danger inline notice.
- `useConfirmSlug(expected)` — hook for typed-slug destructive confirmation (RevokeKey, DisconnectIntegration, DeleteWorkspace, RejectLead).

**General**
- `SectionHeader` — 28px H1 edge-to-edge page header with kicker + subtitle + actions slot.
- `ProgressBar` — token-styled horizontal bar, configurable height/width/fill.
- `KpiCell` — kicker + 24px mono-tnum value + sub + optional trend + accent-rail and danger-text variants.
- `SegmentedControl<T>` — thin typed wrapper over the `.seg` CSS rule.
- `Alert`, `Badge`, `Button`, `Card`, `Input`, `Select`, `Textarea`, `Toast` — legacy primitives still used on surfaces that weren't ported in full. Sessions 5+ can sweep these.

### Design tokens

- Location: `packages/dashboard/src/styles/tokens.css`.
- 18 color CSS variables on `:root` (light) mirrored on `html.dark` (dark).
- Typography: Geist + Geist Mono from Google Fonts, enabled via `index.html` preconnect.
- Radii: `--radius-card: 10px`, `--radius-modal: 12px`.
- Tailwind v4 integration: `@theme inline` block at the bottom of `tokens.css` maps each CSS var to a Tailwind color/radius/font token — so utilities like `bg-accent-weak`, `text-fg-muted`, `border-line`, `rounded-card`, `font-mono` emit `var(--…)` references and automatically flip with dark mode.

## Metrics

| Metric | Before | After |
|--------|--------|-------|
| Pages redesigned | 0 | 16 |
| Modal system | Ad-hoc (4 modals, each with bespoke Tailwind markup) | 15 modals on shared `ModalShell` + `RadioCard` + `Callout` + `useConfirmSlug` |
| Design tokens | None (raw Tailwind palette) | 18 color vars × 2 themes + radii + fonts; flow through Tailwind via `@theme inline` |
| Dashboard test count | 18 (pre-redesign baseline) | 18 (all preserved, 1 test updated for new ToastProvider wrapper) |
| Dashboard CSS bundle | N/A (raw Tailwind) | 58.06 KB / 11.88 KB gzip |
| Dashboard JS bundle | ~446 KB / ~128 KB gzip (Session 0 baseline) | 521.21 KB / 150.04 KB gzip (13 new modal components + DialogsPage) |
| Keyboard shortcuts | ⌘K only | ⌘K, Esc (stacked), `/` on list pages (Conversations, Leads, Knowledge), ⌘↵ reply composer |

## Acceptance checklist

- [x] All 16 pages redesigned with token-driven colors.
- [x] All 15 modals built and wired to their triggering buttons.
- [x] Dark mode works on every page and modal — scrim darkens via `html.dark .modal-scrim`, all colors resolve through CSS vars.
- [x] Keyboard shortcuts wired and verified: ⌘K command palette, Esc modal/palette close, `/` list-search focus, ⌘↵ reply submit.
- [x] Responsive down to 400px: sidebar → drawer via `hidden lg:flex` + TopBar hamburger + mobile drawer in AppShell; modals clamp via `min(Npx, 9Nvw)`; KPI strips collapse `grid-cols-2 md:grid-cols-4 lg:grid-cols-5`.
- [x] Route transitions smooth: `.cf-page` 220ms fade + 2px translate-Y on every redesigned page root.
- [x] All data hooks and mutations preserved unchanged — only JSX swapped.
- [x] All 756 server tests and 18 dashboard tests pass.
- [x] TypeScript strict mode clean (`pnpm typecheck`).
- [x] Lint clean (`pnpm lint` — no dashboard lint script, other packages cached-green).
- [x] `pnpm build` produces a clean, cacheable bundle.

## Open follow-up items

These are polish items surfaced during the redesign that weren't critical to complete. They're grouped by theme.

### Backend endpoints to land
- [ ] `POST /admin/api-keys` — accept `allowedOrigins[]` + `expiry` from `CreateApiKeyModal`.
- [ ] `POST /admin/members` — team invites from `InviteTeammateModal`.
- [ ] `DELETE /tenants/:id` (owner-only) — wire `DeleteWorkspaceModal.onConfirm`.
- [ ] `POST /admin/conversations/export` — async export pipeline with email-on-ready (currently a toast).
- [ ] `PATCH /admin/schedulers/:id` — edit cadence/queue/retries/timeout from `EditSchedulerModal`.
- [ ] Platform adapters: Shopify/HubSpot/Salesforce/Slack/Zendesk/Webhook implementations; currently `ConnectIntegrationModal` submits toast-only.
- [ ] Per-doc Hits / Confidence on the Knowledge table (currently deterministic placeholders).
- [ ] Analytics delta windows (currently hardcoded `+22%`/`+14%`/`+0:18`/`+4%`).
- [ ] Usage input/output token split (currently 55/45 placeholder).
- [ ] Integrations 24h webhook heatmap (currently deterministic 48-cell seed).
- [ ] Knowledge gaps list (currently 3-item placeholder).

### Legacy primitives to migrate
- [ ] `RotateKeyModal` and `RenameKeyModal` in `ApiKeysPage` are still legacy `<Modal>`. Migrate to `ModalShell` next time someone touches API keys.
- [ ] `components/ui/Button.tsx`, `Toast.tsx`, `ImpactRow.tsx`, `EmptyState.tsx`, `Modal.tsx`, `Table.tsx`, `Pagination.tsx`, `TrendIndicator.tsx`, `Breadcrumbs.tsx`, `PageHeader.tsx` — still reference Tailwind gray/red/amber scales. Works in light mode, less polished in dark. Sweep when the redesigned path is 100%.
- [ ] Legacy `PageHeader` not imported by any redesigned page anymore — safe to delete once grep confirms zero imports.

### UX polish
- [ ] Conversation reply composer still logs to console (no human-reply server endpoint yet).
- [ ] LeadReview "Transcript excerpt" card shows a placeholder link rather than 3 embedded message bubbles — waiting on a `/admin/conversations/:id/excerpt` endpoint.
- [ ] Settings left-nav active state uses click-only scroll-spy; switch to `IntersectionObserver` for scroll-linked active state.
- [ ] `RevealKeyModal` dark code block hardcodes the "console" color pair regardless of theme — intentional but reconsider if feedback says otherwise.
- [ ] `lucide-react` has no `KeyOff` icon — `RevokeKeyModal` uses `KeySquare` as a visual stand-in. Custom SVG if a more distinctive "revoked key" glyph is wanted.

## How to extend this

- **Adding a new page:** render inside `AppShell`'s route outlet, lead with `<SectionHeader kicker=… title=… subtitle=… actions=…/>` (or a custom hero band for the Dashboard-style 34px H1), use `px-8 py-6` for content sections. No outer padding — the `<Outlet/>` is edge-to-edge.
- **Adding a new modal:** create in `components/modals/`, compose `<ModalShell open size onClose><ModalHeader kind icon/><ModalBody>…</ModalBody><ModalFooter …/></ModalShell>`. Use `className="input"` on every form control, `.field` / `.field-row` for layout, `Callout` for inline notices, `RadioCard` for selectable tiles, `useConfirmSlug` for destructive typed-slug gates.
- **Changing a color:** edit the CSS var in `tokens.css` — both `:root` and `html.dark`. The change flows to every Tailwind utility via `@theme inline` automatically.
- **Adding a color variant:** add a new `--my-token` in `tokens.css`, then register it in the `@theme inline` block as `--color-my-token: var(--my-token)`. Dark variant goes under `html.dark`.
- **Adding a keyboard shortcut:** global shortcuts (⌘K) live in `components/layout/command-palette-context.tsx`. Page-scoped shortcuts (⌘↵, `/`) register a `window.keydown` listener inside a `useEffect` in the page component and clean up on unmount — see `ConversationsPage.tsx:66–83` for the reference pattern.
- **Adding a nav item:** edit `components/layout/nav-config.ts`. The sidebar, command palette, and breadcrumb all read from this file.

## Contributors

- Design: via `ChatForge App v2.html` prototype + handoff doc.
- Implementation: Claude Code Max plan across 4 sessions, orchestrated by Abhinav (@AbhiRaa).
- QA: static verification (typecheck + lint + vitest + vite build) after every commit; manual visual verification after each session.
