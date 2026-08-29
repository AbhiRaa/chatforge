import { describe, it, expect } from 'vitest';
import { parseRedisConnectionUrl } from '../index.js';

describe('parseRedisConnectionUrl', () => {
  it('parses host and port from a plain redis:// URL', () => {
    const conn = parseRedisConnectionUrl('redis://localhost:6379');
    expect(conn.host).toBe('localhost');
    expect(conn.port).toBe(6379);
    expect(conn.password).toBeUndefined();
    expect(conn.tls).toBeUndefined();
  });

  it('preserves username and password from the URL', () => {
    const conn = parseRedisConnectionUrl('redis://default:supersecret@example.upstash.io:6379');
    expect(conn.username).toBe('default');
    expect(conn.password).toBe('supersecret');
  });

  it('enables TLS for a rediss:// URL', () => {
    const conn = parseRedisConnectionUrl('rediss://default:supersecret@example.upstash.io:6379');
    expect(conn.tls).toEqual({});
  });

  it('always sets maxRetriesPerRequest to null and enableReadyCheck to false (required by BullMQ)', () => {
    const conn = parseRedisConnectionUrl('redis://localhost:6379');
    expect(conn.maxRetriesPerRequest).toBeNull();
    expect(conn.enableReadyCheck).toBe(false);
  });
});
