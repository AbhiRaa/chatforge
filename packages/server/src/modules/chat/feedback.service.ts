import { generateId } from '@chatforge/core';

import { getDatabase } from '../../config/database.js';
import { AppError } from '../../lib/errors.js';

/**
 * Upserts a thumbs-up/down rating for an assistant message. The (tenantId,
 * messageId) pair is enforced by schema: `MessageFeedback.messageId` is unique
 * and the lookup verifies the message belongs to the resolved tenant, so a
 * widget armed with tenant A's publishable key cannot leave feedback on
 * tenant B's message.
 *
 * Repeated calls upsert the row — toggling rating is supported; clicking the
 * same thumb twice is effectively a no-op.
 */
export class FeedbackService {
  async upsertFeedback(
    tenantId: string,
    messageId: string,
    rating: 1 | -1,
  ): Promise<void> {
    const db = getDatabase();

    const message = await db.chatMessage.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        role: true,
        conversation: { select: { tenantId: true } },
      },
    });

    if (!message || message.conversation.tenantId !== tenantId) {
      throw new AppError('Message not found', 404, 'MESSAGE_NOT_FOUND');
    }

    // Only assistant messages accept feedback — users can't rate their own.
    if (message.role !== 'assistant') {
      throw new AppError(
        'Only assistant messages can receive feedback',
        400,
        'FEEDBACK_INVALID_ROLE',
      );
    }

    await db.messageFeedback.upsert({
      where: { messageId },
      update: { rating },
      create: {
        id: generateId(),
        tenantId,
        messageId,
        rating,
      },
    });
  }
}
