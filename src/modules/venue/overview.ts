import { and, asc, eq, gte, isNull, lte, ne } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  invoices,
  paymentAllocations,
  payments,
  venueHalls,
  venueInquiries,
  venueReservations,
} from '@/db/schema';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';
import { expireStaleHoldsTx } from './availability';
import { getEventProfitabilityReport } from './profitability';

export async function getVenueOverview(ctx: { tenantId: string; userId: string }) {
  const todayParts = getNepalAdParts(new Date());
  const todayAd = formatAdIso(todayParts);
  const monthStartAd = `${todayParts.year}-${String(todayParts.month).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(todayParts.year, todayParts.month, 0)).getUTCDate();
  const monthEndAd = `${todayParts.year}-${String(todayParts.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const in24h = new Date(Date.now() + 24 * 3600000);

  const [data, prof] = await Promise.all([
    withTenantTx(ctx, async (tx, client) => {
      await expireStaleHoldsTx(client, ctx.tenantId);

      const halls = await tx
        .select()
        .from(venueHalls)
        .where(and(eq(venueHalls.tenantId, ctx.tenantId), eq(venueHalls.isActive, true)));

      const hallMap = new Map(halls.map((h) => [h.id, h.name]));

      const allRes = await tx
        .select()
        .from(venueReservations)
        .where(eq(venueReservations.tenantId, ctx.tenantId))
        .orderBy(asc(venueReservations.eventDateAd));

      const inquiries = await tx
        .select()
        .from(venueInquiries)
        .where(eq(venueInquiries.tenantId, ctx.tenantId));

      const payRows = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.tenantId, ctx.tenantId), isNull(payments.reversedAt)));

      const invRows = await tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.status, 'ISSUED')));

      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));

      const paidByInv = new Map<string, bigint>();
      for (const a of allocs) paidByInv.set(a.invoiceId, (paidByInv.get(a.invoiceId) ?? 0n) + a.allocatedPaisa);

      const todaysEvents = allRes.filter(
        (r) =>
          r.eventDateAd === todayAd &&
          (r.status === 'CONFIRMED' || r.status === 'IN_PROGRESS' || r.status === 'TENTATIVE_HOLD'),
      );
      const confirmedUpcoming = allRes.filter(
        (r) => r.eventDateAd >= todayAd && r.status === 'CONFIRMED',
      );
      const tentativeHolds = allRes.filter((r) => r.status === 'TENTATIVE_HOLD');
      const expiringHolds = tentativeHolds.filter(
        (r) => r.holdExpiresAt && r.holdExpiresAt <= in24h,
      );
      const pendingSettlements = allRes.filter(
        (r) =>
          (r.status === 'CONFIRMED' || r.status === 'COMPLETED' || r.status === 'IN_PROGRESS') &&
          r.settlementStatus !== 'SETTLED' &&
          r.eventDateAd <= todayAd,
      );

      // Monthly hall occupancy % (distinct booked hall-days / (halls * daysInMonth))
      const monthActive = await tx
        .select({ hallId: venueReservations.hallId, eventDateAd: venueReservations.eventDateAd })
        .from(venueReservations)
        .where(
          and(
            eq(venueReservations.tenantId, ctx.tenantId),
            gte(venueReservations.eventDateAd, monthStartAd),
            lte(venueReservations.eventDateAd, monthEndAd),
            ne(venueReservations.status, 'CANCELLED'),
            ne(venueReservations.status, 'EXPIRED_HOLD'),
          ),
        );
      const bookedHallDays = new Set(monthActive.map((r) => `${r.hallId}:${r.eventDateAd}`)).size;
      const denom = Math.max(1, halls.length * lastDay);
      const occupancyPct = Math.min(100, Math.round((bookedHallDays / denom) * 100));

      let bookingAdvances = 0n;
      let securityDeposits = 0n;
      for (const p of payRows) {
        if (!p.reservationId || p.chequeStatus === 'BOUNCED') continue;
        if (p.ledgerType === 'SECURITY_DEPOSIT') securityDeposits += p.amountPaisa;
        else if (p.ledgerType === 'CUSTOMER_ADVANCE' || p.ledgerType === 'RECEIVABLE_PAYMENT') {
          bookingAdvances += p.amountPaisa;
        }
      }

      let projectedBookingValue = 0n;
      for (const r of confirmedUpcoming) projectedBookingValue += r.estimatedTotalPaisa;

      let actualInvoiced = 0n;
      let outstandingInvoiced = 0n;
      for (const i of invRows) {
        if (!i.reservationId) continue;
        actualInvoiced += i.grandTotalPaisa;
        const paid = paidByInv.get(i.id) ?? 0n;
        if (i.grandTotalPaisa > paid) outstandingInvoiced += i.grandTotalPaisa - paid;
      }

      const pendingInquiries = inquiries.filter(
        (i) => !['CONFIRMED', 'COMPLETED', 'LOST', 'CANCELLED'].includes(i.stage),
      );
      const upcomingSiteVisits = inquiries.filter(
        (i) => i.siteVisitAt && i.siteVisitAt >= new Date() && i.stage !== 'LOST' && i.stage !== 'CANCELLED',
      );

      return {
        todayAd,
        hallsCount: halls.length,
        todaysEventsCount: todaysEvents.length,
        confirmedUpcomingCount: confirmedUpcoming.length,
        tentativeHoldsCount: tentativeHolds.length,
        expiringHoldsCount: expiringHolds.length,
        pendingInquiriesCount: pendingInquiries.length,
        upcomingSiteVisitsCount: upcomingSiteVisits.length,
        pendingSettlementsCount: pendingSettlements.length,
        occupancyPct,
        projectedBookingValuePaisa: projectedBookingValue.toString(),
        actualInvoicedPaisa: actualInvoiced.toString(),
        outstandingInvoicedPaisa: outstandingInvoiced.toString(),
        bookingAdvancesPaisa: bookingAdvances.toString(),
        securityDepositsPaisa: securityDeposits.toString(),
        upcomingSchedule: allRes
          .filter(
            (r) =>
              r.eventDateAd >= todayAd &&
              ['CONFIRMED', 'TENTATIVE_HOLD', 'IN_PROGRESS', 'MAINTENANCE_BLOCK'].includes(r.status),
          )
          .slice(0, 8)
          .map((r) => ({
            id: r.id,
            bookingCode: r.bookingCode,
            eventTitle: r.eventTitle,
            hallName: hallMap.get(r.hallId) ?? 'Hall',
            eventDateBs: r.eventDateBs,
            eventDateAd: r.eventDateAd,
            shiftType: r.shiftType,
            status: r.status,
            guaranteedGuests: r.guaranteedGuests,
          })),
      };
    }),
    getEventProfitabilityReport(ctx, { dateFrom: monthStartAd, dateTo: monthEndAd }),
  ]);

  return {
    ...data,
    monthlyContributionMarginPaisa: prof.summary.contributionMarginPaisa,
  };
}
