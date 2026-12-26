import { and, asc, desc, eq, gte, isNull, lte, inArray } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  customers,
  fiscalYears,
  invoices,
  paymentAllocations,
  payments,
  tenantBranches,
  venueBookingHistory,
  venueHallAllocations,
  venueHalls,
  venuePaymentMilestones,
  venueReservations,
  type VenueEventType,
  type VenueReservationStatus,
  type VenueShiftType,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { adToBs, formatBsIso, getFiscalYearForInstant } from '@/lib/nepali-date';
import { allocateSequenceNumber } from '@/modules/billing/sequences';
import type { TenantRole } from '@/db/schema';
import {
  buildEventIntervals,
  checkHallsConflictTx,
  expireStaleHoldsTx,
  resolveShiftTimesTx,
} from './availability';

const ALLOWED_TRANSITIONS: Record<VenueReservationStatus, VenueReservationStatus[]> = {
  DRAFT: ['TENTATIVE_HOLD', 'CONFIRMED', 'CANCELLED'],
  TENTATIVE_HOLD: ['CONFIRMED', 'CANCELLED', 'EXPIRED_HOLD'],
  CONFIRMED: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  MAINTENANCE_BLOCK: ['CANCELLED', 'COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
  EXPIRED_HOLD: [],
};

const ACTIVE_BLOCKING_STATUSES = new Set<VenueReservationStatus>([
  'CONFIRMED',
  'TENTATIVE_HOLD',
  'IN_PROGRESS',
  'MAINTENANCE_BLOCK',
]);

export function canSeeVenueFinancials(role: TenantRole | null): boolean {
  return role === 'OWNER' || role === 'MANAGER' || role === 'CASHIER';
}

export interface BookingSummaryDto {
  id: string;
  bookingCode: string;
  branchId: string;
  branchName: string;
  hallId: string;
  hallName: string;
  hallIds: string[];
  hallNames: string[];
  customerId: string | null;
  customerName: string | null;
  eventTitle: string;
  eventType: VenueEventType;
  eventDateBs: string;
  eventDateAd: string;
  shiftType: VenueShiftType;
  eventRange: string;
  blockedRange: string;
  status: VenueReservationStatus;
  holdExpiresAt: string | null;
  estimatedGuests: number | null;
  guaranteedGuests: number | null;
  bufferGuests: number;
  actualGuests: number | null;
  settlementStatus: 'PENDING' | 'IN_PROGRESS' | 'SETTLED';
  // Financial fields — strictly nulled/omitted for KITCHEN_EVENT_STAFF!
  estimatedTotalPaisa?: string;
  advancesReceivedPaisa?: string;
  invoicedTotalPaisa?: string;
  remainingEstimatedPaisa?: string;
}

export function redactBookingForKitchen<T extends Record<string, unknown>>(obj: T): T {
  const blockedKeys = [
    'estimatedTotalPaisa',
    'advancesReceivedPaisa',
    'invoicedTotalPaisa',
    'remainingEstimatedPaisa',
    'securityDepositsPaisa',
    'allocatedPaymentsPaisa',
    'outstandingInvoicedPaisa',
    'packageSellingPrice',
    'perPlatePricePaisa',
    'milestones',
    'payments',
    'invoices',
    'expenses',
    'estimatedValuePaisa',
  ];
  const copy = { ...obj };
  for (const k of blockedKeys) {
    if (k in copy) delete copy[k];
  }
  return copy;
}

export async function listCalendarBookings(
  ctx: { tenantId: string; userId: string; role: TenantRole | null },
  filters: { dateFrom?: string; dateTo?: string; branchId?: string; hallId?: string } = {},
): Promise<BookingSummaryDto[]> {
  const showFin = canSeeVenueFinancials(ctx.role);
  return withTenantTx(ctx, async (tx, client) => {
    await expireStaleHoldsTx(client, ctx.tenantId);

    const conds = [eq(venueReservations.tenantId, ctx.tenantId)];
    if (filters.dateFrom) conds.push(gte(venueReservations.eventDateAd, filters.dateFrom));
    if (filters.dateTo) conds.push(lte(venueReservations.eventDateAd, filters.dateTo));
    if (filters.branchId) conds.push(eq(venueReservations.branchId, filters.branchId));

    const rows = await tx
      .select({
        r: venueReservations,
        hallName: venueHalls.name,
        branchName: tenantBranches.name,
        customerName: customers.name,
      })
      .from(venueReservations)
      .innerJoin(venueHalls, eq(venueHalls.id, venueReservations.hallId))
      .innerJoin(tenantBranches, eq(tenantBranches.id, venueReservations.branchId))
      .leftJoin(customers, eq(customers.id, venueReservations.customerId))
      .where(and(...conds))
      .orderBy(asc(venueReservations.eventDateAd), asc(venueReservations.createdAt));

    const allocRows = await tx
      .select({
        reservationId: venueHallAllocations.reservationId,
        hallId: venueHallAllocations.hallId,
        hallName: venueHalls.name,
      })
      .from(venueHallAllocations)
      .innerJoin(venueHalls, eq(venueHalls.id, venueHallAllocations.hallId))
      .where(eq(venueHallAllocations.tenantId, ctx.tenantId));

    const hallsByRes = new Map<string, Array<{ id: string; name: string }>>();
    for (const a of allocRows) {
      const list = hallsByRes.get(a.reservationId) ?? [];
      list.push({ id: a.hallId, name: a.hallName });
      hallsByRes.set(a.reservationId, list);
    }

    const advByRes = new Map<string, bigint>();
    const invByRes = new Map<string, bigint>();
    if (showFin) {
      const payRows = await tx
        .select({
          reservationId: payments.reservationId,
          ledgerType: payments.ledgerType,
          amountPaisa: payments.amountPaisa,
          chequeStatus: payments.chequeStatus,
        })
        .from(payments)
        .where(and(eq(payments.tenantId, ctx.tenantId), isNull(payments.reversedAt)));
      for (const p of payRows) {
        if (!p.reservationId || p.chequeStatus === 'BOUNCED') continue;
        if (p.ledgerType === 'CUSTOMER_ADVANCE' || p.ledgerType === 'RECEIVABLE_PAYMENT') {
          advByRes.set(p.reservationId, (advByRes.get(p.reservationId) ?? 0n) + p.amountPaisa);
        }
      }
      const invRows = await tx
        .select({ reservationId: invoices.reservationId, grandTotalPaisa: invoices.grandTotalPaisa })
        .from(invoices)
        .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.status, 'ISSUED')));
      for (const i of invRows) {
        if (!i.reservationId) continue;
        invByRes.set(i.reservationId, (invByRes.get(i.reservationId) ?? 0n) + i.grandTotalPaisa);
      }
    }

    return rows
      .filter(({ r }) => {
        if (!filters.hallId) return true;
        const hList = hallsByRes.get(r.id);
        return r.hallId === filters.hallId || Boolean(hList?.some((h) => h.id === filters.hallId));
      })
      .map(({ r, hallName, branchName, customerName }) => {
        const hList = hallsByRes.get(r.id) ?? [{ id: r.hallId, name: hallName }];
        const base: BookingSummaryDto = {
          id: r.id,
          bookingCode: r.bookingCode,
          branchId: r.branchId,
          branchName,
          hallId: r.hallId,
          hallName,
          hallIds: hList.map((h) => h.id),
          hallNames: hList.map((h) => h.name),
          customerId: r.customerId,
          customerName: showFin ? customerName : r.status === 'MAINTENANCE_BLOCK' ? null : customerName,
          eventTitle: r.eventTitle,
          eventType: r.eventType,
          eventDateBs: r.eventDateBs,
          eventDateAd: r.eventDateAd,
          shiftType: r.shiftType,
          eventRange: r.eventRange,
          blockedRange: r.blockedRange,
          status: r.status,
          holdExpiresAt: r.holdExpiresAt?.toISOString() ?? null,
          estimatedGuests: r.estimatedGuests,
          guaranteedGuests: r.guaranteedGuests,
          bufferGuests: r.bufferGuests,
          actualGuests: r.actualGuests,
          settlementStatus: r.settlementStatus,
        };
        if (showFin) {
          const adv = advByRes.get(r.id) ?? 0n;
          const invTot = invByRes.get(r.id) ?? 0n;
          const rem = r.estimatedTotalPaisa > adv ? r.estimatedTotalPaisa - adv : 0n;
          base.estimatedTotalPaisa = r.estimatedTotalPaisa.toString();
          base.advancesReceivedPaisa = adv.toString();
          base.invoicedTotalPaisa = invTot.toString();
          base.remainingEstimatedPaisa = rem.toString();
        }
        return base;
      });
  });
}

