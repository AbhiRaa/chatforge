# Handoff: ChatForge Dashboard Redesign

## Overview
Full visual + structural redesign of the ChatForge self-hosted dashboard. Every page in the current app has a new layout, a new design-system (tokens + type + flame logo), and a new set of 15 modals covering every CRUD / danger / confirmation path. The redesign is in `ChatForge App v2.html` — a single interactive HTML prototype that matches the app's current information architecture 1:1 so migration is page-for-page and component-for-component.

## About the Design Files
The files in this bundle are **design references authored in HTML + Tailwind CDN**. They are *not* production code to copy. Your task is to re-implement them inside the existing `chatforge/packages/dashboard` React app, using its established stack:

- React + TypeScript
- TanStack Query (data) and TanStack Router (routing) — already in place
- Tailwind CSS
- The existing `components/ui/` primitives: `Modal`, `ConfirmModal`, `Button`, `PageHeader`, `Table`, `InlineError`, `useToast`, etc.
- Existing page structure under `src/pages/*.tsx`

The HTML is the source of truth for **visual** and **layout** decisions. All **data hooks, API calls, mutations, and route definitions stay unchanged** — only the JSX inside each page changes.

## Fidelity
**High-fidelity.** Pixel-perfect. Exact colors, exact type scale, exact spacing. Copy the tokens in `tokens.css` into your Tailwind config + global stylesheet verbatim. Match the type treatment, the card chrome, the chip styles, and the sidebar rail-accent pattern precisely.

---

## Design Tokens

Paste these into `packages/dashboard/src/styles/tokens.css` (or wherever your global CSS lives) and import once at the app root. Drive Tailwind from them via `tailwind.config.ts` extend.

### Colors (CSS vars)

Light mode:
```
--bg:             #fafaf9   /* app background, warm off-white */
--bg-elev:        #ffffff   /* cards, modals, topbar, sidebar */
--bg-sunken:      #f3f3f1   /* table headers, hover rows, code blocks */

--line:           #e7e6e3   /* default 1px border */
--line-strong:    #d1cfca   /* input focus, kbd */

--fg:             #121210   /* primary text */
--fg-muted:       #6e6b65   /* secondary text, labels */
--fg-subtle:      #9b9893   /* tertiary text, axis labels */

--accent:         #e56a1a   /* flame orange — primary brand */
--accent-weak:    #fff6ee   /* accent tint background */
--accent-ink:     #973d0f   /* accent text on accent-weak */

--success:        #2f7a4e
--success-weak:   #e7f3ec
--warning:        #a5640b
--warning-weak:   #fbf0de
--danger:         #a23030
--danger-weak:    #f7e6e6
```

Dark mode (applied via `html.dark`):
```
--bg:#0b0b0a; --bg-elev:#141413; --bg-sunken:#1c1b18;
--line:#2a2925; --line-strong:#3b3a35;
--fg:#f3f3f1; --fg-muted:#a09d96; --fg-subtle:#6e6b65;
--accent:#f7a868; --accent-weak:#2a1d10; --accent-ink:#fccca0;
--success:#78c594; --success-weak:#11231a;
--warning:#e7b872; --warning-weak:#241b0f;
--danger:#e78686;  --danger-weak:#231212;
```

### Typography

- **Sans:** `Geist` (Google Fonts) — weights 400, 500, 600, 700
- **Mono:** `Geist Mono` — weights 400, 500. Used for all IDs, timestamps, numbers, chips, labels, code snippets
- **Feature settings:** `body { font-feature-settings: 'ss01','cv11'; }` — enable Geist's stylistic set. `.tnum { font-variant-numeric: tabular-nums; }` — apply to anything numeric in tables/charts
- **Numeric labels** (`.lbl`): 11px Geist Mono, uppercase, letter-spacing 0.06em, color `--fg-subtle`

Type scale used:
| Use | Size | Weight | Notes |
|---|---|---|---|
| Page H1 | 28px / 34px (overview) | 600 | `tracking-tight`, line-height 1.05–1.1 |
| Card title | 14.5px | 500 | paired with 11px lbl above |
| Body | 13–13.5px | 400 | |
| Table row | 13px | 400 | |
| Meta / axis | 11–11.5px mono | 400 | |
| Chip | 10.5px mono | 400 | |

