import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { decryptSecret, encryptSecret, sha256Hex } from '@/lib/crypto';

const ISSUER = 'DX Ledger';

export function generateTotpSetup(email: string): {
  base32Secret: string;
  otpauthUrl: string;
  encryptedSecret: Buffer;
  recoveryCodes: string[];
  recoveryCodesHashes: string[];
} {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: ISSUER,
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  const recoveryCodes = Array.from({ length: 8 }, () =>
    crypto.randomBytes(4).toString('hex').toUpperCase(),
  );
  const recoveryCodesHashes = recoveryCodes.map((code) => sha256Hex(code));

  return {
    base32Secret: secret.base32,
    otpauthUrl: totp.toString(),
    encryptedSecret: encryptSecret(secret.base32),
    recoveryCodes,
    recoveryCodesHashes,
  };
}

export function verifyTotpCode(
  secretOrEncrypted: string | Buffer,
  code: string,
  window = 1,
): boolean {
  const clean = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;

  const base32 =
    typeof secretOrEncrypted === 'string'
      ? secretOrEncrypted
      : decryptSecret(secretOrEncrypted);

  const totp = new OTPAuth.TOTP({
    issuer: ISSUER,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32),
  });

  const delta = totp.validate({ token: clean, window });
  return delta !== null;
}

export function hashRecoveryCode(code: string): string {
  return sha256Hex(code.trim().toUpperCase());
}
