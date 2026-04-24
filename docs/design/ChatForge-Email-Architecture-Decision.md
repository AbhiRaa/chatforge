# ChatForge Email Architecture — Decision Document

**Prepared by:** Abhinav
**Date:** 22 April 2026
**Status:** Decision finalised

---

## 1. Background

ChatForge needs to send emails. Examples of where emails come in:

- **Team invitations** — when a tenant admin (like you, for Surgical Shoppe) invites a teammate to the ChatForge dashboard, the invitee gets an email with a link to accept the invitation.
- **Password resets** — when a tenant admin forgets their password and requests a reset.
- **Workspace deletion notifications** — when a tenant admin deletes their workspace, they get an email explaining the 7-day grace period and a restore link.
- **Webhook failure alerts** — when ChatForge fails to deliver a lead webhook to a tenant's configured endpoint after retries, the tenant owner gets an email alert.
- **Future features** — lead confirmation emails to end-users (visitors who chatted with the bot and gave their email), out-of-stock notifications, human reply delivery, async export download links.

As ChatForge grows to support more tenants (currently only Surgical Shoppe, but client #2 conversations are ongoing), the question is: **whose email infrastructure sends these emails, and from whose domain do they appear to come?**

This is not a simple implementation detail. It affects branding, deliverability, security, cost, and scalability.

---

## 2. The Two Categories of Emails

Before discussing solutions, we realised during the design conversation that ChatForge actually sends **two fundamentally different types** of emails.

### Category A — ChatForge operational emails

These are emails **about ChatForge itself**, sent to tenant administrators.

| Email | Recipient | Why it's Category A |
|-------|-----------|---------------------|
| Password reset | Tenant admin logging into ChatForge dashboard | Recipient knows ChatForge exists, email is about their ChatForge account |
| Team invite | Person being invited to join a ChatForge workspace | Recipient is being onboarded to ChatForge as a tenant admin |
| Workspace deletion notice | Tenant owner | Email is about their ChatForge workspace being scheduled for deletion |
| Webhook dead-letter alert | Tenant owner | Alert about a ChatForge system failure |

**Correct sender:** ChatForge's own domain and infrastructure. Recipients are tenant admins who signed up for a ChatForge account — they expect emails from ChatForge.

### Category B — Tenant's product emails

These are emails **from a tenant's business to their own customers/end-users**, triggered by ChatForge.

| Email | Recipient | Why it's Category B |
|-------|-----------|---------------------|
| Lead confirmation | Visitor who captured themselves via the widget | End-user engaged with the tenant's brand, not ChatForge |
| OOS notification | Customer who asked about an out-of-stock product | End-user relationship is with the tenant |
| Human reply from support | Customer who asked a question the bot couldn't answer | Reply comes from the tenant's team, represents the tenant |
| Export delivery link | Tenant's own admin downloading their data | Data is the tenant's; sending ceremony should reflect that |

**Correct sender:** The tenant's own domain and infrastructure. A Surgical Shoppe customer who gave their email in a chat expects any follow-up to come from `@surgicalshoppe.co.in` — not from `@chatforge.io` or some other unfamiliar vendor domain.

### Why this distinction matters

This is the core insight from our design conversation. You pointed out correctly:

> "Surgical apne domain se hi contact karega apne customers ko. Kisi aur domain se nahi."
>
> (Surgical Shoppe will contact their customers from their own domain. Not from some other domain.)

That observation changed the architecture. It's not "ChatForge sends all emails from ChatForge's domain." It's "ChatForge operational emails come from ChatForge; tenant's customer emails come from the tenant."

This principle has a name in ChatForge's internal guidelines — **Rule 2: White-label is non-negotiable**. End users should never see "ChatForge" branding, including the sender domain of emails.

---

## 3. The Problem We Were Solving

For **Category A** (ChatForge operational emails), the answer is easy: ChatForge uses its own email provider. Done.

For **Category B** (tenant's product emails), the question is harder. There are three possible architectures, each with real trade-offs:

**Option 1 — BYO SMTP (Bring Your Own SMTP)**
Each tenant provides their own email service credentials (Brevo, SendGrid, Mailgun, corporate SMTP, whatever they use). ChatForge sends Category B emails through the tenant's infrastructure. Emails originate from the tenant's own domain.

**Option 2 — Centralized Brevo with shared account**
ChatForge has one Brevo account. All tenants' emails go through it. Tenants' sending domains are registered in that account, but all emails share ChatForge's single API key and sending quota.

**Option 3 — Centralized Brevo with sub-accounts (Enterprise)**
ChatForge has a Brevo Enterprise account. Each tenant gets their own sub-account with isolated billing, sending reputation, and API keys. Centralized billing flows through ChatForge.

---

## 4. Comparison Table

| Dimension | Option 1: BYO SMTP | Option 2: Centralized shared | Option 3: Centralized sub-accounts |
|-----------|-------------------|------------------------------|-----------------------------------|
| **Tenant onboarding** | Medium — tenant provides SMTP credentials | Medium — tenant adds DNS records | Medium — tenant adds DNS records |
| **Deliverability** | Depends on tenant's provider quality | Good, but shared reputation across all tenants | Good with isolated reputation per tenant |
| **Sending reputation isolation** | Per-tenant (clean) | Shared across all tenants (risky) | Per-tenant (clean) |
| **Cost to ChatForge** | ~$0 extra (tenant pays own provider) | ~$25-499/month (one Brevo bill) | ~$449-10,000+/month (Enterprise) |
| **API key blast radius** | Small (per-tenant creds in DB) | Large (one key can send as any tenant) | Medium (per-tenant API keys) |
| **Tenant flexibility on provider choice** | High (any SMTP) | Zero (must be Brevo) | Zero (must be Brevo) |
| **Implementation complexity** | Medium (SMTP config UI + encryption) | High (domain verification workflow via API) | High + tenant provisioning workflow |
| **Operational burden on ChatForge** | Low (tenant owns email issues) | High (ChatForge owns deliverability for everyone) | Medium |
| **Billing simplicity for tenant** | Tenant pays their own email provider separately | Cost absorbed by ChatForge fees | Can be passed through |
| **Works on Brevo's free/cheap tier** | Yes | Yes | No (Enterprise only) |
| **Product consistency with other integrations** | Matches BYO pattern (WooCommerce, webhooks, WhatsApp) | Inconsistent | Inconsistent |

---

## 5. Catches and Considerations Per Option

### Option 1 — BYO SMTP

**What works well:**
- Matches how ChatForge already handles every other tenant integration. WooCommerce credentials, webhook URLs, WhatsApp numbers — all tenant-provided. SMTP fits the pattern.
- Tenant's sending reputation is their own. If Surgical Shoppe's emails get high open rates, it's their reputation growing. If another future tenant has high bounce rates, it doesn't affect Surgical Shoppe.
- No subsidy from ChatForge. Each tenant pays for their own email sending. ChatForge doesn't absorb email costs as a line item.
- Tenants can use whatever provider they're comfortable with. Surgical Shoppe already uses Brevo — they keep using Brevo. A future corporate client might use their IT department's SMTP server. A startup might use SendGrid. All work.
- Security blast radius is small. If a tenant's SMTP credentials leak from ChatForge's database, only that tenant's sending is compromised. Other tenants are unaffected.

**What to be careful about:**
- Tenants have to handle their own email problems. If their SMTP provider has downtime, ChatForge can't do much about it.
- Onboarding has one more step — the tenant needs to provide SMTP credentials. This is acceptable friction at the scale we're at (dev phase, manual onboarding), but at larger scale it becomes a barrier.
- Credentials must be encrypted at rest in ChatForge's database. We already have this infrastructure from an earlier piece of work (AES-256-GCM encryption for integration credentials), so it's a known pattern to apply, not new work.
- ChatForge has to support multiple SMTP provider quirks (Brevo's SMTP vs SendGrid's vs Mailgun's). In practice, Nodemailer (the library we'd use) abstracts most of this — SMTP is a standard protocol.

### Option 2 — Centralized Brevo, shared account

**What works well:**
- One Brevo bill, one dashboard, one set of credentials to manage. Simpler operations on ChatForge's side.
- Tenant onboarding is arguably simpler — they just add DNS records once, rather than managing SMTP credentials.
- Works on any Brevo plan including the cheap ones (starter at $9/month, business at $18/month).

**What to be careful about:**
- **Shared sending reputation is a real risk.** If any ChatForge tenant sends something that triggers spam complaints, all tenants' deliverability suffers. One bad actor hurts everyone. Imagine if a future tenant accidentally sends a marketing-ish email that their recipients flag as spam — suddenly Surgical Shoppe's order confirmation emails start going to spam folders. This is the classic "noisy neighbour" problem in shared infrastructure.
- **Sending quota contention.** Brevo's plans have monthly email limits (e.g., 20,000 emails on starter tier). If we have 10 tenants each wanting to send 3,000 emails, we blow through the quota as a whole even if no single tenant is heavy. ChatForge either upgrades the plan at its own cost, or tenants get email delivery failures during peak periods.
- **Security responsibility.** If ChatForge's Brevo API key leaks, an attacker can send emails from ANY tenant's verified domain. This is a substantially larger security footprint than Option 1.
- **ChatForge absorbs the cost.** Instead of tenants paying their own email provider, ChatForge pays the consolidated bill. At low volume this is negligible; at scale it becomes a real line item we'd need to recoup through product pricing.
- **Lock-in for tenants.** Once tenants verify their domain with ChatForge's Brevo account (by adding our DKIM records to their DNS), they're implicitly trusting that ChatForge continues using Brevo. If we ever switch email providers (to AWS SES for cost, or SendGrid for a feature, or anything else), every tenant has to re-verify their DNS.
- **Architectural inconsistency.** ChatForge makes tenants bring their own WooCommerce credentials, own webhook URLs, own WhatsApp numbers, etc. Suddenly for email we centralize? That's inconsistent. Tenants would rightfully ask "why is email different?"

### Option 3 — Centralized Brevo with sub-accounts (Enterprise)

**What works well:**
- All the deliverability benefits of centralized, but with per-tenant reputation isolation. Best of both worlds architecturally.
- Each sub-account has its own API key, so the blast radius of a credential leak is per-tenant.
- Centralized billing and management via Brevo's admin dashboard.

**What to be careful about:**
- **Cost is the showstopper.** Brevo's Enterprise plan (where sub-accounts are available) starts around $449/month, with many quotes in the $10,000+/year range depending on volume and dedicated IPs. For a product at ChatForge's current stage — one tenant in dev phase — this is an unjustifiable commitment.
- **Still Brevo-locked.** Same migration problem as Option 2.
- **Still architecturally inconsistent.** Same "why is email different from other integrations" problem.
- **Requires Enterprise contract negotiation.** Not a self-serve signup. Sales cycles, account managers, commitment periods.

---

## 6. The Final Decision

**We will use Option 1 — BYO SMTP — for Category B emails.**

For Category A emails (ChatForge operational: password reset, team invites, workspace deletion, webhook dead-letter alerts), ChatForge will use its own Brevo account on a new domain I'm setting up (`mail.abhira.dev` as a placeholder until we brand ChatForge with its own dedicated domain).

For Category B emails (tenant's customer-facing: lead confirmations, OOS notifications, human replies, export links — none of which are actually built yet but will be over the coming weeks), each tenant will configure their own SMTP credentials in the ChatForge dashboard. ChatForge will send those emails through the tenant's own infrastructure, appearing to come from the tenant's own domain.

### Why we're choosing Option 1

**1. It matches the BYO pattern we already use everywhere else.**
Surgical Shoppe's WooCommerce credentials come from Surgical Shoppe. Surgical Shoppe's webhook destination comes from Surgical Shoppe. Surgical Shoppe's WhatsApp business number comes from Surgical Shoppe. Email fits the same pattern. Consistency matters for how tenants think about the product — "ChatForge connects our tools, we own our tools."

**2. It scales without ChatForge absorbing infrastructure costs.**
Whether ChatForge has 1 tenant or 100, email sending costs stay with each tenant. ChatForge's Brevo account only pays for ChatForge's own operational emails (password resets, invites, etc.) — a small volume that stays well within Brevo's free or low-tier plans indefinitely.

**3. It sidesteps the shared-reputation risk.**
Surgical Shoppe's transactional email reputation is tied only to Surgical Shoppe's own sending behaviour. It can't be hurt by another tenant's mistakes or experiments.

**4. It doesn't lock tenants into Brevo.**
If Surgical Shoppe uses Brevo, they keep using it. If a future tenant prefers SendGrid, they use SendGrid. If someone has a corporate IT policy requiring their own on-premise SMTP server, that works too. ChatForge is the integration layer, not the email vendor.

**5. It matches your (Jagdish bhaiya's) original framing.**
Your original point — "business apne domain se email bhejega, kisi aur domain se nahi" — was exactly right. BYO SMTP is the architecture that respects that principle.

**6. Revisiting later is cheap.**
If ChatForge grows to 20-50+ tenants and onboarding each one's SMTP becomes a friction point, we can revisit the centralized model then. At that scale, we'd have the revenue to justify Brevo Enterprise or similar. But that's a future optimization, not a current concern.

---

## 7. What's Being Built

To implement this, ChatForge's dashboard will have an **Email Settings section** (in Settings → Email). For Surgical Shoppe, it will look roughly like this:

**SMTP Configuration (for emails sent to your customers):**
- Host: `smtp-relay.brevo.com`
- Port: `587`
- Username: (Surgical Shoppe's Brevo SMTP username)
- Password: (Surgical Shoppe's Brevo SMTP password — encrypted in ChatForge's database)
- From address: `noreply@surgicalshoppe.co.in`
- From name: `Surgical Shoppe`
- Reply-to: (optional, e.g., `support@surgicalshoppe.co.in`)
- **Test connection** button — sends a test email to the admin to confirm credentials work

Once configured, any Category B email triggered by ChatForge (when those features land — lead confirmations, export deliveries, etc.) will send via Surgical Shoppe's own Brevo account, from `noreply@surgicalshoppe.co.in`. End users see emails from Surgical Shoppe's domain. Rule 2 honoured.

**ChatForge's own email infrastructure** for Category A emails will use a new Brevo account (separate from Surgical Shoppe's) on `mail.abhira.dev` as the sender domain for now. This is a temporary arrangement — when we finalize ChatForge branding (proper name, logo, dedicated domain), we'll migrate to something like `mail.chatforge.io` or similar. The migration is a 15-minute change to environment variables.

---

## 8. Implementation Timeline

- **Week 1-3 (already done):** ChatForge's own email pipeline is built and working for Category A (password reset, team invite, workspace deletion, webhook dead-letter alerts). These currently route through my new Brevo account on `mail.abhira.dev`.
- **When Category B features start landing** (async export, human reply composer, lead confirmation emails — not urgent, none built yet): I'll add the BYO SMTP feature. Tracked as **TODO-107c** in the project tracker, estimated 3-4 hours of work.
- **No urgency to build TODO-107c right now** — it's blocked by features that depend on it, and those features are themselves deferred until higher-priority work (replacing placeholder data in dashboards, rate limiting audit, etc.) is complete.
- **TODO-107d (the centralized Brevo alternative)** is captured in the backlog as "considered and deferred." If ChatForge grows to a scale where BYO SMTP becomes friction, we revisit.

---

## 9. Key Risks and Mitigations

| Risk | Mitigation |
|------|------------|
| Tenant enters wrong SMTP credentials | "Test connection" button in dashboard fires a real test email before saving; errors surface clearly |
| SMTP password leaks from our database | AES-256-GCM encryption at rest (already shipped, same pattern used for WooCommerce credentials) |
| Tenant's SMTP provider has an outage | Not our problem to solve — but we surface clear error messages so the tenant can debug with their provider |
| Surgical Shoppe's Brevo account hits its monthly sending limit | Brevo alerts Surgical Shoppe directly; ChatForge logs the send failure and surfaces it in the dashboard |
| ChatForge's own Brevo account (on abhira.dev) has issues | Low volume, well within free tier, minimal risk |
| abhira.dev becomes a credibility issue when pitching client #2 | Migration to chatforge-branded domain is a 15-minute env change, not blocked by anything |

---

## 10. Summary

We're solving the right problem in the right way. Categorizing emails into "ChatForge operational" (Category A) and "tenant's customer emails" (Category B) clarifies the architecture. For Category A, ChatForge sends from its own infrastructure. For Category B, each tenant brings their own SMTP so emails come from their own domain — preserving brand identity, avoiding shared-reputation risk, and matching how ChatForge handles every other tenant integration.

This decision aligns with your original point about domain ownership, fits ChatForge's multi-tenant architecture philosophy, keeps costs tenant-scoped, and gives us flexibility to revisit if the product grows to a stage where centralized infrastructure becomes worth the trade-offs.

For now, Surgical Shoppe will not see any change — Category B features aren't built yet. When they are (a few weeks or months from now), Surgical Shoppe's admin will add Brevo SMTP credentials once to the ChatForge Email Settings page, and any future customer-facing emails from the bot will come from `@surgicalshoppe.co.in` as expected.

---

*This document reflects the decision as of 22 April 2026. Tracked in the project's engineering documentation under TODO-107b (shipped), TODO-107c (planned), and TODO-107d (backlog). Happy to walk through any section of this in more detail if helpful.*