### Radii, shadows, spacing

- Card radius: **10px** (`.card`)
- Input / button / chip radius: **7px** / **4–7px** / **999px**
- Modal radius: **12px**
- Shadow (modal): `0 30px 80px rgba(0,0,0,.25)`
- Shadow (widget floating): `0 20px 60px rgba(0,0,0,.12)`
- Sidebar width: **232px** (lg+)
- Topbar height: **56px**
- Page padding: `px-8 py-6` with `pt-8 pb-6` on the header band

### Signature components (CSS classes — port to Tailwind variants or keep as utility classes)

- `.flame-mark` — 28px square tile with radial glow + rotated gradient spark. Use for the logo mark in sidebar and bot avatars in transcripts. Full CSS is in `ChatForge App v2.html` lines ~56–61.
- `.rail-accent` / `.rail-warn` / `.rail-danger` — inset 3px left border on attention-item rows, e.g. overview's "needs your attention" list.
- `.chip`, `.chip-accent`, `.chip-success`, `.chip-warn`, `.chip-danger` — 2px × 7px pill, 10.5px mono; background-tinted variants use `--*-weak` bg and `--*-ink` text.
- `.live-dot` — 6px pulsing orange dot (keyframes `pulseDot`). Use for "assistant live" indicators.
- `.stripes` — 45° repeating 1px line pattern for placeholder/empty backgrounds (used in widget preview and empty states).
- `.spark-line` / `.spark-area` — sparkline path styles for tiny trend indicators in the sidebar live tile.
- `.chart-grid`, `.chart-line`, `.chart-fill`, `.chart-axis`, `.chart-bench` — SVG chart token classes. Use with your chart library by passing these as className on the SVG children.
- `.kbd` — keyboard key pill for "⌘K" hints.

---

## Logo / Brand

The flame mark is pure CSS, no asset. Recreate as a component:

```tsx
// components/ui/FlameMark.tsx
export function FlameMark({ size = 28 }: { size?: number }) {
  return (
    <div className="flame-mark" style={{ width: size, height: size }}>
      <div className="flame-spark" />
    </div>
  );
}
```

CSS is already in `tokens.css` / the global stylesheet. Use it in:
- Sidebar header (next to "ChatForge · acme · production")
- Login splash panel
- Conversation transcript, as the assistant avatar

---

## Sidebar & Shell

Port the shell first — every page renders inside it.

- **Layout:** `flex h-screen` → sidebar 232px + main column with `min-w-0`. Sidebar is `hidden lg:flex`.
- **Sidebar header (56px):** flame mark + "ChatForge" (15px semibold) + kicker line `acme · production` in 10.5px mono, subtle color.
- **"Jump to…" search:** full-width pill button with search icon, 12.5px text, a `⌘K` kbd on the right. Click opens the command palette.
- **Nav sections:** `Operate`, `Build`, `Observe`, `Admin`. Each section has an 10.5px mono uppercase header in `--fg-subtle`. Nav items are 13.5px, 7px horizontal padding, 7px border radius, hover background `--bg-sunken`. Active items get the same background AND a 2px orange bar on the left (`.nav-item.is-active::before`, positioned at `left:-13px`).
- **Badges on nav items:** `meta` = plain 10.5px mono subtle text (e.g. "1.2k"). `metaAccent` = orange-tinted chip (e.g. "38 new" on Leads).
- **"Assistant live" tile:** bottom of sidebar, inside a card. Pulsing dot + "ASSISTANT LIVE" label; kpi "7-day chats · 8,432" on left, 80×28 sparkline on right. Keep the sparkline SVG `shrink-0`.

Topbar:
- Left: breadcrumb `parent › current` (Operate › Overview). Populated from page metadata.
- Right: environment picker (`● Production ⌄`), theme toggle (sun/moon), avatar pill "AC".

Command palette (⌘K):
- Shown via `fixed inset-0 z-50` with a `rgba(10,10,9,.55) backdrop-blur-[4px]` scrim.
- Modal-within: 620px max width, 12vh top, card border. Input + `esc` kbd, list of nav items with section label on the right. Extra "Actions" section for toggle theme.
- Escape closes. Cmd/Ctrl+K toggles.

