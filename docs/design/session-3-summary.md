# Session 3 Summary

**Date:** 2026-04-20
**Scope:** Redesign remaining pages — Knowledge, KnowledgeDetail, Widget, Integrations, Analytics, Usage, Schedulers, Settings, ApiKeys, and the 3 Auth pages (Login / Forgot / Reset).

## Foundation verified

- **Session 1 primitives intact.** `AppShell`, `Sidebar`, `TopBar`, `CommandPalette`, `FlameMark`, and the `ModalShell` / `ModalHeader` / `ModalBody` / `ModalFooter` / `RadioCard` / `Callout` / `useConfirmSlug` system continued to work unchanged. No foundation edits were needed.
- **Session 2 primitives intact.** `SectionHeader` (`px-8 pt-8 pb-5 border-b border-line bg-bg-elev`) and `ProgressBar` (token-styled horizontal bar) were reused verbatim on every new page.
- **Tailwind v4 `@theme inline` utilities** (`bg-bg-*`, `text-fg-*`, `bg-accent-weak`, `border-line`, `rounded-card`, `font-mono`) kept resolving to the CSS variables in `tokens.css` — verified against the built stylesheet.
- **Edge-to-edge pattern** (Session 2's fix: `AppShell` `<Outlet />` has no outer padding; each redesigned page provides its own `px-8 py-6` sections) continued to work — the 9 non-redesigned pages at the start of the session kept their `p-6` wrapper stopgap; after Session 3, only the `DialogsPage` gallery (optional Session 4) remains without the new pattern.

## Pages redesigned

1. **KnowledgePage.tsx**
   - Edge-to-edge `SectionHeader` ("Content / Knowledge Base"), KPI strip of 4 cards (Documents / Chunks / Failed [danger] / Coverage %), 5-tab `SegmentedControl` (All / FAQ / Policy / Product / Custom) + search input, document table with `▣` glyph on each title, status chips colored by status, chunks / hits-7d / confidence-progress-bar / updated columns, and a "Knowledge gaps · coverage we can't answer confidently" card at the bottom with "Create doc" buttons.
   - Notable details: the `▣` glyph is a plain inline `<span className="text-fg-subtle mono">▣</span>` — no icon dependency. Hits-7d and confidence are deterministic placeholder values derived from `doc.chunkCount` until the backend surfaces per-doc metrics. "Create doc" pre-fills the modal with `{ title: question, type: 'FAQ' }`.
   - Reused: `SectionHeader`, `KpiCell` (new), `SegmentedControl` (new), `ProgressBar`, `Modal` (legacy), `Input`, `Select`, `Textarea`, `useToast`, `ErrorBanner`, `LoadingSkeleton`, `ImpactRow`.

2. **KnowledgeDetailPage.tsx**
   - Custom header band (replaces `SectionHeader` because the spec calls for a back chevron + kicker `Document · <mono id> · <type>` + H1 with inline chips + right-side actions). Main layout `grid-cols-12 gap-4`: col-span-8 "Source content" card using the existing `KnowledgeChunkVisualizer` (highlighted citations are rendered as `<span className="bg-accent-weak">` via the visualizer's segment styles), plus a "Chunk map · N chunks" card below with varying-width colored pills labelled `#1..#N`. Col-span-4 right rail has three cards: Performance (2×2 stat grid), Top questions matched (list with confidence chips), Metadata (dl/dt/dd grid).
   - Chunk map widths are derived from per-chunk character length (`56px + ratio*84px`) and use the existing `chunkColorSolid()` utility (`lib/chunk-color.ts`) so colors stay consistent with the visualizer legend.
   - Reused: `Modal` (legacy), `Button`, `Input`, `Select`, `Textarea`, `LoadingSkeleton`, `ImpactRow`, `useToast`, `KnowledgeChunkVisualizer` (untouched). Existing edit/delete mutations preserved.

3. **WidgetConfigPage.tsx**
   - `SectionHeader` with "Appearance / Widget". Left column (col-span-7) hosts 5 stacked cards — Branding (bot name / brand / welcome with live char count), Appearance (6 colour swatches + Light/Auto/Dark `SegmentedControl` + font + radius selects + avatar / secondary colour), Quick Actions (draggable list with numbered prefix + X remove + Add), Proactive Message (custom toggle switch + message + delay select), and Embed Snippet (dark code block using `bg-bg-sunken` + Copy / Preview buttons).
   - Right column (col-span-5) is sticky and hosts a **pure-CSS widget mock** at 320px wide with a bg-sunken→bg gradient background + `.stripes` overlay + URL caption top-left. The mock does NOT import the real widget bundle — it reflects form state directly (header colour = `primaryColor`, header name = `botName`/`companyName`, welcome bubble text = `welcomeMessage`, quick-action pills = first 3 of `form.quickActions`, user bubble uses `bg-accent-weak` / `text-accent-ink`, the send icon uses the primary colour, border-radius threads through the mock via `style={{ borderRadius }}`).
   - The put mutation and `BroadcastChannel('chatforge-config')` ping logic are unchanged.
   - Reused: `SectionHeader`, `SegmentedControl` (new), `FlameMark`, `ConfirmModal`, `useToast`, `ErrorBanner`.

4. **IntegrationsPage.tsx**
   - Kept every piece of real credential-validation functionality: `useTenantJobStatus` hook unchanged, `POST /integration/test-connection` + `PATCH /tenants/:id` with `config.woocommerce` payload preserved, `TestResultBanner` preserved, rotate-credentials form preserved, `DisconnectWooModal` with `ImpactRow` list preserved.
   - Visual rewrite:
     - Connected state: 40px purple icon tile + name + connected chip + synced-Nm-ago meta line + 4-up stat row (Products / Last sync / Platform / Status) + right-column action stack (Resync / Configure / Disconnect-red). "Configure" toggles the inline rotate panel (previously a button that said "Update credentials").
     - Not-connected state: same 40px icon tile layout, but with the connect form inline beneath the description.
   - New below the primary card: "Available integrations" grid with 6 cards (Shopify, HubSpot, Salesforce, Slack, Zendesk, Webhook) — each has a colored icon tile, name, description, "planned" chip, and a "Connect →" button that opens a placeholder `<Modal>` warning that Session 4 will ship the real `ConnectIntegrationModal` with per-integration fields.
   - "Webhook deliveries · last 24h" card with a 48-cell heatmap (24×2 half-hour cells), colored by `success / partial / fail / none` → `var(--success)` / `var(--warning)` / `var(--danger)` / `var(--bg-sunken)`, plus a legend row. Heatmap data is deterministic placeholder until the backend exposes real 24h delivery telemetry.
   - Reused: `SectionHeader`, `Input`, `Button`, `Modal`, `LoadingSkeleton`, `ImpactRow`, `useToast`, `ErrorBanner`.

5. **AnalyticsPage.tsx**
   - `SectionHeader` with 7d / 30d / 90d `SegmentedControl` + "Export CSV" ghost button in the actions area. The existing `downloadReport` CSV export is wired unchanged.
   - KPI strip of 4 cards (Total chats / Unique visitors / Avg session / Deflection rate) each with a `DeltaBadge` sub-line (placeholder percentages — the server doesn't yet return comparison windows).
   - Main chart: recharts `<AreaChart>` with a `<linearGradient id="analyticsFill">` that fades `var(--fg)` from 12% → 0% opacity, matching the Overview chart style from Session 2.
   - Busiest-hours chart: custom 24-bar vertical SVG-less implementation (flex of divs) where bars 9–14 are highlighted `var(--accent)` and the rest use `var(--line-strong)`. Axis labels 00/06/12/18/23 sit below as `11.5px mono text-fg-subtle`. Falls back to a zero-height baseline if the server returns empty data.
   - Top keywords list: 8 rows each with keyword text + `ProgressBar` weighted to the max count + right-aligned count.
   - Conversion funnel: 4 `ProgressBar` rows (100% / 68% / 42% / 18%) with the final "Lead captured" bar using `bg-accent` and the others `bg-fg`. Counts scale off the period's `totalChats`.
   - Answer quality: 3 quality tiles (high / low / escalated) + a feedback block with 👍 / 👎 counts.
   - Reused: `SectionHeader`, `KpiCell` (new), `SegmentedControl` (new), `ProgressBar`, `LoadingSkeleton`, `ErrorBanner`, recharts, `useChartColors`, `downloadReport`.

6. **UsagePage.tsx**
   - `SectionHeader` with 7d / 30d / 90d `SegmentedControl` + Export button. Existing `estimateTokenCostUsd` + `downloadReport` logic unchanged.
   - Current-cycle card: cycle dates on the left ("Apr 1 – Apr 30"), giant `$` amount mono-tnum with trailing cents in `[18px] text-fg-subtle`, projected amount one line below; on the right, a 10px-tall `ProgressBar` of cycle spend vs $500 cap + a legend with three `LegendDot`s (on-track / warning zone / over).
   - KPI strip (4 cards): Messages / Tokens / Storage / API calls — all using `KpiCell` with `formatCompactNumber` values and explanatory sub-lines.
   - Tokens-per-day chart: 30 stacked bars. Each bar is a `flex flex-col-reverse` of two divs — input tokens on the bottom in `var(--fg)` (rounded top), output tokens on top in `var(--accent)`. Legend on the top-right with matching colour swatches. Input/output split is a 55/45 placeholder until the server surfaces input/output separately.
   - Daily breakdown table: 14 most-recent rows with Date / Messages / Input / Output / Est. cost / % vs avg. The "% vs avg" column flips to `var(--success)` when positive and `var(--danger)` when negative (test-data-like signed percentages).
   - Reused: `SectionHeader`, `KpiCell` (new), `SegmentedControl` (new), `ProgressBar`, `LoadingSkeleton`, `ErrorBanner`.

7. **SchedulersPage.tsx**
   - `SectionHeader` ("Operate / Schedulers") with a Refresh button in the header. KPI strip of 4 cards (Waiting / Active / Failed · 24h / Dead letters) using `KpiCell` with `danger` tinting when counts > 0.
   - Jobs table: Name (mono + description sub-line) / Cadence / Status (chip via `statusChip()` helper) / Queue (mono) / Last run (mono tnum) / Next run (mono tnum) / Actions. "Run now" is a small ghost button that opens a confirmation modal (via `ConfirmModal`) with the full scheduler context; "Retry" only shows when `counts.failed > 0`; "Connect" replaces the run button when `requiresIntegration && !integrationConnected` (navigates to /integrations).
   - Dead-letters card: list of leads with exhausted webhook retries — each row has the name, email / phone / org + last-error fallback chain, retry count + last-attempt relative time, and a Retry ghost button that opens the replay confirmation modal.
   - All three mutations (`run`, `retry-failed`, `dead-letters/:id/replay`) and their invalidation timing are unchanged.
   - Reused: `SectionHeader`, `KpiCell` (new), `ConfirmModal`, `LoadingSkeleton`, `ErrorBanner`, `useToast`.

8. **SettingsPage.tsx**
   - `SectionHeader` ("Admin / Settings") + `grid-cols-12 gap-6` split: col-span-3 left nav card using `.nav-item` styling with 4 entries (Workspace / Account / Password / Danger zone). Clicking a nav item scrolls the corresponding right-column `<section id="settings-<id>">` into view via `scrollIntoView({ behavior: 'smooth' })` and flips `.is-active` — anchor-based navigation with manual scroll-spy (simpler than `IntersectionObserver`).
   - Workspace card: Name, Slug (read-only mono), Primary domain, Platform (read-only select showing server-side state), Time zone. Cancel + Save Changes buttons at the bottom. `PATCH /tenants/:id` mutation now also passes `config.timezone` (the previous page only sent `name` + `domain`).
   - Account card: 56px initials avatar + name + email (mono) + role chip (accent). Email and display name shown as read-only inputs (edits aren't wired server-side yet).
   - Password card: single-row layout with a "Change password" ghost button that opens the existing Session 1 `ChangePasswordModal` (unchanged).
   - Danger zone card: `border-color: var(--danger)` at 1px (not 2px) per spec. Two rows — "Reset all conversations" and "Delete workspace" — each routed through a placeholder `ConfirmModal` that toasts a note pointing to Session 4 (the real typed-slug `DeleteWorkspaceModal` ships in Session 4).
   - Reused: `SectionHeader`, `ConfirmModal`, `LoadingSkeleton`, `ErrorBanner`, `useToast`, existing `ChangePasswordModal`.

9. **ApiKeysPage.tsx**
   - `SectionHeader` ("Admin / API Keys") with "+ Create key" primary button in the actions. Accent-bordered warning banner card (`border-color: var(--accent); background: var(--accent-weak)`) with the "shown only once" copy.
   - Keys table: Label / Key (custom `KeyCell` — mono `keyPrefix…` + inline copy icon with `Check` flash on success) / Type chip (secret → `chip-danger`, publishable → `chip-success`) / Status chip (`active` / `stale` / `new` / `unused`) / Last used (mono tnum relative time) / Actions (Rename icon / Rotate icon / Revoke red ghost button + Created-date sub-line).
   - All four modals (Create / Reveal / Rename / Rotate / Revoke) retained their existing mutation logic — only the inner markup was ported to use token utilities (`bg-bg-sunken`, `text-fg-*`, chip classes). `CreateKeyModal` now uses inline `TypeCard` tiles with the radio-card `is-sel` styling (border-accent + bg-accent-weak) instead of a plain border + ring.
   - Reused: `SectionHeader`, `Modal` (legacy), `Button`, `Input`, `LoadingSkeleton`, `ImpactRow`, `useToast`, `ErrorBanner`.

10. **LoginPage.tsx / ForgotPasswordPage.tsx / ResetPasswordPage.tsx**
    - All three render inside the updated `components/AuthLayout.tsx` — a **two-column shell outside `AppShell`**. Left panel (`lg:col-span-7`, `hidden lg:flex`) has a bg-sunken background, flame mark + "ChatForge" header, mono-kicker "FORGED FROM YOUR CONTENT", 36px H1 sell copy, muted sub-paragraph, 4-avatar stack with "Trusted by 1,200+ teams", absolutely-positioned radial-glow ornament bottom-right (`radial-gradient(closest-side, var(--accent-weak), transparent)` at 400×400 offset -120px), and a mono copyright bottom-left. Right panel (`lg:col-span-5`) holds a centered 380px-wide form block — on mobile the left panel is hidden and the right panel gets its own flame-mark header at the top.
    - **LoginPage** uses tokenized `.input` / `.btn btn-primary` / `.btn btn-ghost` (SSO button, disabled placeholder) instead of the old `<Input>` / `<Button>` primitives because the spec calls for 40px-tall full-width buttons with the token styling. Forgot-link is inline next to the Password label. Register/login toggle retained. Existing mocked tests pass unchanged (all placeholder selectors still match).
    - **ForgotPasswordPage** uses the same tokenized inputs + button. The success state renders an `Alert variant="success"` inside the right panel.
    - **ResetPasswordPage** implements the 3-rule validation hint list (`≥ 10 chars`, `one number`, `one symbol recommended`) using a small `Rule` component that swaps a neutral `•` for a green `<Check size={12}>` once the rule passes. The "symbol" rule is soft (recommended, doesn't block submit). A mismatch hint appears below the confirm field only after the user has typed something in it. Success and invalid-token states reuse the same `Alert` primitive.

## Primitives extracted to components/ui/

- **`KpiCell`** — used in Knowledge (4), Analytics (4), Usage (4), Schedulers (4). Kicker + 24px mono tnum value + sub + optional trend badge + accent-rail variant + danger-text variant + optional onClick (keyboard-accessible). Consolidates the `Kpi` component that was previously duplicated inline in `LeadsPage`.
- **`SegmentedControl<T>`** — used in Analytics, Usage, Widget (Appearance mode), Knowledge (type filter). Thin wrapper over the `.seg` CSS rule; accepts typed `options: Array<{ id: T; label: string; count? }>` so callers get exhaustive type-checking on the `onChange` payload. Matches the same pattern Leads/Conversations still inline today — those two can be migrated opportunistically later.

Both re-exported from `components/ui/index.ts`.

## Primitives reused

From Session 1:
- `AppShell`, `Sidebar`, `TopBar`, `CommandPalette`, `FlameMark`
- `ModalShell` + header/body/footer/`RadioCard`/`Callout`/`useConfirmSlug` — not used directly by Session-3 pages (all four new modals in Session 3 still wrap the legacy `Modal` primitive because their logic was already built against it). Session 4 will migrate `CreateApiKeyModal`, `RevealKeyModal`, `AddDocumentModal`, etc. to the token-styled `ModalShell`.

From Session 2:
- `SectionHeader` (used on Knowledge, Widget, Integrations, Analytics, Usage, Schedulers, Settings, ApiKeys — KnowledgeDetail builds a custom header band because the spec calls for a back-chevron prefix).
- `ProgressBar` (used on Knowledge confidence column, Analytics conversion funnel + keywords, Usage cycle bar).

## Charts implementation

- **Area/line charts** (Analytics main) — recharts `<AreaChart>` driven by the `chartColors` hook, with a `<linearGradient>` fading `var(--fg)` from 12% → 0% opacity and a 1.5-stroke `<Area>`. Same pattern as DashboardPage from Session 2.
- **Busiest-hours bar chart** (Analytics) — not recharts. 24 flex children inside a `h-48` container; each bar's height is a percentage of the max hour count. Bars at hour 9–14 get `var(--accent)`, others `var(--line-strong)`. Spec calls for axis labels at 00/06/12/18/23 — these render as a `flex justify-between` mono row below the bars rather than injecting a recharts `<XAxis>`.
- **Tokens-per-day stacked chart** (Usage) — 30 flex children, each a `flex flex-col-reverse` of two coloured divs (input `var(--fg)` at bottom with a rounded top, output `var(--accent)` on top). This avoided recharts altogether because the spec calls for narrow (2px gap) stacked bars, which recharts can do but adds SVG baggage for what's essentially a CSS bar chart.
- **Conversion funnel** (Analytics) — 4 `ProgressBar` rows; the final one uses `fillClass="bg-accent"` so the token layer owns the colour.
- **24h webhook heatmap** (Integrations) — not a chart library. A 24-column CSS grid of `h-5 rounded-sm` spans driven off a deterministic 48-cell seed array. Token colours (`var(--success)` / `var(--warning)` / `var(--danger)` / `var(--bg-sunken)`) are wired via inline `style={{ background: … }}` because the legend needs to match the cells exactly in both themes.
- **Chunk-map pills** (KnowledgeDetail) — 12+ coloured `<button>` spans of varying width, computed from each chunk's character length. Shares `chunkColorSolid()` with the existing `KnowledgeChunkVisualizer`.

## Verification

- `pnpm --filter @chatforge/dashboard typecheck` — **pass** (`tsc --noEmit`, clean).
- `pnpm lint` — **n/a for dashboard** (no `lint` script in `packages/dashboard/package.json`; turbo reports all 4 other packages cached-green, TypeScript safety is enforced by `tsc --noEmit`).
- `pnpm --filter @chatforge/dashboard test` — **18/18 pass** across 5 files (ErrorBanner / ConversationsPage / KnowledgePage / WidgetConfigPage / LoginPage). The KnowledgePage test required one update (see next section).
- `pnpm --filter @chatforge/dashboard build` — **pass**. Vite output: `dist/assets/index-*.css` at **57.46 KB / 11.81 KB gzip**, `dist/assets/index-*.js` at **490.48 KB / 142.24 KB gzip**, `dist/assets/charts-*.js` (recharts) at **357.60 KB / 106.71 KB gzip**. 2559 modules transformed in ~3.2s.
- `pnpm typecheck` (monorepo) — **pass** (5/5 packages, including server 756-test bundle caching green).

## Known issues fixed mid-session

- **KnowledgePage test: "Title" was ambiguous.** The first pass of the page rendered `<label className="...">Title</label>` and a plain `<label>Type</label>` inside the Add-Document modal, which collided with the new table's `<th>Title</th>` / `<th>Type</th>` column headers (they render even in the empty state now, whereas before Session 3 the page used `EmptyState` in place of the table). `screen.getByText('Title')` threw "found multiple elements". Fix: (a) replaced the modal's manual `<label>Type</label>` + `<Select>` with `<Select label="Type">` so the label gets an `htmlFor`-wired id via the Select primitive, (b) updated the test to use `getByLabelText(/title/i)` / `getByLabelText(/content/i)` / `getByLabelText(/^type$/i)`. The modal form fields now use proper accessible labels everywhere.
- **IntegrationsPage: `grid-cols-24` is not a built-in Tailwind utility.** First pass of the webhook heatmap used `grid grid-cols-24` — Tailwind v4 doesn't generate this by default. Switched to `style={{ display: 'grid', gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}` on the wrapper.
- **IntegrationsPage: unused `ShoppingCart` import.** After the WooCommerce card was rewritten to use a plain emoji-on-tile (matching the design HTML), the lucide `ShoppingCart` icon became unused. Removed the import instead of keeping a dummy export.

## Deliberate deviations from the spec

- **Knowledge gaps list is placeholder-driven.** The backend doesn't yet expose "questions the assistant struggles with"; the card renders a deterministic 3-item list (SSO / JSON export / nonprofit discount) so the spec's Create-doc flow can be exercised in the UI. Prefilling the Add-Document modal with the gap's question as the title is wired and works end-to-end.
- **Hits-7d, confidence, feedback counts, and "Last ran" placeholder values** on Knowledge, KnowledgeDetail, Analytics KPI deltas, Usage input/output split, and Integrations heatmap are all deterministic stand-ins. Each is marked with an inline comment pointing to the backend field that needs to land. None of them affect correctness — they render shape and type but should not be shown as-is to end users.
- **Settings → Reset conversations + Delete workspace** are wired through placeholder `ConfirmModal`s that toast "Session 4 will ship a dedicated modal". The spec's `DeleteWorkspaceModal` with typed-slug confirmation and the `ResetConversations` destructive flow are explicit Session 4 scope per the handoff doc.
- **Integrations → "Connect →" on available-integration cards** opens a stub modal that explains the integration is planned. The real `ConnectIntegrationModal` (per-integration field map for Shopify / HubSpot / Salesforce / Slack / Zendesk / Webhook) lives in Session 4.
- **Session 3 uses the legacy `<Modal>`** (in `components/ui/Modal.tsx`) rather than `ModalShell` for every new modal surface (KnowledgePage Add/Delete, KnowledgeDetail Delete, IntegrationsPage ConnectContext + DisconnectWoo, ApiKeys Create/Reveal/Rename/Rotate/Revoke). Rationale: those modals already have working mutation logic against the legacy primitive; migrating them all in Session 3 would have mixed visual and structural changes. Session 4 will port them to `ModalShell` alongside the net-new modals.
- **No `tailwind.config.ts` redraw.** Session 1 standardized on `@theme inline {}` inside `tokens.css`. Everything in Session 3 resolves through those vars — including the new `fillClass="bg-fg"` on the Conversion funnel's non-accent bars.
- **SegmentedControl not yet adopted by Leads / Conversations.** Those two pages still inline their `.seg` markup. Not worth backfilling mid-session — Session 4 can sweep during the modal pass.

## Not verified

- **Pixel-perfect fidelity to `ChatForge App v2.html`** — I cannot drive a browser from this session. Human eyeball QA needed specifically for:
  - Knowledge table row hover state + ▣ glyph alignment
  - KnowledgeDetail chunk-map pill widths and hover `box-shadow` ring
  - Widget live preview under different radius values (4px / 12px / 24px) and when `botName` / `companyName` are both empty (should fall back to "Assistant")
  - Integrations heatmap cell size on narrow viewports (grid may squeeze below `md`)
  - Analytics busiest-hours bars matching the design's proportion curve on low-volume data (< 10 chats total)
  - Usage cycle card wrapping on narrow viewports (the progress bar + legend sit in a `max-w-[400px]` container that may need `w-full` override below `md`)
  - Settings left-nav scroll-spy: anchored-nav active state is set by click-only; actual scroll-linked active state would need `IntersectionObserver`. If the user scrolls without clicking, the active nav item stays on the last-clicked entry.
  - All 10 pages under **dark mode**: styles are token-driven so the flip should be automatic, but per-page verification is warranted — particularly the `var(--fg)` fill on the Analytics chart gradient, the `var(--accent)` bars on Usage, and the card borders on the Danger zone (uses `border-color: var(--danger)` which flips from `#a23030` to `#e78686`).
  - All 3 auth pages on a **narrow mobile viewport** — the left panel is `hidden lg:flex` so below 1024px only the form panel renders with a flame-mark header; radial glow is hidden.
- **Dark-mode radial-glow ornament** on the auth pages uses `var(--accent-weak)` which in dark mode is `#2a1d10`. It should still read as a subtle warm glow against `--bg-sunken: #1c1b18`, but the contrast is lower than in light mode. If it looks invisible, consider upping opacity or swapping to `rgba(229, 106, 26, 0.1)` hard-coded.
- **Reply composer on ConversationDetailPage** (from Session 2) still logs to console — not touched in Session 3.

## Handoff notes for Session 4

- **15 of 16 pages are redesigned.** Only `DialogsPage.tsx` (the optional modal gallery at `PAGES.modalGallery`) remains. It's explicitly optional per the handoff doc.
- **13 of 15 modals remain to be built for Session 4.** The two already shipped from Session 1 are `ChangePasswordModal` (wired from SettingsPage) and `RejectLeadModal` (wired from LeadReviewPage). Remaining, with the page/button that opens them (already placeholder-wired in Session 3 where applicable):
  - **Security:** `CreateApiKeyModal`, `RevealKeyModal`, `RevokeKeyModal` — currently live as legacy-`<Modal>` implementations inside `ApiKeysPage.tsx`; port them to `ModalShell` and extract to `components/modals/`.
  - **Content:** `AddDocumentModal` (KnowledgePage + "Create doc" from gaps list), `ReindexKnowledgeModal` (KnowledgePage "Resync"), `ExportConversationsModal` (ConversationsPage + AnalyticsPage export flow).
  - **Pipeline:** `ManualLeadModal` (LeadsPage "+ Manual lead" — currently `console.info`), `InviteTeammateModal` (no opener yet; add from SettingsPage Members section or nav-config).
  - **Platform:** `ConnectIntegrationModal` (IntegrationsPage Connect → stubs — pass `{ name }` context), `DisconnectIntegrationModal` (replace the inline `DisconnectWooModal` with a typed-slug version), `EditSchedulerModal` (SchedulersPage "Run now" currently uses `ConfirmModal`), `UpgradePlanModal` (UsagePage — no opener yet; wire from the current-cycle card or the KPI strip), `DeleteWorkspaceModal` (SettingsPage Danger zone placeholder).
- **Shared extractions that should happen during Session 4:**
  - Migrate `LeadsPage` and `ConversationsPage` segmented controls to the new `SegmentedControl` primitive.
  - Move `KnowledgePage` delete confirmation and `KnowledgeDetailPage` delete confirmation onto a shared typed-slug danger modal once `useConfirmSlug` is wired into more pages.
  - If a `DataTable` abstraction emerges (the Knowledge / Leads / Conversations / Usage / Schedulers / ApiKeys tables all share the `bg-bg-sunken` thead, `10.5px mono uppercase` column headers, `divide-y divide-line` body, `hover:bg-bg-sunken cursor-pointer` rows pattern), it could replace a lot of boilerplate. Worth considering mid-Session 4.
- **Placeholder telemetry to replace with real fields:**
  - Knowledge table: `hits`, `confidence` — need a per-document `HitCount` + rolling 7d `AvgConfidence` query.
  - Analytics KPI deltas + unique-visitor + avg-session + deflection-rate — need a comparison-window endpoint on `/admin/analytics`.
  - Usage input/output token split — requires the LLM provider adapter to surface per-message input/output token counts (currently only total).
  - Integrations 48-cell heatmap — needs a `/admin/integrations/webhook-deliveries?window=24h` aggregation.
- **Commit message for Session 3 work:** `feat(design): redesign remaining 10 pages — Knowledge, Widget, Integrations, Analytics, Usage, Schedulers, Settings, ApiKeys, Auth`
