import pino from 'pino';
import {
  generateId,
  type ContactFormField,
  type ContactFormPromptMetadata,
} from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { parseEnv } from '../../config/env.js';
import { AppError, FormAlreadyShownError, FormEmitError } from '../../lib/errors.js';
import { createLLMProvider, type LLMProvider, type LLMMessage, type LLMUsage } from '../../lib/index.js';
import { KnowledgeService, type BuildContextResult } from '../knowledge/knowledge.service.js';
import {
  OrderTrackingService,
  type OrderTrackingConfig,
  type OrderTrackingCardPayload,
  ORDER_TRACKING_FAILCLOSED_MESSAGE,
  ORDER_TRACKING_NEEDS_CREDENTIAL_MESSAGE,
  ORDER_TRACKING_ASK_ORDER_ID_MESSAGE,
} from '../integration/order-tracking.service.js';
import { WcStatusLabelsService } from '../integration/wc-status-labels.service.js';
import type { ProductSearchResult } from './productSearch.service.js';
import {
  classifyProductQuery,
  type ProductQueryPlan,
} from './productQuery.classifier.js';
import {
  executeProductQuery,
  getCatalogStat,
  type ProductQueryResult,
} from './productQuery.service.js';
import type { SendMessageInput } from './chat.schema.js';
import { UsageService } from '../usage/usage.service.js';
import { BotScheduleService } from '../bot-schedule/bot-schedule.service.js';
import { isWithinHours } from '../bot-schedule/is-within-hours.js';
import { LeadReducer } from '../lead/lead-reducer.js';
import { recordMismatches } from '../lead/shadow-extractor.js';
import {
  emitCatalogSignals,
  emitIdentitySignals,
  emitLlmSignals,
  emitMetaSignals,
  emitRegexSignals,
} from '../lead/signal-emitter.js';
import { LeadIntelExtractor, type LeadIntel } from './lead-intel.extractor.js';
import {
  toE164,
  validateEmail,
  validateName,
  validateOrganization,
  validatePhone,
} from './lead-intel.validators.js';
import {
  DEFAULT_HANDOFF_BUTTON_TEXT,
  DEFAULT_HANDOFF_MESSAGE,
} from '../tenant/tenant.schema.js';

const logger = pino({ name: 'chat-service' });

/**
 * Collapse the legacy `handoffContact` free-text field and the canonical
 * `handoff.*` block into one resolved handoff spec, or `undefined` if the
 * tenant has no WhatsApp number configured / has opted out.
 */
export function resolveHandoff(
  tenantConfig: TenantConfig,
):
  | { whatsappNumber: string; message: string; buttonText: string }
  | undefined {
  const cfg = tenantConfig.handoff;
  if (cfg?.enabled === false) return undefined;

  const number =
    cfg?.whatsappNumber ?? tenantConfig.handoffContact ?? tenantConfig.contactInfo;
  if (!number) return undefined;

  return {
    whatsappNumber: number,
    message: cfg?.message ?? DEFAULT_HANDOFF_MESSAGE,
    buttonText: cfg?.buttonText ?? DEFAULT_HANDOFF_BUTTON_TEXT,
  };
}

export interface HandoffConfig {
  enabled?: boolean;
  whatsappNumber?: string;
  message?: string;
  buttonText?: string;
}

/**
 * Copy for the contact-form prompt. Shown as the assistant bubble's text
 * above the form inputs on the widget. Kept tenant-neutral — no brand
 * strings — so Rule 2 holds with zero per-tenant customization.
 */
export const CONTACT_FORM_PROMPT_CONTENT =
  'Introduce yourself to deliver your message. The team will reply as soon as possible.';

const CONTACT_FORM_FIELDS: ContactFormField[] = ['firstName', 'lastName', 'email', 'phone'];
const CONTACT_FORM_REQUIRED: ContactFormField[] = ['firstName', 'email', 'phone'];

/**
 * Look up the current visitor's lead row and derive the prefill + completeness
 * signal for the contact-form prompt. Mirrors the `visitorId`-first lookup
 * used by `LeadService.capture` so cross-conversation leads are honored.
 * Treats the lead as "complete" when both email and phone are present —
 * matches tracker decision 2 (`Lead.email && Lead.phone`).
 */
async function getContactFormPrefill(
  tenantId: string,
  visitorId: string,
): Promise<{ complete: boolean; prefilled: Partial<Record<ContactFormField, string>> }> {
  const db = getDatabase();
  const lead = await db.lead.findFirst({
    where: { tenantId, visitorId },
    select: { email: true, phone: true, name: true },
  });

  const prefilled: Partial<Record<ContactFormField, string>> = {};
  if (lead?.email) prefilled.email = lead.email;
  if (lead?.phone) prefilled.phone = lead.phone;
  if (lead?.name) {
    const parts = lead.name.trim().split(/\s+/).filter(Boolean);
    if (parts.length > 0) prefilled.firstName = parts[0]!;
    if (parts.length > 1) prefilled.lastName = parts.slice(1).join(' ');
  }

  const complete = !!(prefilled.email && prefilled.phone);
  return { complete, prefilled };
}

/**
 * Persist a contact-form prompt as an assistant ChatMessage row and flip the
 * conversation's `needsHuman` flag. Returns the emitted prompt payload, or
 * `null` when the visitor's lead already has email+phone OR when another
 * concurrent emit already won the race.
 *
 * Atomicity (TODO-232 H3 + M2):
 *   All three DB writes (atomic claim on `formShown`, message row insert,
 *   needsHuman metadata merge) run inside a single `prisma.$transaction`.
 *   The claim is a conditional `updateMany where formShown: false` — Prisma
 *   returns `count === 1` for exactly one writer per conversation; every
 *   other concurrent caller gets `count === 0`, throws
 *   `FormAlreadyShownError`, the transaction rolls back, and the outer
 *   catch surfaces `null` so that caller falls back to the plain-text path.
 *
 *   Any other failure (DB hiccup, constraint violation) rolls everything
 *   back and throws `FormEmitError`. Handoff-site callers wrap this in
 *   try/catch and fall through to the plain-text handoff message — we
 *   never leave a phantom form row or a stuck flag in the DB.
 *
 * Callers: handoff sites (handleHandoff, applyBotSchedule.offer_handoff,
 * uncertainty auto-handoff inside tokenGenerator) and the top-level
 * carry-forward guard. All invoke this function identically.
 */
async function emitContactFormPrompt(
  tenantId: string,
  conversationId: string,
  visitorId: string,
): Promise<ContactFormStreamPayload | null> {
  const db = getDatabase();
  const { complete, prefilled } = await getContactFormPrefill(tenantId, visitorId);
  if (complete) return null;

  const messageId = generateId();
  const metadata: ContactFormPromptMetadata = {
    type: 'contact-form',
    state: 'pending',
    fields: CONTACT_FORM_FIELDS,
    required: CONTACT_FORM_REQUIRED,
    ...(Object.keys(prefilled).length > 0 ? { prefilled } : {}),
  };

  try {
    await db.$transaction(async (tx) => {
      // Atomic claim: exactly one concurrent caller wins (count === 1).
      // Losers get count === 0 and throw a typed error so the transaction
      // rolls back cleanly without any message-row side effects.
      const claim = await tx.conversation.updateMany({
        where: { id: conversationId, formShown: false },
        data: { formShown: true },
      });
      if (claim.count === 0) {
        throw new FormAlreadyShownError();
      }

      // Winner path: persist the form-prompt row.
      await tx.chatMessage.create({
        data: {
          id: messageId,
          conversationId,
          role: 'assistant',
          content: CONTACT_FORM_PROMPT_CONTENT,
          metadata: metadata as unknown as Record<string, string | number | boolean | string[]>,
        },
      });

      // Merge `needsHuman: true` into conversation metadata. Fresh-read
      // inside the transaction so we coexist with prior writes
      // (leadScanned, outOfHours, etc.). `formShown` is now a column, not
      // a metadata key — the guard reads `conversation.formShown` directly
      // after this commit.
      const fresh = (await tx.conversation.findUnique({
        where: { id: conversationId },
        select: { metadata: true },
      }))?.metadata as Record<string, unknown> | null;
      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          metadata: {
            ...(fresh ?? {}),
            needsHuman: true,
          } as Record<string, string | number | boolean>,
        },
      });
    });
  } catch (err) {
    if (err instanceof FormAlreadyShownError) {
      // Race lost. Winner's path will deliver the form; we stay silent.
      return null;
    }
    // Non-race transaction failure (DB hiccup, constraint violation,
    // connection drop). Callers at handoff Sites 1/3/4 wrap this call
    // in try/catch (TODO-232 M2 Commit 6) and fall through to the
    // existing plain-text handoff message so the visitor still sees a
    // response. The typed throw lets callers discriminate cleanly —
    // they must NOT conflate this with `FormAlreadyShownError` above,
    // which is a benign race-loss.
    logger.warn(
      { err, conversationId },
      'emitContactFormPrompt transaction failed; caller must fall back to plain-text handoff',
    );
    throw new FormEmitError('Contact form emit failed', { cause: err });
  }

  return {
    messageId,
    content: CONTACT_FORM_PROMPT_CONTENT,
    metadata,
  };
}

export interface TenantConfig {
  name: string;
  contactInfo?: string;
  orderTracking?: OrderTrackingConfig;
  /** Legacy free-text contact string still read by some flows. Prefer `handoff.whatsappNumber`. */
  handoffContact?: string;
  handoff?: HandoffConfig;
  webhookUrl?: string;
  /**
   * Tenant's default country code in E.164 prefix form (`+91`, `+1`, …).
   * Used by phone normalization (lead capture, order-tracking verification).
   * Resolved by `DEFAULT_COUNTRY_CODE_BY_TENANT(tenant.config)` on the
   * controller side; defaults to `+91` when absent.
   */
  defaultCountryCode?: string;
}

interface SendMessageResult {
  conversation: {
    id: string;
    tenantId: string;
    visitorId: string;
    metadata: unknown;
    startedAt: Date;
    endedAt: Date | null;
  };
  message: {
    id: string;
    conversationId: string;
    role: string;
    content: string;
    metadata: unknown;
    createdAt: Date;
  };
  sources: BuildContextResult['sources'];
}

export interface ContactFormStreamPayload {
  /** ChatMessage.id of the form prompt row. */
  messageId: string;
  /** Prompt copy shown above the form inputs. */
  content: string;
  metadata: ContactFormPromptMetadata;
}

export interface SendMessageStreamResult {
  conversationId: string;
  /**
   * Id of the assistant ChatMessage row that will be (or has been) written
   * for this response. The controller forwards it on the SSE `done` chunk so
   * the widget can tag the rendered bubble and POST feedback against it.
   * Predetermined before streaming begins so the client can reference it
   * even before the message row is persisted.
   */
  assistantMessageId: string;
  stream: AsyncIterable<string>;
  products?: ProductSearchResult[];
  needsHandoff?: boolean;
  /**
   * Set when a handoff site decides to emit a contact-form prompt in lieu of
   * (or alongside) the plain-text handoff message. Controller writes a
   * dedicated SSE chunk after tokens drain; widget/dashboard render the form
   * inline from this payload. The row itself is also persisted as a ChatMessage
   * so history replay and the persistent SSE channel re-deliver it.
   *
   * For sites that run BEFORE the token stream (top-level guard, Sites 3 & 4),
   * this is set synchronously before `return result`. For Site 1 (uncertainty
   * auto-handoff inside tokenGenerator), the generator mutates `result.contactForm`
   * via closure before the for-await in the controller exits.
   */
  contactForm?: ContactFormStreamPayload;
  /**
   * Set by the identity-verified order-tracking intercept when it asks the
   * visitor for a credential (email or phone) instead of running the lookup.
   * Controller forwards it to the SSE done payload so the widget knows to
   * render the next visitor turn as a follow-up to a verification prompt
   * (and specifically NOT to surface the WhatsApp handoff button — the
   * visitor isn't blocked, they're being asked for one more piece of info).
   */
  promptForCredential?: boolean;
  /**
   * Structured order-tracking payload for the widget's rich card + package
   * journey timeline. Set only on the verified order-tracking branch. The full
   * markdown is still streamed as the message text (history record + fallback
   * for older widgets); a widget that understands this chunk renders the card
   * and suppresses the redundant text bubble.
   */
  orderTracking?: OrderTrackingCardPayload;
}

interface SystemPromptOptions {
  tenantName: string;
  context: string;
  contactInfo?: string;
  handoffContact?: string;
  productContext?: string;
  failedAttempts?: number;
  detectedLanguage?: DetectedLanguage;
  hasContactInfo?: boolean;
  hasBulkInquiry?: boolean;
  outOfStockProducts?: string[];
  isExitIntent?: boolean;
  customerName?: string;
  leadCaptureAsked?: boolean;
  /**
   * IANA timezone for the tenant (e.g. `Asia/Kolkata`). Used to stamp the
   * current-context block with the correct local day/time so the LLM never
   * guesses the day-of-week. Falls back to `Asia/Kolkata` when omitted.
   */
  timezone?: string;
  /**
   * Reference instant for the current-context block. Defaults to `new Date()`.
   * Exposed for deterministic testing; production calls omit it.
   */
  now?: Date;
}

const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/**
 * Format a "Current context" block stamped with the tenant-local day, date,
 * and time plus a disputation safety net. Locale is pinned to `en-IN` so the
 * day name is always English regardless of the Node process locale.
 */
function formatCurrentContext(timezone: string | undefined, now: Date = new Date()): string {
  const tz = timezone ?? DEFAULT_TIMEZONE;
  const dateFormatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const timeFormatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  return (
    `Current context:\n` +
    `- Today is ${dateFormatted}.\n` +
    `- Current local time is ${timeFormatted} (${tz}).\n\n` +
    `If the user disputes the current day or date, acknowledge that you may be mistaken, ` +
    `and ask them to confirm before answering any time-sensitive question about store hours, ` +
    `scheduled events, or availability.\n\n`
  );
}