---

## Pages (migration checklist)

For each page, the existing `src/pages/<Name>Page.tsx` keeps its data hooks, mutations, and types. Replace the JSX body with the layout from the corresponding `PAGES.<id>` template in `ChatForge App v2.html`.

### 1. `DashboardPage.tsx` → `PAGES.overview`
- **Hero band:** date kicker ("Sunday · Apr 19 · 2026") → use user's locale, 11.5px mono uppercase, `--fg-subtle`. Big H1 (34px, weight 600) with a `<span className="text-muted">` tail: "*Three conversations need a human.*"
- **Segmented control:** Today / 7d / 30d — uses your existing segmented control or the `.seg` pattern.
- **KPI strip:** 5-column grid in a single card with vertical dividers (`divide-x divide-line`). Each cell: tiny kicker (10.5px mono uppercase, subtle) + trend chip on right; then 26px mono tabular number; then sub-label 11.5px subtle. The last cell ("Handoffs open") has a rail-accent variant: 3px orange bar inside right edge and orange ink.
- **Attention panel (xl:col-span-5):** card with header (kicker "Needs your attention" + "3 items · triaged by urgency"). List items with `rail-danger` / `rail-accent` / `rail-warn` left edge. Each row: title, excerpt (truncated), mono meta, right-side chip. Click routes to conversation.
- **Chart (xl:col-span-7):** card with kicker/title top-left and 3-up segmented toggle top-right (`Chats/Leads/Handoffs`). Below: 3-column stat strip (Total / Peak / Trend). Then `<svg data-chart="main">` — your chart lib draws into this. Colors: line `--fg`, fill `--fg @ 0.06`, peak marker uses `--accent`.
- **Recent conversations (lg:col-span-7):** card, 5 rows. Each row: mono visitor ID + flag chips, excerpt on line 2 (truncated), time on right.
- **Top questions (lg:col-span-5):** card with progress-bar list. Each item: truncated question, trend delta on right, and a horizontal bar below showing hit volume. Gap-items (no answer) get orange bar + orange trend indicator ("gap").

### 2. `ConversationsPage.tsx` → `PAGES.conversations`
- Page header with 5-tab segmented control (All / Active / Handoff / With lead / Ended) + Filter button.
- Search bar below: 9h pill input with search icon and `/` kbd hint.
- Table: columns = checkbox, Visitor (id + email), Last message (truncated 360px max), Flags (chip stack), Duration, Msgs, Started. Header row uses `bg-sunken` + 10.5px mono uppercase subtle.
- Footer: "Showing 1–20 of 1,284" + compact pagination.

### 3. `ConversationDetailPage.tsx` → `PAGES.convDetail`
- Back chevron button (32px bordered square) + breadcrumb-style kicker "Conversation · a38f12c9".
- Title row: H1 name + "· Company", plus chips (lead · 92, active, N messages, duration).
- Sub-meta line: email, widget path, start time, "N low-confidence replies".
- Actions (right): Export, Assign, Reply in chat (primary).
- **Transcript (lg:col-span-8):** card with header + live dot. Each message:
  - User: 28px circle avatar with initial, bubble-user class
  - Assistant: flame-mark avatar, bubble-bot class. Low-confidence bubbles get a dashed border + a warning line below ("⚠ low confidence · knowledge gap detected"). Citations show as mono chips ("cited: filename.md").
- **Right rail (col-span-4):** 3 cards.
  - **Lead score:** 5 signals, each with progress bar; total at bottom with big accent-ink number.
  - **Enrichment:** dl/dt/dd grid — Company, Employees, Industry, Location, Stack (inline chips), Source.
  - **Activity:** vertical timeline with colored dots — active events use `--accent`, past use sunken bg.
- Reply composer docked at bottom of transcript card: textarea + "Send ⌘↵" primary button.

### 4. `LeadsPage.tsx` → `PAGES.leads`
- Header: Export CSV (ghost) + "+ Manual lead" (primary, opens `manualLead` modal).
- **KPI strip:** 5 cards (Total / Actionable [accent rail] / Hot 80+ / Review pending / Dead webhooks [danger text]).
- Filter row: 6-tab segmented control (All / Warm / Contact / Customer / B2B / Rejected) + search input on the right.
- Table columns: checkbox, Lead (avatar initials + name + mono email), Interest, Type (chip), Priority (chip), Score (number + progress bar), Webhook (chip: delivered / failed_retrying / queued / dead / none), Captured (relative time).

