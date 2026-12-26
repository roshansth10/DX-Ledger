import {
  pgTable,
  bigserial,
  uuid,
  text,
  jsonb,
  timestamp,
  integer,
  bigint,
  char,
  customType,
  primaryKey,
  unique,
} from 'drizzle-orm/pg-core';

const inet = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'inet';
  },
});

export const auditLogs = pgTable('audit_logs', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  tenantId: uuid('tenant_id'),
  actorUserId: uuid('actor_user_id'),
  supportGrantId: uuid('support_grant_id'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  ipAddress: inet('ip_address'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    tenantId: uuid('tenant_id').notNull(),
    key: text('key').notNull(),
    endpoint: text('endpoint').notNull(),
    requestHash: char('request_hash', { length: 64 }).notNull(),
    statusCode: integer('status_code'),
    responseBody: jsonb('response_body').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.key] })],
);

export const documentSequences = pgTable(
  'document_sequences',
  {
    tenantId: uuid('tenant_id').notNull(),
    fiscalYearId: uuid('fiscal_year_id').notNull(),
    seriesCode: text('series_code').notNull(),
    prefix: text('prefix').notNull(),
    nextNumber: bigint('next_number', { mode: 'bigint' }).notNull().default(1n),
    padding: integer('padding').notNull().default(6),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.fiscalYearId, t.seriesCode] })],
);

export const documentPrintLogs = pgTable(
  'document_print_logs',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    tenantId: uuid('tenant_id').notNull(),
    documentType: text('document_type')
      .$type<'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'RECEIPT' | 'QUOTATION'>()
      .notNull(),
    documentId: uuid('document_id').notNull(),
    copyNumber: integer('copy_number').notNull(),
    copyLabel: text('copy_label').notNull(),
    format: text('format').$type<'A4' | 'THERMAL_80MM'>().notNull(),
    requestedBy: uuid('requested_by').notNull(),
    ipAddress: inet('ip_address'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.documentType, t.documentId, t.copyNumber)],
);
