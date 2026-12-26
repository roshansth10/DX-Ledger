import { redactSecrets } from '@/lib/crypto';
import { auditLogs } from '@/db/schema';
import type { DxDb } from '@/db';

export interface AuditEventInput {
  tenantId: string | null;
  actorUserId: string | null;
  supportGrantId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function writeAuditLog(tx: DxDb, input: AuditEventInput): Promise<void> {
  const safeMetadata = (redactSecrets(input.metadata ?? {}) as Record<string, unknown>) ?? {};
  await tx.insert(auditLogs).values({
    tenantId: input.tenantId,
    actorUserId: input.actorUserId,
    supportGrantId: input.supportGrantId ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    metadata: safeMetadata,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  });
}
