/**
 * Nepal IRD Central Billing Monitoring System (CBMS) Integration Adapter.
 *
 * Official Reference:
 *   - Invoice endpoint:      https://cbapi.ird.gov.np/api/bill
 *   - Sales return endpoint: https://cbapi.ird.gov.np/api/billreturn
 *
 * Hard safety rule:
 *   Live network transmission is strictly blocked unless BOTH:
 *     1. Server env `COMPLIANCE_IRD_LISTING_APPROVED === 'true'`
 *     2. Tenant `regulatory_state === 'CBMS_ENABLED'` AND `cbms_configurations.is_enabled === true`
 */
import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { withTenantTx, type DxDb } from '@/db';
import { cbmsConfigurations, cbmsOutbox, tenants } from '@/db/schema';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { paisaToPlainString } from '@/lib/money';

export interface CbmsInvoicePayload {
  username: string;
  password: string;
  seller_pan: string;
  buyer_pan: string;
  buyer_name: string;
  fiscal_year: string; // e.g., "2083.084"
  invoice_number: string;
  invoice_date: string; // BS YYYY.MM.DD
  total_sales: number;
  taxable_sales_vat: number;
  vat: number;
  excisable_amount: number;
  excise: number;
  taxable_sales_hst: number;
  hst: number;
  amount_for_esf: number;
  esf: number;
  export_sales: number;
  tax_exempted_sales: number;
  isrealtime: boolean;
  datetimeClient: string;
}

export interface CbmsCreditNotePayload extends Omit<CbmsInvoicePayload, 'invoice_number' | 'invoice_date'> {
  ref_invoice_number: string;
  credit_note_number: string;
  credit_note_date: string;
  reason_for_return: string;
}

export interface CbmsTransportResponse {
  httpStatus: number;
  body: string;
}

export type CbmsTransportFn = (
  endpointUrl: string,
  payload: Record<string, unknown>,
) => Promise<CbmsTransportResponse>;

export function toCbmsFiscalYear(code: string): string {
  const m = /^(\d{4})\/(\d{2})$/.exec(code.trim());
  if (!m) return code.replace('/', '.');
  return `${m[1]}.${m[2]!.padStart(3, '0')}`;
}

export function toCbmsBsDate(bsIso: string): string {
  return bsIso.trim().replaceAll('-', '.');
}

export function buildCbmsInvoicePayload(params: {
  username: string;
  password: string;
  sellerPan: string;
  buyerPan?: string | null;
  buyerName: string;
  fiscalYearCode: string;
  invoiceNumber: string;
  invoiceDateBs: string;
  grandTotalPaisa: bigint;
  taxablePaisa: bigint;
  vatPaisa: bigint;
  exemptPaisa: bigint;
  isRealtime: boolean;
  issuedAtIso: string;
}): CbmsInvoicePayload {
  return {
    username: params.username,
    password: params.password,
    seller_pan: params.sellerPan,
    buyer_pan: params.buyerPan ?? '',
    buyer_name: params.buyerName,
    fiscal_year: toCbmsFiscalYear(params.fiscalYearCode),
    invoice_number: params.invoiceNumber,
    invoice_date: toCbmsBsDate(params.invoiceDateBs),
    total_sales: Number(paisaToPlainString(params.grandTotalPaisa)),
    taxable_sales_vat: Number(paisaToPlainString(params.taxablePaisa)),
    vat: Number(paisaToPlainString(params.vatPaisa)),
    excisable_amount: 0,
    excise: 0,
    taxable_sales_hst: 0,
    hst: 0,
    amount_for_esf: 0,
    esf: 0,
    export_sales: 0,
    tax_exempted_sales: Number(paisaToPlainString(params.exemptPaisa)),
    isrealtime: params.isRealtime,
    datetimeClient: params.issuedAtIso,
  };
}

/**
 * Strips credentials/secrets before storing or displaying any CBMS payload or response log.
 */
