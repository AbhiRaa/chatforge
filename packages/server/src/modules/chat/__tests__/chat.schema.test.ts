import { describe, it, expect } from 'vitest';
import { SendMessageSchema } from '../chat.schema.js';

describe('SendMessageSchema', () => {
  it('should accept a valid visitorId', () => {
    const result = SendMessageSchema.safeParse({
      message: 'Hello',
      visitorId: 'visitor-123',
    });
    expect(result.success).toBe(true);
  });

  it('should reject empty visitorId', () => {
    const result = SendMessageSchema.safeParse({
      message: 'Hello',
      visitorId: '',
    });
    expect(result.success).toBe(false);
  });

  it('should accept visitorId at exactly 128 characters', () => {
    const result = SendMessageSchema.safeParse({
      message: 'Hello',
      visitorId: 'a'.repeat(128),
    });
    expect(result.success).toBe(true);
  });

  it('should reject visitorId longer than 128 characters', () => {
    const result = SendMessageSchema.safeParse({
      message: 'Hello',
      visitorId: 'a'.repeat(129),
    });
    expect(result.success).toBe(false);
  });

  it('should reject visitorId of 500 characters', () => {
    const result = SendMessageSchema.safeParse({
      message: 'Hello',
      visitorId: 'x'.repeat(500),
    });
    expect(result.success).toBe(false);
  });
});
