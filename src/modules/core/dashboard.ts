import { and, desc, eq, gte, lt } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNotes,
  customers,
  debitNotes,
  expenses,
  fiscalYears,
  invoices,
  paymentAllocations,
  payments,
  venueHalls,
  venueInquiries,
  venueReservations,
} from '@/db/schema';
import type { AuthContext } from '@/lib/auth/session';
import { hasPermission } from '@/lib/auth/guards';
import { adToBs, formatAdIso, getNepalAdParts, nepalStartOfDayUtc } from '@/lib/nepali-date';

export type DashboardRange = 'today' | 'month' | 'fy';

export interface DashboardData {
  range: DashboardRange;
  fiscalYearCode: string;
  todayBs: string;
  todayAd: string;
  canViewFinancials: boolean;
  venueEnabled: boolean;
  financials: {
    todayInvoicedPaisa: string;
    periodInvoicedPaisa: string;
    collectedCashPaisa: string;
    advancesHeldPaisa: string;
    securityDepositsHeldPaisa: string;
    outstandingBalancePaisa: string;
    expensesPaisa: string;
    trend: Array<{ label: string; invoiced: number; collected: number }>;
    recentTransactions: Array<{
      id: string;
      invoiceNumber: string;
      customerName: string;
      dateBs: string;
      dateAd: string;
      totalPaisa: string;
      paidPaisa: string;
      status: 'PAID' | 'PARTIAL' | 'UNPAID';
    }>;
    upcomingDue: Array<{
      id: string;
      invoiceNumber: string;
      customerName: string;
      dueDateAd: string;
      balancePaisa: string;
    }>;
  } | null;
  venue: {
    todaysEventsCount: number;
    upcomingBookingsCount: number;
    pendingInquiriesCount: number;
    totalHallsCount: number;
    upcomingEvents: Array<{
      id: string;
      bookingCode: string;
      eventTitle: string;
      hallName: string;
      dateBs: string;
      dateAd: string;
      shiftType: string;
      status: string;
      guaranteedGuests: number | null;
    }>;
  } | null;
}