### 5. `LeadReviewPage.tsx` → `PAGES.leadReview`
- **Left rail (col-span-3):** Queue card, 7 items. Each row: name + mono score on right, email on line 2. First item has `rail-accent`.
- **Main (col-span-9):**
  - Header card with lbl "Reviewing · 1 of 7" + H2 + email/context line. Right actions: Skip, Reject (red ghost — opens `rejectLead` modal), Approve as Warm (primary accent).
  - Stats row: 3 cards (Score / Category guess / Signals).
  - Score breakdown card: 5 signals with labeled progress bars.
  - Transcript excerpt card: 3 bubbles showing the relevant exchange.

### 6. `KnowledgePage.tsx` → `PAGES.knowledge`
- Header: Resync (opens `reindex` modal) + "+ Add document" (opens `addDoc` modal).
- KPIs: Documents / Chunks / Failed (danger) / Coverage.
- Filter: 5-tab segmented (All / FAQ / Policy / Product / Custom) + search.
- Table: Title (with ▣ glyph), Type (chip), Status (chip colored by status), Chunks, Hits 7d, Confidence, Updated.
- **Gaps card at bottom:** list of questions the KB doesn't cover, each with `×N asked`, confidence chip, and "Create doc" button (opens `addDoc` prefilled).

### 7. `KnowledgeDetailPage.tsx` → `PAGES.knowledgeDoc`
- Back button + kicker "Document · kb_d14f · Policy".
- Title + status chips ("indexed", "v4 · 12 chunks").
- Actions: Duplicate, Delete (red ghost), Edit (primary).
- **Main (col-span-8):** "Source content" article with `max-w-[70ch]`, `leading-relaxed`, spaced paragraphs. Inline `<span className="bg-accent-weak">` highlight for cited snippets. Below: "Chunk map · 12 chunks" — row of varying-width colored pills (3 accent hues) labeled `#1`..`#12`.
- **Right (col-span-4):** Performance card (2×2 stat grid — Hits / Avg confidence / Cited in / Feedback), Top questions matched (list with high/med confidence chips), Metadata (dl).

### 8. `WidgetConfigPage.tsx` → `PAGES.widget`
- Header with Revert + Save.
- **Left (col-span-7):** 5 stacked cards —
  1. Identity (bot name, company, welcome textarea with char count)
  2. Appearance (color swatches with ring indicator, Light/Auto/Dark segmented, font select, radius)
  3. Quick actions (sortable list with numbered prefix, X to remove, "+ Add quick action")
  4. Proactive message (toggle + input + delay)
  5. Embed snippet (dark code block, Copy / Preview buttons)
- **Right (col-span-5, sticky):** Live preview — 540px card with gradient bg + `.stripes` overlay, URL caption top-left, floating 320px widget mock bottom-right with header (accent bg, white), transcript bubbles (user bubble uses accent-weak bg), quick-action pills, and composer at bottom.

### 9. `IntegrationsPage.tsx` → `PAGES.integrations`
- **Connected integration card (WooCommerce):** 14px icon tile (colored bg), name + connected chip, metadata line, 4-up stat row, right-side actions (Resync / Configure / Disconnect [red] — opens `disconnectIntegration` modal).
- **Available integrations grid:** 6 cards (Shopify, HubSpot, Salesforce, Slack, Zendesk, Webhook) — each with colored 40px icon tile, name, description, "Connect →" (opens `connectIntegration` modal with the name context).
- **Webhook deliveries card:** 48-cell 24h heatmap — green for success, red for failures (e.g. hours 3, 22, 39).

### 10. `AnalyticsPage.tsx` → `PAGES.analytics`
- Header with 7d / 30d / 90d segmented + Export CSV.
- KPI strip: Total chats / Unique visitors / Avg session / Deflection rate — each with `+%` delta.
- **Chart card:** `<svg data-chart="analytics">` — same chart style as overview but 30 days.
- **Busiest hours (lg:col-span-7):** 24-bar vertical bar chart, bars 9–14 highlighted orange, rest `--line-strong`. Axis labels 00/06/12/18/23.
- **Top keywords (lg:col-span-5):** list of 8 keywords with horizontal bars, weighted to max.
- **Conversion funnel:** 4 stacked bars (Widget opened → First message → Multi-turn → Lead captured). Last bar is orange.
- **Answer quality:** 3 stat tiles (high/low/escalated) + Feedback bar (👍 / 👎).

