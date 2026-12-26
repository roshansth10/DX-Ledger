import { and, eq, gt, isNull } from 'drizzle-orm';
import { getDb } from '@/db';
import { authTokens, users } from '@/db/schema';
import { generateOpaqueToken, sha256Hex } from '@/lib/crypto';

export type AuthTokenType = 'INVITATION' | 'PASSWORD_RESET';

const TOKEN_TTL_MS: Record<AuthTokenType, number> = {
  INVITATION: 1000 * 60 * 60 * 48, // 48 hours
  PASSWORD_RESET: 1000 * 60 * 60, // 1 hour
};

/**
 * Generates a single-use CSPRNG auth token stored SHA-256 hashed in `auth_tokens`.
 * Returns the raw token ONCE so the caller can deliver it securely (never logged/stored plaintext).
 */
export async function createAuthToken(params: {
  userId: string;
  tenantId?: string | null;
  tokenType: AuthTokenType;
  createdBy?: string | null;
  metadata?: Record<string, unknown>;
  ttlMs?: number;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + (params.ttlMs ?? TOKEN_TTL_MS[params.tokenType]));

  const db = getDb();
  await db.insert(authTokens).values({
    userId: params.userId,
    tenantId: params.tenantId ?? null,
    tokenType: params.tokenType,
    tokenHash,
    expiresAt,
    createdBy: params.createdBy ?? null,
    metadata: params.metadata ?? {},
  });

  return { rawToken, expiresAt };
}

export async function verifyAuthToken(rawToken: string, expectedType: AuthTokenType) {
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = sha256Hex(rawToken);
  const db = getDb();
  const [row] = await db
    .select({
      id: authTokens.id,
      userId: authTokens.userId,
      tenantId: authTokens.tenantId,
      expiresAt: authTokens.expiresAt,
      email: users.email,
      fullName: users.fullName,
    })
    .from(authTokens)
    .innerJoin(users, eq(users.id, authTokens.userId))
    .where(
      and(
        eq(authTokens.tokenHash, tokenHash),
        eq(authTokens.tokenType, expectedType),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return row ?? null;
}

/**
 * Atomically marks a valid token as consumed. Returns null if already used or expired.
 */
export async function consumeAuthToken(rawToken: string, expectedType: AuthTokenType) {
  if (!rawToken || rawToken.length < 32) return null;
  const tokenHash = sha256Hex(rawToken);
  const db = getDb();
  const [consumed] = await db
    .update(authTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(authTokens.tokenHash, tokenHash),
        eq(authTokens.tokenType, expectedType),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, new Date()),
      ),
    )
    .returning();

  return consumed ?? null;
}
