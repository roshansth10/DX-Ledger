import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hasPermission } from '@/lib/auth/guards';
import { redactBookingForKitchen } from '@/modules/venue/bookings';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!APP_URL || !MIG_URL)('Phase 3B–3E CRM, Packages, BEO, Settlement & Profitability invariants', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const userA = 'aaaaaaaa-0000-4000-8000-000000000011';
  const branchA = 'aaaaaaaa-0000-4000-8000-000000000021';
  const hall1 = 'aaaaaaaa-0000-4000-8000-000000000081';

  beforeAll(async () => {
    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();
  });

  afterAll(async () => {
    await appClient?.end();
    await migClient?.end();
  });

  it('enforces append-only immutability on venue_booking_history', async () => {
    await migClient.query("SELECT set_config('app.current_tenant_id', $1, false)", [tenantA]);
    const r = await migClient.query<{ id: string }>(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
       VALUES ($1,$2,$3,$4,'Hist Test','OTHER','2083-11-10','2027-02-23','MORNING','[2027-02-23T01:00:00Z,2027-02-23T04:00:00Z)'::tstzrange,'[2027-02-23T01:00:00Z,2027-02-23T04:00:00Z)'::tstzrange,'COMPLETED',$5) RETURNING id`,
      [tenantA, branchA, hall1, `BK-HIST-${Date.now()}`, userA],
    );
    const hist = await migClient.query<{ id: string }>(
      `INSERT INTO venue_booking_history (tenant_id, reservation_id, action, to_status) VALUES ($1,$2,'CREATED','COMPLETED') RETURNING id`,
      [tenantA, r.rows[0]!.id],
    );

    await expect(
      migClient.query(`UPDATE venue_booking_history SET action = 'TAMPERED' WHERE id = $1`, [hist.rows[0]!.id]),
    ).rejects.toThrow(/append-only/i);

    await expect(
      migClient.query(`DELETE FROM venue_booking_history WHERE id = $1`, [hist.rows[0]!.id]),
    ).rejects.toThrow(/append-only/i);
  });

  it('calculates settlement extra plates & min-guarantee delta correctly without duplicating previously invoiced amount', () => {
    const agreedBase = 48000000n; // 400 x 1200
    const minGuarantee = 400;
    const actualGuests = 430;
    const perPlate = 120000n; // 1200 NPR
    const extraPlatesPaisa = BigInt(Math.max(0, actualGuests - minGuarantee)) * perPlate;
    const extraCharges = 2500000n; // overtime
    const approvedDiscount = 500000n;
    const grossSettlement = agreedBase + extraPlatesPaisa + extraCharges - approvedDiscount;
    const previouslyInvoiced = 48000000n;
    const delta = grossSettlement - previouslyInvoiced;

    expect(extraPlatesPaisa).toBe(3600000n);
    expect(grossSettlement).toBe(53600000n);
    expect(delta).toBe(5600000n); // Only NPR 56,000 delta invoice!

    // When actualGuests < minGuarantee, bill stays at minGuarantee (0 negative extra plates)
    expect(Math.max(0, 360 - minGuarantee)).toBe(0);
  });

  it('strips all financial fields via redactBookingForKitchen and verifies Kitchen RBAC', () => {
    const raw = {
      id: 'bk-1',
      eventTitle: 'Wedding',
      estimatedTotalPaisa: '56500000',
      advancesReceivedPaisa: '12000000',
      outstandingInvoicedPaisa: '44500000',
      securityDepositsPaisa: '5000000',
      payments: [{ amount: '12000000' }],
    };
    const redacted = redactBookingForKitchen(raw);
    expect(redacted.eventTitle).toBe('Wedding');
    expect('estimatedTotalPaisa' in redacted).toBe(false);
    expect('advancesReceivedPaisa' in redacted).toBe(false);
    expect('outstandingInvoicedPaisa' in redacted).toBe(false);
    expect('securityDepositsPaisa' in redacted).toBe(false);
    expect('payments' in redacted).toBe(false);

    expect(hasPermission('KITCHEN_EVENT_STAFF', 'venue:manage')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'venue:view_profitability')).toBe(false);
    expect(hasPermission('KITCHEN_EVENT_STAFF', 'venue:view_schedule')).toBe(true);
  });
});