### 11. `UsagePage.tsx` → `PAGES.usage`
- **Cycle card:** Current cycle dates on left, giant dollar amount, projected. Right: progress bar (28.5% of $500), legend.
- KPIs: Messages / Tokens / Storage / API calls.
- **Tokens per day chart:** 30 bars, each split input (black) / output (orange) stacked. Include legend.
- **Daily breakdown table:** Date (mono), Messages, Input tokens, Output tokens, Est. cost ($), % vs avg (green if positive).

### 12. `SchedulersPage.tsx` → `PAGES.schedulers`
- 4-tile KPI row: Waiting / Active / Failed (24h) / Dead letters.
- Jobs table: name (mono), cadence, status chip, queue, last run, next run, Run now button (ghost, 7×11.5 small) — opens `editScheduler` modal with the job name.
- Dead letters card: list of leads with exhausted webhook retries, each with Retry button.

### 13. `SettingsPage.tsx` → `PAGES.settings`
- Left nav (col-span-3): card with nav-item list (Workspace / Account / Password / Danger zone) — using the same `.nav-item` styling as the sidebar.
- Right (col-span-9): stacked cards. Workspace form (Name, Slug, Primary domain, Platform select, Time zone), Account card (avatar + name + role), Password card (single row with "Change password" ghost button — opens `changePassword` modal), Danger zone card (border `--danger`, 2 rows: Reset conversations, Delete workspace — opens `deleteWorkspace` modal).

### 14. `ApiKeysPage.tsx` → `PAGES.apiKeys`
- Header: "+ Create key" primary → opens `createKey` modal → on success, opens `revealKey` modal with the new secret.
- Warning banner card: accent-bordered, "Secret keys are shown only once at creation."
- Table: Label, Key (mono prefix + copy button), Type chip (secret=red / publishable=green), Status chip (active / stale / paused), Last used, Actions column with "Revoke" button (opens `revokeKey` modal).

### 15. Auth pages → `PAGES.login`, `PAGES.forgot`, `PAGES.reset`
- Two-column layout on lg+, single on sm. Left: sunken bg with flame mark, "Forged from your content" kicker, big sell H1, sub-paragraph, avatar stack + "Trusted by 1,200+ teams", radial glow ornament bottom-right, copyright bottom-left.
- Right: centered 380px-wide form. H2 title, sub, form fields (14px inputs), primary button full-width 40px tall, then divider "or", "Continue with SSO" ghost full-width. Forgot link inline next to Password label.
- `/forgot` and `/reset` reuse the same shell with their own forms.

### 16. NEW PAGE: `DialogsPage.tsx` → `PAGES.modalGallery`
Optional but recommended admin page — a gallery that previews every modal. Grouped into Security / Content / Pipeline / Platform. Each tile opens the modal in preview mode. Useful for QA and for onboarding.

---

## Modals (the 15-modal system)

Create `src/components/modals/` and one file per modal. All use your existing `<Modal>` primitive (`components/ui/Modal.tsx`). The shared shell pattern is:

```tsx
<Modal open={open} onClose={onClose} size={size}>
  <ModalHeader icon={<Icon/>} kind="accent|danger|success|null"
               title="..." subtitle="..." />
  <ModalBody>{/* form / content */}</ModalBody>
  <ModalFooter primaryLabel="..." onPrimary={...}
               onCancel={onClose} destructive={boolean}
               extra={<optional left-side button/>} />
</Modal>
```

Create `ModalHeader`, `ModalBody`, `ModalFooter`, and `RadioCard` as small shared components in `components/ui/ModalShell.tsx`.