export function redactCbmsLog(input: unknown): string {
  const str = typeof input === 'string' ? input : JSON.stringify(input ?? {});
  return str
    .replace(/("password"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .replace(/("username"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .replace(/("authorization"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .slice(0, 1500);
}

export function computeCbmsDedupeKey(
  tenantId: string,
  documentType: 'INVOICE' | 'CREDIT_NOTE',
  documentId: string,
): string {
  return crypto
    .createHash('sha256')
    .update(`${tenantId}:${documentType}:${documentId}`)
    .digest('hex');
}

export function classifyIrdCode(code: string): 'SYNCED' | 'FAILED' | 'RETRYING' {
  if (code === '200' || code === '101') return 'SYNCED'; // 101 = Bill already exists (reconciled!)
  if (code === '100' || code === '102' || code === '104') return 'FAILED'; // credential/schema error
  return 'RETRYING';
}

export async function enqueueCbmsOutboxTx(
  tx: DxDb,
  params: {
    tenantId: string;
    documentType: 'INVOICE' | 'CREDIT_NOTE';
    documentId: string;
    payloadWithoutSecrets: Record<string, unknown>;
    liveAuthorized: boolean;
  },
) {
  const dedupeKey = computeCbmsDedupeKey(params.tenantId, params.documentType, params.documentId);
  const status =
    params.liveAuthorized && process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true'
      ? 'PENDING'
      : 'DISABLED_DEMO';

  await tx
    .insert(cbmsOutbox)
    .values({
      tenantId: params.tenantId,
      documentType: params.documentType,
      documentId: params.documentId,
      dedupeKey,
      payloadJson: JSON.parse(redactCbmsLog(params.payloadWithoutSecrets)),
      status,
      attemptCount: 0,
    })
    .onConflictDoNothing();
}

export async function processCbmsOutboxItem(params: {
  tenantId: string;
  userId: string;
  outboxId: string;
  transport?: CbmsTransportFn;
  allowTestMode?: boolean;
}) {
  const isEnvApproved = process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true';
  if (!isEnvApproved && !params.allowTestMode) {
    return {
      status: 'BLOCKED' as const,
      error: 'Live CBMS transmission is locked (COMPLIANCE_IRD_LISTING_APPROVED is false).',
    };
  }

  return withTenantTx({ tenantId: params.tenantId, userId: params.userId }, async (tx) => {
    const [tenant] = await tx
      .select({ regulatoryState: tenants.regulatoryState })
      .from(tenants)
      .where(eq(tenants.id, params.tenantId))
      .limit(1);
    const [cfg] = await tx
      .select()
      .from(cbmsConfigurations)
      .where(eq(cbmsConfigurations.tenantId, params.tenantId))
      .limit(1);
    const [row] = await tx
      .select()
      .from(cbmsOutbox)
      .where(and(eq(cbmsOutbox.id, params.outboxId), eq(cbmsOutbox.tenantId, params.tenantId)))
      .limit(1);

    if (!row) return { status: 'NOT_FOUND' as const };
    if (!params.allowTestMode && (tenant?.regulatoryState !== 'CBMS_ENABLED' || !cfg?.isEnabled)) {
      return {
        status: 'BLOCKED' as const,
        error: 'CBMS is not activated for this tenant.',
      };
    }

    const username = cfg?.usernameEncrypted ? decryptSecret(cfg.usernameEncrypted) : '';
    const password = cfg?.passwordEncrypted ? decryptSecret(cfg.passwordEncrypted) : '';
    const endpoint =
      cfg?.endpointUrl ||
      (row.documentType === 'CREDIT_NOTE'
        ? 'https://cbapi.ird.gov.np/api/billreturn'
        : 'https://cbapi.ird.gov.np/api/bill');

    const fullPayload: Record<string, unknown> = {
      ...row.payloadJson,
      username,
      password,
      seller_pan: cfg?.sellerPan ?? row.payloadJson.seller_pan ?? '',
    };

    const transport: CbmsTransportFn =
      params.transport ??
      (async (url, payload) => {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        });
        return { httpStatus: res.status, body: await res.text() };
      });

    try {
      const resp = await transport(endpoint, fullPayload);
      const code = resp.body.replace(/"/g, '').trim();
      const nextStatus = classifyIrdCode(code);
      const redacted = redactCbmsLog(resp.body);
      const nextRetry =
        nextStatus === 'RETRYING'
          ? new Date(Date.now() + Math.min(3600, 60 * 2 ** row.attemptCount) * 1000)
          : null;

      await tx
        .update(cbmsOutbox)
        .set({
          status: nextStatus,
          attemptCount: row.attemptCount + 1,
          nextRetryAt: nextRetry,
          lastHttpStatus: resp.httpStatus,
          lastIrdCode: code.slice(0, 16),
          lastResponseRedacted: redacted,
          lastError: nextStatus === 'SYNCED' ? null : `IRD code ${code}`,
          syncedAt: nextStatus === 'SYNCED' ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(cbmsOutbox.id, row.id));

      return { status: nextStatus, irdCode: code, redacted };
    } catch (err) {
      // Network timeout or uncertain response: MUST reconcile before blindly resending!
      const msg = err instanceof Error ? err.message : 'Network timeout';
      await tx
        .update(cbmsOutbox)
        .set({
          status: 'UNCERTAIN',
          attemptCount: row.attemptCount + 1,
          lastError: redactCbmsLog(msg),
          updatedAt: new Date(),
        })
        .where(eq(cbmsOutbox.id, row.id));

      return { status: 'UNCERTAIN' as const, error: msg };
    }
  });
}

export async function getCbmsSettingsAndQueue(ctx: { tenantId: string; userId: string }) {
  return withTenantTx(ctx, async (tx) => {
    const [cfg] = await tx
      .select({
        isEnabled: cbmsConfigurations.isEnabled,
        endpointUrl: cbmsConfigurations.endpointUrl,
        sellerPan: cbmsConfigurations.sellerPan,
        realtimeRequired: cbmsConfigurations.realtimeRequired,
        hasCredentials: cbmsConfigurations.usernameEncrypted,
        updatedAt: cbmsConfigurations.updatedAt,
      })
      .from(cbmsConfigurations)
      .where(eq(cbmsConfigurations.tenantId, ctx.tenantId))
      .limit(1);

    const outbox = await tx
      .select({
        id: cbmsOutbox.id,
        documentType: cbmsOutbox.documentType,
        documentId: cbmsOutbox.documentId,
        status: cbmsOutbox.status,
        attemptCount: cbmsOutbox.attemptCount,
        lastIrdCode: cbmsOutbox.lastIrdCode,
        lastError: cbmsOutbox.lastError,
        syncedAt: cbmsOutbox.syncedAt,
        createdAt: cbmsOutbox.createdAt,
      })
      .from(cbmsOutbox)
      .where(eq(cbmsOutbox.tenantId, ctx.tenantId))
      .orderBy(desc(cbmsOutbox.createdAt))
      .limit(50);

    return {
      envApproved: process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true',
      config: cfg
        ? {
            isEnabled: cfg.isEnabled,
            endpointUrl: cfg.endpointUrl ?? 'https://cbapi.ird.gov.np/api/bill',
            sellerPan: cfg.sellerPan ?? '',
            realtimeRequired: cfg.realtimeRequired,
            hasCredentials: Boolean(cfg.hasCredentials),
            updatedAt: cfg.updatedAt.toISOString(),
          }
        : null,
      outbox: outbox.map((o) => ({
        ...o,
        syncedAt: o.syncedAt?.toISOString() ?? null,
        createdAt: o.createdAt.toISOString(),
      })),
    };
  });
}

export async function saveCbmsConfiguration(
  ctx: { tenantId: string; userId: string },
  input: {
    endpointUrl: string;
    sellerPan: string;
    username?: string;
    password?: string;
    realtimeRequired: boolean;
  },
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(cbmsConfigurations)
      .where(eq(cbmsConfigurations.tenantId, ctx.tenantId))
      .limit(1);

    const usernameEncrypted = input.username
      ? encryptSecret(input.username)
      : existing?.usernameEncrypted ?? null;
    const passwordEncrypted = input.password
      ? encryptSecret(input.password)
      : existing?.passwordEncrypted ?? null;

    if (existing) {
      await tx
        .update(cbmsConfigurations)
        .set({
          endpointUrl: input.endpointUrl,
          sellerPan: input.sellerPan,
          usernameEncrypted,
          passwordEncrypted,
          realtimeRequired: input.realtimeRequired,
          updatedBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(eq(cbmsConfigurations.tenantId, ctx.tenantId));
    } else {
      await tx.insert(cbmsConfigurations).values({
        tenantId: ctx.tenantId,
        isEnabled: false,
        endpointUrl: input.endpointUrl,
        sellerPan: input.sellerPan,
        usernameEncrypted,
        passwordEncrypted,
        realtimeRequired: input.realtimeRequired,
        updatedBy: ctx.userId,
      });
    }
    return { ok: true };
  });
}
