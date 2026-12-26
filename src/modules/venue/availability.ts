import { and, asc, eq, gte, lte } from 'drizzle-orm';
import type { PoolClient } from 'pg';
import { withTenantTx } from '@/db';
import { venueLaganDates, venueShiftConfigs } from '@/db/schema';
import { adToBs, formatBsIso, nepalStartOfDayUtc } from '@/lib/nepali-date';

export const DEFAULT_SHIFT_TIMES: Record<string, { start: string; end: string; spansNextDay?: boolean }> = {
  MORNING: { start: '06:00', end: '11:30' },
  DAY: { start: '11:30', end: '16:30' },
  EVENING: { start: '16:30', end: '22:30' },
  FULL_DAY: { start: '06:00', end: '22:30' },
};

function parseHm(hm: string): { h: number; m: number } {
  const [hs = '0', ms = '0'] = hm.split(':');
  return { h: Math.max(0, Math.min(23, Number(hs) || 0)), m: Math.max(0, Math.min(59, Number(ms) || 0)) };
}

export function buildEventIntervals(params: {
  startDateAd: string;
  endDateAd?: string;
  startTime: string;
  endTime: string;
  spansNextDay?: boolean;
  setupBufferMinutes?: number;
  cleanupBufferMinutes?: number;
}): {
  eventStartUtc: Date;
  eventEndUtc: Date;
  blockedStartUtc: Date;
  blockedEndUtc: Date;
  eventRange: string;
  blockedRange: string;
} {
  const [sy, sm, sd] = params.startDateAd.split('-').map(Number);
  const startDayUtc = nepalStartOfDayUtc({ year: sy!, month: sm!, day: sd! });
  const endDate = params.endDateAd || params.startDateAd;
  const [ey, em, ed] = endDate.split('-').map(Number);
  const endDayUtc = nepalStartOfDayUtc({ year: ey!, month: em!, day: ed! });

  const sHm = parseHm(params.startTime);
  const eHm = parseHm(params.endTime);

  const eventStartUtc = new Date(startDayUtc.getTime() + (sHm.h * 60 + sHm.m) * 60000);
  let eventEndUtc = new Date(endDayUtc.getTime() + (eHm.h * 60 + eHm.m) * 60000);

  if (params.spansNextDay && eventEndUtc <= eventStartUtc) {
    eventEndUtc = new Date(eventEndUtc.getTime() + 86400000);
  }
  if (eventEndUtc <= eventStartUtc) {
    throw new Error('Event end time must be after start time.');
  }

  const setupMs = Math.max(0, params.setupBufferMinutes ?? 0) * 60000;
  const cleanupMs = Math.max(0, params.cleanupBufferMinutes ?? 0) * 60000;
  const blockedStartUtc = new Date(eventStartUtc.getTime() - setupMs);
  const blockedEndUtc = new Date(eventEndUtc.getTime() + cleanupMs);

  return {
    eventStartUtc,
    eventEndUtc,
    blockedStartUtc,
    blockedEndUtc,
    eventRange: `[${eventStartUtc.toISOString()},${eventEndUtc.toISOString()})`,
    blockedRange: `[${blockedStartUtc.toISOString()},${blockedEndUtc.toISOString()})`,
  };
}

export async function resolveShiftTimesTx(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  tenantId: string,
  branchId: string,
  shiftType: string,
  customStart?: string,
  customEnd?: string,
) {
  if (shiftType === 'CUSTOM' && customStart && customEnd) {
    return { start: customStart, end: customEnd, spansNextDay: customEnd <= customStart };
  }
  const [cfg] = await tx
    .select()
    .from(venueShiftConfigs)
    .where(
      and(
        eq(venueShiftConfigs.tenantId, tenantId),
        eq(venueShiftConfigs.branchId, branchId),
        eq(venueShiftConfigs.code, shiftType),
        eq(venueShiftConfigs.isActive, true),
      ),
    )
    .limit(1);
  if (cfg) {
    return { start: cfg.startTime, end: cfg.endTime, spansNextDay: cfg.spansNextDay };
  }
  const def = DEFAULT_SHIFT_TIMES[shiftType] ?? DEFAULT_SHIFT_TIMES.EVENING!;
  return { start: def.start, end: def.end, spansNextDay: Boolean(def.spansNextDay) };
}

/**
 * Transactional hold expiration: releases expired tentative holds atomically
 * before availability checks, bookings, or confirmations run.
 */
