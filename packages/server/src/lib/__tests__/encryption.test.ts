import crypto from 'node:crypto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import {
  encrypt,
  decrypt,
  isEncrypted,
  __resetEncryptionKeyCacheForTests,
} from '../encryption.js';

const VALID_KEY_B64 = crypto.randomBytes(32).toString('base64');

describe('encryption', () => {
  let originalKey: string | undefined;

  beforeEach(() => {
    originalKey = process.env['ENCRYPTION_KEY'];
    process.env['ENCRYPTION_KEY'] = VALID_KEY_B64;
    __resetEncryptionKeyCacheForTests();
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env['ENCRYPTION_KEY'];
    else process.env['ENCRYPTION_KEY'] = originalKey;
    __resetEncryptionKeyCacheForTests();
  });

  describe('encrypt / decrypt round-trip', () => {
    it('recovers the original plaintext', () => {
      const plaintext = 'cs_1234567890abcdef';
      expect(decrypt(encrypt(plaintext))).toBe(plaintext);
    });

    it('produces a different ciphertext for each encrypt() call (random IV)', () => {
      const a = encrypt('same-value');
      const b = encrypt('same-value');
      expect(a).not.toBe(b);
      expect(decrypt(a)).toBe('same-value');
      expect(decrypt(b)).toBe('same-value');
    });

    it('roundtrips unicode and non-ASCII', () => {
      const plaintext = 'héllo 世界 🔐 emoji';
      expect(decrypt(encrypt(plaintext))).toBe(plaintext);
    });

    it('roundtrips empty string', () => {
      expect(decrypt(encrypt(''))).toBe('');
    });

    it('roundtrips a long string (>1KB)', () => {
      const plaintext = 'a'.repeat(4096);
      expect(decrypt(encrypt(plaintext))).toBe(plaintext);
    });
  });

  describe('tamper detection', () => {
    it('throws when the ciphertext body is modified', () => {
      const ct = encrypt('secret');
      const bytes = Buffer.from(ct, 'base64');
      // Flip the last byte of the ciphertext body (past IV + authTag).
      bytes[bytes.length - 1] = (bytes[bytes.length - 1]! ^ 0xff) & 0xff;
      const tampered = bytes.toString('base64');
      expect(() => decrypt(tampered)).toThrow();
    });

    it('throws when the auth tag is modified', () => {
      const ct = encrypt('secret');
      const bytes = Buffer.from(ct, 'base64');
      bytes[12] = (bytes[12]! ^ 0xff) & 0xff; // first byte of authTag
      const tampered = bytes.toString('base64');
      expect(() => decrypt(tampered)).toThrow();
    });

    it('throws when the IV is modified', () => {
      const ct = encrypt('secret');
      const bytes = Buffer.from(ct, 'base64');
      bytes[0] = (bytes[0]! ^ 0xff) & 0xff; // first byte of IV
      const tampered = bytes.toString('base64');
      expect(() => decrypt(tampered)).toThrow();
    });

    it('throws when the ciphertext is too short to contain IV + auth tag', () => {
      expect(() => decrypt(Buffer.alloc(10).toString('base64'))).toThrow('too short');
    });
  });

  describe('isEncrypted heuristic', () => {
    it('returns true for values produced by encrypt()', () => {
      expect(isEncrypted(encrypt('any-value'))).toBe(true);
    });

    it('returns false for short base64-looking strings', () => {
      expect(isEncrypted('abc=')).toBe(false);
    });

    it('returns false for obvious plaintext credentials (not base64)', () => {
      expect(isEncrypted('cs_1234567890abcdef')).toBe(false);
    });

    it('returns false for plaintext with non-base64 characters', () => {
      expect(isEncrypted('hello world!')).toBe(false);
    });

    it('returns false for empty string', () => {
      expect(isEncrypted('')).toBe(false);
    });

    it('returns false for non-string inputs', () => {
      expect(isEncrypted(null as unknown as string)).toBe(false);
      expect(isEncrypted(undefined as unknown as string)).toBe(false);
      expect(isEncrypted(123 as unknown as string)).toBe(false);
    });
  });

  describe('key validation', () => {
    it('throws when ENCRYPTION_KEY is missing', () => {
      delete process.env['ENCRYPTION_KEY'];
      __resetEncryptionKeyCacheForTests();
      expect(() => encrypt('x')).toThrow(/ENCRYPTION_KEY.*required/);
      expect(() => decrypt('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')).toThrow(
        /ENCRYPTION_KEY.*required/,
      );
    });

    it('throws when ENCRYPTION_KEY decodes to the wrong length', () => {
      process.env['ENCRYPTION_KEY'] = Buffer.alloc(16).toString('base64'); // 16 bytes, not 32
      __resetEncryptionKeyCacheForTests();
      expect(() => encrypt('x')).toThrow(/exactly 32 bytes/);
    });
  });
});
