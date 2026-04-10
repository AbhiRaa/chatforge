import { describe, it, expect } from 'vitest';
import { validateOutboundUrlSync } from '../url-guard.js';

describe('validateOutboundUrlSync', () => {
  it('allows HTTPS URLs with public hostnames', () => {
    expect(() => validateOutboundUrlSync('https://example.com')).not.toThrow();
  });

  it('allows HTTPS URLs with public IPs', () => {
    expect(() => validateOutboundUrlSync('https://8.8.8.8/path')).not.toThrow();
  });

  it('rejects HTTP URLs', () => {
    expect(() => validateOutboundUrlSync('http://example.com')).toThrow(
      'Only HTTPS URLs are allowed',
    );
  });

  it('rejects invalid URLs', () => {
    expect(() => validateOutboundUrlSync('not-a-url')).toThrow('Invalid URL');
  });

  it('rejects loopback IP 127.0.0.1', () => {
    expect(() => validateOutboundUrlSync('https://127.0.0.1')).toThrow(
      'private/internal',
    );
  });

  it('rejects private IP 10.x.x.x', () => {
    expect(() => validateOutboundUrlSync('https://10.0.0.1')).toThrow(
      'private/internal',
    );
  });

  it('rejects private IP 172.16.x.x', () => {
    expect(() => validateOutboundUrlSync('https://172.16.0.1')).toThrow(
      'private/internal',
    );
  });

  it('rejects private IP 192.168.x.x', () => {
    expect(() => validateOutboundUrlSync('https://192.168.1.1')).toThrow(
      'private/internal',
    );
  });

  it('rejects link-local IP 169.254.x.x', () => {
    expect(() => validateOutboundUrlSync('https://169.254.169.254')).toThrow(
      'private/internal',
    );
  });

  it('rejects 0.0.0.0', () => {
    expect(() => validateOutboundUrlSync('https://0.0.0.0')).toThrow(
      'private/internal',
    );
  });

  it('does not reject hostnames (DNS resolution is not done synchronously)', () => {
    // Sync version only blocks raw IPs, not hostnames that might resolve to private IPs
    expect(() => validateOutboundUrlSync('https://localhost')).not.toThrow();
  });
});