export async function createReservation(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    hallIds: string[];
    customerId?: string | null;
    eventTitle: string;
    eventType: VenueEventType;
    eventDateAd: string;
    endDateAd?: string;
    shiftType: VenueShiftType;
    startTime?: string;
    endTime?: string;
    spansNextDay?: boolean;
    status: VenueReservationStatus;
    holdHours?: number;
    estimatedGuests?: number | null;
    guaranteedGuests?: number | null;
    bufferGuests?: number;
    estimatedTotalPaisa?: bigint;
    packageSnapshot?: Record<string, unknown> | null;
    addonsSnapshot?: Array<Record<string, unknown>>;
    quotationId?: string | null;
    inquiryId?: string | null;
    internalNotes?: string | null;
    customerNotes?: string | null;
    milestones?: Array<{
      title: string;
      milestoneType: 'PERCENT' | 'FIXED';
      percentBps?: number | null;
      amountPaisa: bigint;
      dueDateAd?: string | null;
    }>;
  },
  ipAddress?: string | null,
): Promise<
  | { ok: true; id: string; bookingCode: string }
  | { ok: false; code: 'CONFLICT' | 'INVALID' | 'NOT_FOUND'; message: string }
> {
  const uniqueHallIds = Array.from(new Set(input.hallIds.filter(Boolean)));
  if (uniqueHallIds.length === 0) {
    return { ok: false, code: 'INVALID', message: 'Select at least one hall.' };
  }

  try {
    return await withTenantTx(ctx, async (tx, client) => {
      await expireStaleHoldsTx(client, ctx.tenantId);

      const halls = await tx
        .select()
        .from(venueHalls)
        .where(and(eq(venueHalls.tenantId, ctx.tenantId), inArray(venueHalls.id, uniqueHallIds)));
      if (halls.length !== uniqueHallIds.length) {
        return { ok: false, code: 'NOT_FOUND', message: 'One or more selected halls were not found.' };
      }

      const maxSetup = Math.max(...halls.map((h) => h.setupBufferMinutes));
      const maxCleanup = Math.max(...halls.map((h) => h.cleanupBufferMinutes));
      const times = await resolveShiftTimesTx(
        tx,
        ctx.tenantId,
        input.branchId,
        input.shiftType,
        input.startTime,
        input.endTime,
      );

      const isMaintenance = input.status === 'MAINTENANCE_BLOCK';
      const intervals = buildEventIntervals({
        startDateAd: input.eventDateAd,
        endDateAd: input.endDateAd,
        startTime: times.start,
        endTime: times.end,
        spansNextDay: input.spansNextDay ?? times.spansNextDay,
        setupBufferMinutes: isMaintenance ? 0 : maxSetup,
        cleanupBufferMinutes: isMaintenance ? 0 : maxCleanup,
      });

      const isBlocking = ACTIVE_BLOCKING_STATUSES.has(input.status);
      if (isBlocking) {
        const conflicts = await checkHallsConflictTx(client, {
          tenantId: ctx.tenantId,
          hallIds: uniqueHallIds,
          blockedRange: intervals.blockedRange,
        });
        if (conflicts.length > 0) {
          const c = conflicts[0]!;
          return {
            ok: false,
            code: 'CONFLICT',
            message: `${c.hallName} is unavailable for the selected time window (including setup/cleanup buffers).`,
          };
        }
      }

      const fyCode = getFiscalYearForInstant(new Date(`${input.eventDateAd}T06:00:00Z`));
      const [fy] = await tx
        .select({ id: fiscalYears.id, code: fiscalYears.code })
        .from(fiscalYears)
        .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.code, fyCode)))
        .limit(1);
      const activeFy =
        fy ??
        (
          await tx
            .select({ id: fiscalYears.id, code: fiscalYears.code })
            .from(fiscalYears)
            .where(and(eq(fiscalYears.tenantId, ctx.tenantId), eq(fiscalYears.isActive, true)))
            .limit(1)
        )[0];
      if (!activeFy) throw new Error('No active fiscal year configured');

      const seq = await allocateSequenceNumber(client, {
        tenantId: ctx.tenantId,
        fiscalYearId: activeFy.id,
        seriesCode: 'BK',
        prefix: `BK-${activeFy.code.slice(0, 4)}-`,
        padding: 3,
      });

      const dateBs = formatBsIso(adToBs(input.eventDateAd));
      const holdExpiresAt =
        input.status === 'TENTATIVE_HOLD'
          ? new Date(Date.now() + Math.max(1, input.holdHours ?? 48) * 3600000)
          : null;

      const [created] = await tx
        .insert(venueReservations)
        .values({
          tenantId: ctx.tenantId,
          branchId: input.branchId,
          hallId: uniqueHallIds[0]!,
          bookingCode: seq.formattedNumber,
          customerId: input.customerId || null,
          eventTitle: input.eventTitle.trim(),
          eventType: input.eventType,
          eventDateBs: dateBs,
          eventDateAd: input.eventDateAd,
          shiftType: input.shiftType,
          eventRange: intervals.eventRange,
          blockedRange: intervals.blockedRange,
          status: input.status,
          holdExpiresAt,
          estimatedGuests: input.estimatedGuests ?? null,
          guaranteedGuests: input.guaranteedGuests ?? null,
          bufferGuests: input.bufferGuests ?? 0,
          estimatedTotalPaisa: input.estimatedTotalPaisa ?? 0n,
          packageSnapshot: input.packageSnapshot ?? null,
          addonsSnapshot: input.addonsSnapshot ?? [],
          quotationId: input.quotationId || null,
          inquiryId: input.inquiryId || null,
          assignedManagerId: ctx.userId,
          internalNotes: input.internalNotes?.trim() || null,
          customerNotes: input.customerNotes?.trim() || null,
          createdBy: ctx.userId,
        })
        .returning({ id: venueReservations.id, bookingCode: venueReservations.bookingCode });

      for (const hallId of uniqueHallIds) {
        await tx.insert(venueHallAllocations).values({
          tenantId: ctx.tenantId,
          reservationId: created!.id,
          hallId,
          eventRange: intervals.eventRange,
          blockedRange: intervals.blockedRange,
          isActive: isBlocking,
        });
      }

      if (input.milestones?.length) {
        await tx.insert(venuePaymentMilestones).values(
          input.milestones.map((m, idx) => ({
            tenantId: ctx.tenantId,
            reservationId: created!.id,
            sortOrder: idx + 1,
            title: m.title.trim(),
            milestoneType: m.milestoneType,
            percentBps: m.percentBps ?? null,
            amountPaisa: m.amountPaisa,
            dueDateAd: m.dueDateAd || null,
            dueDateBs: m.dueDateAd ? formatBsIso(adToBs(m.dueDateAd)) : null,
          })),
        );
      }

      await tx.insert(venueBookingHistory).values({
        tenantId: ctx.tenantId,
        reservationId: created!.id,
        action: 'BOOKING_CREATED',
        fromStatus: null,
        toStatus: input.status,
        actorUserId: ctx.userId,
        metadata: { hallIds: uniqueHallIds, shiftType: input.shiftType, eventDateAd: input.eventDateAd },
      });

      await writeAuditLog(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'VENUE_BOOKING_CREATED',
        entityType: 'venue_reservation',
        entityId: created!.id,
        metadata: { bookingCode: created!.bookingCode, status: input.status, hallCount: uniqueHallIds.length },
        ipAddress,
      });

      return { ok: true, id: created!.id, bookingCode: created!.bookingCode };
    });
  } catch (err) {
    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '23P01' || pgErr.code === '40P01' || /exclusion|overlap/i.test(pgErr.message ?? '')) {
      return {
        ok: false,
        code: 'CONFLICT',
        message: 'One or more selected halls are already reserved for that overlapping time interval.',
      };
    }
    throw err;
  }
}