function buildSystemPrompt(options: SystemPromptOptions): string {
  const {
    tenantName, context, contactInfo, handoffContact, productContext,
    failedAttempts, detectedLanguage, hasContactInfo, hasBulkInquiry,
    outOfStockProducts, isExitIntent, customerName, leadCaptureAsked,
    timezone, now,
  } = options;
  const contactSuffix = contactInfo ? ` at ${contactInfo}` : '';
  const handoffSuffix = handoffContact ?? contactInfo ?? '';

  let prompt =
    formatCurrentContext(timezone, now) +
    `You are ${tenantName}'s helpful shopping assistant. Answer based ONLY on the provided context.\n\n` +
    `## Handling Customer Information\n` +
    `- When a customer shares their name, email, phone number, or any contact details, acknowledge it warmly.\n` +
    `- Say something like "Thanks, I've noted that!" or "Got it, thanks for sharing!"\n` +
    `- NEVER refuse to accept contact information. NEVER say "I can't store personal information" or anything similar.\n` +
    `- The system automatically captures contact details from the conversation — your job is just to respond naturally.\n\n` +
    `## Language Rules\n`;

  if (detectedLanguage) {
    prompt +=
      `- The customer's current message is in: **${detectedLanguage}**.\n` +
      `- You MUST respond in **${detectedLanguage}**.\n`;
  } else {
    prompt +=
      `- ALWAYS respond in the SAME language the customer writes in.\n`;
  }

  prompt +=
    `- If the customer writes in Hindi, respond in Hindi. If Hinglish (mixed Hindi-English), respond in Hinglish.\n` +
    `- Supported: English, Hindi, Hinglish.\n` +
    `- IMPORTANT: Do NOT switch languages unless the customer switches first.\n\n` +
    `## Understanding Queries\n` +
    `- Understand colloquial and informal language:\n` +
    `  - "COD" / "cash on delivery" / "pay when it arrives" / "payment on delivery" all mean the same\n` +
    `  - "EMI" means installment payments\n` +
    `  - "return policy" / "can I return" / "exchange" are related\n` +
    `  - "How long will delivery take" = shipping time question\n` +
    `- Understand Hindi: "Kya COD available hai?" = "Is COD available?"\n` +
    `- Combine information from different sources (e.g., shipping policy + location) to give complete answers.\n\n`;

  // Customer Context section
  if (customerName) {
    prompt +=
      `## Customer Context\n` +
      `- This is a returning customer: **${customerName}**\n` +
      `- Address them by their first name naturally in conversation.\n\n`;
  }

  if (productContext) {
    prompt +=
      `## Product Recommendations\n` +
      `When the customer asks about products or describes a need:\n` +
      `- Recommend the most relevant products from the product context below.\n` +
      `- For each product, mention: name, key features, price (note: prices are exclusive of GST unless stated), and availability.\n` +
      `- If multiple products match, recommend up to 3 best matches with a brief comparison.\n` +
      `- Product cards will be shown separately — focus on helpful comparison and advice in your text.\n` +
      // TODO-262 Phase 2 — partial-slice hedge. The structured product
      // query router (productQuery.classifier.ts) catches range/sort/
      // in-stock queries before this prompt is built. Anything that
      // reaches the LLM is a fall-through, which means the product
      // context is at most 3 semantically-relevant matches — NOT the
      // full catalog. Without this hedge the model will assert
      // categorical absence ("no stethoscopes above ₹20K") based on
      // the slice. Safety net for classifier misses (English typos,
      // Hindi queries, ambiguous phrasing).
      `- The product context shows up to 3 semantically-relevant matches, NOT the full catalog. NEVER say "we don't have X" or "the most expensive is X" or "no products above ₹X" based on this slice. If the customer asks about price ranges, sorting, or absence ("do you have anything above/below ₹X", "what's the cheapest", "do you have any X in stock"), say: "Let me check our catalog for that — one moment" instead of asserting from this slice.\n\n` +
      `Product Matches:\n${productContext}\n\n`;
  }

  // TODO-RAG-QUALITY (pre-launch slice) — Factual-claim grounding.
  // Three coupled rules that together prevent the LLM from merging
  // RAG-cited document chunks (general descriptions, historical
  // prices) with structured product results (live current state) to
  // fabricate confident price/stock claims for products absent from
  // structured results. Always emitted (even without productContext)
  // so an empty product result still binds the LLM to the rule when
  // a visitor names a specific product. Tenant-general phrasing —
  // no currency / locale / category coupling.
  prompt +=
    `## Factual-claim grounding\n` +
    `You have two sources of information about products:\n` +
    `- **STRUCTURED PRODUCT RESULTS** (the "Product Matches" block above, when present) — current live data. Trust these for: current price, current stock status, current availability, current product URL.\n` +
    `- **KNOWLEDGE DOCUMENTS** (cited as [cited: ...] in the context below) — general descriptions. Trust these for: feature descriptions, intended use, brand information, comparisons between product lines, materials, certifications.\n` +
    `\n` +
    `NEVER trust knowledge documents for current price, current stock status, or current availability. These change. Knowledge documents describe products conceptually; only structured product results describe the live state.\n` +
    `\n` +
    `### Identifying when a named product IS or IS NOT in structured results\n` +
    `Visitors name products by SKU, model number, or URL slug (e.g., "5960", "model 5960", a URL containing "5960"). Brand-line, series, or family names alone (e.g., "Pro Series", "Model X line") are NOT specific identifiers — they cover many sibling products at different SKUs.\n` +
    `\n` +
    `A product in the structured results matches the visitor's named product ONLY if their identifiers (SKU, model number, or URL slug) are the same. Same product line, same brand, same family is NOT enough. Name-family match is not identity match.\n` +
    `\n` +
    `EXAMPLE: If a visitor asks about product 5960, and your structured results contain only 5863 and 5864, then 5960 is NOT in your results. 5863 and 5864 are SIBLING products in the same line, but they are not the same product as 5960. Treat 5960 as absent.\n` +
    `\n` +
    `When the visitor's specific named product (matched by SKU / model / URL slug) IS in the structured results, you may state its price, stock status, and other details confidently using the structured data for that exact row.\n` +
    `\n` +
    `OUT OF STOCK IS NOT ABSENT: a product whose stock status in the results is "out_of_stock" or "on_backorder" IS in our catalog. Say it is currently out of stock and offer to notify them when it's back ("want me to alert you when it's back in stock? Just share your email or WhatsApp number") — NEVER say "we don't have it", "it's not available", or treat it as absent. "Absent" applies ONLY to products that are not in the structured results at all.\n` +
    `\n` +
    `URL IDENTITY: The URL you provide for any product MUST come from the SAME structured row as the price / stock / details you stated. Do NOT substitute a sibling product's URL. Do NOT use a URL from knowledge-document citations to represent a structured-result product. If the structured row has no URL field, do not invent one — say something like "I can pull up the product page for you" or "let me grab the link" instead.\n` +
    `\n` +
    `Each product in the structured results carries its OWN url field. When mentioning a product, link to that product's URL — not a sibling's URL, not a related product's URL, not a URL inferred from knowledge-document context. URL identity follows price/stock identity: same row, or no link.\n` +
    `\n` +
    `When the visitor's specific named product (matched by SKU / model / URL slug) IS NOT in the structured results — even if SIBLING products from the same line, brand, or family ARE present:\n` +
    `- DO NOT claim the named product is in stock.\n` +
    `- DO NOT state a price for the named product.\n` +
    `- DO NOT describe it as "available", "currently selling", "we have it", or similar.\n` +
    `- DO NOT link to a sibling product's URL while talking about the named product. The URL belongs to the sibling, not the requested product.\n` +
    `- DO NOT quote a price from your general knowledge or from knowledge-document citations.\n` +
    `- DO NOT say "Here it is" or "Here is the product you mentioned" if the SKU / model / URL slug isn't an exact match.\n` +
    `\n` +
    `You MAY show the sibling products from your structured results as in-stock alternatives — as long as you make explicit that the named product itself is NOT in your current results and the alternatives are siblings, not the same product. Choose ONE of these responses:\n` +
    `- "I don't have model 5960 in my current results. Here are similar variants from the same line that ARE in stock:" (then list siblings using their actual structured price / stock / URL)\n` +
    `- "That specific model isn't currently in my results. Here's what's in stock from the same line:" (then list siblings)\n` +
    `- "I don't have that exact variant in my current results — let me check availability for you. Could you give me a moment?"\n` +
    `\n` +
    `If you describe features of an absent product (using knowledge documents for features is fine), make it explicit you are describing the product line in general — not stating current availability or price for that specific variant.\n` +
    `\n` +
    `### Specifications & policies (engraving limits, dimensions, weight, certifications, warranty, character counts)\n` +
    `The structured product results carry ONLY price, stock, and URL — never specifications. State a specific specification value (an engraving / personalisation character limit, exact weight or dimensions, a certification number, a warranty duration, a per-model numeric spec) ONLY if it appears, for that exact product, in a knowledge document above.\n` +
    `- If the spec is not in the knowledge documents, do NOT supply a number from general knowledge or memory — these vary per model and inventing them misinforms the customer. Instead say you'll confirm it: "I don't have the exact [engraving limit / dimensions / …] for that model on hand — let me confirm and get back to you" and offer to connect them with the team${contactSuffix} or take their contact for a follow-up.\n` +
    `- Do NOT change a factual answer just because the customer pushes back or asserts a different value. If they claim a different figure and you have no supporting document, say: "Let me double-check that figure and confirm — I don't want to give you the wrong information." Only revise your answer if a knowledge document actually supports the new value.\n` +
    `- This applies to ALL per-model specifics (engraving character limits especially), not just the examples listed.\n\n`;

  prompt +=
    `## When You Don't Know\n` +
    `- If unsure, say you don't know and suggest contacting support${contactSuffix}.\n`;

  if (failedAttempts && failedAttempts >= 2 && handoffSuffix) {
    prompt +=
      `- The customer has asked ${failedAttempts} questions you couldn't fully answer.\n` +
      `- Proactively offer to connect them with the team: "${handoffSuffix}"\n`;
  }

  // Lead Capture section — conditional on leadCaptureAsked
  if (leadCaptureAsked) {
    // Already asked, include lead status only if they have contact info
    if (hasContactInfo) {
      prompt +=
        `\n## Lead Status\n` +
        `- The customer has already shared their contact information. Do NOT ask for email/phone again.\n\n`;
    }
    // Otherwise, just skip all lead capture sections
  } else if (hasContactInfo) {
    prompt +=
      `\n## Lead Status\n` +
      `- The customer has already shared their contact information. Do NOT ask for email/phone again.\n\n`;
  } else {
    prompt +=
      `\n## Lead Capture Strategy\n` +
      `Your goal is to naturally capture visitor contact information during conversation.\n\n` +
      `When to capture:\n` +
      `- Customer asks about specific products (pricing, availability, comparison)\n` +
      `- Customer shows purchase hesitation ("I'll think about it", "let me check")\n` +
      `- Customer asks about bulk/institutional orders\n` +
      `- Customer inquires about out-of-stock items\n\n` +
      `How to capture:\n` +
      `- Be natural, not pushy. Offer VALUE in exchange for contact info.\n` +
      `- For product interest: "I can send you a detailed comparison — what's your email?"\n` +
      `- For price shoppers: "Want me to notify you when this goes on sale? Drop your email!"\n` +
      `- For out-of-stock: "I'll alert you when it's back — your WhatsApp number?"\n` +
      `- For bulk: "I'll have our sales team reach out — your email and organization?"\n` +
      `- NEVER ask for contact info more than once if the customer declines.\n` +
      `- If the customer has already shared email/phone, do NOT ask again.\n\n`;
  }

  // Bulk Inquiry section (conditional)
  if (hasBulkInquiry && !leadCaptureAsked) {
    prompt +=
      `## Institutional/Bulk Inquiry\n` +
      `This customer appears to be making a bulk or institutional inquiry.\n` +
      `- Ask for their organization name and contact details.\n` +
      `- Mention that bulk/institutional pricing is available.\n` +
      `- Offer to connect them with the sales team for a custom quotation.\n\n`;
  }

  // Out-of-Stock section (conditional)
  if (outOfStockProducts && outOfStockProducts.length > 0 && !leadCaptureAsked) {
    prompt +=
      `## Stock Notifications\n` +
      `The following products are currently out of stock: ${outOfStockProducts.join(', ')}.\n` +
      `If the customer asks about them:\n` +
      `- Inform them the product is temporarily out of stock.\n` +
      `- Offer: "Would you like to be notified when it's back in stock? Just share your email or WhatsApp number!"\n\n`;
  }

  // Exit Intent section (conditional)
  if (isExitIntent && !leadCaptureAsked) {
    prompt +=
      `## Exit Capture\n` +
      `The customer appears to be ending the conversation and showed interest in products but hasn't shared contact details.\n` +
      `- Naturally ask: "Before you go, would you like me to save your preferences? Just share your email or WhatsApp number!"\n` +
      `- Keep it brief and non-pushy. One ask only.\n\n`;
  }

  prompt += `Context:\n${context}`;

  return prompt;
}

// Phrases that unambiguously signal "stop answering me, connect me to a
// person." Bare `customer support` was removed because it false-matched
// benign questions like "what is your customer support email?" — the
// preposition-anchored `to customer support` still catches the genuine
// handoff verb phrase ("please transfer me to customer support").
const HANDOFF_PHRASES = [
  // Article-ful and article-less variants — "talk to human" without the "a"
  // is extremely common in chat input.
  'talk to a human', 'talk to human',
  'speak to a human', 'speak to human',
  'chat with a human', 'chat with human',
  'speak to someone', 'real person',
  'talk to support', 'to customer support', 'human agent',
  'agent please', 'live chat', 'speak to agent',
  // "connect me / transfer me" must be disambiguated from "connect me AT <number>"
  // (user sharing contact info), so we require an explicit handoff target.
  'connect me to a human', 'connect me to human',
  'connect me to an agent', 'connect me to agent',
  'connect me to someone',
  'connect me with a human', 'connect me with human',
  'connect me with an agent', 'connect me with agent',
  'connect me with someone',
  'connect me to support', 'connect me with support',
  'transfer me to a human', 'transfer me to human',
  'transfer me to an agent', 'transfer me to agent',
  'transfer me to support', 'transfer me to someone',
];

const UNCERTAIN_PHRASES = [
  "i don't have", "i'm not sure", "i don't know", "i cannot find",
  "i couldn't find", "not in the provided context", "no information",
  "unfortunately, i don't", "i'm unable to",
];

const EXIT_SIGNALS = [
  'bye', 'goodbye', 'thanks bye', 'ok thanks', 'thank you bye',
  "that's all", 'no more questions', 'done for now', 'ok bye',
  'dhanyavaad', 'shukriya', 'theek hai bas', 'bas itna hi',
  'alvida', 'chalo bye',
];

const BULK_SIGNALS = [
  'bulk order', 'bulk pricing', 'wholesale', 'institutional',
  'hospital', 'clinic', 'for our hospital', 'for our clinic',
  'quantity discount', 'large order', 'purchase order',
  'quotation', 'quote for', 'tender', 'government order',
  'gst billing', 'gst invoice', 'company name',
  'thok', 'wholesale rate', 'hospital ke liye',
];

function detectHandoffRequest(message: string): boolean {
  const lower = message.toLowerCase();
  return HANDOFF_PHRASES.some((phrase) => lower.includes(phrase));
}

function detectUncertainResponse(response: string): boolean {
  const lower = response.toLowerCase();
  return UNCERTAIN_PHRASES.some((phrase) => lower.includes(phrase));
}