### Shell styles
- Width: **default 640px**, `sm = 440px`, `lg = 860px`, `xl = 1040px`. All clamp via `min(Npx, 9Nvw)`.
- Max height: `82vh` with scrollable body.
- Border radius: 12px.
- Scrim: `rgba(10,10,9,.55) + backdrop-blur(4px)`. Light: 0.55 alpha. Dark: 0.7 alpha.
- Animation: 200ms cubic-bezier(.2,.7,.3,1) — translate/scale from (0,-4px, 0.98) to (0,0,1).
- Close button: top-right 28px square, 14px X icon.
- Header icon tile: 34px rounded, `bg-sunken + 1px line`. Variants: `accent` (accent-weak bg + accent-ink fg), `danger` (danger-weak/danger), `success` (success-weak/success).
- Footer: horizontal, right-aligned buttons. `foot-split` variant pushes one element to the left (e.g. "Test connection", "Pause job", or a confirmation checkbox).
- Destructive primary button: `background:var(--danger); color:#fff`.

### The 15 modals

| # | ID | Size | Kind | Opened from | Purpose |
|---|---|---|---|---|---|
| 1 | `CreateApiKeyModal` | default | form | ApiKeysPage "+ Create key" | Radio picker publishable/secret, label, origins, expiry |
| 2 | `RevealKeyModal` | default | success-reveal | After CreateApiKey mutation | One-time reveal. Copy + Download .env. Confirmation checkbox in footer |
| 3 | `RevokeKeyModal` | sm | danger | ApiKeys table Revoke | Typed-slug confirmation ("revoke") |
| 4 | `AddDocumentModal` | default | form | KnowledgePage "+ Add document", Knowledge Gaps "Create doc" | 3-tab segmented: Paste / Upload / URL. Title, Type, Content textarea, Language, Tags. Index-immediately checkbox in footer split |
| 5 | `ManualLeadModal` | lg | form | LeadsPage "+ Manual lead" | Name, email, org, phone, type, priority, interest, source, fire-webhook checkbox |
| 6 | `RejectLeadModal` | sm | danger | LeadReview "Reject" | Reason select (6 options), note, "block visitor/email" checkbox |
| 7 | `InviteTeammateModal` | default | form | SettingsPage (or a new Members section) | Emails textarea, 3 role radio cards (Admin/Member/Viewer), personal note |
| 8 | `ChangePasswordModal` | sm | form | SettingsPage | Current, new (with validation hints), confirm |
| 9 | `ConnectIntegrationModal` | lg | form | Integrations "Connect →" | Per-integration fields map (see table below). Test connection button in footer left. Events-to-sync checkbox list |
| 10 | `DisconnectIntegrationModal` | sm | danger | WooCommerce "Disconnect" | Impact list + typed-slug confirmation ("disconnect") |
| 11 | `EditSchedulerModal` | default | form | SchedulersPage "Run now" / configure | Cadence, queue, max retries, backoff, timeout slider, alert checkbox. Pause job in footer left |
| 12 | `DeleteWorkspaceModal` | sm | danger | SettingsPage danger zone | Impact list + typed-slug confirmation (workspace slug) |
| 13 | `ExportConversationsModal` | default | form | ConversationsPage / Analytics Export CSV | Format radio (CSV/JSON/JSONL), date range, include checkboxes, summary callout |
| 14 | `UpgradePlanModal` | xl | plans | UsagePage "Upgrade" | 4-tier plan comparison cards (Starter/Growth/Business/Enterprise). Current-plan and recommended chips |
| 15 | `ReindexKnowledgeModal` | sm | action | KnowledgePage "Resync" | Scope radio (all/failed/products), embedding model select |

### Integration field map (for `ConnectIntegrationModal`)
```ts
const integrationFields: Record<string, [label: string, placeholder: string][]> = {
  Shopify:    [['Store URL','acme.myshopify.com'], ['Admin API token','shpat_…']],
  HubSpot:    [['Private app token','pat-…'], ['Portal ID','12345678']],
  Salesforce: [['Instance URL','https://acme.my.salesforce.com'], ['Connected App client ID',''], ['Client secret','']],
  Slack:      [['Workspace','acme.slack.com'], ['Default channel','#leads']],
  Zendesk:    [['Subdomain','acme'], ['API token','']],
  Webhook:    [['POST URL','https://hooks.internal/chatforge'], ['Signing secret','optional']],
};
const syncableEvents = ['lead.created','lead.approved','conversation.handoff','conversation.ended'];
```