export async function expireStaleHoldsTx(client: PoolClient, tenantId: string): Promise<number> {
  const res = await client.query<{ id: string }>(
    `UPDATE venue_reservations
     SET status = 'EXPIRED_HOLD', updated_at = NOW()
     WHERE tenant_id = $1
       AND status = 'TENTATIVE_HOLD'
       AND hold_expires_at IS NOT NULL
       AND hold_expires_at <= NOW()
     RETURNING id`,
    [tenantId],
  );
  if (res.rows.length > 0) {
    const ids = res.rows.map((r) => r.id);
    await client.query(
      `UPDATE venue_hall_allocations
       SET is_active = FALSE
       WHERE tenant_id = $1 AND reservation_id = ANY($2::uuid[])`,
      [tenantId, ids],
    );
    for (const id of ids) {
      await client.query(
        `INSERT INTO venue_booking_history (tenant_id, reservation_id, action, from_status, to_status, reason)
         VALUES ($1, $2, 'HOLD_EXPIRED', 'TENTATIVE_HOLD', 'EXPIRED_HOLD', 'Tentative hold expired automatically')`,
        [tenantId, id],
      );
    }
  }
  return res.rows.length;
}

/**
 * Checks conflicts on one or more halls without leaking other customers' private info.
 */
export async function checkHallsConflictTx(
  client: PoolClient,
  params: {
    tenantId: string;
    hallIds: string[];
    blockedRange: string;
    excludeReservationId?: string;
  },
): Promise<Array<{ hallId: string; hallName: string; conflictRange: string; status: string }>> {
  const sql = params.excludeReservationId
    ? `SELECT a.hall_id, h.name AS hall_name, a.blocked_range::text AS conflict_range, r.status
       FROM venue_hall_allocations a
       JOIN venue_halls h ON h.tenant_id = a.tenant_id AND h.id = a.hall_id
       JOIN venue_reservations r ON r.tenant_id = a.tenant_id AND r.id = a.reservation_id
       WHERE a.tenant_id = $1
         AND a.hall_id = ANY($2::uuid[])
         AND a.is_active = TRUE
         AND a.blocked_range && $3::tstzrange
         AND a.reservation_id <> $4::uuid`
    : `SELECT a.hall_id, h.name AS hall_name, a.blocked_range::text AS conflict_range, r.status
       FROM venue_hall_allocations a
       JOIN venue_halls h ON h.tenant_id = a.tenant_id AND h.id = a.hall_id
       JOIN venue_reservations r ON r.tenant_id = a.tenant_id AND r.id = a.reservation_id
       WHERE a.tenant_id = $1
         AND a.hall_id = ANY($2::uuid[])
         AND a.is_active = TRUE
         AND a.blocked_range && $3::tstzrange`;

  const args = params.excludeReservationId
    ? [params.tenantId, params.hallIds, params.blockedRange, params.excludeReservationId]
    : [params.tenantId, params.hallIds, params.blockedRange];

  const res = await client.query<{
    hall_id: string;
    hall_name: string;
    conflict_range: string;
    status: string;
  }>(sql, args);

  return res.rows.map((r) => ({
    hallId: r.hall_id,
    hallName: r.hall_name,
    conflictRange: r.conflict_range,
    status: r.status,
  }));
}

export async function listLaganDates(
  ctx: { tenantId: string; userId: string },
  filters: { dateFrom?: string; dateTo?: string } = {},
) {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(venueLaganDates.tenantId, ctx.tenantId)];
    if (filters.dateFrom) conds.push(gte(venueLaganDates.dateAd, filters.dateFrom));
    if (filters.dateTo) conds.push(lte(venueLaganDates.dateAd, filters.dateTo));
    return tx
      .select()
      .from(venueLaganDates)
      .where(and(...conds))
      .orderBy(asc(venueLaganDates.dateAd));
  });
}

export async function upsertLaganDate(
  ctx: { tenantId: string; userId: string },
  input: { dateAd: string; label: string; notes?: string | null },
) {
  const dateBs = formatBsIso(adToBs(input.dateAd));
  return withTenantTx(ctx, async (_tx, client) => {
    const res = await client.query(
      `INSERT INTO venue_lagan_dates (tenant_id, date_bs, date_ad, label, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (tenant_id, date_ad)
       DO UPDATE SET label = EXCLUDED.label, notes = EXCLUDED.notes, date_bs = EXCLUDED.date_bs
       RETURNING *`,
      [ctx.tenantId, dateBs, input.dateAd, input.label.trim(), input.notes?.trim() || null, ctx.userId],
    );
    return res.rows[0];
  });
}

export async function deleteLaganDate(ctx: { tenantId: string; userId: string }, id: string) {
  return withTenantTx(ctx, async (tx) => {
    await tx
      .delete(venueLaganDates)
      .where(and(eq(venueLaganDates.id, id), eq(venueLaganDates.tenantId, ctx.tenantId)));
    return { deleted: true };
  });
}
