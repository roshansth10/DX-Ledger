import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, redactSecrets, sha256Hex } from '@/lib/crypto';
import { hashPassword, verifyPassword } from '@/lib/auth/password';

describe('crypto & password security helpers', () => {
  it('round-trips AES-256-GCM encryption', () => {
    const key = crypto.randomBytes(32);
    const secret = 'JBSWY3DPEHPK3PXP';
    const encrypted = encryptSecret(secret, key);
    expect(decryptSecret(encrypted, key)).toBe(secret);
    expect(() => decryptSecret(encrypted, crypto.randomBytes(32))).toThrow();
  });

  it('redacts sensitive keys recursively', () => {
    const out = redactSecrets({
      user: 'owner@everestbanquets.demo',
      password: 'secret-value',
      nested: { apiKey: '123', totpSecret: 'ABC', safe: 'ok' },
    });
    expect(out).toEqual({
      user: 'owner@everestbanquets.demo',
      password: '[REDACTED]',
      nested: { apiKey: '[REDACTED]', totpSecret: '[REDACTED]', safe: 'ok' },
    });
  });

  it('hashes and verifies passwords with Argon2id and hashes tokens with SHA-256', async () => {
    const hashed = await hashPassword('StrongDemoPass!123');
    expect(hashed.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hashed, 'StrongDemoPass!123')).toBe(true);
    expect(await verifyPassword(hashed, 'wrong-password')).toBe(false);
    expect(sha256Hex('abc')).toHaveLength(64);
  });
});
