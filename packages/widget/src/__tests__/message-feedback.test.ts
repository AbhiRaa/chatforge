import { describe, it, expect, vi } from 'vitest';
import { createMessageList } from '../ui/message-list';
import type { ChatMessage } from '../types';

function makeAssistant(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-assist-1',
    role: 'assistant',
    content: 'Here is your answer.',
    timestamp: Date.now(),
    ...overrides,
  };
}

function makeUser(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-user-1',
    role: 'user',
    content: 'What is the price?',
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('message-list feedback thumbs', () => {
  it('renders thumb buttons on assistant messages when onFeedback is provided', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);
    list.addMessage(makeAssistant());

    const btns = list.element.querySelectorAll('.cf-feedback-btn');
    expect(btns).toHaveLength(2);

    const ariaLabels = Array.from(btns).map((b) => b.getAttribute('aria-label'));
    expect(ariaLabels).toContain('Rate this response as helpful');
    expect(ariaLabels).toContain('Rate this response as not helpful');
  });

  it('does not render thumbs on user messages', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);
    list.addMessage(makeUser());

    const btns = list.element.querySelectorAll('.cf-feedback-btn');
    expect(btns).toHaveLength(0);
  });

  it('does not render thumbs when onFeedback is not provided', () => {
    const list = createMessageList(); // no handler
    list.addMessage(makeAssistant());

    const btns = list.element.querySelectorAll('.cf-feedback-btn');
    expect(btns).toHaveLength(0);
  });

  it('calls onFeedback with rating=1 when thumbs-up is clicked', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);
    list.addMessage(makeAssistant({ id: 'msg-abc' }));

    const up = list.element.querySelector(
      '.cf-feedback-btn[data-rating="up"]',
    ) as HTMLButtonElement;
    up.click();

    expect(onFeedback).toHaveBeenCalledWith('msg-abc', 1);
  });

  it('calls onFeedback with rating=-1 when thumbs-down is clicked', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);
    list.addMessage(makeAssistant({ id: 'msg-xyz' }));

    const down = list.element.querySelector(
      '.cf-feedback-btn[data-rating="down"]',
    ) as HTMLButtonElement;
    down.click();

    expect(onFeedback).toHaveBeenCalledWith('msg-xyz', -1);
  });

  it('highlights the active thumb and unhighlights the other on click', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);
    list.addMessage(makeAssistant());

    const up = list.element.querySelector(
      '.cf-feedback-btn[data-rating="up"]',
    ) as HTMLButtonElement;
    const down = list.element.querySelector(
      '.cf-feedback-btn[data-rating="down"]',
    ) as HTMLButtonElement;

    up.click();
    expect(up.classList.contains('is-active')).toBe(true);
    expect(down.classList.contains('is-active')).toBe(false);

    down.click();
    expect(up.classList.contains('is-active')).toBe(false);
    expect(down.classList.contains('is-active')).toBe(true);
  });

  it('is a no-op when the same thumb is clicked twice', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);
    list.addMessage(makeAssistant());

    const up = list.element.querySelector(
      '.cf-feedback-btn[data-rating="up"]',
    ) as HTMLButtonElement;
    up.click();
    up.click();

    expect(onFeedback).toHaveBeenCalledTimes(1);
  });

  it('tags the bubble wrapper with data-message-id for debugging + testing', () => {
    const list = createMessageList(() => {});
    list.addMessage(makeAssistant({ id: 'msg-stable' }));

    const wrapper = list.element.querySelector(
      '.cf-message-assistant',
    ) as HTMLElement;
    expect(wrapper.dataset.messageId).toBe('msg-stable');
  });

  it('attaches thumbs to the streaming bubble when finishStreaming receives a messageId', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);

    // Simulate streaming content + finalization.
    list.updateStreamingMessage('assistant response');
    list.finishStreaming('msg-stream-1');

    const btns = list.element.querySelectorAll('.cf-feedback-btn');
    expect(btns).toHaveLength(2);

    const up = list.element.querySelector(
      '.cf-feedback-btn[data-rating="up"]',
    ) as HTMLButtonElement;
    up.click();
    expect(onFeedback).toHaveBeenCalledWith('msg-stream-1', 1);
  });

  it('does not attach thumbs to the streaming bubble when messageId is missing', () => {
    const onFeedback = vi.fn();
    const list = createMessageList(onFeedback);

    list.updateStreamingMessage('response');
    list.finishStreaming(); // no messageId

    const btns = list.element.querySelectorAll('.cf-feedback-btn');
    expect(btns).toHaveLength(0);
  });
});
