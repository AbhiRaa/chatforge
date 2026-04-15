import { generateId } from '@chatforge/core';
import pino from 'pino';

import { getDatabase } from '../../config/database.js';
import { leadSignalMismatchTotal } from '../../middleware/metrics.js';
import type { LeadIntel } from '../chat/lead-intel.extractor.js';
import { validateName } from '../chat/lead-intel.validators.js';

const logger = pino({ name: 'shadow-extractor' });

/**
 * Regex-derived intel the shadow extractor compares against the LLM output.
 * Only the fields the LLM and regex both attempt to extract are tracked —
 * organization is regex-weak so we skip it for now.
 */
export interface RegexIntel {
  email?: string | null;
  phone?: string | null;
  name?: string | null;
}

export interface RecordMismatchesInput {
  tenantId: string;
  conversationId: string;
  turnIndex: number;
  llmIntel: LeadIntel | null;
  regexIntel: RegexIntel;
}

type MismatchField = 'email' | 'phone' | 'name';
const FIELDS: readonly MismatchField[] = ['email', 'phone', 'name'] as const;

/**
 * Decide which source "wins" on disagreement, mirroring the lead-reducer's
 * confidence rules.
 *
 * - high/medium LLM confidence → LLM
 * - low LLM confidence → regex
 * - name specifically: LLM must ALSO pass `validateName` to win, because the
 *   reducer's `pickName` discards invalid LLM names before comparing to regex.
 *
 * When only one side has a value, that side trivially "wins" — but the caller
 * filters those out before invoking this (no disagreement to record).
 */
function resolveWinner(
  field: MismatchField,
  llmValue: string | null | undefined,
  confidence: LeadIntel['confidence'] | undefined,
): 'llm' | 'regex' {
  const llmStrong = confidence === 'high' || confidence === 'medium';
  if (!llmStrong) return 'regex';
  if (field === 'name') {
    return validateName(llmValue) ? 'llm' : 'regex';
  }
  return 'llm';
}

function normaliseForCompare(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase() : '';
}

function coerceField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Record LLM/regex disagreements for each of email/phone/name.
 *
 * One row per disagreeing field. Both-null or case-insensitive-equal pairs
 * are skipped. Errors are swallowed (logged at warn) — shadow extraction must
 * never break the chat flow.
 */
export async function recordMismatches(input: RecordMismatchesInput): Promise<void> {
  const { tenantId, conversationId, turnIndex, llmIntel, regexIntel } = input;
  const db = getDatabase();

  for (const field of FIELDS) {
    try {
      const rawLlm = llmIntel ? coerceField((llmIntel as Record<string, unknown>)[field]) : null;
      const rawRegex = coerceField(regexIntel[field]);

      if (!rawLlm && !rawRegex) continue;
      if (normaliseForCompare(rawLlm) === normaliseForCompare(rawRegex)) continue;

      const resolvedTo = resolveWinner(field, rawLlm, llmIntel?.confidence);

      await db.leadSignalMismatch.create({
        data: {
          id: generateId(),
          tenantId,
          conversationId,
          turnIndex,
          field,
          llmValue: rawLlm !== null ? (rawLlm as unknown as object) : undefined,
          regexValue: rawRegex !== null ? (rawRegex as unknown as object) : undefined,
          resolvedTo,
        },
      });

      try {
        leadSignalMismatchTotal.inc({ tenant_id: tenantId, field });
      } catch {
        // metric inc must never crash the shadow path
      }

      logger.warn(
        { tenantId, conversationId, turnIndex, field, resolvedTo },
        'lead.signal.mismatch',
      );
    } catch (err) {
      logger.error(
        { err, tenantId, conversationId, turnIndex, field },
        'lead.extractor.failure',
      );
    }
  }
}