export async function loadDashboardData(
  ctx: AuthContext,
  range: DashboardRange = 'fy',
): Promise<DashboardData> {
  if (!ctx.tenantId || !ctx.role) {
    throw new Error('Tenant context required');
  }

  const now = new Date();
  const nepalToday = getNepalAdParts(now);
  const todayAdIso = formatAdIso(nepalToday);
  const todayBs = adToBs(todayAdIso);
  const canViewFinancials = hasPermission(ctx.role, 'dashboard:view_financials');
  const venueEnabled = ctx.enabledModules.has('venue_banquet');

  // Determine AD window start for selected filter
  const monthStartIso = `${nepalToday.year}-${String(nepalToday.month).padStart(2, '0')}-01`;

  return withTenantTx({ tenantId: ctx.tenantId, userId: ctx.userId }, async (tx) => {
    const activeFyRows = await tx
      .select()
      .from(fiscalYears)
      .where(and(eq(fiscalYears.tenantId, ctx.tenantId!), eq(fiscalYears.isActive, true)))
      .limit(1);
    const activeFy = activeFyRows[0];
    const fyCode = activeFy?.code ?? '2083/84';

    const rangeStartAd =
      range === 'today'
        ? todayAdIso
        : range === 'month'
          ? monthStartIso
          : activeFy
            ? formatAdIso(getNepalAdParts(activeFy.adStartAt))
            : '2026-07-16';

    let financials: DashboardData['financials'] = null;

    if (canViewFinancials) {
      const allInvoices = await tx
        .select({
          id: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          customerName: customers.name,
          invoiceDateBs: invoices.invoiceDateBs,
          invoiceDateAd: invoices.invoiceDateAd,
          dueDateAd: invoices.dueDateAd,
          grandTotalPaisa: invoices.grandTotalPaisa,
          status: invoices.status,
        })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(eq(invoices.status, 'ISSUED'))
        .orderBy(desc(invoices.invoiceDateAd));

      const allPayments = await tx.select().from(payments);
      const allAllocations = await tx.select().from(paymentAllocations);
      const allExpenses = await tx.select().from(expenses);
      const allCreditNotes = await tx
        .select()
        .from(creditNotes)
        .where(eq(creditNotes.status, 'ISSUED'));
      const allDebitNotes = await tx
        .select()
        .from(debitNotes)
        .where(eq(debitNotes.status, 'ISSUED'));

      const allocByInvoice = new Map<string, bigint>();
      const allocByPayment = new Map<string, bigint>();
      for (const alloc of allAllocations) {
        if (alloc.reversedAt) continue;
        allocByInvoice.set(
          alloc.invoiceId,
          (allocByInvoice.get(alloc.invoiceId) ?? 0n) + alloc.allocatedPaisa,
        );
        allocByPayment.set(
          alloc.paymentId,
          (allocByPayment.get(alloc.paymentId) ?? 0n) + alloc.allocatedPaisa,
        );
      }

      const cnByInvoice = new Map<string, bigint>();
      for (const cn of allCreditNotes) {
        cnByInvoice.set(
          cn.originalInvoiceId,
          (cnByInvoice.get(cn.originalInvoiceId) ?? 0n) + cn.grandTotalPaisa,
        );
      }
      const dnByInvoice = new Map<string, bigint>();
      for (const dn of allDebitNotes) {
        dnByInvoice.set(
          dn.originalInvoiceId,
          (dnByInvoice.get(dn.originalInvoiceId) ?? 0n) + dn.grandTotalPaisa,
        );
      }

      let todayInvoiced = 0n;
      let periodInvoiced = 0n;
      let outstanding = 0n;
      const trendByDate = new Map<string, { invoiced: bigint; collected: bigint }>();

      const upcomingDue: Array<{
        id: string;
        invoiceNumber: string;
        customerName: string;
        dueDateAd: string;
        balancePaisa: string;
      }> = [];

      const recentTransactions = allInvoices.slice(0, 6).map((inv) => {
        const paid = allocByInvoice.get(inv.id) ?? 0n;
        const netTotal =
          inv.grandTotalPaisa + (dnByInvoice.get(inv.id) ?? 0n) - (cnByInvoice.get(inv.id) ?? 0n);
        const status: 'PAID' | 'PARTIAL' | 'UNPAID' =
          paid >= netTotal ? 'PAID' : paid > 0n ? 'PARTIAL' : 'UNPAID';
        return {
          id: inv.id,
          invoiceNumber: inv.invoiceNumber ?? 'DRAFT',
          customerName: inv.customerName,
          dateBs: inv.invoiceDateBs,
          dateAd: inv.invoiceDateAd,
          totalPaisa: netTotal.toString(),
          paidPaisa: paid.toString(),
          status,
        };
      });

      for (const inv of allInvoices) {
        const paid = allocByInvoice.get(inv.id) ?? 0n;
        const netTotal =
          inv.grandTotalPaisa + (dnByInvoice.get(inv.id) ?? 0n) - (cnByInvoice.get(inv.id) ?? 0n);
        const bal = netTotal > paid ? netTotal - paid : 0n;
        outstanding += bal;

        if (inv.invoiceDateAd === todayAdIso) {
          todayInvoiced += inv.grandTotalPaisa;
        }
        if (inv.invoiceDateAd >= rangeStartAd) {
          periodInvoiced += inv.grandTotalPaisa;
        }
        if (bal > 0n && inv.dueDateAd) {
          upcomingDue.push({
            id: inv.id,
            invoiceNumber: inv.invoiceNumber ?? 'DRAFT',
            customerName: inv.customerName,
            dueDateAd: inv.dueDateAd,
            balancePaisa: bal.toString(),
          });
        }

        const bucket = inv.invoiceDateAd.slice(0, 7); // YYYY-MM
        const entry = trendByDate.get(bucket) ?? { invoiced: 0n, collected: 0n };
        entry.invoiced += inv.grandTotalPaisa;
        trendByDate.set(bucket, entry);
      }

      let collectedCash = 0n;
      let advancesHeld = 0n;
      let securityDepositsHeld = 0n;

      for (const p of allPayments) {
        if (p.reversedAt || p.chequeStatus === 'BOUNCED') continue;
        if (p.ledgerType === 'SECURITY_DEPOSIT') {
          securityDepositsHeld += p.amountPaisa;
          continue;
        }
        if (p.ledgerType === 'REFUND') {
          continue;
        }
        if (p.ledgerType === 'CUSTOMER_ADVANCE') {
          const used = allocByPayment.get(p.id) ?? 0n;
          const unalloc = p.amountPaisa > used ? p.amountPaisa - used : 0n;
          advancesHeld += unalloc;
        }
        if (p.paymentDateAd >= rangeStartAd) {
          collectedCash += p.amountPaisa;
        }
        const bucket = p.paymentDateAd.slice(0, 7);
        const entry = trendByDate.get(bucket) ?? { invoiced: 0n, collected: 0n };
        entry.collected += p.amountPaisa;
        trendByDate.set(bucket, entry);
      }

      let expensesTotal = 0n;
      for (const e of allExpenses) {
        if (e.approvalStatus === 'REJECTED') continue;
        if (e.expenseDateAd >= rangeStartAd) {
          expensesTotal += e.totalPaisa;
        }
      }

      const trend = Array.from(trendByDate.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([bucket, vals]) => ({
          label: bucket,
          invoiced: Number(vals.invoiced / 100n),
          collected: Number(vals.collected / 100n),
        }));

      upcomingDue.sort((a, b) => a.dueDateAd.localeCompare(b.dueDateAd));

      financials = {
        todayInvoicedPaisa: todayInvoiced.toString(),
        periodInvoicedPaisa: periodInvoiced.toString(),
        collectedCashPaisa: collectedCash.toString(),
        advancesHeldPaisa: advancesHeld.toString(),
        securityDepositsHeldPaisa: securityDepositsHeld.toString(),
        outstandingBalancePaisa: outstanding.toString(),
        expensesPaisa: expensesTotal.toString(),
        trend,
        recentTransactions,
        upcomingDue: upcomingDue.slice(0, 5),
      };
    }

    let venue: DashboardData['venue'] = null;
    if (venueEnabled) {
      const halls = await tx.select({ id: venueHalls.id, name: venueHalls.name }).from(venueHalls);
      const hallNameMap = new Map(halls.map((h) => [h.id, h.name]));

      const upcomingRows = await tx
        .select()
        .from(venueReservations)
        .where(gte(venueReservations.eventDateAd, todayAdIso))
        .orderBy(venueReservations.eventDateAd);

      const activeUpcoming = upcomingRows.filter(
        (r) => r.status === 'CONFIRMED' || r.status === 'TENTATIVE_HOLD',
      );
      const todaysCount = activeUpcoming.filter((r) => r.eventDateAd === todayAdIso).length;

      const inquiries = await tx.select({ stage: venueInquiries.stage }).from(venueInquiries);
      const pendingInquiriesCount = inquiries.filter(
        (i) => i.stage !== 'CONFIRMED' && i.stage !== 'COMPLETED' && i.stage !== 'CANCELLED',
      ).length;

      venue = {
        todaysEventsCount: todaysCount,
        upcomingBookingsCount: activeUpcoming.length,
        pendingInquiriesCount,
        totalHallsCount: halls.length,
        upcomingEvents: activeUpcoming.slice(0, 6).map((r) => ({
          id: r.id,
          bookingCode: r.bookingCode,
          eventTitle: r.eventTitle,
          hallName: hallNameMap.get(r.hallId) ?? 'Hall',
          dateBs: r.eventDateBs,
          dateAd: r.eventDateAd,
          shiftType: r.shiftType,
          status: r.status,
          guaranteedGuests: r.guaranteedGuests,
        })),
      };
    }

    // Touch nepalStartOfDayUtc/lt for future range helpers sanity
    void nepalStartOfDayUtc;
    void lt;

    return {
      range,
      fiscalYearCode: fyCode,
      todayBs: `${todayBs.day} ${['Baisakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'][todayBs.month - 1]} ${todayBs.year}`,
      todayAd: todayAdIso,
      canViewFinancials,
      venueEnabled,
      financials,
      venue,
    };
  });
}
