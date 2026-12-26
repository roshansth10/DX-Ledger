import {
  pgTable,
  uuid,
  text,
  boolean,
  timestamp,
  date,
  integer,
  bigserial,
  char,
  jsonb,
  customType,
  primaryKey,
  unique,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

const inet = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'inet';
  },
});

export type TenantRole = 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN_EVENT_STAFF';
export type ModuleKey =
  | 'core_billing'
  | 'venue_banquet'
  | 'public_venue_site'
  | 'retail_pos'
  | 'hotel_resort'
  | 'service_pro';
export type ComplianceMode = 'DEMO' | 'INTERNAL' | 'IRD_LIVE';
export type AdvanceTaxPolicy = 'NON_TAXABLE_DEPOSIT' | 'TAX_INVOICE_ON_ADVANCE';
export type NumberFormat = 'SOUTH_ASIA' | 'INTERNATIONAL';
export type TenantStatus = 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
export type BillingArrangement = 'ONE_TIME_LICENSE' | 'ANNUAL_MAINTENANCE' | 'SUBSCRIPTION';
export type RegulatoryState =
  | 'DOCUMENT_PREP'
  | 'PENDING_VERIFICATION'
  | 'APPROVED_PAN'
  | 'APPROVED_VAT'
  | 'CBMS_ENABLED';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  isShowcaseUser: boolean('is_showcase_user').notNull().default(false),
  mfaRequired: boolean('mfa_required').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenants = pgTable('tenants', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  legalName: text('legal_name').notNull(),
  displayName: text('display_name').notNull(),
  logoUrl: text('logo_url'),
  panNumber: text('pan_number'),
  vatRegistered: boolean('vat_registered').notNull().default(false),
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  website: text('website'),
  numberFormat: text('number_format').$type<NumberFormat>().notNull().default('SOUTH_ASIA'),
  complianceMode: text('compliance_mode').$type<ComplianceMode>().notNull().default('DEMO'),
  advanceTaxPolicy: text('advance_tax_policy')
    .$type<AdvanceTaxPolicy>()
    .notNull()
    .default('NON_TAXABLE_DEPOSIT'),
  subscriptionPlan: text('subscription_plan').notNull().default('TRIAL'),
  billingArrangement: text('billing_arrangement')
    .$type<BillingArrangement>()
    .notNull()
    .default('SUBSCRIPTION'),
  subscriptionExpiresAt: timestamp('subscription_expires_at', { withTimezone: true }),
  regulatoryState: text('regulatory_state')
    .$type<RegulatoryState>()
    .notNull()
    .default('DOCUMENT_PREP'),
  businessCategory: text('business_category').notNull().default('GENERAL'),
  currency: char('currency', { length: 3 }).notNull().default('NPR'),
  timezone: text('timezone').notNull().default('Asia/Kathmandu'),
  status: text('status').$type<TenantStatus>().notNull().default('ACTIVE'),
  isShowcaseTenant: boolean('is_showcase_tenant').notNull().default(false),
  retentionYears: integer('retention_years').notNull().default(6),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  activeTenantId: uuid('active_tenant_id').references(() => tenants.id),
  tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
  ipAddress: inet('ip_address'),
  userAgent: text('user_agent'),
  mfaVerifiedAt: timestamp('mfa_verified_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userMfaTotp = pgTable('user_mfa_totp', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  secretEncrypted: bytea('secret_encrypted').notNull(),
  recoveryCodesHashes: jsonb('recovery_codes_hashes').$type<string[]>().notNull(),
  enabledAt: timestamp('enabled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const loginAttempts = pgTable('login_attempts', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  identifier: text('identifier').notNull(),
  ipAddress: inet('ip_address'),
  succeeded: boolean('succeeded').notNull(),
  attemptedAt: timestamp('attempted_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenantBranches = pgTable(
  'tenant_branches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    address: text('address'),
    phone: text('phone'),
    isDefault: boolean('is_default').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.code)],
);

export const tenantModules = pgTable(
  'tenant_modules',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    moduleKey: text('module_key').$type<ModuleKey>().notNull(),
    isEnabled: boolean('is_enabled').notNull().default(false),
    enabledAt: timestamp('enabled_at', { withTimezone: true }),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.moduleKey] })],
);

export const tenantMemberships = pgTable(
  'tenant_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    branchId: uuid('branch_id'),
    role: text('role').$type<TenantRole>().notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.userId), unique().on(t.tenantId, t.id)],
);

export const supportAccessGrants = pgTable('support_access_grants', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  platformAdminUserId: uuid('platform_admin_user_id')
    .notNull()
    .references(() => users.id),
  approvedByUserId: uuid('approved_by_user_id')
    .notNull()
    .references(() => users.id),
  scope: text('scope').$type<'READ_ONLY' | 'DIAGNOSTIC'>().notNull().default('READ_ONLY'),
  reason: text('reason').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const fiscalYears = pgTable(
  'fiscal_years',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    bsStartDate: char('bs_start_date', { length: 10 }).notNull(),
    bsEndDate: char('bs_end_date', { length: 10 }).notNull(),
    adStartAt: timestamp('ad_start_at', { withTimezone: true }).notNull(),
    adEndAt: timestamp('ad_end_at', { withTimezone: true }).notNull(),
    isActive: boolean('is_active').notNull().default(false),
    isClosed: boolean('is_closed').notNull().default(false),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.code)],
);

export const taxRates = pgTable(
  'tax_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    code: text('code').notNull(),
    name: text('name').notNull(),
    rateBps: integer('rate_bps').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const authTokens = pgTable('auth_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tenantId: uuid('tenant_id').references(() => tenants.id),
  tokenType: text('token_type').$type<'INVITATION' | 'PASSWORD_RESET'>().notNull(),
  tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const regulatoryApprovals = pgTable('regulatory_approvals', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  targetState: text('target_state').$type<RegulatoryState>().notNull(),
  evidenceReference: text('evidence_reference').notNull(),
  panVatVerified: text('pan_vat_verified'),
  approvedByUserId: uuid('approved_by_user_id')
    .notNull()
    .references(() => users.id),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cbmsConfigurations = pgTable('cbms_configurations', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id),
  isEnabled: boolean('is_enabled').notNull().default(false),
  endpointUrl: text('endpoint_url'),
  sellerPan: text('seller_pan'),
  usernameEncrypted: bytea('username_encrypted'),
  passwordEncrypted: bytea('password_encrypted'),
  realtimeRequired: boolean('realtime_required').notNull().default(false),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cbmsOutbox = pgTable('cbms_outbox', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id),
  documentType: text('document_type').$type<'INVOICE' | 'CREDIT_NOTE'>().notNull(),
  documentId: uuid('document_id').notNull(),
  dedupeKey: char('dedupe_key', { length: 64 }).notNull(),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
  status: text('status')
    .$type<'DISABLED_DEMO' | 'PENDING' | 'RETRYING' | 'UNCERTAIN' | 'SYNCED' | 'FAILED'>()
    .notNull()
    .default('DISABLED_DEMO'),
  attemptCount: integer('attempt_count').notNull().default(0),
  nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
  lastHttpStatus: integer('last_http_status'),
  lastIrdCode: text('last_ird_code'),
  lastResponseRedacted: text('last_response_redacted'),
  lastError: text('last_error'),
  syncedAt: timestamp('synced_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const scheduledJobRuns = pgTable('scheduled_job_runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  jobName: text('job_name').notNull(),
  executionId: text('execution_id').notNull().unique(),
  status: text('status').$type<'RUNNING' | 'COMPLETED' | 'FAILED'>().notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
  errorMessage: text('error_message'),
});
