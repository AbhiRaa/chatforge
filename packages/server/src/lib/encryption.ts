import crypto from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

let _cachedKey: Buffer | undefined;

function getKey(): Buffer {
  if (_cachedKey) return _cachedKey;

  const raw = process.env['ENCRYPTION_KEY'];
  if (!raw) {
    throw new Error(
      'ENCRYPTION_KEY environment variable is required. Generate one with: openssl rand -base64 32',
    );
  }
  const buffer = Buffer.from(raw, 'base64');
  if (buffer.length !== KEY_LENGTH) {
    throw new Error(
      `ENCRYPTION_KEY must decode to exactly ${KEY_LENGTH} bytes (got ${buffer.length}). Generate with: openssl rand -base64 32`,
    );
  }
  _cachedKey = buffer;
  return buffer;
}

/** Clear the cached key. Test-only helper — production code should never call this. */
export function __resetEncryptionKeyCacheForTests(): void {
  _cachedKey = undefined;
}

export function encrypt(plaintext: string): string {
  if (typeof plaintext !== 'string') {
    throw new TypeError('encrypt() requires a string input');
  }
  const key = getKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

export function decrypt(ciphertext: string): string {
  if (typeof ciphertext !== 'string') {
    throw new TypeError('decrypt() requires a string input');
  }
  const buffer = Buffer.from(ciphertext, 'base64');
  if (buffer.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Invalid ciphertext: too short to contain IV + auth tag');
  }
  const key = getKey();
  const iv = buffer.subarray(0, IV_LENGTH);
  const authTag = buffer.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = buffer.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Heuristic check: does this string look like an encrypted blob produced by `encrypt()`?
 *
 * Used so write paths are idempotent (don't double-encrypt) and read paths can
 * accept both old plaintext values and new encrypted values during migration.
 *
 * NOT a security boundary — a plaintext value that happens to look like base64
 * of ≥28 bytes will return true. That's acceptable because this is only a hint:
 * `decrypt()` still fails loudly if the auth tag is wrong.
 */
export function isEncrypted(value: string): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  // Base64 alphabet only, optional padding
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  try {
    const buffer = Buffer.from(value, 'base64');
    if (buffer.length < IV_LENGTH + AUTH_TAG_LENGTH) return false;
    // Round-trip check: re-encoded base64 must match (ignoring padding)
    return buffer.toString('base64').replace(/=+$/, '') === value.replace(/=+$/, '');
  } catch {
    return false;
  }
}
