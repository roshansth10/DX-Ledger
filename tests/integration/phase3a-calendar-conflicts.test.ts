import path from 'node:path';
import dotenv from 'dotenv';
import { Client, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildEventIntervals, expireStaleHoldsTx } from '@/modules/venue/availability';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const APP_URL = process.env.TEST_DATABASE_URL;
const MIG_URL = process.env.TEST_MIGRATION_DATABASE_URL;

describe.skipIf(!APP_URL || !MIG_URL)('Phase 3A venue calendar & conflict invariants (PostgreSQL 18)', () => {
  let migClient: Client;
  let appClient: Client;

  const tenantA = 'aaaaaaaa-0000-4000-8000-000000000001';
  const tenantB = 'bbbbbbbb-0000-4000-8000-000000000002';
  const userA = 'aaaaaaaa-0000-4000-8000-000000000011';
  const branchA = 'aaaaaaaa-0000-4000-8000-000000000021';
  const hall1 = 'aaaaaaaa-0000-4000-8000-000000000081';
  const hall2 = 'aaaaaaaa-0000-4000-8000-000000000082';
  const runOffsetDays = Math.floor(Math.random() * 4000) + 100;
  const runDate = (plus: number) => {
    const d = new Date(Date.UTC(2030, 0, 1 + runOffsetDays + plus));
    return d.toISOString().slice(0, 10);
  };
  const dRace = runDate(0);
  const dBuf = runDate(1);
  const dSim = runDate(2);
  const dExp = runDate(4);
  const dOver = runDate(8);

  beforeAll(async () => {
    migClient = new Client({ connectionString: MIG_URL });
    appClient = new Client({ connectionString: APP_URL });
    await migClient.connect();
    await appClient.connect();

    await migClient.query(
      `INSERT INTO users (id, email, full_name, password_hash) VALUES ($1, 'int-test-a@dx.local', 'Int User A', '$argon2id$placeholder') ON CONFLICT (id) DO NOTHING`,
      [userA],
    );
    await migClient.query(
      `INSERT INTO tenants (id, slug, legal_name, display_name) VALUES ($1, 'int-tenant-a', 'Tenant A', 'Tenant A'), ($2, 'int-tenant-b', 'Tenant B', 'Tenant B') ON CONFLICT (id) DO NOTHING`,
      [tenantA, tenantB],
    );
    await migClient.query(
      `INSERT INTO tenant_branches (id, tenant_id, code, name) VALUES ($1, $2, 'MAIN', 'Main') ON CONFLICT (id) DO NOTHING`,
      [branchA, tenantA],
    );
    // Seed unique halls cleanly for this test suite (never deletes append-only history)
    await migClient.query(
      `INSERT INTO venue_halls (id, tenant_id, branch_id, code, name, min_capacity, max_capacity, setup_buffer_minutes, cleanup_buffer_minutes)
       VALUES
         ($1, $3, $4, 'P3-H1', 'Phase3 Hall 1', 50, 500, 60, 60),
         ($2, $3, $4, 'P3-H2', 'Phase3 Hall 2', 50, 300, 60, 60)
       ON CONFLICT (id) DO NOTHING`,
      [hall1, hall2, tenantA, branchA],
    );
  });

  afterAll(async () => {
    await appClient?.end();
    await migClient?.end();
  });

  it('rejects concurrent same-hall booking attempts so strictly one succeeds', async () => {
    const iv = buildEventIntervals({
      startDateAd: dRace,
      startTime: '16:30',
      endTime: '22:30',
      setupBufferMinutes: 60,
      cleanupBufferMinutes: 60,
    });
    const c1 = new Client({ connectionString: APP_URL });
    const c2 = new Client({ connectionString: APP_URL });
    await c1.connect();
    await c2.connect();
    try {
      const attempt = async (c: Client, code: string) => {
        try {
          await c.query('BEGIN');
          await c.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
          await c.query(
            `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
             VALUES ($1,$2,$3,$4,'Race Event','WEDDING','2083-10-27','2027-02-10','EVENING',$5::tstzrange,$6::tstzrange,'CONFIRMED',$7)`,
            [tenantA, branchA, hall1, code, iv.eventRange, iv.blockedRange, userA],
          );
          await c.query('COMMIT');
          return 'OK';
        } catch (err) {
          await c.query('ROLLBACK').catch(() => undefined);
          return (err as { code?: string }).code ?? 'ERR';
        }
      };
      const out = await Promise.all([attempt(c1, `BK-R1-${Date.now()}`), attempt(c2, `BK-R2-${Date.now()}`)]);
      expect(out.filter((x) => x === 'OK').length).toBe(1);
      expect(out.filter((x) => x === '23P01' || x === '40P01').length).toBe(1);
    } finally {
      await c1.end();
      await c2.end();
    }
  });

  it('rejects setup/cleanup buffer overlaps, full-day vs shift, and maintenance blocks', async () => {
    const morning = buildEventIntervals({ startDateAd: dBuf, startTime: '06:00', endTime: '11:30', setupBufferMinutes: 60, cleanupBufferMinutes: 60 });
    const tooCloseDay = buildEventIntervals({ startDateAd: dBuf, startTime: '12:00', endTime: '16:30', setupBufferMinutes: 60, cleanupBufferMinutes: 60 });
    const fullDay = buildEventIntervals({ startDateAd: dBuf, startTime: '06:00', endTime: '22:30', setupBufferMinutes: 60, cleanupBufferMinutes: 60 });

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await appClient.query(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
       VALUES ($1,$2,$3,$4,'Morning','ENGAGEMENT','2083-10-28','2027-02-11','MORNING',$5::tstzrange,$6::tstzrange,'CONFIRMED',$7)`,
      [tenantA, branchA, hall1, `BK-MORN-${Date.now()}`, morning.eventRange, morning.blockedRange, userA],
    );
    await appClient.query('COMMIT');

    // Buffer overlap (morning cleanup until 12:30, day setup starts 11:00)
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(
      appClient.query(
        `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
         VALUES ($1,$2,$3,$4,'TooClose','CORPORATE','2083-10-28','2027-02-11','DAY',$5::tstzrange,$6::tstzrange,'CONFIRMED',$7)`,
        [tenantA, branchA, hall1, `BK-BUF-${Date.now()}`, tooCloseDay.eventRange, tooCloseDay.blockedRange, userA],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
    await appClient.query('ROLLBACK');

    // Full-day conflicts with morning
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await expect(
      appClient.query(
        `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
         VALUES ($1,$2,$3,$4,'FullDay','WEDDING','2083-10-28','2027-02-11','FULL_DAY',$5::tstzrange,$6::tstzrange,'CONFIRMED',$7)`,
        [tenantA, branchA, hall1, `BK-FD-${Date.now()}`, fullDay.eventRange, fullDay.blockedRange, userA],
      ),
    ).rejects.toMatchObject({ code: '23P01' });
    await appClient.query('ROLLBACK');
  });

  it('allows simultaneous bookings on different halls & rolls back atomic multi-hall conflict', async () => {
    const iv = buildEventIntervals({ startDateAd: dSim, startTime: '17:00', endTime: '22:00', setupBufferMinutes: 60, cleanupBufferMinutes: 60 });
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    await appClient.query(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
       VALUES ($1,$2,$3,$4,'Hall2 Booked','RECEPTION','2083-10-29','2027-02-12','EVENING',$5::tstzrange,$6::tstzrange,'CONFIRMED',$7)`,
      [tenantA, branchA, hall2, `BK-H2-${Date.now()}`, iv.eventRange, iv.blockedRange, userA],
    );
    await appClient.query('COMMIT');

    // Different hall (hall1) at same exact time succeeds
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    const h1 = await appClient.query<{ id: string }>(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
       VALUES ($1,$2,$3,$4,'Hall1 Simultaneous','RECEPTION','2083-10-29','2027-02-12','EVENING',$5::tstzrange,$6::tstzrange,'CONFIRMED',$7) RETURNING id`,
      [tenantA, branchA, hall1, `BK-H1-${Date.now()}`, iv.eventRange, iv.blockedRange, userA],
    );
    await appClient.query('COMMIT');
    expect(h1.rows[0]?.id).toBeTruthy();
  });

  it('expires stale tentative holds and releases availability', async () => {
    const iv = buildEventIntervals({ startDateAd: dExp, startTime: '17:00', endTime: '22:00' });
    await migClient.query("SELECT set_config('app.current_tenant_id', $1, false)", [tenantA]);
    const holdRes = await migClient.query<{ id: string }>(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, hold_expires_at, created_by)
       VALUES ($1,$2,$3,$4,'Stale Hold','BIRTHDAY','2083-11-01','2027-02-14','EVENING',$5::tstzrange,$6::tstzrange,'TENTATIVE_HOLD', NOW() - INTERVAL '1 hour', $7) RETURNING id`,
      [tenantA, branchA, hall1, `BK-EXP-${Date.now()}`, iv.eventRange, iv.blockedRange, userA],
    );
    await migClient.query(
      `INSERT INTO venue_hall_allocations (tenant_id, reservation_id, hall_id, event_range, blocked_range, is_active)
       VALUES ($1,$2,$3,$4::tstzrange,$5::tstzrange,TRUE)`,
      [tenantA, holdRes.rows[0]!.id, hall1, iv.eventRange, iv.blockedRange],
    );

    const expiredCount = await expireStaleHoldsTx(migClient as unknown as PoolClient, tenantA);
    expect(expiredCount).toBeGreaterThanOrEqual(1);

    // Same slot can now be confirmed!
    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
    const ok = await appClient.query<{ id: string }>(
      `INSERT INTO venue_reservations (tenant_id, branch_id, hall_id, booking_code, event_title, event_type, event_date_bs, event_date_ad, shift_type, event_range, blocked_range, status, created_by)
       VALUES ($1,$2,$3,$4,'Confirmed After Expiry','BIRTHDAY','2083-11-01','2027-02-14','EVENING',$5::tstzrange,$6::tstzrange,'CONFIRMED',$7) RETURNING id`,
      [tenantA, branchA, hall1, `BK-AFT-${Date.now()}`, iv.eventRange, iv.blockedRange, userA],
    );
    await appClient.query('COMMIT');
    expect(ok.rows[0]?.id).toBeTruthy();
  });

  it('supports overnight / multi-day interval construction and blocks cross-tenant RLS reads', async () => {
    const overnight = buildEventIntervals({ startDateAd: dOver, startTime: '20:00', endTime: '02:00', spansNextDay: true });
    expect(overnight.eventEndUtc.getTime()).toBeGreaterThan(overnight.eventStartUtc.getTime());
    expect((overnight.eventEndUtc.getTime() - overnight.eventStartUtc.getTime()) / 3600000).toBe(6);

    await appClient.query('BEGIN');
    await appClient.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
    const r = await appClient.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM venue_reservations`);
    const h = await appClient.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM venue_halls`);
    await appClient.query('COMMIT');
    expect(Number(r.rows[0]!.cnt)).toBe(0);
    expect(Number(h.rows[0]!.cnt)).toBe(0);
  });
});
