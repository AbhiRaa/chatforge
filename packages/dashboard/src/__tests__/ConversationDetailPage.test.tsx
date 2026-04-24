import { describe, it, expect } from 'vitest';
import { render, within } from '@testing-library/react';
import {
  ContactFormPromptBubble,
  ContactFormReceiptBubble,
  type ContactFormPromptMeta,
  type ContactFormResponseMeta,
  type Message,
} from '../pages/ConversationDetailPage.js';

function makeMessage(partial: Partial<Message> & { id: string }): Message {
  return {
    role: 'assistant',
    content: 'Introduce yourself to deliver your message.',
    createdAt: '2026-04-23T13:06:00Z',
    ...partial,
  };
}

function promptMeta(state: 'pending' | 'submitted'): ContactFormPromptMeta {
  return {
    type: 'contact-form',
    state,
    fields: ['firstName', 'lastName', 'email', 'phone'],
    required: ['firstName', 'email', 'phone'],
  };
}

function receiptMeta(): ContactFormResponseMeta {
  return {
    type: 'contact-form-response',
    parentMessageId: 'msg-prompt-1',
    values: {
      firstName: 'Abhinav',
      lastName: 'Abhinav',
      email: 'abhinav03031999@gmail.com',
      phone: '+919650382303',
    },
  };
}

describe('ContactFormPromptBubble', () => {
  it('renders "requested" (not "submitted") when state is pending', () => {
    const { container } = render(
      <ContactFormPromptBubble
        msg={makeMessage({ id: 'msg-prompt-1' })}
        meta={promptMeta('pending')}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toMatch(/Contact form · requested/);
    expect(text).not.toMatch(/Contact form · submitted/);
  });

  it('renders "requested" even when state has flipped to submitted — regression guard for TODO-231', () => {
    // TODO-231 root cause: the same ChatMessage row's metadata.state flips
    // pending→submitted once the visitor fills the form. The prompt bubble
    // used to key its chip off that state, so it became "submitted" after
    // the visitor submitted. The prompt represents the *request*; its
    // label must never flip.
    const { container } = render(
      <ContactFormPromptBubble
        msg={makeMessage({ id: 'msg-prompt-1' })}
        meta={promptMeta('submitted')}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toMatch(/Contact form · requested/);
    expect(text).not.toMatch(/Contact form · submitted/);
  });
});

describe('ContactFormReceiptBubble', () => {
  it('renders "submitted"', () => {
    const { container } = render(
      <ContactFormReceiptBubble
        msg={makeMessage({
          id: 'msg-receipt-1',
          role: 'user',
          content: '',
          createdAt: '2026-04-23T13:08:43Z',
        })}
        meta={receiptMeta()}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toMatch(/Contact form · submitted/);
  });

  it('renders the captured field values', () => {
    const { container } = render(
      <ContactFormReceiptBubble
        msg={makeMessage({
          id: 'msg-receipt-1',
          role: 'user',
          content: '',
          createdAt: '2026-04-23T13:08:43Z',
        })}
        meta={receiptMeta()}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).toContain('Abhinav');
    expect(text).toContain('abhinav03031999@gmail.com');
    expect(text).toContain('+919650382303');
  });
});

describe('Contact-form label distinction — TODO-231', () => {
  it('prompt and receipt bubbles carry distinct, non-substring-equal labels', () => {
    // The original bug had both bubbles rendering the exact string "Contact
    // form submitted". This test asserts the two labels diverge — prompt
    // says "requested", receipt says "submitted" — so they can never
    // visually collapse into the same string again.
    const prompt = render(
      <ContactFormPromptBubble
        msg={makeMessage({ id: 'msg-prompt-1' })}
        meta={promptMeta('pending')}
      />,
    );
    const receipt = render(
      <ContactFormReceiptBubble
        msg={makeMessage({
          id: 'msg-receipt-1',
          role: 'user',
          content: '',
          createdAt: '2026-04-23T13:08:43Z',
        })}
        meta={receiptMeta()}
      />,
    );

    const promptLabel = within(prompt.container).getByText(/^Contact form · /);
    const receiptLabel = within(receipt.container).getByText(/^Contact form · /);

    expect(promptLabel.textContent).toBe('Contact form · requested');
    expect(receiptLabel.textContent).toBe('Contact form · submitted');
    expect(promptLabel.textContent).not.toBe(receiptLabel.textContent);
  });
});
