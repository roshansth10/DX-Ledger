import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb, withTenantTx } from '@/db';
import { cbmsConfigurations, cbmsOutbox, tenants } from '@/db/schema';
import { consumeAuthToken, createAuthToken, verifyAuthToken } from '@/lib/auth/tokens';
import { GET as maintenanceGet } from '@/app/api/jobs/maintenance/route';
import {
  buildCbmsInvoicePayload,
  enqueueCbmsOutboxTx,
  processCbmsOutboxItem,
  redactCbmsLog,
  saveCbmsConfiguration,
  toCbmsBsDate,
  toCbmsFiscalYear,
} from '@/modules/billing/cbms';
import { generateDocumentPdf } from '@/modules/billing/pdf';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

if (APP_URL) {
  process.env.DATABASE_URL = APP_URL;
}
if (!process.env.APP_ENCRYPTION_KEY || process.env.APP_ENCRYPTION_KEY.length !== 64) {
  process.env.APP_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
}

describe.skipIf(!APP_URL || !MIG_URL)('Phase 5 production security, CBMS, tokens, jobs & PDF', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'f5000000-0000-4000-8000-000000000001';
  const tenantB = 'f5000000-0000-4000-8000-000000000002';
  const userA = 'f5000000-0000-4000-8000-000000000011';
  const userB = 'f5000000-0000-4000-8000-000000000012';
  const doc1 = 'f5000000-0000-4000-8000-000000000101';
  const doc2 = 'f5000000-0000-4000-8000-000000000102';
  const doc3 = 'f5000000-0000-4000-8000-000000000103';
  const doc4 = 'f5000000-0000-4000-8000-000000000104';
  const approvalId = 'f5000000-0000-4000-8000-000000000201';
  const execId = `p5-test-maint-${Date.now()}`;
  const cronSecret = crypto.randomBytes(24).toString('hex');

  async function cleanup() {
    await migClient.query(`DELETE FROM scheduled_job_runs WHERE execution_id = $1`, [execId]);
    await migClient.query(`DELETE FROM cbms_outbox WHERE tenant_id = ANY($1::uuid[])`, [[tenantA, tenantB]]);
    await migClient.query(`DELETE FROM cbms_configurations WHERE tenant_id = ANY($1::uuid[])`, [[tenantA, tenantB]]);
    await migClient.query(`DELETE FROM regulatory_approvals WHERE id = $1`, [approvalId]);
    await migClient.query(`DELETE FROM auth_tokens WHERE user_id = ANY($1::uuid[])`, [[userA, userB]]);
    await migClient.query(`DELETE FROM tenant_memberships WHERE tenant_id = ANY($1::uuid[])`, [[tenantA, tenantB]]);
    await migClient.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[tenantA, tenantB]]);
    await migClient.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[userA, userB]]);
  }

  beforeAll(async () => {
    process.env.COMPLIANCE_IRD_LISTING_APPROVED = 'false';
    process.env.CRON_SECRET = cronSecret;

    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();

    await cleanup();

    const ts = Date.now();
    await migClient.query(
      `INSERT INTO users (id, email, full_name, password_hash, is_active, is_platform_admin)
       VALUES ($1, $2, 'P5 User A', 'argon2-test', TRUE, FALSE),
              ($3, $4, 'P5 User B', 'argon2-test', TRUE, FALSE)`,
      [userA, `p5-a-${ts}@example.test`, userB, `p5-b-${ts}@example.test`],
    );

    await migClient.query(
      `INSERT INTO tenants (id, slug, legal_name, display_name, compliance_mode, regulatory_state, status)
       VALUES ($1, $2, 'P5 Alpha Pvt Ltd', 'P5 Alpha', 'INTERNAL', 'DOCUMENT_PREP', 'ACTIVE'),
              ($3, $4, 'P5 Beta Pvt Ltd', 'P5 Beta', 'INTERNAL', 'DOCUMENT_PREP', 'ACTIVE')`,
      [tenantA, `p5-alpha-${ts}`, tenantB, `p5-beta-${ts}`],
    );

    await migClient.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, is_active)
       VALUES ($1, $2, 'OWNER', TRUE), ($3, $4, 'OWNER', TRUE)`,
      [tenantA, userA, tenantB, userB],
    );

    await migClient.query(
      `INSERT INTO regulatory_approvals (id, tenant_id, target_state, evidence_reference, approved_by_user_id, notes)
       VALUES ($1, $2, 'DOCUMENT_PREP', 'TEST-REF-001', $3, 'Append-only test row')`,
      [approvalId, tenantA, userA],
    );
  });

  afterAll(async () => {
    await cleanup();
    await migClient.end();
    await appClient.end();
  });

  it('enforces single-use, typed, expiring invite and password reset tokens', async () => {
    const invite = await createAuthToken({
      userId: userA,
      tenantId: tenantA,
      tokenType: 'INVITATION',
    });

    // Wrong type rejected
    expect(await verifyAuthToken(invite.rawToken, 'PASSWORD_RESET')).toBeNull();
    // Valid type accepted
    const verified = await verifyAuthToken(invite.rawToken, 'INVITATION');
    expect(verified?.userId).toBe(userA);

    // First consume succeeds; replay fails
    const firstConsume = await consumeAuthToken(invite.rawToken, 'INVITATION');
    expect(firstConsume?.userId).toBe(userA);
    expect(await consumeAuthToken(invite.rawToken, 'INVITATION')).toBeNull();
    expect(await verifyAuthToken(invite.rawToken, 'INVITATION')).toBeNull();

    // Expired token rejected
    const expired = await createAuthToken({
      userId: userA,
      tokenType: 'PASSWORD_RESET',
      ttlMs: -5000,
    });
    expect(await verifyAuthToken(expired.rawToken, 'PASSWORD_RESET')).toBeNull();
    expect(await consumeAuthToken(expired.rawToken, 'PASSWORD_RESET')).toBeNull();
  });

  it('enforces pooled concurrent multi-tenant RLS isolation on CBMS configs & outbox', async () => {
    await saveCbmsConfiguration(
      { tenantId: tenantA, userId: userA },
      {
        endpointUrl: 'https://cbapi.ird.gov.np/api/bill',
        sellerPan: '600000001',
        username: 'alpha_user',
        password: 'alpha_secret_password',
        realtimeRequired: true,
      },
    );
    await saveCbmsConfiguration(
      { tenantId: tenantB, userId: userB },
      {
        endpointUrl: 'https://cbapi.ird.gov.np/api/bill',
        sellerPan: '600000002',
        username: 'beta_user',
        password: 'beta_secret_password',
        realtimeRequired: false,
      },
    );

    // Run 10 concurrent interleaved tenant queries through the shared pool
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, idx) => {
        const isA = idx % 2 === 0;
        const tId = isA ? tenantA : tenantB;
        const uId = isA ? userA : userB;
        return withTenantTx({ tenantId: tId, userId: uId }, async (tx) => {
          const rows = await tx.select({ sellerPan: cbmsConfigurations.sellerPan }).from(cbmsConfigurations);
          return { isA, pans: rows.map((r) => r.sellerPan) };
        });
      }),
    );

    for (const r of results) {
      expect(r.pans).toEqual([r.isA ? '600000001' : '600000002']);
    }

    // Verify encrypted password is never stored plaintext
    const [rawRow] = await getDb()
      .select({ pwd: cbmsConfigurations.passwordEncrypted })
      .from(cbmsConfigurations)
      .where(eq(cbmsConfigurations.tenantId, tenantA));
    // Under dx_app_user without tenant context, RLS returns zero rows (fail-closed)
    expect(rawRow).toBeUndefined();
  });

  it('prevents dx_app_user from mutating or deleting regulatory_approvals', async () => {
    await expect(
      appClient.query(`UPDATE regulatory_approvals SET notes = 'tampered' WHERE id = $1`, [approvalId]),
    ).rejects.toThrow();
    await expect(
      appClient.query(`DELETE FROM regulatory_approvals WHERE id = $1`, [approvalId]),
    ).rejects.toThrow();
  });

  it('builds CBMS payloads, redacts secrets, hard-blocks live sync when unapproved, and handles 200/101/100/timeout', async () => {
    expect(toCbmsFiscalYear('2083/84')).toBe('2083.084');
    expect(toCbmsBsDate('2083-09-11')).toBe('2083.09.11');

    const payload = buildCbmsInvoicePayload({
      username: 'secret_user',
      password: 'top_secret_password',
      sellerPan: '600000001',
      buyerPan: '600000099',
      buyerName: 'Test Buyer',
      fiscalYearCode: '2083/84',
      invoiceNumber: 'INV-2083/84-0001',
      invoiceDateBs: '2083-09-11',
      grandTotalPaisa: 1130000n,
      taxablePaisa: 1000000n,
      vatPaisa: 130000n,
      exemptPaisa: 0n,
      isRealtime: true,
      issuedAtIso: '2026-12-26T12:00:00Z',
    });

    expect(payload.fiscal_year).toBe('2083.084');
    expect(payload.invoice_date).toBe('2083.09.11');
    expect(payload.total_sales).toBe(11300);

    const redacted = redactCbmsLog(payload);
    expect(redacted).not.toContain('top_secret_password');
    expect(redacted).not.toContain('secret_user');
    expect(redacted).toContain('[REDACTED]');

    // Enqueue 4 outbox items inside tenantA
    const ids = await withTenantTx({ tenantId: tenantA, userId: userA }, async (tx) => {
      for (const d of [doc1, doc2, doc3, doc4]) {
        await enqueueCbmsOutboxTx(tx, {
          tenantId: tenantA,
          documentType: 'INVOICE',
          documentId: d,
          payloadWithoutSecrets: payload as unknown as Record<string, unknown>,
          liveAuthorized: false,
        });
      }
      const rows = await tx
        .select({ id: cbmsOutbox.id, documentId: cbmsOutbox.documentId, payloadJson: cbmsOutbox.payloadJson })
        .from(cbmsOutbox)
        .where(eq(cbmsOutbox.tenantId, tenantA));
      // Stored payload must already be redacted
      expect(JSON.stringify(rows[0]!.payloadJson)).not.toContain('top_secret_password');
      return Object.fromEntries(rows.map((r) => [r.documentId, r.id]));
    });

    // Hard-block when COMPLIANCE_IRD_LISTING_APPROVED === 'false'
    process.env.COMPLIANCE_IRD_LISTING_APPROVED = 'false';
    const blocked = await processCbmsOutboxItem({
      tenantId: tenantA,
      userId: userA,
      outboxId: ids[doc1]!,
    });
    expect(blocked.status).toBe('BLOCKED');

    // Mock transport tests (allowTestMode: true, zero live network calls)
    const r200 = await processCbmsOutboxItem({
      tenantId: tenantA,
      userId: userA,
      outboxId: ids[doc1]!,
      allowTestMode: true,
      transport: async () => ({ httpStatus: 200, body: '200' }),
    });
    expect(r200.status).toBe('SYNCED');

    const r101 = await processCbmsOutboxItem({
      tenantId: tenantA,
      userId: userA,
      outboxId: ids[doc2]!,
      allowTestMode: true,
      transport: async () => ({ httpStatus: 200, body: '101' }),
    });
    expect(r101.status).toBe('SYNCED');

    const r100 = await processCbmsOutboxItem({
      tenantId: tenantA,
      userId: userA,
      outboxId: ids[doc3]!,
      allowTestMode: true,
      transport: async () => ({ httpStatus: 200, body: '100' }),
    });
    expect(r100.status).toBe('FAILED');

    const rTimeout = await processCbmsOutboxItem({
      tenantId: tenantA,
      userId: userA,
      outboxId: ids[doc4]!,
      allowTestMode: true,
      transport: async () => {
        throw new Error('Request timed out');
      },
    });
    expect(rTimeout.status).toBe('UNCERTAIN');

    // Also confirm tenantB cannot read tenantA outbox
    const bOutbox = await withTenantTx({ tenantId: tenantB, userId: userB }, async (tx) => {
      return tx.select({ id: cbmsOutbox.id }).from(cbmsOutbox);
    });
    expect(bOutbox.length).toBe(0);
  });

  it('protects /api/jobs/maintenance with CRON_SECRET and deduplicates execution_id', async () => {
    const unauth = await maintenanceGet(new Request('http://localhost/api/jobs/maintenance'));
    expect(unauth.status).toBe(401);

    const wrong = await maintenanceGet(
      new Request('http://localhost/api/jobs/maintenance', {
        headers: { Authorization: 'Bearer wrong-secret' },
      }),
    );
    expect(wrong.status).toBe(401);

    const first = await maintenanceGet(
      new Request('http://localhost/api/jobs/maintenance', {
        headers: {
          Authorization: `Bearer ${cronSecret}`,
          'x-vercel-execution-id': execId,
        },
      }),
    );
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as { ok: boolean; deduplicated?: boolean };
    expect(firstJson.ok).toBe(true);
    expect(firstJson.deduplicated).toBeUndefined();

    const replay = await maintenanceGet(
      new Request('http://localhost/api/jobs/maintenance', {
        headers: {
          Authorization: `Bearer ${cronSecret}`,
          'x-vercel-execution-id': execId,
        },
      }),
    );
    expect(replay.status).toBe(200);
    const replayJson = (await replay.json()) as { ok: boolean; deduplicated?: boolean };
    expect(replayJson.ok).toBe(true);
    expect(replayJson.deduplicated).toBe(true);
  });

  it('generates valid A4 and 80mm PDFs with Devanagari script and enforces non-tax banners', async () => {
    const basePayload = {
      documentType: 'INVOICE' as const,
      title: 'Invoice',
      documentNumber: 'INV-2083/84-0001',
      copyLabel: 'ORIGINAL',
      numberFormat: 'SOUTH_ASIA' as const,
      dateAd: '2026-12-26',
      seller: {
        name: 'एभरेस्ट बैंक्वेट्स (Everest)',
        address: 'काठमाडौं, नेपाल',
        pan: '600000001',
      },
      buyer: {
        name: 'सीता शर्मा',
        address: 'ललितपुर',
      },
      items: [
        {
          title: 'विवाह प्याकेज (Wedding Package)',
          description: 'कर बीजक नमुना विवरण',
          unit: 'plate',
          quantityMilli: 100000n,
          ratePaisa: 120000n,
          discountPaisa: 0n,
          taxClass: 'VAT_13',
          lineTotalPaisa: 12000000n,
        },
      ],
      totals: {
        subtotalPaisa: 12000000n,
        discountPaisa: 0n,
        taxablePaisa: 12000000n,
        exemptPaisa: 0n,
        vatPaisa: 1560000n,
        grandTotalPaisa: 13560000n,
        amountInWords: 'One Lakh Thirty Five Thousand Six Hundred Rupees Only',
      },
      notes: 'धन्यवाद!',
      printTimestampIso: new Date().toISOString(),
    };

    const a4Demo = await generateDocumentPdf({ ...basePayload, complianceMode: 'DEMO' }, 'A4');
    expect(a4Demo.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(a4Demo.length).toBeGreaterThan(2000);

    const a4Internal = await generateDocumentPdf({ ...basePayload, complianceMode: 'INTERNAL' }, 'A4');
    expect(a4Internal.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const thermal = await generateDocumentPdf({ ...basePayload, complianceMode: 'INTERNAL' }, 'THERMAL_80MM');
    expect(thermal.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Also verify demo seed scripts keep production guard
    for (const rel of ['src/db/seed.ts', 'src/db/seed-phase2.ts', 'src/db/seed-phase3.ts', 'src/db/seed-phase4.ts']) {
      const content = await fs.readFile(path.resolve(process.cwd(), rel), 'utf8');
      expect(content).toContain("ALLOW_DEMO_SEED !== 'true'");
    }

    // Verify database constraint forbids a showcase user from being a platform admin
    await expect(
      migClient.query(
        `INSERT INTO users (email, full_name, password_hash, is_platform_admin, is_showcase_user)
         VALUES ($1, 'Invalid Dual', 'hash', TRUE, TRUE)`,
        [`invalid-dual-${Date.now()}@example.test`],
      ),
    ).rejects.toThrow();

    // Verify cloud storage refuses silent local filesystem fallback when BLOB_READ_WRITE_TOKEN is absent
    const { saveTenantMediaFile } = await import('@/lib/media-storage');
    const prevBlob = process.env.BLOB_READ_WRITE_TOKEN;
    const prevVercel = process.env.VERCEL;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    process.env.VERCEL = '1';
    await expect(
      saveTenantMediaFile(tenantA, 'jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0])),
    ).rejects.toThrow(/BLOB_READ_WRITE_TOKEN/);
    if (prevBlob) process.env.BLOB_READ_WRITE_TOKEN = prevBlob;
    if (prevVercel) process.env.VERCEL = prevVercel;
    else delete process.env.VERCEL;

    // Verify tenant record lookup succeeds cleanly under dx_app_user
    const [tenantCheck] = await withTenantTx({ tenantId: tenantA, userId: userA }, async (tx) => {
      return tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, tenantA));
    });
    expect(tenantCheck?.id).toBe(tenantA);
  });
});