### `RadioCard` (used in 5 modals)
12px padding, 1px border, 8px radius, 10px gap. On `.is-sel`: border `--accent`, bg `--accent-weak`. 16px circle indicator on the left — hollow normally, filled with radial-gradient when selected. Title 13.5px medium, subtitle 12px muted. Optional inline chip in the title row.

### Typed-slug confirmation pattern (danger modals)
`RevokeKey`, `DisconnectIntegration`, `DeleteWorkspace` all share the same pattern: small field with label "Type `<slug>` to confirm" where `<slug>` is highlighted with `.mono.text-accent-ink`. Primary button stays disabled until `input === slug`. Implement once as a hook:

```tsx
function useConfirmSlug(expected: string) {
  const [value, setValue] = useState('');
  return { value, setValue, confirmed: value === expected };
}
```

### Callout component
Used inside modal bodies for info / warnings. 3 variants (`accent`, `warn`, `danger`). 12px padding, 8px radius, gap-2 flex layout, 12.5px text. Tinted bg using `--*-weak`, text using `--*-ink` (accent) or the color var directly.

---

## Keyboard shortcuts

- `⌘K` / `Ctrl+K` — open command palette
- `Escape` — close palette → close top modal (stacking)
- `/` — focus search input on list pages (shown as a `.kbd` hint in the search input)
- `⌘↵` — submit reply composer on conversation detail

---

## Interactions

- **Route transitions:** `.page` class has a 220ms fade + 2px translate-Y entry. Apply to your route outlet.
- **Theme toggle:** toggles `html.dark` class; persist in `localStorage.theme`. Pass through to your existing theme provider.
- **Nav active state:** derive from current route — sets `.is-active` on the matching nav-item which adds the 2px orange rail.
- **Hover rows:** `hover:bg-sunken cursor-pointer` on every table row that's clickable. Add `onClick` to navigate into the detail page.
- **Truncate messages:** `truncate max-w-[360px]` or `[400px]` on the excerpt columns of conversation-like tables.

---

## Responsive behavior

- **Sidebar:** hidden below `lg` (1024px). Add a top-bar hamburger that opens it as a drawer (your existing responsive pattern probably already does this).
- **Grids:** everything uses `col-span-12 lg:col-span-N` or `xl:col-span-N` pairs. No other breakpoints.
- **KPI strips:** `grid-cols-2 md:grid-cols-4 lg:grid-cols-5` where 5 exists (overview), else `md:grid-cols-4`.
- **Modals:** use `min(fixed, 9Xvw)` width so they behave on small screens.

---

## Files in this bundle

- `ChatForge App v2.html` — **primary reference** — the final interactive prototype with all 16 pages + 15 modals + command palette + theme toggle
- `ChatForge App.html` — previous iteration (for diff reference; ignore if not useful)
- `Dashboard.html` — earlier KPI-focused overview-only redesign (superseded by v2)
- `ChatForge Redesign.html` — earlier single-page redesign (superseded)
- `tokens.css` — ready-to-paste CSS variables and signature component classes

## How to work through this (suggested order)

1. **Tokens + shell** — paste `tokens.css`, wire Tailwind vars, build `FlameMark`, rebuild sidebar + topbar + palette. Ship this first; everything else plugs in.
2. **Modal shell** — build `ModalShell.tsx` + `RadioCard` + typed-slug hook. Port 1 simple modal (`ChangePasswordModal`) end-to-end to validate the pattern.
3. **Page-by-page migration** — go in order: Overview → Conversations → ConversationDetail → Leads → LeadReview → Knowledge → KnowledgeDoc → Widget → Integrations → Analytics → Usage → Schedulers → Settings → ApiKeys → Auth.
4. **Remaining modals** — wire each modal to the button that should open it.
5. **DialogsPage** (optional) — add as an admin-only route for QA.
6. **Dark mode pass** — every screen has been designed to work in dark; spot-check each page after theme toggle.

---

## Not in scope (do not change)

- API routes, Prisma schema, background workers
- TanStack Query hooks, mutation shapes, error handling
- Routing structure (pages stay at their current paths)
- Authentication flow / session cookies
- The widget bundle itself (only its config UI changes)