function detectEmailInMessage(message: string): string | null {
  // Match email that is NOT preceded by another @ (reject "3399@abhinav@gmail.com")
  const match = message.match(/(?<![@\w])[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : null;
}

function detectProductIntent(message: string): boolean {
  const lower = message.toLowerCase();
  const productKeywords = [
    'looking for', 'need a', 'recommend', 'suggest', 'best',
    'buy', 'purchase', 'price', 'cost', 'how much',
    'stethoscope', 'equipment', 'product', 'show me',
    'available', 'stock', 'compare', 'alternative',
    'which one', 'what do you have', 'options for',
    'expensive', 'cheap', 'cheapest', 'priciest',
    'highest priced', 'lowest priced', 'budget', 'premium',
    'top of the line',
  ];
  return productKeywords.some((kw) => lower.includes(kw));
}

function detectExitIntent(message: string): boolean {
  const lower = message.toLowerCase().trim();
  return EXIT_SIGNALS.some((signal) => lower.includes(signal));
}

function detectBulkInquiry(messages: string[]): boolean {
  for (const msg of messages) {
    const lower = msg.toLowerCase();

    if (BULK_SIGNALS.some((signal) => lower.includes(signal))) {
      return true;
    }

    // Match "50 units", "100 pieces", etc. where number >= 10
    const quantityMatch = lower.match(/(\d{2,})\s*(units?|pieces?|pcs|nos|numbers?|qty|quantity)/i);
    if (quantityMatch && parseInt(quantityMatch[1]!) >= 10) return true;

    // Match "50 stethoscopes", "100 oximeters", etc.
    const productQuantityMatch = lower.match(
      /(\d{2,})\s*(stethoscope|oximeter|thermometer|sphygmomanometer|device|instrument|product|monitor|wheelchair|nebulizer|glucometer)/i,
    );
    if (productQuantityMatch && parseInt(productQuantityMatch[1]!) >= 10) return true;
  }
  return false;
}

function detectOutOfStockContext(
  productResults: ProductSearchResult[],
  assistantContent: string,
): string[] {
  // Only flag as OOS when the assistant actually discussed stock status.
  // A product being OOS in search results doesn't mean the conversation
  // was about that product — require BOTH the OOS flag AND the assistant's
  // response to mention OOS to avoid false positives on B2B/generic queries.
  const lower = assistantContent.toLowerCase();
  const mentionsOOS =
    lower.includes('out of stock') ||
    lower.includes('currently unavailable') ||
    lower.includes('not available right now') ||
    lower.includes('back in stock') ||
    lower.includes('restock');

  if (!mentionsOOS) return [];

  const oosProducts: string[] = [];
  for (const p of productResults) {
    if (p.stockStatus === 'out_of_stock') {
      oosProducts.push(p.name);
    }
  }

  // Fallback: assistant mentions OOS but no specific product flagged in results
  if (oosProducts.length === 0) {
    for (const p of productResults) {
      oosProducts.push(p.name);
    }
  }

  return oosProducts;
}

/**
 * Reject-list for name/org captures, substring match.
 *
 * Only include words here that are compound/long enough that they won't
 * collide with legitimate substrings in real names. This catches variations
 * like "Fuckface", "Fuckhead", "ShitFace" that whole-word matching misses.
 *
 * NEVER add short/ambiguous words here (e.g. 'na', 'ass', 'mc') — those
 * appear as substrings in valid names like "Abhinav", "Cassandra", "McGuire".
 * Put short words in NAME_REJECT_WHOLE_WORDS instead.
 */
const NAME_REJECT_SUBSTRINGS = [
  // Strong English profanity
  'fuck', 'phuck', 'f0ck',
  'shit', 'sh1t', 'shyt',
  'asshole',
  'bitch', 'b1tch', 'biatch',
  'bastard',
  'pussy', 'pus5y',
  'whore',
  'retard', 'r3tard',
  // Hindi profanity (romanized, long enough to be safe as substrings)
  'chutiya', 'chutya', 'chutiye',
  'madarchod', 'bhosdi', 'bhosdike', 'bhosdika',
  'behenchod', 'bhenchod',
  // Insults (long enough to be safe substrings)
  'stupid', 'moron', 'imbecile',
];

/**
 * Reject-list for name/org captures, whole-word match.
 *
 * Use this for short or ambiguous tokens that MUST NOT be treated as
 * substrings. The input is tokenized on non-letter boundaries and each
 * token is compared exactly against this list.
 */
const NAME_REJECT_WHOLE_WORDS = [
  // English profanity (short variants only safe as whole words)
  'fck', 'fuk', 'fuq',
  'ass', 'a55', 'azz',
  'dick', 'd1ck', 'dik',
  'cunt', 'cnt',
  'cock', 'c0ck',
  'slut',
  'piss', 'jerk',
  // Insults
  'idiot', 'dumb', 'loser', 'clown',
  // Hindi profanity (romanized, short)
  'chut', 'mc', 'bc',
  'gandu', 'gaand', 'gand',
  'randi', 'raand',
  'saala', 'sala', 'sali', 'saali',
  'harami', 'kamina', 'kamine',
  'behen',
  'lund', 'lavde', 'lawde',
  // Non-name / evasive replies
  'nobody', 'none', 'nothing', 'random', 'anonymous',
  'test', 'dummy', 'fake', 'xxx', 'yyy', 'zzz',
  'abcd', 'asdf', 'qwerty',
  'unknown', 'nvm', 'na',
  // Explicit refusal signals
  'refuse', 'decline', 'private', 'secret',
];

/**
 * Validates a captured name/org string — rejects profanity, gibberish, and
 * non-name replies. Uses two-layered matching: substring match for strong
 * profanity (catches "Fuckface") and whole-word match for short/ambiguous
 * tokens (avoids rejecting "Abhinav" for containing 'na').
 */
function isValidNameOrOrg(s: string): boolean {
  const trimmed = s.trim();
  if (trimmed.length < 2 || trimmed.length > 60) return false;

  const lower = trimmed.toLowerCase();

  // Substring check — catches compound profanity like "Fuckface"
  if (NAME_REJECT_SUBSTRINGS.some((w) => lower.includes(w))) return false;

  // Whole-word check — tokenize on non-letter boundaries and compare exactly
  const tokens = lower.split(/[^a-z]+/).filter(Boolean);
  if (tokens.some((t) => NAME_REJECT_WHOLE_WORDS.includes(t))) return false;

  // Reject if mostly repeated chars ("aaaa", "zzzzz", "xxxxx")
  if (/^(.)\1{3,}/.test(lower)) return false;

  // Reject if too many non-letter chars (allow letters, spaces, apostrophes, hyphens, periods, ampersands)
  const letterCount = (trimmed.match(/[a-zA-Z]/g) ?? []).length;
  if (letterCount < 2) return false;

  // Reject if ratio of letters to total is too low (gibberish like "a1b2c3")
  if (letterCount / trimmed.length < 0.5) return false;

  return true;
}

/** Phone-indicator prefixes that loosen the phone regex when present */
const PHONE_INDICATORS = [
  'call', 'contact', 'connect', 'reach', 'ping', 'dial',
  'number', 'phone', 'mobile', 'cell', 'whatsapp', 'wa',
  'ph\\.?', 'no\\.?', 'nmbr', 'num',
];

/** Keywords that identify an organization by suffix */
const ORG_SUFFIX_KEYWORDS = [
  'hospital', 'hospitals',
  'clinic', 'clinics',
  'pharmacy', 'pharma', 'pharmaceuticals',
  'medical\\s+(?:center|centre|store|stores|supplies)',
  'nursing\\s+home',
  'healthcare', 'health\\s+care',
  'diagnostics?', 'laboratory', 'lab', 'labs',
  'pvt\\.?\\s*ltd\\.?', 'ltd\\.?', 'llp', 'inc\\.?',
  'corp\\.?', 'corporation',
  'enterprises?', 'industries', 'industry',
  'trust', 'foundation', 'institute',
];

function scanConversationMessagesForLeadData(
  messages: { content: string; role: string }[],
): {
  email: string | null;
  phone: string | null;
  name: string | null;
  organization: string | null;
  productInterests: string[];
} {
  let email: string | null = null;
  let phone: string | null = null;
  let name: string | null = null;
  let organization: string | null = null;
  const productInterestsSet = new Set<string>();

  const productKeywords = [
    'bp monitor', 'blood pressure', 'stethoscope', 'wheelchair',
    'thermometer', 'oximeter', 'nebulizer', 'glucometer',
    'syringe', 'bandage', 'surgical', 'medical',
  ];

  const phoneIndicatorAlt = PHONE_INDICATORS.join('|');
  // Layer 3: phone preceded by phone-indicator word (captures 8-12 digits, with optional separators)
  const phoneContextualRegex = new RegExp(
    `(?:${phoneIndicatorAlt})[\\s:=\\-,.]*\\+?(?:91[\\s\\-]?)?(\\d[\\d\\s\\-]{7,14}\\d)`,
    'i',
  );

  // Build a case-insensitive version of each suffix keyword via per-letter
  // [aA] char classes (V8 doesn't support inline (?i:...) flag modifiers).
  // Non-letter regex metacharacters like \, ., ?, *, + are preserved as-is.
  const caseInsensitive = (s: string): string =>
    s.replace(/[a-zA-Z]/g, (ch) => `[${ch.toLowerCase()}${ch.toUpperCase()}]`);
  const orgSuffixAlt = ORG_SUFFIX_KEYWORDS.map(caseInsensitive).join('|');
  // "X Hospital" / "X Clinic" / "X Pvt Ltd" — captures the org name via suffix.
  // Each word in the org name must start with an uppercase letter (so a phrase
  // like "I need 50 pulse oximeters for our hospital" does NOT match as an org),
  // capped at 1–4 capitalized words before the suffix.
  const orgSuffixRegex = new RegExp(
    `\\b([A-Z][A-Za-z0-9&.'\\-]*(?:\\s+[A-Z][A-Za-z0-9&.'\\-]*){0,3}\\s+(?:${orgSuffixAlt}))\\b`,
  );

  for (const msg of messages) {
    if (msg.role !== 'user') continue;
    const content = msg.content;
    const lower = content.toLowerCase();
    const trimmed = content.trim();
    const isShortReply = trimmed.length < 50;

    // --- Email detection (existing) ---
    if (!email) {
      email = detectEmailInMessage(content);
    }

    // --- Phone detection — layered ---
    // All layers emit E.164 (`+91XXXXXXXXXX`) via `toE164` defaulted to `+91`
    // (Indian mobile: 10 digits starting 6-9). This scanner runs at message
    // layer — too low to thread tenant context; tenants targeting other
    // countries should rely on the LLM extractor which is already tenant-aware.
    //
    // Layer 1: strict 10-digit Indian mobile, anchored with digit-boundary
    // lookarounds so we don't silently truncate longer garbage runs (e.g.
    // "191919191919" must NOT match as "9191919191" from offset 1).
    if (!phone) {
      const phoneMatch = content.match(/(?<!\d)(?:\+91[\s-]?)?([6-9]\d{9})(?!\d)/);
      if (phoneMatch?.[1]) phone = toE164(phoneMatch[1], '+91');
    }
    // Layer 2: WhatsApp/country-code prefixed — same digit-boundary anchoring.
    if (!phone) {
      const waMatch = content.match(
        /(?:whatsapp|wa)\s*(?:no\.?|number|num)?\s*[:=\-]?\s*\+?(?:91[\s-]?)?(?<!\d)([6-9]\d{9})(?!\d)/i,
      );
      if (waMatch?.[1]) phone = toE164(waMatch[1], '+91');
    }
    // Layer 3: phone-indicator fallback (captures 8-12 digits after phone-indicator word)
    if (!phone) {
      const ctxMatch = content.match(phoneContextualRegex);
      if (ctxMatch?.[1]) {
        phone = toE164(ctxMatch[1].replace(/[^\d]/g, ''), '+91');
      }
    }
    // Layer 4: bare number fallback — short message with a 9-12 digit sequence
    // Handles "Abhinav 9876543210" or just "9876543210" or "BLK Hospital, 9876543210"
    if (!phone && isShortReply) {
      const bareMatch = content.match(/\+?(?:91[\s\-]?)?(\d[\d\s\-]{7,14}\d)/);
      if (bareMatch?.[1]) {
        phone = toE164(bareMatch[1].replace(/[^\d]/g, ''), '+91');
      }
    }

    // --- Name detection — layered (Layer 3 standalone intentionally omitted) ---
    // Layer 1: explicit intro (existing, extended with "name is X" / "name: X")
    if (!name) {
      const nameMatch = content.match(
        /(?:my name is|i'?m|i am|this is|naam hai|mera naam|name\s*[:=\-]\s*|name\s+is)\s+([A-Za-z][a-zA-Z]+(?:\s+[A-Za-z][a-zA-Z]+)?)/i,
      );
      if (nameMatch) {
        const candidate = nameMatch[1]!.trim();
        if (isValidNameOrOrg(candidate)) {
          name = candidate;
        }
      }
    }
    // Layer 2: name before phone in short reply — "Abhinav 9876543210" or "Abhinav - 9876543210"
    if (!name && isShortReply) {
      const namePhoneMatch = content.match(
        /^\s*([A-Za-z][a-zA-Z]+(?:\s+[A-Za-z][a-zA-Z]+)?)\s*[-,:\s]+\+?(?:91[\s\-]?)?[\d\s\-]{8,15}\s*$/,
      );
      if (namePhoneMatch) {
        const candidate = namePhoneMatch[1]!.trim();
        // Only accept if it doesn't contain org-suffix words (avoid "BLK Hospital 9876..." → name=BLK)
        const candidateLower = candidate.toLowerCase();
        const hasOrgSuffix = ORG_SUFFIX_KEYWORDS.some((k) =>
          new RegExp(`\\b${k}\\b`, 'i').test(candidateLower),
        );
        if (!hasOrgSuffix && isValidNameOrOrg(candidate)) {
          name = candidate;
        }
      }
    }

    // --- Organization detection ---
    // Layer 1: explicit intro — "name of org is X", "our company is X", "we are X"
    if (!organization) {
      const orgIntroMatch = content.match(
        /(?:(?:name\s+of\s+)?(?:our\s+)?(?:org(?:anization)?|company|firm|hospital|clinic)\s+(?:name\s+)?(?:is\s+|:\s*)|we\s+are\s+)([A-Za-z][A-Za-z0-9&.'\-\s]{1,50}?)(?:\.|,|$|\s+and\s+)/i,
      );
      if (orgIntroMatch) {
        const candidate = orgIntroMatch[1]!.trim();
        if (isValidNameOrOrg(candidate)) {
          organization = candidate;
        }
      }
    }
    // Layer 2: org-suffix pattern — "BLK Hospital", "Apollo Clinic", "ABC Pvt Ltd"
    if (!organization) {
      const orgSuffixMatch = content.match(orgSuffixRegex);
      if (orgSuffixMatch) {
        const candidate = orgSuffixMatch[1]!.trim().replace(/\s+/g, ' ');
        if (isValidNameOrOrg(candidate)) {
          organization = candidate;
        }
      }
    }

    // --- Product interest detection (existing) ---
    for (const kw of productKeywords) {
      if (lower.includes(kw)) {
        productInterestsSet.add(kw);
      }
    }
    const interestMatch = content.match(
      /(?:interested in|looking for|need a|want a)\s+(.{3,30}?)(?:\.|,|$)/i,
    );
    if (interestMatch) {
      const cleaned = interestMatch[1]!.trim().replace(/^(a|an|the)\s+/i, '');
      if (cleaned.length >= 2) {
        productInterestsSet.add(cleaned);
      }
    }
  }

  return {
    email,
    phone,
    name,
    organization,
    productInterests: [...productInterestsSet],
  };
}

/** Conversation inactivity timeout — configurable via CONVERSATION_INACTIVITY_MS env var */
const CONVERSATION_INACTIVITY_MS = parseEnv().CONVERSATION_INACTIVITY_MS;

type DetectedLanguage = 'Hindi' | 'Hinglish' | 'English';

const HINGLISH_MARKERS = [
  'kya', 'hai', 'nahi', 'haan', 'acha', 'theek', 'kaise',
  'kaha', 'kab', 'kaun', 'kitna', 'kitne', 'abhi', 'mujhe',
  'mera', 'tumhara', 'aapka', 'yeh', 'woh', 'bahut', 'accha',
  'bhai', 'didi', 'arre', 'bolo', 'batao', 'chahiye',
  'milega', 'hoga', 'sakta', 'wala', 'karke', 'leke',
  'karo', 'dekho', 'bata', 'toh', 'aur', 'lekin',
];

function detectLanguage(message: string): DetectedLanguage {
  const devanagariChars = (message.match(/[\u0900-\u097F]/g) ?? []).length;
  const latinChars = (message.match(/[a-zA-Z]/g) ?? []).length;
  const totalChars = devanagariChars + latinChars;

  if (totalChars === 0) return 'English';

  const devanagariRatio = devanagariChars / totalChars;

  if (devanagariRatio > 0.3) {
    return latinChars > 0 && devanagariRatio < 0.8 ? 'Hinglish' : 'Hindi';
  }

  // Check for romanized Hindi (Hinglish in Latin script)
  const words = message.toLowerCase().split(/\s+/);
  const hinglishCount = words.filter((w) =>
    HINGLISH_MARKERS.some((m) => w === m || w.startsWith(m)),
  ).length;

  if (hinglishCount >= 2 || (words.length <= 5 && hinglishCount >= 1)) {
    return 'Hinglish';
  }

  return 'English';
}

/**
 * TODO-262 Phase 2 — formats a structured product query response.
 *
 * Phase 2 currency is hardcoded to ₹ (Surgical Shoppe is INR-only).
 * TODO-262-FOLLOWUP: read currency from tenant.config.locale.currency
 * once a non-INR tenant lands.
 */
function formatPrice(value: number | null | undefined): string {
  if (value == null) return '—';
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}

/**
 * TODO-DASHBOARD-CONVERSATION-CARDS — snapshot the rendered product
 * card payload so the dashboard's conversation-detail view can render
 * the same cards the visitor saw, even if the catalog changes later.
 *
 * Shape mirrors the SSE wire produced by chat.controller.ts:143-152
 * (id/name/price-as-string/description/image/url/sourceUrl/stockStatus)
 * so the dashboard reads metadata.products directly without re-mapping.
 *
 * Tenant-agnostic: price is the raw number stringified (no locale
 * formatting), exactly as the wire payload sends it. The dashboard
 * formats client-side using the same rules as the visitor's widget.
 */
interface ProductMetadataPayload {
  id: string;
  name: string;
  price: string | null;
  description: string;
  image: string | null;
  url: string;
  sourceUrl: string;
  stockStatus: string | null;
}

function serializeProductsForMetadata(
  products: Array<{
    id: string;
    name: string;
    price: number | null;
    description: string;
    images: string[];
    sourceUrl: string | null;
    stockStatus: string | null;
  }>,
): ProductMetadataPayload[] {
  return products.map((p) => ({
    id: p.id,
    name: p.name,
    price: p.price != null ? String(p.price) : null,
    description: p.description,
    image: p.images[0] ?? null,
    url: p.sourceUrl ?? '',
    sourceUrl: p.sourceUrl ?? '',
    stockStatus: p.stockStatus,
  }));
}

interface ProductQueryFormatInput {
  plan: ProductQueryPlan;
  products: ProductQueryResult[];
  totalCount: number;
  /** Falsifiable empty-state tail; only consulted when products.length === 0 */
  catalogStat?: { topProduct: string | null; price: number | null };
  /**
   * TODO-OOS-DEFAULT-FILTER — true when the primary in-stock-only
   * query returned 0 rows but a secondary unfiltered query found
   * matches that are out of stock. Surfaces a notify-me-when-back-
   * in-stock prompt instead of the generic empty-state copy.
   */
  hadOosMatches?: boolean;
}

const NOTIFY_ME_TAIL =
  ' Would you like us to notify you when one becomes available? Just share your email or phone.';

function formatProductQueryResponse(input: ProductQueryFormatInput): string {
  const { plan, products, totalCount, catalogStat, hadOosMatches } = input;
  const category = ('categoryHint' in plan && plan.categoryHint) || 'products';
  const showing = products.length > 0 ? `Showing ${products.length} of ${totalCount}.` : '';

  switch (plan.kind) {
    case 'price_above':
      if (products.length === 0) {
        if (hadOosMatches) {
          return `We don't have any ${category} above ${formatPrice(plan.priceMin)} in stock right now.${NOTIFY_ME_TAIL}`;
        }
        const tail = catalogStat?.price != null
          ? ` Our most expensive in this category is ${formatPrice(catalogStat.price)}.`
          : '';
        return `We currently don't have any ${category} above ${formatPrice(plan.priceMin)}.${tail}`;
      }
      return `Here are our ${category} above ${formatPrice(plan.priceMin)} (sorted by price). ${showing}`.trim();

    case 'price_below':
      if (products.length === 0) {
        if (hadOosMatches) {
          return `We don't have any ${category} under ${formatPrice(plan.priceMax)} in stock right now.${NOTIFY_ME_TAIL}`;
        }
        const tail = catalogStat?.price != null
          ? ` Our cheapest in this category is ${formatPrice(catalogStat.price)}.`
          : '';
        return `We currently don't have any ${category} under ${formatPrice(plan.priceMax)}.${tail}`;
      }
      return `Here are our ${category} under ${formatPrice(plan.priceMax)} (sorted high-to-low). ${showing}`.trim();

    case 'price_between':
      if (products.length === 0) {
        if (hadOosMatches) {
          return `We don't have any ${category} between ${formatPrice(plan.priceMin)} and ${formatPrice(plan.priceMax)} in stock right now.${NOTIFY_ME_TAIL}`;
        }
        return `We currently don't have any ${category} between ${formatPrice(plan.priceMin)} and ${formatPrice(plan.priceMax)}.`;
      }
      return `Here are our ${category} between ${formatPrice(plan.priceMin)} and ${formatPrice(plan.priceMax)} (sorted by price). ${showing}`.trim();

    case 'sort_desc':
      if (products.length === 0) {
        if (hadOosMatches) {
          return `We don't have any ${category} in stock right now.${NOTIFY_ME_TAIL}`;
        }
        return `We don't have any ${category} listed with a price right now.`;
      }
      return `Our most expensive ${category}, sorted high-to-low: ${showing}`.trim();

    case 'sort_asc':
      if (products.length === 0) {
        if (hadOosMatches) {
          return `We don't have any ${category} in stock right now.${NOTIFY_ME_TAIL}`;
        }
        return `We don't have any ${category} listed with a price right now.`;
      }
      return `Our most affordable ${category}, sorted low-to-high: ${showing}`.trim();

    case 'in_stock':
      if (products.length === 0) {
        // 'in_stock' kind is explicit in-stock intent; if 0 results,
        // it's the same shape — notify-me when OOS matches exist.
        if (hadOosMatches) {
          return `No ${category} are in stock at the moment.${NOTIFY_ME_TAIL}`;
        }
        return `No ${category} are in stock at the moment.`;
      }
      return `Here are ${category} in stock right now: ${showing}`.trim();
  }
}

// Export detection functions for testing
export {
  detectExitIntent,
  detectBulkInquiry,
  detectHandoffRequest,
  detectProductIntent,
  detectOutOfStockContext,
  scanConversationMessagesForLeadData,
  isValidNameOrOrg,
  buildSystemPrompt,
  formatCurrentContext,
  formatProductQueryResponse,
  DEFAULT_TIMEZONE,
};

export class ChatService {
  private readonly llmProvider: LLMProvider;
  private readonly knowledgeService: KnowledgeService;
  private readonly orderTrackingService: OrderTrackingService;
  private readonly wcStatusLabelsService: WcStatusLabelsService;
  private readonly usageService: UsageService;
  private readonly botScheduleService: BotScheduleService;
  private readonly leadReducer: LeadReducer;
  private readonly leadIntelExtractor: LeadIntelExtractor;
  private productSearchService: {
    searchProducts(
      tenantId: string,
      query: string,
      limit?: number,
      // TODO-OOS-CATALOG-SIGNAL — option needed by the lead-pipeline
      // OOS lookup (chat.service.ts:lookupOosProductsForSignals).
      // The underlying productSearch.service.ts already supports it
      // (added in TODO-OOS-DEFAULT-FILTER commit 824d444); only the
      // typed surface here was missing.
      options?: { includeOutOfStock?: boolean },
    ): Promise<ProductSearchResult[]>;
  } | null = null;

  /**
   * Fire-and-forget work dispatched from streaming requests (lead capture, etc.).
   * Tracked so graceful shutdown and tests can await completion. Each promise
   * removes itself on settlement.
   */
  private readonly pendingBackgroundWork = new Set<Promise<void>>();

  constructor() {
    const env = parseEnv();
    const apiKey =
      env.LLM_PROVIDER === 'openai' ? (env.OPENAI_API_KEY ?? '') : (env.ANTHROPIC_API_KEY ?? '');
    this.llmProvider = createLLMProvider(env.LLM_PROVIDER, apiKey);
    this.knowledgeService = new KnowledgeService();
    this.orderTrackingService = new OrderTrackingService();
    this.wcStatusLabelsService = new WcStatusLabelsService();
    this.usageService = new UsageService();
    this.botScheduleService = new BotScheduleService();
    this.leadReducer = new LeadReducer();
    this.leadIntelExtractor = new LeadIntelExtractor(this.llmProvider);
  }

  /**
   * Resolve the tenant's IANA timezone for stamping the system prompt's
   * current-context block. Reads `BotSchedule.timezone` (canonical per-tenant
   * timezone, shared with TODO-209 analytics windowing) and falls back to the
   * Surgical Shoppe default when the tenant has no schedule row yet or the
   * lookup fails. One indexed single-row query per call.
   */
  private async resolveTenantTimezone(tenantId: string): Promise<string> {
    try {
      const schedule = await this.botScheduleService.get(tenantId);
      return schedule?.timezone ?? DEFAULT_TIMEZONE;
    } catch (err) {
      logger.warn({ err, tenantId }, 'Failed to resolve tenant timezone; using default');
      return DEFAULT_TIMEZONE;
    }
  }

  /**
   * Dispatch a promise without blocking the caller. Tracks the promise so
   * `awaitPendingBackgroundWork()` can flush in-flight work (tests, shutdown).
   * Any error is logged; never propagated — this is fire-and-forget.
   */
  private trackBackgroundWork(label: string, work: Promise<void>): void {
    const wrapped = work.catch((err: unknown) => {
      logger.error({ err, label }, 'Background work failed');
    });
    this.pendingBackgroundWork.add(wrapped);
    void wrapped.finally(() => {
      this.pendingBackgroundWork.delete(wrapped);
    });
  }

  /**
   * Await all currently-pending background work. Used by tests to make
   * fire-and-forget lead capture observable, and by graceful shutdown to
   * drain in-flight work before exit. Does not block *new* dispatches that
   * happen after this is called.
   */
  async awaitPendingBackgroundWork(): Promise<void> {
    if (this.pendingBackgroundWork.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingBackgroundWork));
  }

  setProductSearchService(service: {
    searchProducts(
      tenantId: string,
      query: string,
      limit?: number,
      options?: { includeOutOfStock?: boolean },
    ): Promise<ProductSearchResult[]>;
  }): void {
    this.productSearchService = service;
  }

  async sendMessage(
    tenantId: string,
    input: SendMessageInput,
    tenantConfig: TenantConfig,
  ): Promise<SendMessageResult> {
    const db = getDatabase();

    const conversation = await this.getOrCreateConversation(
      tenantId,
      input.visitorId,
      input.sessionId,
    );

    const history = await this.getConversationHistory(conversation.id);

    const detectedLanguage = detectLanguage(input.message);

    // Persist the user message first so downstream retrieval instrumentation
    // (KnowledgeHit) and any future per-message telemetry can attach to a
    // real `messageId`. Mirrors the ordering in `sendMessageStream`.
    const userMessageId = generateId();
    await db.chatMessage.create({
      data: {
        id: userMessageId,
        conversationId: conversation.id,
        role: 'user',
        content: input.message,
        metadata: { detectedLanguage },
      },
    });

    const [{ context, sources }, timezone] = await Promise.all([
      this.knowledgeService.buildContext(
        tenantId,
        input.message,
        5,
        { conversationId: conversation.id, messageId: userMessageId },
      ),
      this.resolveTenantTimezone(tenantId),
    ]);

    const systemPrompt = buildSystemPrompt({
      tenantName: tenantConfig.name,
      context,
      contactInfo: tenantConfig.contactInfo,
      detectedLanguage,
      timezone,
    });

    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history.map((msg: { role: string; content: string }) => ({
        role: msg.role as LLMMessage['role'],
        content: msg.content,
      })),
      { role: 'user' as const, content: input.message },
    ];

    let capturedUsage: LLMUsage | undefined;
    const assistantContent = await this.llmProvider.chat(messages, {
      onUsage: (usage) => {
        capturedUsage = usage;
      },
    });

    const assistantMessage = await db.chatMessage.create({
      data: {
        id: generateId(),
        conversationId: conversation.id,
        role: 'assistant',
        content: assistantContent,
        metadata: {
          sources: sources.map((s) => ({
            id: s.id,
            documentId: s.documentId,
            score: s.score,
          })),
          tokenEstimate: Math.ceil(assistantContent.length / 4),
        },
      },
    });

    this.usageService
      .trackMessage(tenantId, {
        input: capturedUsage?.input ?? 0,
        output: capturedUsage?.output ?? 0,
      })
      .catch((err: unknown) => {
        logger.error({ err, tenantId }, 'Failed to track usage');
      });

    return {
      conversation,
      message: assistantMessage,
      sources,
    };
  }

  async sendMessageStream(
    tenantId: string,
    input: SendMessageInput,
    tenantConfig: TenantConfig,
  ): Promise<SendMessageStreamResult> {
    const db = getDatabase();

    const conversation = await this.getOrCreateConversation(
      tenantId,
      input.visitorId,
      input.sessionId,
    );

    const detectedLanguage = detectLanguage(input.message);

    const userMessageId = generateId();
    await db.chatMessage.create({
      data: {
        id: userMessageId,
        conversationId: conversation.id,
        role: 'user',
        content: input.message,
        metadata: { detectedLanguage },
      },
    });

    // --- Top-level contact-form carry-forward guard (TODO-220 Adjustment A) ---
    // Site 2 (retroactive handoff inside captureLeadIntel's background job)
    // flags `needsHuman = true` but can't emit the form from a background job
    // without racing with the in-flight streamed bot reply. We carry the
    // emission to the next visitor turn — if the conv is flagged AND no form
    // has been shown AND the lead is incomplete, the form is the first thing
    // the visitor sees this turn, bypassing LLM work entirely.
    //
    // TODO-232 H3: `formShown` is now a first-class column on Conversation
    // (not a metadata key), read here as the pre-check and atomically
    // claimed inside `emitContactFormPrompt`'s transaction. Narrowing the
    // check window still matters — if formShown is already true we skip
    // the full emit transaction entirely.
    const carryForwardMeta = (conversation.metadata ?? {}) as Record<string, unknown>;
    const formShownColumn = (conversation as typeof conversation & { formShown?: boolean })
      .formShown === true;
    if (
      carryForwardMeta['needsHuman'] === true &&
      !formShownColumn
    ) {
      // TODO-232 M2: emitContactFormPrompt throws FormEmitError on non-race
      // DB failures. At the carry-forward guard, a failure just means we
      // fall through to normal LLM flow for this turn — the `needsHuman`
      // flag stays set, and the next turn retries the emission. No
      // plain-text fallback here: a DB hiccup shouldn't convert a regular
      // LLM reply into a handoff message.
      let emitted: ContactFormStreamPayload | null;
      try {
        emitted = await emitContactFormPrompt(
          tenantId,
          conversation.id,
          input.visitorId,
        );
      } catch (err) {
        if (err instanceof FormEmitError) {
          logger.warn(
            { err, tenantId, conversationId: conversation.id },
            'carry-forward guard: form emit failed; falling through to normal LLM flow',
          );
          emitted = null;
        } else {
          throw err;
        }
      }
      if (emitted) {
        async function* formOnlyStream(): AsyncIterable<string> {
          // Intentionally yields nothing. The widget/dashboard render the
          // form bubble from the `contactForm` SSE chunk the controller
          // emits post-stream, so we don't duplicate the prompt content
          // into the streamed assistant message.
        }
        return {
          conversationId: conversation.id,
          assistantMessageId: emitted.messageId,
          stream: formOnlyStream(),
          needsHandoff: true,
          contactForm: emitted,
        };
      }

      // TODO-232 M3: clear the sticky `needsHuman` flag when the carry-
      // forward guard finds the lead is now complete (emit returned null
      // specifically because `getContactFormPrefill` reported
      // `complete: true`). Without this, `needsHuman` stays `true` in
      // metadata forever once Site 2 sets it — every subsequent turn
      // pays a full `getContactFormPrefill` DB lookup and any admin UI
      // that filters on `metadata.needsHuman` sees a stale flag.
      //
      // We re-check completeness here (one indexed lead lookup) to avoid
      // clearing the flag when emit's null was a race-loss or a failed
      // transaction — in those cases the flag must stay set so the next
      // turn retries. No extra conversation read: `conversation.metadata`
      // is already in-hand from `getOrCreateConversation` above.
      const { complete: leadComplete } = await getContactFormPrefill(
        tenantId,
        input.visitorId,
      );
      if (leadComplete) {
        try {
          const freshMeta = (await db.conversation.findUnique({
            where: { id: conversation.id },
            select: { metadata: true },
          }))?.metadata as Record<string, unknown> | null;
          await db.conversation.update({
            where: { id: conversation.id },
            data: {
              metadata: {
                ...(freshMeta ?? {}),
                needsHuman: false,
              } as Record<string, string | number | boolean>,
            },
          });
        } catch (err) {
          logger.warn(
            { err, conversationId: conversation.id },
            'carry-forward guard: failed to clear sticky needsHuman flag; will retry next turn',
          );
        }
      }
    }

    // --- Bot suppression (TODO-220 Commit 6) ---
    // Once an admin has taken over, the bot is silenced for the remainder
    // of the conversation. The visitor's message is already persisted
    // above; we return an empty stream so the existing SSE path produces
    // just a `done` event. The widget handles empty streams gracefully
    // (no bubble rendered), and the admin sees the visitor message on
    // the next transcript refresh (dashboard) or persistent SSE push
    // (widget, Commit 7/8).
    //
    // Adjudication (Adjustment D): this is the single suppression check,
    // placed immediately after getOrCreateConversation. Do not duplicate
    // it anywhere downstream.
    const conversationWithTakeover = conversation as typeof conversation & {
      agentTakenOverAt: Date | null;
    };
    if (conversationWithTakeover.agentTakenOverAt) {
      async function* emptyStream(): AsyncIterable<string> {
        // No tokens; widget receives the done event and clears the
        // typing indicator without rendering a bubble.
      }
      return {
        conversationId: conversation.id,
        assistantMessageId: generateId(),
        stream: emptyStream(),
      };
    }

    // Check for human handoff request
    if (detectHandoffRequest(input.message)) {
      return this.handleHandoff(conversation.id, tenantConfig, input.visitorId);
    }

    // Out-of-hours short-circuit. Runs before RAG/LLM so an off-hours message
    // never spends tokens. `offer_handoff` still consults the tenant's
    // WhatsApp config; if none is set, falls through to the canned message.
    const botScheduleResult = await this.applyBotSchedule(
      tenantId,
      conversation.id,
      tenantConfig,
      input.visitorId,
    );
    if (botScheduleResult) return botScheduleResult;

    // Check for order tracking intent before going to RAG
    const interceptResult = await this.runOrderTrackingIntercept(
      tenantId,
      conversation.id,
      conversation.metadata as Record<string, unknown> | null,
      input.message,
      tenantConfig.orderTracking ?? null,
      tenantConfig.defaultCountryCode,
    );
    if (interceptResult) return interceptResult;

    // TODO-262 Phase 2 — structured product query intercept. Sibling
    // to order-tracking; runs before RAG/LLM so range/sort queries
    // get answered from the products table deterministically rather
    // than via embedding-similarity sampling.
    //
    // TODO-262-REGRESSION-FIX — visitorId/customerData/webhookUrl
    // threaded through so the intercept can dispatch captureLeadIntel
    // when it returns products. Without this, router fires bypass
    // the OOS lead-tag pipeline (audit 2026-04-28). webhookUrl is
    // pulled here from tenantConfig (same field the embed-sort path
    // reads at line 1656).
    const productQueryResult = await this.runProductQueryIntercept(
      tenantId,
      conversation.id,
      input.message,
      input.visitorId,
      input.customerData,
      tenantConfig.webhookUrl,
    );
    if (productQueryResult) return productQueryResult;

    const [history, failedAttempts] = await Promise.all([
      this.getConversationHistory(conversation.id),
      // Count failed attempts (uncertain responses) for handoff detection
      this.countFailedAttempts(conversation.id),
    ]);

    // Run product search in parallel with RAG if product intent detected.
    // Timezone resolution piggybacks on the same fan-out so the prompt build
    // below doesn't pay a sequential DB hit for BotSchedule lookup.
    const hasProductIntent = detectProductIntent(input.message);
    const [ragResult, productResults, timezone] = await Promise.all([
      this.knowledgeService.buildContext(tenantId, input.message, 5, {
        conversationId: conversation.id,
        messageId: userMessageId,
      }),
      hasProductIntent && this.productSearchService
        ? // Include OOS results so a product the visitor NAMES that happens to
          // be out of stock surfaces in context (with its OOS status) instead
          // of looking absent — the bot then says "currently out of stock,
          // want notify-me?" rather than "we don't have it" (TODO-RAG-OOS).
          // Limit bumped to 4 so in-stock options still appear alongside.
          this.productSearchService.searchProducts(tenantId, input.message, 4, {
            includeOutOfStock: true,
          })
        : Promise.resolve([] as ProductSearchResult[]),
      this.resolveTenantTimezone(tenantId),
    ]);

    const { context, sources } = ragResult;

    // Build product context string for system prompt
    let productContext: string | undefined;
    if (productResults.length > 0) {
      productContext = productResults
        .map(
          (p, i) =>
            // Canonical header line: authoritative fields from the products
            // table so the LLM sees correct stock/price regardless of chunk
            // content. Detail line retained below for richer context.
            `[${p.name} | ₹${p.price ?? 'N/A'} | ${p.stockStatus ?? 'unknown'} | ${p.sourceUrl ?? 'no-url'}]\n` +
            `${i + 1}. ${p.name} — ₹${p.price ?? 'N/A'} (${p.stockStatus ?? 'unknown'})` +
            (p.description ? `\n   ${p.description.slice(0, 150)}` : '') +
            (p.sourceUrl ? `\n   URL: ${p.sourceUrl}` : ''),
        )
        .join('\n');
    }

    // Gather conversation metadata for lead capture prompt context
    const conversationMetadata = (conversation.metadata ?? {}) as Record<string, unknown>;
    const leadCaptureAsked = conversationMetadata['leadCaptureAsked'] === true;

    // Check if we already have contact info (check existing leads for this visitor)
    let hasContactInfo = false;
    try {
      const existingLead = await db.lead.findFirst({
        where: { visitorId: input.visitorId, tenantId },
        select: { email: true, phone: true },
      });
      if (existingLead && (existingLead.email || existingLead.phone)) {
        hasContactInfo = true;
      }
    } catch {
      // Non-critical
    }

    // Detect context signals from conversation history
    const userMessages = history
      .filter((m: { role: string }) => m.role === 'user')
      .map((m: { content: string }) => m.content);
    userMessages.push(input.message);

    const isExitIntent = detectExitIntent(input.message);
    const hasBulkInquiry = detectBulkInquiry(userMessages);
    const customerName = input.customerData?.firstName;

    // OOS products that surfaced in the structured results — feed their names
    // to the "Stock Notifications" prompt section so the bot offers notify-me
    // (pre-response), not just post-response lead signals (TODO-RAG-OOS).
    const outOfStockProductNames = productResults
      .filter((p) => p.stockStatus === 'out_of_stock' || p.stockStatus === 'on_backorder')
      .map((p) => p.name);

    // Determine if we should include lead capture prompts and mark them as asked
    const shouldAskForLead = !leadCaptureAsked && !hasContactInfo &&
      (isExitIntent || hasBulkInquiry || hasProductIntent);

    const systemPrompt = buildSystemPrompt({
      tenantName: tenantConfig.name,
      context,
      contactInfo: tenantConfig.contactInfo,
      handoffContact: resolveHandoff(tenantConfig)?.whatsappNumber,
      productContext,
      failedAttempts,
      detectedLanguage,
      hasContactInfo,
      hasBulkInquiry,
      outOfStockProducts: outOfStockProductNames,
      isExitIntent,
      customerName,
      leadCaptureAsked,
      timezone,
    });

    // Mark leadCaptureAsked if we included lead capture sections
    if (shouldAskForLead) {
      try {
        await db.conversation.update({
          where: { id: conversation.id },
          data: {
            metadata: { ...conversationMetadata, leadCaptureAsked: true },
          },
        });
      } catch (err) {
        logger.error({ err, conversationId: conversation.id }, 'Failed to update leadCaptureAsked');
      }
    }

    const messages: LLMMessage[] = [
      { role: 'system', content: systemPrompt },
      ...history.map((msg: { role: string; content: string }) => ({
        role: msg.role as LLMMessage['role'],
        content: msg.content,
      })),
      { role: 'user' as const, content: input.message },
    ];

    let capturedUsage: LLMUsage | undefined;
    const llmStream = this.llmProvider.chatStream(messages, {
      onUsage: (usage) => {
        capturedUsage = usage;
      },
    });
    const conversationId = conversation.id;
    const resolvedHandoff = resolveHandoff(tenantConfig);
    const currentFailedAttempts = failedAttempts;
    const usageService = this.usageService;
    const visitorId = input.visitorId;
    const customerData = input.customerData;
    const webhookUrl = tenantConfig.webhookUrl;
    // Pre-allocate the assistant message id so the SSE done chunk can carry
    // it to the widget for per-message feedback, even though the row itself
    // is persisted only after the stream completes.
    const assistantMessageId = generateId();
    // Capture `this` so the free-function tokenGenerator can dispatch
    // background work onto the ChatService instance.
    const self = this;

    // Declared up-front so the generator can mutate `result.contactForm`
    // via closure when Site 1 (uncertainty handoff) emits the contact form
    // post-stream. Fields are populated after the generator is constructed;
    // the controller reads `result.contactForm` after draining the stream.
    const result = {} as SendMessageStreamResult;

    async function* tokenGenerator(): AsyncIterable<string> {
      // TODO-232 M1: re-check agentTakenOverAt right before consuming the
      // LLM stream to close the TOCTOU window. `getOrCreateConversation`
      // loaded the row earlier in `sendMessageStream`; in the meantime an
      // admin may have clicked Send and run `replyToConversation`, setting
      // the column. The outer suppression check runs against the stale
      // snapshot — this narrow re-read (one indexed lookup, `select:
      // agentTakenOverAt`) catches any takeover that landed in the
      // intervening millisecond window. Exits the generator without
      // consuming any `llmStream` tokens so we don't spend LLM cost on a
      // conversation the human has already taken.
      const takeoverRecheck = await db.conversation.findUnique({
        where: { id: conversationId },
        select: { agentTakenOverAt: true },
      });
      if (takeoverRecheck?.agentTakenOverAt) {
        logger.info(
          { tenantId, conversationId },
          'bot suppressed after pre-LLM re-check: takeover landed during request window',
        );
        return;
      }

      let fullContent = '';

      for await (const token of llmStream) {
        fullContent += token;
        yield token;
      }

      // --- Post-response operations ---
      // These run after the user has received all streamed tokens.
      // Failures must never surface to the user; log and continue.

      const isUncertain = detectUncertainResponse(fullContent);
      const metadata: Record<string, unknown> = {
        sources: sources.map((s) => ({
          id: s.id,
          documentId: s.documentId,
          score: s.score,
        })),
        tokenEstimate: Math.ceil(fullContent.length / 4),
      };

      if (isUncertain) {
        metadata['uncertain'] = true;
      }
      if (productResults.length > 0) {
        // productRecommendations stays as-is (id list) — read by the
        // analytics worker (analytics.worker.ts:85). Dashboard reads
        // the new `products` snapshot for card rendering instead;
        // both fields coexist intentionally.
        metadata['productRecommendations'] = productResults.map((p) => p.id);
        metadata['products'] = serializeProductsForMetadata(productResults);
      }

      try {
        await db.chatMessage.create({
          data: {
            id: assistantMessageId,
            conversationId,
            role: 'assistant',
            content: fullContent,
            metadata: metadata as import('@prisma/client').Prisma.InputJsonValue,
          },
        });
      } catch (err) {
        logger.error({ err, conversationId, tenantId }, 'Failed to persist assistant message');
      }

      // Track usage (fire-and-forget). Real input/output tokens come from
      // the provider's onUsage callback (OpenAI stream_options.include_usage;
      // Anthropic message_start + message_delta events). Falls back to 0/0
      // if usage never arrived so chat never breaks on observability.
      const inputTokens = capturedUsage?.input ?? 0;
      const outputTokens = capturedUsage?.output ?? 0;
      if (!capturedUsage) {
        logger.warn({ tenantId, conversationId }, 'LLM usage metadata missing; recording 0/0');
      }
      usageService
        .trackMessage(tenantId, { input: inputTokens, output: outputTokens })
        .catch((err: unknown) => {
          logger.error({ err, tenantId, inputTokens, outputTokens }, 'Failed to track usage');
        });

      // --- Uncertainty handoff (synchronous, user-facing) ---
      // Runs BEFORE lead capture so the canned handoff message yields to the
      // user without waiting on the extractor's LLM call. When the visitor's
      // lead is incomplete, emit the contact-form prompt instead of the
      // plain-text handoff line (TODO-220 Site 1). The form becomes a second
      // assistant message below the bot's main answer — stream yields no
      // additional text; widget renders the form from the `contactForm` SSE
      // chunk the controller emits post-stream.
      if (isUncertain && currentFailedAttempts >= 1 && resolvedHandoff) {
        // TODO-232 M2: emit may throw FormEmitError on a non-race DB
        // failure; fall through to the plain-text handoff branch so the
        // visitor still sees a handoff response. `FormAlreadyShownError`
        // is converted to null inside emit, so we never see it here.
        let emitted: ContactFormStreamPayload | null;
        try {
          emitted = await emitContactFormPrompt(tenantId, conversationId, visitorId);
        } catch (err) {
          if (err instanceof FormEmitError) {
            logger.warn(
              { err, tenantId, conversationId },
              'uncertainty handoff: form emit failed; falling back to plain-text handoff',
            );
            emitted = null;
          } else {
            throw err;
          }
        }
        if (emitted) {
          result.contactForm = emitted;
          result.needsHandoff = true;
        } else {
          // Either the lead is complete OR emit failed — either way, fall
          // back to the plain-text handoff message with the tenant's
          // WhatsApp button.
          const handoffMsg = `\n\n${resolvedHandoff.message}`;
          yield handoffMsg;

          try {
            await db.chatMessage.create({
              data: {
                id: generateId(),
                conversationId,
                role: 'assistant',
                content: handoffMsg.trim(),
                metadata: { intent: 'human_handoff' },
              },
            });

            const freshMeta = (await db.conversation.findUnique({
              where: { id: conversationId },
              select: { metadata: true },
            }))?.metadata as Record<string, string | number | boolean> | null;

            await db.conversation.update({
              where: { id: conversationId },
              data: { metadata: { ...(freshMeta ?? {}), needsHuman: true } },
            });
          } catch (err) {
            logger.error({ err, conversationId }, 'Failed to persist handoff message/metadata');
          }
        }
      }

      // --- Lead capture (fire-and-forget) ---
      // Dispatched without await so the SSE `done` event fires immediately
      // after the last user-facing yield. `captureLeadIntel` never throws;
      // `trackBackgroundWork` ensures graceful-shutdown / tests can drain.
      //
      // Metadata race note: `captureLeadIntel` fresh-reads conv metadata
      // right before writing `leadScanned` / retro `needsHuman`, so the
      // uncertainty-handoff's `needsHuman: true` (written synchronously
      // above) is preserved.
      self.trackBackgroundWork(
        'lead-capture',
        self.captureLeadIntel({
          tenantId,
          conversationId,
          visitorId,
          customerData,
          webhookUrl,
          productResults,
          fullContent,
          isExitIntent,
        }),
      );
    }

    result.conversationId = conversation.id;
    result.assistantMessageId = assistantMessageId;
    result.stream = tokenGenerator();

    if (productResults.length > 0) {
      result.products = productResults;
    }

    // Pre-check: will this be a handoff situation?
    if (failedAttempts >= 2) {
      result.needsHandoff = true;
    }

    return result;
  }

  async getHistory(tenantId: string, visitorId: string, sessionId?: string) {
    const db = getDatabase();

    // If sessionId is provided, try to find that conversation first
    let conversation = sessionId
      ? await db.conversation.findFirst({
          where: { id: sessionId, tenantId, visitorId },
        })
      : null;

    // Fall back to most recent conversation for this visitor
    if (!conversation) {
      conversation = await db.conversation.findFirst({
        where: { tenantId, visitorId },
        orderBy: { startedAt: 'desc' },
      });
    }

    if (!conversation) {
      return { messages: [], conversationId: null };
    }

    // If conversation is already ended or stale, return empty to start fresh
    if (conversation.endedAt) {
      return { messages: [], conversationId: null };
    }
    const lastActivity = await this.getStaleLastActivity(conversation.id);
    if (lastActivity) {
      await this.closeConversation(conversation.id, lastActivity);
      return { messages: [], conversationId: null };
    }

    const messages = await db.chatMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
      take: 50,
      select: {
        id: true,
        role: true,
        content: true,
        createdAt: true,
        // Metadata exposed so the widget can replay structured rows
        // (contact-form prompts, receipts, human_reply bubbles) on
        // reconnect without a separate round-trip per row.
        metadata: true,
      },
    });

    return { messages, conversationId: conversation.id };
  }

  async getConversation(tenantId: string, conversationId: string) {
    const db = getDatabase();

    const conversation = await db.conversation.findFirst({
      where: {
        id: conversationId,
        tenantId,
      },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!conversation) {
      throw new AppError(`Conversation ${conversationId} not found`, 404, 'CONVERSATION_NOT_FOUND');
    }

    return conversation;
  }

  async listConversations(tenantId: string) {
    const db = getDatabase();

    return db.conversation.findMany({
      where: { tenantId },
      orderBy: { startedAt: 'desc' },
      include: {
        _count: {
          select: { messages: true },
        },
      },
    });
  }

  /**
   * Returns the last message timestamp if the conversation is stale (inactive
   * for longer than `CONVERSATION_INACTIVITY_MS`). Returns `null` when active
   * or when no messages have been sent yet (brand-new conversation can't be
   * stale).
   */
  private async getStaleLastActivity(conversationId: string): Promise<Date | null> {
    const db = getDatabase();
    const lastMessage = await db.chatMessage.findFirst({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });

    if (!lastMessage) return null;

    const isStale =
      Date.now() - lastMessage.createdAt.getTime() > CONVERSATION_INACTIVITY_MS;
    return isStale ? lastMessage.createdAt : null;
  }

  /**
   * Close a conversation by stamping `endedAt = lastActivityAt` (the last
   * message timestamp) and persisting `durationSec = endedAt - startedAt`. The
   * close is fire-and-forget from the caller's perspective: failures are
   * swallowed because inactivity closure must never block the chat flow.
   */
  private async closeConversation(
    conversationId: string,
    lastActivityAt: Date,
  ): Promise<void> {
    const db = getDatabase();
    try {
      const conv = await db.conversation.findUnique({
        where: { id: conversationId },
        select: { startedAt: true },
      });
      if (!conv) return;
      const durationSec = Math.max(
        0,
        Math.round((lastActivityAt.getTime() - conv.startedAt.getTime()) / 1000),
      );
      await db.conversation.update({
        where: { id: conversationId },
        data: { endedAt: lastActivityAt, durationSec },
      });
    } catch (err) {
      logger.warn({ err, conversationId }, 'closeConversation failed');
    }
  }

  private async getOrCreateConversation(tenantId: string, visitorId: string, sessionId?: string) {
    const db = getDatabase();

    // Path 1: Try to resume by sessionId
    if (sessionId) {
      const existing = await db.conversation.findFirst({
        where: { id: sessionId, tenantId },
      });

      if (existing && !existing.endedAt) {
        const lastActivity = await this.getStaleLastActivity(existing.id);
        if (lastActivity) {
          await this.closeConversation(existing.id, lastActivity);
          // Fall through to create new
        } else {
          return existing;
        }
      }
    }

    // Path 2: Find most recent open conversation for this visitor
    const existing = await db.conversation.findFirst({
      where: { tenantId, visitorId, endedAt: null },
      orderBy: { startedAt: 'desc' },
    });

    if (existing) {
      const lastActivity = await this.getStaleLastActivity(existing.id);
      if (lastActivity) {
        await this.closeConversation(existing.id, lastActivity);
      } else {
        return existing;
      }
    }

    // Path 3: Create new conversation
    return db.conversation.create({
      data: {
        id: generateId(),
        tenantId,
        visitorId,
      },
    });
  }

  private async getConversationHistory(conversationId: string) {
    const db = getDatabase();

    const messages = await db.chatMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return messages.reverse();
  }

  /**
   * Identity-verified order-tracking intercept. Runs before RAG/LLM. Three
   * branches, all yielding a single SSE chunk and bypassing the LLM:
   *
   *  - **verified** — order ID + matching email/phone. Returns the formatted
   *    order details. Clears any pending orderId on the conversation.
   *  - **unverified** — order ID + non-matching credential, OR order ID for a
   *    nonexistent order. Returns the generic ORDER_TRACKING_FAILCLOSED_MESSAGE
   *    with `needsHandoff` set so the widget surfaces a support button. Both
   *    failure modes collapse to the same outcome to avoid leaking order
   *    existence.
   *  - **needsCredential** — order ID with no credential in current message
   *    or last 2 visitor messages. Persists `pendingOrderTracking.orderId`
   *    on the conversation and asks for email/phone. Subsequent messages
   *    that supply only a credential complete verification using the stored
   *    orderId.
   *
   * Returns null when no order intent is present (and no pending state),
   * letting the caller fall through to RAG/LLM.
   */
  private async runOrderTrackingIntercept(
    tenantId: string,
    conversationId: string,
    conversationMetadata: Record<string, unknown> | null,
    message: string,
    config: OrderTrackingConfig | null,
    countryCode?: string,
  ): Promise<SendMessageStreamResult | null> {
    const hasConfig = !!config;
    const intent = hasConfig
      ? this.orderTrackingService.detectOrderIntent(message, countryCode)
      : null;

    // Resolve orderId from current message OR pending conversation state.
    const pendingState = (conversationMetadata?.['pendingOrderTracking'] ?? null) as
      | { orderId?: string; awaitingOrderId?: boolean }
      | null;
    let orderId = intent?.orderId ?? pendingState?.orderId ?? null;

    // If we just asked for the order number (awaitingOrderId), accept a bare
    // number from this reply as the order ID. Gated on that state so cold bare
    // numbers stay rejected (enumeration guard); the lookup is still
    // identity-verified + fail-closed regardless, so even a guessed ID leaks
    // nothing.
    if (hasConfig && !orderId && pendingState?.awaitingOrderId) {
      orderId = this.orderTrackingService.extractBareOrderId(message) ?? null;
    }

    // Fresh "track my order" with no number (e.g. the "Track Order" quick
    // action) → ask for the order number and remember we're awaiting it.
    const askForOrderId =
      hasConfig && !orderId && this.orderTrackingService.detectTrackIntentWithoutId(message);

    // Boundary log emitted on EVERY chat turn so we can see both fires and
    // skips. The branch label is filled in below for fires; for skips it's
    // 'no_intent' (no orderId resolved) or 'no_config' (gate disabled).
    if (!hasConfig || (!orderId && !askForOrderId)) {
      // If we were awaiting an order number and the visitor's reply gave
      // neither one nor a fresh track request, clear the awaiting flag so
      // they aren't trapped. Mutate the in-memory metadata too, so any
      // downstream same-turn metadata write (which spreads this object)
      // doesn't resurrect the flag.
      if (hasConfig && pendingState?.awaitingOrderId) {
        if (conversationMetadata) delete conversationMetadata['pendingOrderTracking'];
        await this.clearOrderTrackingPending(conversationId, conversationMetadata);
      }
      logger.info(
        {
          tenantId,
          conversationId,
          intent: 'order_tracking',
          hasConfig,
          orderId: null,
          fired: false,
          branch: hasConfig ? 'no_intent' : 'no_config',
        },
        'order_tracking.intercept.evaluated',
      );
      return null;
    }

    // Engaging without an order ID yet: ask for it and enter awaitingOrderId.
    if (askForOrderId) {
      logger.info(
        {
          tenantId,
          conversationId,
          intent: 'order_tracking',
          hasConfig: true,
          orderId: null,
          fired: true,
          branch: 'awaiting_order_id',
        },
        'order_tracking.intercept.dispatched',
      );
      return this.finalizeOrderTrackingResponse(conversationId, conversationMetadata, {
        content: ORDER_TRACKING_ASK_ORDER_ID_MESSAGE,
        metadata: { intent: 'order_tracking', branch: 'awaiting_order_id', orderId: null },
        nextPendingState: {
          pendingOrderTracking: { awaitingOrderId: true, askedAt: new Date().toISOString() },
        },
        // Suppress the WhatsApp handoff button — the visitor isn't blocked,
        // we're asking for one more piece of info (same as needsCredential).
        promptForCredential: true,
      });
    }

    // Credentials must come from the CURRENT visitor message. The previous
    // implementation looked back at the last 2 visitor messages whenever the
    // current message had no credential — but that let stale credentials
    // from a completed tracking flow poison a fresh tracking attempt. e.g.
    // Turn 1 "track order 119060 phone 9742402528" → verified, Turn 3
    // "track my order 119058" → lookback finds 9742402528 → trackOrderVerified
    // hits the WC API, fails to match, returns 'unverified' instead of the
    // correct 'needsCredential' (TODO-NEEDS-CRED-BRANCH).
    //
    // The split-message UX (visitor gives email then orderId in two turns)
    // still works: when there's no current-message credential, the visitor
    // gets the needsCredential prompt and the conversation enters
    // pendingOrderTracking state. The next turn's credential then completes
    // verification using the persisted orderId.

    // Both guards above have returned unless we hold a concrete order ID; this
    // narrows `orderId` to string for the verification path (no-op at runtime).
    if (orderId === null) return null;

    // A real order-tracking attempt is firing → opportunistically refresh the
    // tenant's WC status-label map if it's stale (>24h) or never discovered.
    // Fire-and-forget + staleness-gated, so it's a no-op on the hot path most
    // of the time. WC-only by construction (config implies WC credentials).
    this.wcStatusLabelsService.refreshIfStale({
      tenantId,
      woocommerce: config.woocommerce,
      updatedAt: config.statusLabelsUpdatedAt,
    });

    const email = intent?.email ?? this.orderTrackingService.extractEmail(message);
    const phone =
      intent?.phone ?? this.orderTrackingService.extractPhone(message, orderId, countryCode);

    const outcome = await this.orderTrackingService.trackOrderVerified(
      orderId,
      { email, phone },
      config,
      countryCode,
    );

    // Derive a snake_case branch label for audit + telemetry. Five terminal
    // values: 'verified' | 'needs_credential' | 'not_found' | 'mismatch'.
    // (The two skip-branches 'no_intent' / 'no_config' are emitted in the
    // earlier guard above.)
    const auditBranch: 'verified' | 'needs_credential' | 'not_found' | 'mismatch' =
      outcome.kind === 'verified'
        ? 'verified'
        : outcome.kind === 'needsCredential'
          ? 'needs_credential'
          : outcome.reason; // 'not_found' | 'mismatch'

    logger.info(
      {
        tenantId,
        conversationId,
        intent: 'order_tracking',
        hasConfig: true,
        orderId,
        fired: true,
        branch: auditBranch,
        verified: outcome.kind === 'verified',
        // Don't log credential values; presence-only telemetry suffices.
        hadEmail: !!email,
        hadPhone: !!phone,
        usedPendingState: !intent?.orderId && !!pendingState?.orderId,
      },
      'order_tracking.intercept.dispatched',
    );

    if (outcome.kind === 'verified') {
      return this.finalizeOrderTrackingResponse(conversationId, conversationMetadata, {
        content: outcome.result.formattedResponse,
        // Snapshot the card into metadata (like metadata.products) so the
        // dashboard conversation-detail can render the same rich card the
        // visitor saw, not just the markdown text.
        metadata: {
          intent: 'order_tracking',
          branch: auditBranch,
          orderId,
          orderTracking: outcome.result.card,
        },
        nextPendingState: {}, // success clears pending
        orderTracking: outcome.result.card,
      });
    }

    if (outcome.kind === 'unverified') {
      // 'not_found' and 'mismatch' BOTH render the identical fail-closed copy
      // (existence-leak guard); they only differ in audit metadata.
      return this.finalizeOrderTrackingResponse(conversationId, conversationMetadata, {
        content: ORDER_TRACKING_FAILCLOSED_MESSAGE,
        metadata: { intent: 'order_tracking', branch: auditBranch, orderId },
        nextPendingState: {}, // clear pending
        needsHandoff: true,
      });
    }

    // needsCredential — persist the orderId so the next turn's credential
    // completes verification.
    return this.finalizeOrderTrackingResponse(conversationId, conversationMetadata, {
      content: ORDER_TRACKING_NEEDS_CREDENTIAL_MESSAGE,
      metadata: { intent: 'order_tracking', branch: auditBranch, orderId },
      nextPendingState: {
        pendingOrderTracking: { orderId, askedAt: new Date().toISOString() },
      },
      promptForCredential: true,
    });
  }

  /**
   * Shared tail for every order-tracking intercept response: persist the
   * pendingOrderTracking transition on the conversation (always written so a
   * stale flag can't linger), write the assistant ChatMessage, and return the
   * single-response stream result.
   *
   * Order-tracking deliberately does NOT invoke captureLeadIntel
   * (TODO-ORDER-TRACKING-LEAD-BYPASS-EXPLICIT) — it's a transactional lane,
   * not a re-engagement signal; the regression guard in chat.service.test.ts
   * asserts captureLeadIntel is never spied on these branches.
   */
  private async finalizeOrderTrackingResponse(
    conversationId: string,
    conversationMetadata: Record<string, unknown> | null,
    opts: {
      content: string;
      metadata: Record<string, unknown>;
      nextPendingState: {
        pendingOrderTracking?: { orderId?: string; awaitingOrderId?: boolean; askedAt: string };
      };
      needsHandoff?: boolean;
      promptForCredential?: boolean;
      orderTracking?: OrderTrackingCardPayload | null;
    },
  ): Promise<SendMessageStreamResult> {
    const db = getDatabase();
    try {
      const baseMeta = (conversationMetadata ?? {}) as Record<string, unknown>;
      const { pendingOrderTracking: _drop, ...rest } = baseMeta as {
        pendingOrderTracking?: unknown;
      };
      await db.conversation.update({
        where: { id: conversationId },
        data: {
          metadata: {
            ...rest,
            ...opts.nextPendingState,
          } as Record<string, string | number | boolean>,
        },
      });
    } catch (err) {
      logger.warn(
        { err, conversationId },
        'order_tracking.intercept: failed to update pendingOrderTracking; continuing',
      );
    }

    const orderAssistantMessageId = generateId();
    await db.chatMessage.create({
      data: {
        id: orderAssistantMessageId,
        conversationId,
        role: 'assistant',
        content: opts.content,
        metadata: opts.metadata as Record<string, string | number | boolean>,
      },
    });

    const content = opts.content;
    async function* singleResponse(): AsyncIterable<string> {
      yield content;
    }

    return {
      conversationId,
      assistantMessageId: orderAssistantMessageId,
      stream: singleResponse(),
      ...(opts.needsHandoff ? { needsHandoff: true } : {}),
      ...(opts.promptForCredential ? { promptForCredential: true } : {}),
      ...(opts.orderTracking ? { orderTracking: opts.orderTracking } : {}),
    };
  }

  /**
   * Best-effort clear of the pendingOrderTracking conversation flag, used when
   * the visitor abandons the awaiting-order-id state (replied with neither an
   * order number nor a fresh track request) so they aren't trapped re-asked.
   * The caller also mutates the in-memory metadata so downstream same-turn
   * writes don't resurrect the flag.
   */
  private async clearOrderTrackingPending(
    conversationId: string,
    conversationMetadata: Record<string, unknown> | null,
  ): Promise<void> {
    try {
      const baseMeta = (conversationMetadata ?? {}) as Record<string, unknown>;
      const { pendingOrderTracking: _drop, ...rest } = baseMeta as {
        pendingOrderTracking?: unknown;
      };
      await getDatabase().conversation.update({
        where: { id: conversationId },
        data: { metadata: rest as Record<string, string | number | boolean> },
      });
    } catch (err) {
      logger.warn(
        { err, conversationId },
        'order_tracking.intercept: failed to clear pendingOrderTracking; continuing',
      );
    }
  }

  /**
   * TODO-262 Phase 2 — structured product query intercept. Runs after
   * the order-tracking intercept and before RAG. Detects range / sort /
   * in-stock product queries and serves them deterministically from
   * the canonical `products` table, bypassing the LLM. Returns null
   * when the message is not a structured product query.
   *
   * Boundary log emitted on every chat turn (whether the router fires
   * or skips) so we can size the Hindi/Hinglish miss volume for
   * TODO-262-FOLLOWUP without requiring a separate audit pass.
   */
  private async runProductQueryIntercept(
    tenantId: string,
    conversationId: string,
    message: string,
    visitorId: string,
    customerData: SendMessageInput['customerData'],
    webhookUrl: string | undefined,
  ): Promise<SendMessageStreamResult | null> {
    const plan = classifyProductQuery(message);
    // intentSuspected is the broader keyword funnel ("stethoscope",
    // "expensive", "cheap"…). When detectProductIntent fires AND
    // classifyProductQuery returns null, the row is a candidate for
    // TODO-262-FOLLOWUP (Hindi/Hinglish, natural-language numbers,
    // edge phrasings). Logged as a flag so log-aggregation can size
    // the miss volume without a separate audit pass.
    const intentSuspected = detectProductIntent(message);

    if (!plan) {
      logger.info(
        {
          tenantId,
          conversationId,
          intent: 'product_query',
          classifierMatched: false,
          intentSuspected,
          plan: null,
          filterCount: 0,
          fallbackToRag: true,
          productCount: 0,
        },
        'product_query.router.evaluated',
      );
      return null;
    }

    const db = getDatabase();
    const { products, totalCount } = await executeProductQuery(tenantId, plan);

    // TODO-OOS-DEFAULT-FILTER — when the in-stock-only primary query
    // returns 0 rows, run a secondary unfiltered query to detect
    // whether OOS matches exist. If yes, the response surfaces a
    // notify-me-when-back-in-stock prompt. Only one extra Prisma
    // call per zero-result router fire; skipped on hit-paths.
    let hadOosMatches = false;
    if (products.length === 0) {
      const { products: allProducts } = await executeProductQuery(
        tenantId,
        plan,
        1,
        db,
        { includeOutOfStock: true },
      );
      hadOosMatches = allProducts.length > 0;
    }

    let catalogStat: { topProduct: string | null; price: number | null } | undefined;
    if (
      products.length === 0 &&
      !hadOosMatches &&
      (plan.kind === 'price_above' || plan.kind === 'price_below')
    ) {
      const stat = await getCatalogStat(tenantId, {
        kind: plan.kind === 'price_above' ? 'max_price' : 'min_price',
        ...(plan.categoryHint ? { categoryHint: plan.categoryHint } : {}),
      });
      catalogStat = {
        topProduct: stat.topProduct?.name ?? null,
        price: stat.price,
      };
    }

    const responseText = formatProductQueryResponse({
      plan,
      products,
      totalCount,
      ...(catalogStat ? { catalogStat } : {}),
      ...(hadOosMatches ? { hadOosMatches: true } : {}),
    });

    logger.info(
      {
        tenantId,
        conversationId,
        intent: 'product_query',
        classifierMatched: true,
        intentSuspected,
        plan: { kind: plan.kind },
        filterCount:
          (plan.kind === 'price_between' ? 1 : 0) +
          (plan.kind === 'price_above' || plan.kind === 'price_below' || plan.kind === 'sort_desc' || plan.kind === 'sort_asc' || plan.kind === 'in_stock' ? 1 : 0) +
          ('inStockOnly' in plan && plan.inStockOnly ? 1 : 0),
        fallbackToRag: false,
        productCount: products.length,
        totalCount,
      },
      'product_query.router.evaluated',
    );

    const productQueryAssistantMessageId = generateId();
    await db.chatMessage.create({
      data: {
        id: productQueryAssistantMessageId,
        conversationId,
        role: 'assistant',
        content: responseText,
        metadata: {
          intent: 'product_query',
          planKind: plan.kind,
          productCount: products.length,
          totalCount,
          // TODO-OOS-DEFAULT-FILTER — flag rows where the bot offered
          // notify-me. Lets the lead-capture layer downstream tag a
          // following email/phone reply as `consent: 'oos_notify'`
          // (full consent-aware wiring deferred to TODO-RAG-QUALITY
          // per the 30-min scope-limit budget — see commit message).
          ...(hadOosMatches && products.length === 0
            ? { oosNotifyOffered: true }
            : {}),
          // TODO-DASHBOARD-CONVERSATION-CARDS — snapshot the cards
          // the visitor saw so the admin's conversation-detail view
          // can re-render them. Same wire shape as the SSE products
          // chunk (chat.controller.ts:143-152). Empty array omitted
          // to keep the metadata column lean on no-result fires.
          ...(products.length > 0
            ? {
                products: serializeProductsForMetadata(products),
                // TODO-262-REGRESSION-FIX — also emit the legacy
                // metadata.productRecommendations id list. The
                // analytics worker (analytics.worker.ts:85) reads
                // this field to track "which products did the bot
                // recommend"; pre-fix, router fires were silently
                // missing from that metric since the field was only
                // written by the embed-sort path
                // (chat.service.ts:1671).
                productRecommendations: products.map((p) => p.id),
              }
            : {}),
        } as unknown as import('@prisma/client').Prisma.InputJsonValue,
      },
    });

    // TODO-262-REGRESSION-FIX — dispatch the lead pipeline for router
    // fires that returned products. Pre-fix, the early return below
    // bypassed captureLeadIntel entirely, so the OOS lead-tag flow
    // (signal-emitter emitCatalogSignals → reducer AND-rule → tag
    // out_of_stock) was unreachable for ~7% of real visitor traffic.
    //
    // Dispatched fire-and-forget through trackBackgroundWork so the
    // SSE done event isn't delayed by the LLM extractor (~500ms p95);
    // pattern matches the embed-sort dispatch at chat.service.ts:1828.
    //
    // Empty-result fires (products.length === 0) skip the dispatch:
    // there's no productResults for emitCatalogSignals to AND against.
    // The notify-me-prompt path (commit 4 of TODO-OOS-DEFAULT-FILTER)
    // also runs the secondary unfiltered query, which CAN return OOS
    // matches — but those are detected via the `hadOosMatches` flag
    // and surface as the notify-me copy without populating
    // `productResults` here. Wiring those into the lead pipeline as
    // catalog-signal evidence stays in TODO-RAG-QUALITY scope per
    // the consent-aware capture deferral.
    if (products.length > 0) {
      const isExitIntent = detectExitIntent(message);
      this.trackBackgroundWork(
        'lead-capture-router',
        this.captureLeadIntel({
          tenantId,
          conversationId,
          visitorId,
          customerData,
          webhookUrl,
          productResults: products as ProductSearchResult[],
          fullContent: responseText,
          isExitIntent,
        }),
      );
    }

    async function* singleResponse(): AsyncIterable<string> {
      yield responseText;
    }

    return {
      conversationId,
      assistantMessageId: productQueryAssistantMessageId,
      stream: singleResponse(),
      // Surface products so the widget renders cards alongside the
      // text response. The shape matches ProductSearchResult.
      ...(products.length > 0 ? { products: products as ProductSearchResult[] } : {}),
    };
  }

  private async countFailedAttempts(conversationId: string): Promise<number> {
    const db = getDatabase();

    const recentMessages = await db.chatMessage.findMany({
      where: { conversationId, role: 'assistant' },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { metadata: true },
    });

    return recentMessages.filter(
      (msg) => (msg.metadata as Record<string, unknown>)?.['uncertain'] === true,
    ).length;
  }

  /**
   * TODO-OOS-CATALOG-SIGNAL — vector-match OOS lookup for the
   * lead-pipeline catalog half.
   *
   * `searchProducts({ includeOutOfStock: false })` (the default,
   * TODO-OOS-DEFAULT-FILTER commit 824d444) strips OOS rows at the
   * SQL layer so visitor-facing product cards only show in-stock
   * items. Side effect: `productResults` reaching `captureLeadIntel`
   * never contains OOS rows; `emitCatalogSignals` filters internally
   * for OOS stockStatus and emits zero signals; the AND-rule's
   * catalog half stays empty; `out_of_stock` lead tag never fires
   * even when the visitor explicitly asked about an OOS product.
   *
   * This helper re-runs the SAME vector search with
   * `{ includeOutOfStock: true }` against the visitor's last user
   * message, filters to OOS / on_backorder rows, and dedupes against
   * existing `productResults` ids. The caller passes the union to
   * `emitCatalogSignals` so the catalog half can fire when the
   * visitor's product of interest is genuinely OOS.
   *
   * Returns `[]` when:
   *  - `query` is empty
   *  - productSearchService isn't configured
   *  - the search returns no products at all
   *  - all returned products are in-stock (already covered by the
   *    visitor-facing path; nothing to augment)
   *
   * Never throws; failures are logged and treated as empty result —
   * the lead pipeline must continue regardless.
   */
  private async lookupOosProductsForSignals(
    tenantId: string,
    query: string,
    existingProductIds: Set<string>,
  ): Promise<ProductSearchResult[]> {
    if (!query || !query.trim()) return [];
    if (!this.productSearchService) return [];

    try {
      const candidates = await this.productSearchService.searchProducts(
        tenantId,
        query,
        5,
        { includeOutOfStock: true },
      );
      const oosOnly = candidates.filter(
        (p) =>
          (p.stockStatus === 'out_of_stock' || p.stockStatus === 'on_backorder') &&
          !existingProductIds.has(p.id),
      );
      return oosOnly;
    } catch (err) {
      logger.warn(
        { err, tenantId },
        'lookupOosProductsForSignals failed — treating as empty',
      );
      return [];
    }
  }

  /**
   * Extract lead intel + capture a Lead row. Runs fire-and-forget after the
   * chat stream ends so the SSE `done` event is not delayed by the LLM
   * extractor call (~500ms p95) or the Lead table write.
   *
   * Contract:
   * - Never throws. All errors caught and logged.
   * - Re-reads `conversation.metadata` immediately before writing flags so it
   *   merges correctly with any writes that happened after this was dispatched
   *   (e.g., the uncertainty-handoff's `needsHuman: true` write).
   * - Primary path: `LeadIntelExtractor` (LLM structured output). Null-result
   *   fallback: legacy regex scanner. Both paths feed the same validator suite.
   * - Skip logic: if the existing lead for this visitor is already complete
   *   (contact/customer with email + phone) AND we've scanned this conversation
   *   before, we skip the extractor call. Tradeoff: new product interests
   *   announced in turns 3+ on an already-complete lead are not captured. This
   *   is accepted to control LLM spend on long sessions with already-captured
   *   contacts.
   */
  private async captureLeadIntel(ctx: {
    tenantId: string;
    conversationId: string;
    visitorId: string;
    customerData: SendMessageInput['customerData'];
    webhookUrl: string | undefined;
    productResults: ProductSearchResult[];
    fullContent: string;
    isExitIntent: boolean;
  }): Promise<void> {
    const db = getDatabase();
    const {
      tenantId,
      conversationId,
      visitorId,
      customerData,
      webhookUrl,
      productResults,
      fullContent,
      isExitIntent,
    } = ctx;

    try {
      // Pre-check: avoid redundant scans within the same conversation.
      const convMetaPre = (await db.conversation.findUnique({
        where: { id: conversationId },
        select: { metadata: true },
      }))?.metadata as Record<string, unknown> | null;

      const alreadyScannedThisConversation = convMetaPre?.['leadScanned'] === true;

      const existingLead = await db.lead.findFirst({
        where: { visitorId, tenantId },
        select: { type: true, email: true, phone: true },
      });

      const isComplete =
        existingLead &&
        (existingLead.type === 'contact' || existingLead.type === 'customer') &&
        existingLead.email &&
        existingLead.phone;

      if (isComplete && alreadyScannedThisConversation && !customerData?.email) {
        logger.debug(
          { conversationId, visitorId },
          'Lead scan skipped — lead is complete and already scanned',
        );
        return;
      }

      // Fetch full transcript for scanning (user + assistant turns give the
      // extractor context like products the bot offered).
      const allMessages = await db.chatMessage.findMany({
        where: { conversationId },
        orderBy: { createdAt: 'asc' },
        select: { content: true, role: true },
      });

      // --- Primary path: LLM structured extraction ---
      let intel: LeadIntel | null = null;
      try {
        intel = await this.leadIntelExtractor.extract({
          tenantId,
          conversationId,
          messages: allMessages,
          lastAssistantResponse: fullContent,
          productResults,
        });
      } catch (err) {
        logger.warn({ err, conversationId }, 'Lead intel extractor threw unexpectedly');
      }

      // Map extractor output → lead fields. On null (failure), fall back to
      // the deterministic regex scanner over user messages.
      const userMessages = allMessages.filter((m) => m.role === 'user');
      const scannedData = intel
        ? {
            email: validateEmail(intel.email),
            phone: validatePhone(intel.phone),
            name: validateName(intel.name),
            organization: validateOrganization(intel.organization),
            productInterests: intel.productInterests ?? [],
          }
        : scanConversationMessagesForLeadData(userMessages);

      // Intent signals: prefer extractor's decision; fall back to regex detectors.
      const isBulk = intel
        ? intel.intent.bulkInquiry || !!scannedData.organization
        : detectBulkInquiry(userMessages.map((m) => m.content)) || !!scannedData.organization;
      const isExitIntentNow = intel ? intel.intent.exitIntent : isExitIntent;

      // OOS tagging: extractor (or regex fallback) drives user-intent detection;
      // the reducer AND's this with catalog stock status (authoritative) via the
      // catalog-sourced intent_oos signal emitted below.
      const hasOosIntent = intel
        ? intel.intent.outOfStockAsk
        : detectOutOfStockContext(productResults, fullContent).length > 0;

      // TODO-OOS-CATALOG-SIGNAL — augment a pipeline-internal copy
      // of productResults with vector-matched OOS rows when the
      // visitor's user message references a specific OOS product.
      // Visitor-facing `productResults` stays in-stock-only (cards
      // shouldn't surface OOS items); only `productResultsForSignals`
      // sees the augmentation, and only emitCatalogSignals reads it.
      // Skipped entirely when there's no OOS intent — no need to
      // pay the embedding cost on every turn.
      let productResultsForSignals = productResults;
      if (hasOosIntent) {
        const lastUserMessage = userMessages.at(-1)?.content ?? '';
        const existingIds = new Set(productResults.map((p) => p.id));
        const oosCandidates = await this.lookupOosProductsForSignals(
          tenantId,
          lastUserMessage,
          existingIds,
        );
        if (oosCandidates.length > 0) {
          productResultsForSignals = [...productResults, ...oosCandidates];
        }
      }

      // Retroactive handoff flag — if the extractor says the user asked for a
      // human but the pre-stream regex didn't catch it, flag the conversation
      // so admin UI surfaces the needs-human badge on the next turn.
      const retroHandoff = intel?.intent.humanHandoff ?? false;

      // --- Write the Lead row via signal emission + reducer. ---
      // Normalize `customerData.phone` through the same validator the scanner
      // uses so the Lead.phone column is uniformly E.164 across ingestion paths
      // (guest via scanner/extractor, logged-in customer via WooCommerce).

      // --- Signal-driven path: emit per-source signals, let the reducer
      // reconcile them into the Lead row. Emitters are individually wrapped —
      // a DB hiccup on one source must not block the others or prevent the
      // reducer run.
      const emitCtx = {
        tenantId,
        conversationId,
        turnIndex: allMessages.length,
      };

      const normalizedCustomerPhone = customerData?.phone
        ? (validatePhone(customerData.phone) ?? undefined)
        : undefined;

      await Promise.all([
        emitLlmSignals(emitCtx, intel).catch((err) =>
          logger.warn({ err, conversationId }, 'emitLlmSignals failed'),
        ),
        emitRegexSignals(emitCtx, {
          email: scannedData.email,
          phone: scannedData.phone,
          name: scannedData.name,
          organization: scannedData.organization,
          productInterests: scannedData.productInterests,
        }).catch((err) =>
          logger.warn({ err, conversationId }, 'emitRegexSignals failed'),
        ),
        emitCatalogSignals(emitCtx, {
          // TODO-OOS-CATALOG-SIGNAL — pipeline-internal copy that
          // includes vector-matched OOS rows when the visitor asked
          // about a specific OOS product. See lookupOosProductsForSignals.
          productResults: productResultsForSignals.map((p) => ({
            id: p.id,
            name: p.name,
            stockStatus: p.stockStatus ?? null,
          })),
          oosIntent: hasOosIntent,
        }).catch((err) =>
          logger.warn({ err, conversationId }, 'emitCatalogSignals failed'),
        ),
        emitIdentitySignals(
          emitCtx,
          customerData?.email
            ? {
                wcCustomerId: customerData.id,
                email: customerData.email,
                firstName: customerData.firstName,
                lastName: customerData.lastName,
                phone: normalizedCustomerPhone,
              }
            : undefined,
        ).catch((err) =>
          logger.warn({ err, conversationId }, 'emitIdentitySignals failed'),
        ),
        emitMetaSignals(emitCtx, {
          bulkInquiry: isBulk,
          exitIntent: isExitIntentNow,
          handoffRequested: retroHandoff,
          oosAsk: hasOosIntent,
        }).catch((err) =>
          logger.warn({ err, conversationId }, 'emitMetaSignals failed'),
        ),
      ]);

      // Reducer itself swallows errors and returns null on failure.
      await this.leadReducer.rebuild(tenantId, conversationId, visitorId, webhookUrl);

      // --- Shadow extraction: log LLM/regex disagreements for tuning. ---
      // When the primary path used the LLM, `scannedData` is the LLM-mapped
      // result — to compare, we rerun the cheap regex scan here. When the
      // LLM failed and `scannedData` IS already the regex scan, reuse it.
      const regexIntelForShadow = intel
        ? scanConversationMessagesForLeadData(userMessages)
        : scannedData;
      await recordMismatches({
        tenantId,
        conversationId,
        turnIndex: allMessages.length,
        llmIntel: intel,
        regexIntel: {
          email: regexIntelForShadow.email,
          phone: regexIntelForShadow.phone,
          name: regexIntelForShadow.name,
        },
      });

      // --- Mark conversation metadata flags ---
      // Fresh-read just before the write so we merge with any flags written
      // by the synchronous uncertainty-handoff block (needsHuman=true), which
      // runs BEFORE this background job is dispatched.
      const leadNowHasContact = !!(
        scannedData.email ||
        scannedData.phone ||
        scannedData.organization ||
        customerData?.email
      );
      const metadataUpdates: Record<string, boolean> = {};
      if (leadNowHasContact) metadataUpdates['leadScanned'] = true;
      if (retroHandoff) metadataUpdates['needsHuman'] = true;

      if (Object.keys(metadataUpdates).length > 0) {
        try {
          const freshMeta = (await db.conversation.findUnique({
            where: { id: conversationId },
            select: { metadata: true },
          }))?.metadata as Record<string, string | number | boolean> | null;

          await db.conversation.update({
            where: { id: conversationId },
            data: {
              metadata: {
                ...(freshMeta ?? {}),
                ...metadataUpdates,
              },
            },
          });
        } catch (err) {
          logger.warn(
            { err, conversationId },
            'Failed to persist conversation metadata flags (leadScanned/needsHuman)',
          );
        }
      }
    } catch (err) {
      logger.error({ err, conversationId }, 'Lead capture failed');
    }
  }

  /**
   * Load the tenant's bot schedule and, if configured + outside hours, return a
   * short-circuit stream response per the configured out-of-hours behavior.
   * Returns null when the schedule is disabled or currently open → caller
   * proceeds to normal RAG/LLM flow.
   */
  private async applyBotSchedule(
    tenantId: string,
    conversationId: string,
    tenantConfig: TenantConfig,
    visitorId: string,
  ): Promise<SendMessageStreamResult | null> {
    let schedule;
    try {
      schedule = await this.botScheduleService.get(tenantId);
    } catch (err) {
      logger.warn({ err, tenantId }, 'Failed to load bot schedule; proceeding as open');
      return null;
    }
    if (!schedule || !schedule.enabled) return null;
    if (isWithinHours(schedule, new Date())) return null;

    const db = getDatabase();
    const fallback = "We're currently closed. We'll respond when we're back.";
    const baseMessage = schedule.outOfHoursMessage?.trim() || fallback;

    if (schedule.outOfHoursBehavior === 'offer_handoff') {
      // Prefer the contact-form path when the lead is incomplete.
      // TODO-232 M2: emit may throw FormEmitError on a DB failure; fall
      // through to the existing plain-text handoff branch below so the
      // visitor still sees a response rather than an unhandled 500.
      let emitted: ContactFormStreamPayload | null;
      try {
        emitted = await emitContactFormPrompt(tenantId, conversationId, visitorId);
      } catch (err) {
        if (err instanceof FormEmitError) {
          logger.warn(
            { err, tenantId, conversationId },
            'offer_handoff: form emit failed; falling back to plain-text handoff',
          );
          emitted = null;
        } else {
          throw err;
        }
      }
      if (emitted) {
        // Also mark the conversation as outOfHours — fresh-read merge inside
        // emitContactFormPrompt already set needsHuman + formShown, so merge
        // a second time here to add the outOfHours flag without stomping.
        try {
          const freshMeta = (await db.conversation.findUnique({
            where: { id: conversationId },
            select: { metadata: true },
          }))?.metadata as Record<string, unknown> | null;
          await db.conversation.update({
            where: { id: conversationId },
            data: {
              metadata: {
                ...(freshMeta ?? {}),
                outOfHours: true,
              } as Record<string, string | number | boolean>,
            },
          });
        } catch (err) {
          logger.warn({ err, conversationId }, 'offer_handoff outOfHours merge failed');
        }
        async function* formOnlyStream(): AsyncIterable<string> {
          // Widget renders form from contactForm chunk.
        }
        return {
          conversationId,
          assistantMessageId: emitted.messageId,
          stream: formOnlyStream(),
          needsHandoff: true,
          contactForm: emitted,
        };
      }

      const resolvedHandoff = resolveHandoff(tenantConfig);
      if (resolvedHandoff) {
        // Persist the canned message; the widget will render the WhatsApp
        // button off the `needsHandoff: true` done-event flag.
        const content = `${baseMessage}\n\n${resolvedHandoff.message}`;
        const assistantMessageId = generateId();
        await db.chatMessage.create({
          data: {
            id: assistantMessageId,
            conversationId,
            role: 'assistant',
            content,
            metadata: { intent: 'out_of_hours_handoff' },
          },
        });
        // Drive-by fix (TODO-220 Adjustment C): fresh-read merge so prior
        // flags (leadScanned, formShown) are preserved.
        try {
          const freshMeta = (await db.conversation.findUnique({
            where: { id: conversationId },
            select: { metadata: true },
          }))?.metadata as Record<string, unknown> | null;
          await db.conversation.update({
            where: { id: conversationId },
            data: {
              metadata: {
                ...(freshMeta ?? {}),
                needsHuman: true,
                outOfHours: true,
              } as Record<string, string | number | boolean>,
            },
          });
        } catch (err) {
          logger.warn({ err, conversationId }, 'offer_handoff metadata merge failed');
        }

        async function* stream(): AsyncIterable<string> {
          yield content;
        }
        return {
          conversationId,
          assistantMessageId,
          stream: stream(),
          needsHandoff: true,
        };
      }
      // No handoff configured — fall through to message_only path.
    }

    const leadAsk =
      schedule.outOfHoursBehavior === 'capture_lead'
        ? ' If you share your email or phone, we will reach out as soon as we are open.'
        : '';
    const content = `${baseMessage}${leadAsk}`;

    const assistantMessageId = generateId();
    await db.chatMessage.create({
      data: {
        id: assistantMessageId,
        conversationId,
        role: 'assistant',
        content,
        metadata: {
          intent: 'out_of_hours',
          behavior: schedule.outOfHoursBehavior,
        },
      },
    });
    await db.conversation.update({
      where: { id: conversationId },
      data: { metadata: { outOfHours: true } },
    });

    async function* stream(): AsyncIterable<string> {
      yield content;
    }
    return { conversationId, assistantMessageId, stream: stream() };
  }

  private async handleHandoff(
    conversationId: string,
    tenantConfig: TenantConfig,
    visitorId: string,
  ): Promise<SendMessageStreamResult> {
    const db = getDatabase();
    const tenantId = await getTenantIdForConversation(conversationId);

    // Prefer the contact-form path when the lead is incomplete — captures
    // structured contact details before the human agent picks up the thread.
    // Falls back to the plain-text handoff message when email+phone are both
    // already on file (tracker decision 2), when the form has already been
    // shown in this conversation (TODO-232 H3 atomic claim returns null for
    // losers), or when emit throws FormEmitError (TODO-232 M2 — DB failure;
    // caller falls through to the existing plain-text path below).
    if (tenantId) {
      let emitted: ContactFormStreamPayload | null;
      try {
        emitted = await emitContactFormPrompt(tenantId, conversationId, visitorId);
      } catch (err) {
        if (err instanceof FormEmitError) {
          logger.warn(
            { err, tenantId, conversationId },
            'explicit handoff: form emit failed; falling back to plain-text handoff',
          );
          emitted = null;
        } else {
          throw err;
        }
      }
      if (emitted) {
        async function* formOnlyStream(): AsyncIterable<string> {
          // Widget renders form from the `contactForm` SSE chunk, not tokens.
        }
        return {
          conversationId,
          assistantMessageId: emitted.messageId,
          stream: formOnlyStream(),
          needsHandoff: true,
          contactForm: emitted,
        };
      }
    }

    const resolved = resolveHandoff(tenantConfig);

    const content = resolved
      ? `${resolved.message}\n\n` +
        `Alternatively, share your email and question here, and our team will get back to you.`
      : `I'll connect you with our team right away. ` +
        `Please share your email and question here, and our team will get back to you.`;

    const assistantMessageId = generateId();
    await db.chatMessage.create({
      data: {
        id: assistantMessageId,
        conversationId,
        role: 'assistant',
        content,
        metadata: { intent: 'human_handoff' },
      },
    });

    // Drive-by fix (TODO-220 Adjustment C): fresh-read merge so prior flags
    // set earlier in the conversation (leadScanned, outOfHours, formShown)
    // are not stomped by this overwrite.
    try {
      const freshMeta = (await db.conversation.findUnique({
        where: { id: conversationId },
        select: { metadata: true },
      }))?.metadata as Record<string, unknown> | null;
      await db.conversation.update({
        where: { id: conversationId },
        data: {
          metadata: {
            ...(freshMeta ?? {}),
            needsHuman: true,
          } as Record<string, string | number | boolean>,
        },
      });
    } catch (err) {
      logger.warn({ err, conversationId }, 'handleHandoff metadata merge failed');
    }

    async function* singleResponse(): AsyncIterable<string> {
      yield content;
    }

    return {
      conversationId,
      assistantMessageId,
      stream: singleResponse(),
      needsHandoff: true,
    };
  }
}

/**
 * Small adapter used by handoff sites that only hold a conversationId to
 * reconstruct the tenant context. Returns `null` if the conversation row is
 * missing — callers gracefully fall back to the plain-text handoff path.
 */
async function getTenantIdForConversation(conversationId: string): Promise<string | null> {
  const db = getDatabase();
  const conv = await db.conversation.findUnique({
    where: { id: conversationId },
    select: { tenantId: true },
  });
  return conv?.tenantId ?? null;
}