export async function transitionBookingStatus(
  ctx: { tenantId: string; userId: string },
  reservationId: string,
  nextStatus: VenueReservationStatus,
  options: { reason?: string; extendHoldHours?: number; ipAddress?: string | null } = {},
) {
  try {
    return await withTenantTx(ctx, async (tx, client) => {
      await expireStaleHoldsTx(client, ctx.tenantId);

      const lockRes = await client.query<{ id: string; status: VenueReservationStatus; booking_code: string; blocked_range: string }>(
        `SELECT id, status, booking_code, blocked_range::text
         FROM venue_reservations WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
        [reservationId, ctx.tenantId],
      );
      const cur = lockRes.rows[0];
      if (!cur) return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Booking not found.' };

      if (options.extendHoldHours && cur.status === 'TENTATIVE_HOLD' && nextStatus === 'TENTATIVE_HOLD') {
        const nextExpiry = new Date(Date.now() + options.extendHoldHours * 3600000);
        await tx
          .update(venueReservations)
          .set({ holdExpiresAt: nextExpiry, updatedAt: new Date() })
          .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)));
        await tx.insert(venueBookingHistory).values({
          tenantId: ctx.tenantId,
          reservationId,
          action: 'HOLD_EXTENDED',
          fromStatus: cur.status,
          toStatus: cur.status,
          actorUserId: ctx.userId,
          reason: options.reason ?? `Extended by ${options.extendHoldHours}h`,
        });
        return { ok: true as const, status: cur.status };
      }

      if (!ALLOWED_TRANSITIONS[cur.status].includes(nextStatus)) {
        return {
          ok: false as const,
          code: 'INVALID_TRANSITION' as const,
          message: `Cannot transition booking from ${cur.status} to ${nextStatus}.`,
        };
      }

      const willBlock = ACTIVE_BLOCKING_STATUSES.has(nextStatus);
      await tx
        .update(venueReservations)
        .set({
          status: nextStatus,
          holdExpiresAt: nextStatus === 'CONFIRMED' ? null : undefined,
          cancellationReason: nextStatus === 'CANCELLED' ? options.reason?.trim() || 'Cancelled' : undefined,
          cancelledAt: nextStatus === 'CANCELLED' ? new Date() : undefined,
          cancelledBy: nextStatus === 'CANCELLED' ? ctx.userId : undefined,
          updatedAt: new Date(),
        })
        .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)));

      await tx
        .update(venueHallAllocations)
        .set({ isActive: willBlock })
        .where(and(eq(venueHallAllocations.reservationId, reservationId), eq(venueHallAllocations.tenantId, ctx.tenantId)));

      await tx.insert(venueBookingHistory).values({
        tenantId: ctx.tenantId,
        reservationId,
        action: `STATUS_${nextStatus}`,
        fromStatus: cur.status,
        toStatus: nextStatus,
        actorUserId: ctx.userId,
        reason: options.reason?.trim() || null,
      });

      await writeAuditLog(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'VENUE_BOOKING_STATUS_CHANGED',
        entityType: 'venue_reservation',
        entityId: reservationId,
        metadata: { bookingCode: cur.booking_code, from: cur.status, to: nextStatus },
        ipAddress: options.ipAddress,
      });

      return { ok: true as const, status: nextStatus };
    });
  } catch (err) {
    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '23P01' || pgErr.code === '40P01') {
      return { ok: false as const, code: 'CONFLICT' as const, message: 'Hall time slot is no longer available.' };
    }
    throw err;
  }
}

export async function rescheduleBooking(
  ctx: { tenantId: string; userId: string },
  reservationId: string,
  input: {
    hallIds?: string[];
    eventDateAd: string;
    endDateAd?: string;
    shiftType: VenueShiftType;
    startTime?: string;
    endTime?: string;
    spansNextDay?: boolean;
    reason?: string;
  },
  ipAddress?: string | null,
) {
  try {
    return await withTenantTx(ctx, async (tx, client) => {
      await expireStaleHoldsTx(client, ctx.tenantId);

      const [existing] = await tx
        .select()
        .from(venueReservations)
        .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)))
        .limit(1);
      if (!existing) return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Booking not found.' };

      const targetHallIds = input.hallIds?.length
        ? Array.from(new Set(input.hallIds))
        : (
            await tx
              .select({ hallId: venueHallAllocations.hallId })
              .from(venueHallAllocations)
              .where(and(eq(venueHallAllocations.tenantId, ctx.tenantId), eq(venueHallAllocations.reservationId, reservationId)))
          ).map((r) => r.hallId);

      const halls = await tx
        .select()
        .from(venueHalls)
        .where(and(eq(venueHalls.tenantId, ctx.tenantId), inArray(venueHalls.id, targetHallIds)));
      if (halls.length !== targetHallIds.length) {
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Invalid hall selection.' };
      }

      const maxSetup = Math.max(...halls.map((h) => h.setupBufferMinutes));
      const maxCleanup = Math.max(...halls.map((h) => h.cleanupBufferMinutes));
      const times = await resolveShiftTimesTx(
        tx,
        ctx.tenantId,
        existing.branchId,
        input.shiftType,
        input.startTime,
        input.endTime,
      );
      const intervals = buildEventIntervals({
        startDateAd: input.eventDateAd,
        endDateAd: input.endDateAd,
        startTime: times.start,
        endTime: times.end,
        spansNextDay: input.spansNextDay ?? times.spansNextDay,
        setupBufferMinutes: existing.status === 'MAINTENANCE_BLOCK' ? 0 : maxSetup,
        cleanupBufferMinutes: existing.status === 'MAINTENANCE_BLOCK' ? 0 : maxCleanup,
      });

      const isBlocking = ACTIVE_BLOCKING_STATUSES.has(existing.status);
      if (isBlocking) {
        const conflicts = await checkHallsConflictTx(client, {
          tenantId: ctx.tenantId,
          hallIds: targetHallIds,
          blockedRange: intervals.blockedRange,
          excludeReservationId: reservationId,
        });
        if (conflicts.length > 0) {
          return {
            ok: false as const,
            code: 'CONFLICT' as const,
            message: `${conflicts[0]!.hallName} has a conflicting reservation in that window.`,
          };
        }
      }

      const dateBs = formatBsIso(adToBs(input.eventDateAd));
      await tx
        .update(venueReservations)
        .set({
          hallId: targetHallIds[0]!,
          eventDateAd: input.eventDateAd,
          eventDateBs: dateBs,
          shiftType: input.shiftType,
          rescheduledFromRange: existing.eventRange,
          eventRange: intervals.eventRange,
          blockedRange: intervals.blockedRange,
          updatedAt: new Date(),
        })
        .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)));

      await tx
        .delete(venueHallAllocations)
        .where(and(eq(venueHallAllocations.tenantId, ctx.tenantId), eq(venueHallAllocations.reservationId, reservationId)));
      for (const hid of targetHallIds) {
        await tx.insert(venueHallAllocations).values({
          tenantId: ctx.tenantId,
          reservationId,
          hallId: hid,
          eventRange: intervals.eventRange,
          blockedRange: intervals.blockedRange,
          isActive: isBlocking,
        });
      }

      await tx.insert(venueBookingHistory).values({
        tenantId: ctx.tenantId,
        reservationId,
        action: 'BOOKING_RESCHEDULED',
        fromStatus: existing.status,
        toStatus: existing.status,
        actorUserId: ctx.userId,
        reason: input.reason?.trim() || 'Rescheduled',
        metadata: {
          previousDateAd: existing.eventDateAd,
          previousRange: existing.eventRange,
          newDateAd: input.eventDateAd,
          newRange: intervals.eventRange,
          hallIds: targetHallIds,
        },
      });

      await writeAuditLog(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'VENUE_BOOKING_RESCHEDULED',
        entityType: 'venue_reservation',
        entityId: reservationId,
        metadata: { previousDateAd: existing.eventDateAd, newDateAd: input.eventDateAd },
        ipAddress,
      });

      return { ok: true as const };
    });
  } catch (err) {
    const pgErr = err as { code?: string };
    if (pgErr.code === '23P01' || pgErr.code === '40P01') {
      return { ok: false as const, code: 'CONFLICT' as const, message: 'Target slot conflicts with another booking.' };
    }
    throw err;
  }
}

export async function getBookingDetail(
  ctx: { tenantId: string; userId: string; role: TenantRole | null },
  reservationId: string,
) {
  const showFin = canSeeVenueFinancials(ctx.role);
  return withTenantTx(ctx, async (tx, client) => {
    await expireStaleHoldsTx(client, ctx.tenantId);

    const [row] = await tx
      .select({
        r: venueReservations,
        branchName: tenantBranches.name,
        hallName: venueHalls.name,
        customerName: customers.name,
        customerPhone: customers.phone,
        customerEmail: customers.email,
        customerPan: customers.panVatNumber,
      })
      .from(venueReservations)
      .innerJoin(tenantBranches, eq(tenantBranches.id, venueReservations.branchId))
      .innerJoin(venueHalls, eq(venueHalls.id, venueReservations.hallId))
      .leftJoin(customers, eq(customers.id, venueReservations.customerId))
      .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)))
      .limit(1);
    if (!row) return null;

    const allocHalls = await tx
      .select({ hallId: venueHallAllocations.hallId, hallName: venueHalls.name, isActive: venueHallAllocations.isActive })
      .from(venueHallAllocations)
      .innerJoin(venueHalls, eq(venueHalls.id, venueHallAllocations.hallId))
      .where(and(eq(venueHallAllocations.tenantId, ctx.tenantId), eq(venueHallAllocations.reservationId, reservationId)));

    const history = await tx
      .select()
      .from(venueBookingHistory)
      .where(and(eq(venueBookingHistory.tenantId, ctx.tenantId), eq(venueBookingHistory.reservationId, reservationId)))
      .orderBy(desc(venueBookingHistory.createdAt));

    if (!showFin) {
      return {
        booking: {
          id: row.r.id,
          bookingCode: row.r.bookingCode,
          branchId: row.r.branchId,
          branchName: row.branchName,
          hallId: row.r.hallId,
          hallName: row.hallName,
          halls: allocHalls,
          eventTitle: row.r.eventTitle,
          eventType: row.r.eventType,
          eventDateBs: row.r.eventDateBs,
          eventDateAd: row.r.eventDateAd,
          shiftType: row.r.shiftType,
          eventRange: row.r.eventRange,
          status: row.r.status,
          estimatedGuests: row.r.estimatedGuests,
          guaranteedGuests: row.r.guaranteedGuests,
          bufferGuests: row.r.bufferGuests,
          actualGuests: row.r.actualGuests,
          customerNotes: row.r.customerNotes,
          internalNotes: row.r.internalNotes,
          eventTimeline: row.r.eventTimeline,
          checklist: row.r.checklist,
          teamAssignments: row.r.teamAssignments,
          settlementStatus: row.r.settlementStatus,
        },
        canViewFinancials: false,
        history: history.map((h) => ({
          id: h.id.toString(),
          action: h.action,
          fromStatus: h.fromStatus,
          toStatus: h.toStatus,
          reason: h.reason,
          createdAt: h.createdAt.toISOString(),
        })),
      };
    }

    const milestones = await tx
      .select()
      .from(venuePaymentMilestones)
      .where(and(eq(venuePaymentMilestones.tenantId, ctx.tenantId), eq(venuePaymentMilestones.reservationId, reservationId)))
      .orderBy(asc(venuePaymentMilestones.sortOrder));

    const payRows = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.tenantId, ctx.tenantId), eq(payments.reservationId, reservationId)))
      .orderBy(desc(payments.paymentDateAd));

    const invRows = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.reservationId, reservationId)))
      .orderBy(desc(invoices.invoiceDateAd));

    const allocs = await tx
      .select()
      .from(paymentAllocations)
      .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));
    const allocByPay = new Map<string, bigint>();
    for (const a of allocs) allocByPay.set(a.paymentId, (allocByPay.get(a.paymentId) ?? 0n) + a.allocatedPaisa);

    let advancesReceived = 0n;
    let securityDeposits = 0n;
    let unallocatedAdvances = 0n;
    for (const p of payRows) {
      if (p.reversedAt || p.chequeStatus === 'BOUNCED') continue;
      if (p.ledgerType === 'SECURITY_DEPOSIT') {
        securityDeposits += p.amountPaisa;
      } else if (p.ledgerType === 'CUSTOMER_ADVANCE' || p.ledgerType === 'RECEIVABLE_PAYMENT') {
        advancesReceived += p.amountPaisa;
        const used = allocByPay.get(p.id) ?? 0n;
        if (p.ledgerType === 'CUSTOMER_ADVANCE' && p.amountPaisa > used) {
          unallocatedAdvances += p.amountPaisa - used;
        }
      }
    }

    const invoicedTotal = invRows
      .filter((i) => i.status === 'ISSUED')
      .reduce((s, i) => s + i.grandTotalPaisa, 0n);

    return {
      booking: {
        id: row.r.id,
        bookingCode: row.r.bookingCode,
        branchId: row.r.branchId,
        branchName: row.branchName,
        hallId: row.r.hallId,
        hallName: row.hallName,
        halls: allocHalls,
        customerId: row.r.customerId,
        customerName: row.customerName,
        customerPhone: row.customerPhone,
        customerEmail: row.customerEmail,
        customerPan: row.customerPan,
        eventTitle: row.r.eventTitle,
        eventType: row.r.eventType,
        eventDateBs: row.r.eventDateBs,
        eventDateAd: row.r.eventDateAd,
        shiftType: row.r.shiftType,
        eventRange: row.r.eventRange,
        blockedRange: row.r.blockedRange,
        status: row.r.status,
        holdExpiresAt: row.r.holdExpiresAt?.toISOString() ?? null,
        estimatedGuests: row.r.estimatedGuests,
        guaranteedGuests: row.r.guaranteedGuests,
        bufferGuests: row.r.bufferGuests,
        actualGuests: row.r.actualGuests,
        packageSnapshot: row.r.packageSnapshot,
        addonsSnapshot: row.r.addonsSnapshot,
        estimatedTotalPaisa: row.r.estimatedTotalPaisa.toString(),
        advancesReceivedPaisa: advancesReceived.toString(),
        unallocatedAdvancesPaisa: unallocatedAdvances.toString(),
        securityDepositsPaisa: securityDeposits.toString(),
        invoicedTotalPaisa: invoicedTotal.toString(),
        remainingEstimatedPaisa: (row.r.estimatedTotalPaisa > advancesReceived ? row.r.estimatedTotalPaisa - advancesReceived : 0n).toString(),
        quotationId: row.r.quotationId,
        inquiryId: row.r.inquiryId,
        customerNotes: row.r.customerNotes,
        internalNotes: row.r.internalNotes,
        cancellationReason: row.r.cancellationReason,
        cancelledAt: row.r.cancelledAt?.toISOString() ?? null,
        settlementStatus: row.r.settlementStatus,
        eventTimeline: row.r.eventTimeline,
        checklist: row.r.checklist,
        teamAssignments: row.r.teamAssignments,
      },
      canViewFinancials: true,
      milestones: milestones.map((m) => ({
        ...m,
        amountPaisa: m.amountPaisa.toString(),
      })),
      payments: payRows.map((p) => ({
        id: p.id,
        receiptNumber: p.receiptNumber,
        ledgerType: p.ledgerType,
        method: p.method,
        amountPaisa: p.amountPaisa.toString(),
        paymentDateBs: p.paymentDateBs,
        paymentDateAd: p.paymentDateAd,
        chequeStatus: p.chequeStatus,
        reversedAt: p.reversedAt?.toISOString() ?? null,
      })),
      invoices: invRows.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        status: i.status,
        invoiceDateBs: i.invoiceDateBs,
        grandTotalPaisa: i.grandTotalPaisa.toString(),
      })),
      history: history.map((h) => ({
        id: h.id.toString(),
        action: h.action,
        fromStatus: h.fromStatus,
        toStatus: h.toStatus,
        reason: h.reason,
        createdAt: h.createdAt.toISOString(),
      })),
    };
  });
}

export async function updateBookingOperations(
  ctx: { tenantId: string; userId: string },
  reservationId: string,
  patch: {
    guaranteedGuests?: number | null;
    bufferGuests?: number;
    actualGuests?: number | null;
    internalNotes?: string | null;
    customerNotes?: string | null;
    eventTimeline?: Array<Record<string, unknown>>;
    checklist?: Array<Record<string, unknown>>;
    teamAssignments?: Array<Record<string, unknown>>;
  },
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(venueReservations)
      .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return null;

    await tx
      .update(venueReservations)
      .set({
        guaranteedGuests: patch.guaranteedGuests !== undefined ? patch.guaranteedGuests : existing.guaranteedGuests,
        bufferGuests: patch.bufferGuests !== undefined ? patch.bufferGuests : existing.bufferGuests,
        actualGuests: patch.actualGuests !== undefined ? patch.actualGuests : existing.actualGuests,
        internalNotes: patch.internalNotes !== undefined ? patch.internalNotes : existing.internalNotes,
        customerNotes: patch.customerNotes !== undefined ? patch.customerNotes : existing.customerNotes,
        eventTimeline: patch.eventTimeline ?? existing.eventTimeline,
        checklist: patch.checklist ?? existing.checklist,
        teamAssignments: patch.teamAssignments ?? existing.teamAssignments,
        updatedAt: new Date(),
      })
      .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)));

    await tx.insert(venueBookingHistory).values({
      tenantId: ctx.tenantId,
      reservationId,
      action: 'OPERATIONS_UPDATED',
      fromStatus: existing.status,
      toStatus: existing.status,
      actorUserId: ctx.userId,
    });
    return { ok: true };
  });
}

export async function replaceBookingMilestones(
  ctx: { tenantId: string; userId: string },
  reservationId: string,
  milestones: Array<{
    title: string;
    milestoneType: 'PERCENT' | 'FIXED';
    percentBps?: number | null;
    amountPaisa: bigint;
    dueDateAd?: string | null;
  }>,
) {
  return withTenantTx(ctx, async (tx) => {
    await tx
      .delete(venuePaymentMilestones)
      .where(and(eq(venuePaymentMilestones.tenantId, ctx.tenantId), eq(venuePaymentMilestones.reservationId, reservationId)));
    if (milestones.length > 0) {
      await tx.insert(venuePaymentMilestones).values(
        milestones.map((m, i) => ({
          tenantId: ctx.tenantId,
          reservationId,
          sortOrder: i + 1,
          title: m.title.trim(),
          milestoneType: m.milestoneType,
          percentBps: m.percentBps ?? null,
          amountPaisa: m.amountPaisa,
          dueDateAd: m.dueDateAd || null,
          dueDateBs: m.dueDateAd ? formatBsIso(adToBs(m.dueDateAd)) : null,
        })),
      );
    }
    return { ok: true };
  });
}
