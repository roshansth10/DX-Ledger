import { and, asc, desc, eq, gte, isNull, lte, ne } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNotes,
  customers,
  debitNotes,
  expenseCategories,
  expenses,
  invoices,
  paymentAllocations,
  payments,
  purchases,
  tenants,
  vendorPayments,
  vendors,
} from '@/db/schema';
import { formatNpr, type NumberGrouping } from '@/lib/money';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';

export type ReportSlug =
  | 'sales-summary'
  | 'bikri-khata'
  | 'kharid-khata'
  | 'sales-return'
  | 'debit-notes'
  | 'annex-13'
  | 'receivables-aging'
  | 'payables'
  | 'collections'
  | 'advances-deposits'
  | 'expenses-by-category'
  | 'vat-summary'
  | 'cash-movement';

export interface ReportTableResult {
  slug: ReportSlug;
  title: string;
  description: string;
  isStatutoryPreliminary: boolean;
  disclaimer: string | null;
  kpis: Array<{ label: string; value: string; tone?: 'default' | 'brand' | 'danger' }>;
  columns: Array<{ key: string; label: string; align?: 'left' | 'right' }>;
  rows: Array<Record<string, string>>;
}

function diffDays(laterIso: string, earlierIso: string): number {
  const a = Date.parse(`${laterIso}T00:00:00Z`);
  const b = Date.parse(`${earlierIso}T00:00:00Z`);
  return Math.max(0, Math.floor((a - b) / 86400000));
}

export async function generateReport(
  ctx: { tenantId: string; userId: string },
  slug: ReportSlug,
  params: { dateFrom?: string; dateTo?: string; numberFormat?: NumberGrouping } = {},
): Promise<ReportTableResult> {
  const grouping = params.numberFormat ?? 'SOUTH_ASIA';
  const fmt = (p: bigint) => formatNpr(p, { grouping });
  const todayAd = formatAdIso(getNepalAdParts(new Date()));

  const PRELIMINARY_NOTE =
    'PRELIMINARY — DEMONSTRATION EXPORT. Verify against current official IRD formats and obtain regulatory approval before official statutory filing.';

  return withTenantTx(ctx, async (tx) => {
    const [tenant] = await tx
      .select({ displayName: tenants.displayName })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))
      .limit(1);
    const biz = tenant?.displayName ?? 'Workspace';

    const invConds = [eq(invoices.tenantId, ctx.tenantId), eq(invoices.status, 'ISSUED')];
    if (params.dateFrom) invConds.push(gte(invoices.invoiceDateAd, params.dateFrom));
    if (params.dateTo) invConds.push(lte(invoices.invoiceDateAd, params.dateTo));

    if (slug === 'bikri-khata' || slug === 'sales-summary') {
      const invRows = await tx
        .select({ inv: invoices, customerName: customers.name, customerPan: customers.panVatNumber })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(...invConds))
        .orderBy(asc(invoices.invoiceDateAd), asc(invoices.invoiceNumber));

      const cnConds = [eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')];
      if (params.dateFrom) cnConds.push(gte(creditNotes.noteDateAd, params.dateFrom));
      if (params.dateTo) cnConds.push(lte(creditNotes.noteDateAd, params.dateTo));
      const cns = await tx.select().from(creditNotes).where(and(...cnConds));

      const dnConds = [eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')];
      if (params.dateFrom) dnConds.push(gte(debitNotes.noteDateAd, params.dateFrom));
      if (params.dateTo) dnConds.push(lte(debitNotes.noteDateAd, params.dateTo));
      const dns = await tx.select().from(debitNotes).where(and(...dnConds));

      let sumTaxable = 0n;
      let sumVat = 0n;
      let sumGross = 0n;

      const rows = invRows.map(({ inv, customerName, customerPan }) => {
        sumTaxable += inv.taxablePaisa;
        sumVat += inv.vatPaisa;
        sumGross += inv.grandTotalPaisa;
        return {
          dateBs: inv.invoiceDateBs,
          dateAd: inv.invoiceDateAd,
          invoiceNo: inv.invoiceNumber ?? '—',
          buyer: customerName,
          pan: customerPan ?? '—',
          taxable: fmt(inv.taxablePaisa),
          exempt: fmt(inv.exemptPaisa),
          vat: fmt(inv.vatPaisa),
          total: fmt(inv.grandTotalPaisa),
        };
      });

      const cnTotal = cns.reduce((s, r) => s + r.grandTotalPaisa, 0n);
      const dnTotal = dns.reduce((s, r) => s + r.grandTotalPaisa, 0n);
      const netSales = sumGross + dnTotal - cnTotal;

      return {
        slug,
        title: slug === 'bikri-khata' ? 'Bikri Khata — Sales Register' : 'Sales Summary',
        description: `${biz} issued invoices with taxable, exempt, VAT, and net adjustment totals.`,
        isStatutoryPreliminary: slug === 'bikri-khata',
        disclaimer: slug === 'bikri-khata' ? PRELIMINARY_NOTE : null,
        kpis: [
          { label: 'Issued invoices', value: `Rs. ${fmt(sumGross)}` },
          { label: 'Taxable sales', value: `Rs. ${fmt(sumTaxable)}` },
          { label: 'Output VAT (13%)', value: `Rs. ${fmt(sumVat)}` },
          { label: 'Net after CN/DN', value: `Rs. ${fmt(netSales)}`, tone: 'brand' },
        ],
        columns: [
          { key: 'dateBs', label: 'Date (BS)' },
          { key: 'dateAd', label: 'Date (AD)' },
          { key: 'invoiceNo', label: 'Invoice No' },
          { key: 'buyer', label: 'Buyer Name' },
          { key: 'pan', label: 'Buyer PAN' },
          { key: 'taxable', label: 'Taxable (NPR)', align: 'right' },
          { key: 'exempt', label: 'Exempt (NPR)', align: 'right' },
          { key: 'vat', label: 'VAT 13% (NPR)', align: 'right' },
          { key: 'total', label: 'Total (NPR)', align: 'right' },
        ],
        rows,
      };
    }

    if (slug === 'kharid-khata') {
      const pConds = [eq(purchases.tenantId, ctx.tenantId)];
      if (params.dateFrom) pConds.push(gte(purchases.purchaseDateAd, params.dateFrom));
      if (params.dateTo) pConds.push(lte(purchases.purchaseDateAd, params.dateTo));

      const pRows = await tx
        .select({ p: purchases, vendorName: vendors.name, vendorPan: vendors.panVatNumber })
        .from(purchases)
        .innerJoin(vendors, eq(vendors.id, purchases.vendorId))
        .where(and(...pConds))
        .orderBy(asc(purchases.purchaseDateAd));

      let sumTaxable = 0n;
      let sumExempt = 0n;
      let sumVat = 0n;
      let sumTotal = 0n;

      const rows = pRows.map(({ p, vendorName, vendorPan }) => {
        sumTaxable += p.taxablePaisa;
        sumExempt += p.exemptPaisa;
        sumVat += p.vatPaisa;
        sumTotal += p.totalPaisa;
        return {
          dateBs: p.purchaseDateBs,
          billNo: p.supplierInvoiceNo,
          vendor: vendorName,
          pan: vendorPan ?? '—',
          taxable: fmt(p.taxablePaisa),
          exempt: fmt(p.exemptPaisa),
          vat: fmt(p.vatPaisa),
          total: fmt(p.totalPaisa),
        };
      });

      return {
        slug,
        title: 'Kharid Khata — Purchase Register',
        description: `${biz} recorded supplier bills with input VAT breakdown.`,
        isStatutoryPreliminary: true,
        disclaimer: PRELIMINARY_NOTE,
        kpis: [
          { label: 'Total purchases', value: `Rs. ${fmt(sumTotal)}` },
          { label: 'Taxable imports/local', value: `Rs. ${fmt(sumTaxable)}` },
          { label: 'Exempt purchases', value: `Rs. ${fmt(sumExempt)}` },
          { label: 'Input VAT (13%)', value: `Rs. ${fmt(sumVat)}`, tone: 'brand' },
        ],
        columns: [
          { key: 'dateBs', label: 'Date (BS)' },
          { key: 'billNo', label: 'Supplier Bill No' },
          { key: 'vendor', label: 'Supplier Name' },
          { key: 'pan', label: 'Supplier PAN' },
          { key: 'taxable', label: 'Taxable (NPR)', align: 'right' },
          { key: 'exempt', label: 'Exempt (NPR)', align: 'right' },
          { key: 'vat', label: 'VAT 13% (NPR)', align: 'right' },
          { key: 'total', label: 'Total (NPR)', align: 'right' },
        ],
        rows,
      };
    }

    if (slug === 'sales-return' || slug === 'debit-notes') {
      const isCredit = slug === 'sales-return';
      const tbl = isCredit ? creditNotes : debitNotes;
      const conds = [eq(tbl.tenantId, ctx.tenantId), eq(tbl.status, 'ISSUED')];
      if (params.dateFrom) conds.push(gte(tbl.noteDateAd, params.dateFrom));
      if (params.dateTo) conds.push(lte(tbl.noteDateAd, params.dateTo));

      const data = await tx
        .select({
          note: tbl,
          origNo: invoices.invoiceNumber,
          customerName: customers.name,
          customerPan: customers.panVatNumber,
        })
        .from(tbl)
        .innerJoin(invoices, eq(invoices.id, tbl.originalInvoiceId))
        .innerJoin(customers, eq(customers.id, tbl.customerId))
        .where(and(...conds))
        .orderBy(asc(tbl.noteDateAd));

      let sumTax = 0n;
      let sumVat = 0n;
      let sumTot = 0n;

      const rows = data.map(({ note, origNo, customerName, customerPan }) => {
        sumTax += note.taxablePaisa;
        sumVat += note.vatPaisa;
        sumTot += note.grandTotalPaisa;
        return {
          dateBs: note.noteDateBs,
          noteNo: note.noteNumber ?? '—',
          origInv: origNo ?? '—',
          party: customerName,
          pan: customerPan ?? '—',
          reason: note.reason,
          taxable: fmt(note.taxablePaisa),
          vat: fmt(note.vatPaisa),
          total: fmt(note.grandTotalPaisa),
        };
      });

      return {
        slug,
        title: isCredit ? 'Sales Return / Credit Note Register' : 'Debit Notes Register',
        description: isCredit
          ? 'Issued credit notes reducing taxable sales and customer receivables.'
          : 'Issued debit notes increasing taxable value and customer receivables.',
        isStatutoryPreliminary: isCredit,
        disclaimer: isCredit ? PRELIMINARY_NOTE : null,
        kpis: [
          { label: 'Document count', value: String(rows.length) },
          { label: 'Taxable adjustment', value: `Rs. ${fmt(sumTax)}` },
          { label: 'VAT adjustment', value: `Rs. ${fmt(sumVat)}` },
          { label: 'Total value', value: `Rs. ${fmt(sumTot)}` },
        ],
        columns: [
          { key: 'dateBs', label: 'Date (BS)' },
          { key: 'noteNo', label: 'Note No' },
          { key: 'origInv', label: 'Original Invoice' },
          { key: 'party', label: 'Customer' },
          { key: 'pan', label: 'PAN' },
          { key: 'reason', label: 'Reason' },
          { key: 'taxable', label: 'Taxable', align: 'right' },
          { key: 'vat', label: 'VAT', align: 'right' },
          { key: 'total', label: 'Total (NPR)', align: 'right' },
        ],
        rows,
      };
    }

    if (slug === 'annex-13') {
      const salesRows = await tx
        .select({
          customerName: customers.name,
          pan: customers.panVatNumber,
          taxable: invoices.taxablePaisa,
          exempt: invoices.exemptPaisa,
          vat: invoices.vatPaisa,
        })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(...invConds));

      const pConds = [eq(purchases.tenantId, ctx.tenantId)];
      if (params.dateFrom) pConds.push(gte(purchases.purchaseDateAd, params.dateFrom));
      if (params.dateTo) pConds.push(lte(purchases.purchaseDateAd, params.dateTo));
      const purRows = await tx
        .select({
          vendorName: vendors.name,
          pan: vendors.panVatNumber,
          taxable: purchases.taxablePaisa,
          exempt: purchases.exemptPaisa,
          vat: purchases.vatPaisa,
        })
        .from(purchases)
        .innerJoin(vendors, eq(vendors.id, purchases.vendorId))
        .where(and(...pConds));

      const map = new Map<string, { pan: string; name: string; sales: bigint; salesVat: bigint; purch: bigint; purchVat: bigint }>();
      for (const s of salesRows) {
        const key = s.pan || `CUST:${s.customerName}`;
        const cur = map.get(key) ?? { pan: s.pan ?? '—', name: s.customerName, sales: 0n, salesVat: 0n, purch: 0n, purchVat: 0n };
        cur.sales += s.taxable + s.exempt;
        cur.salesVat += s.vat;
        map.set(key, cur);
      }
      for (const p of purRows) {
        const key = p.pan || `VEND:${p.vendorName}`;
        const cur = map.get(key) ?? { pan: p.pan ?? '—', name: p.vendorName, sales: 0n, salesVat: 0n, purch: 0n, purchVat: 0n };
        cur.purch += p.taxable + p.exempt;
        cur.purchVat += p.vat;
        map.set(key, cur);
      }

      const entries = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
      return {
        slug,
        title: 'Annex 13 — Party-wise Summary (Preliminary)',
        description: 'Party-wise sales and purchase aggregation by PAN/VAT registration.',
        isStatutoryPreliminary: true,
        disclaimer: PRELIMINARY_NOTE,
        kpis: [
          { label: 'Parties listed', value: String(entries.length) },
          { label: 'Total sales (excl. VAT)', value: `Rs. ${fmt(entries.reduce((s, e) => s + e.sales, 0n))}` },
          { label: 'Total purchases (excl. VAT)', value: `Rs. ${fmt(entries.reduce((s, e) => s + e.purch, 0n))}` },
        ],
        columns: [
          { key: 'pan', label: 'PAN / VAT' },
          { key: 'party', label: 'Party Name' },
          { key: 'sales', label: 'Sales (NPR)', align: 'right' },
          { key: 'salesVat', label: 'Output VAT', align: 'right' },
          { key: 'purch', label: 'Purchases (NPR)', align: 'right' },
          { key: 'purchVat', label: 'Input VAT', align: 'right' },
        ],
        rows: entries.map((e) => ({
          pan: e.pan,
          party: e.name,
          sales: fmt(e.sales),
          salesVat: fmt(e.salesVat),
          purch: fmt(e.purch),
          purchVat: fmt(e.purchVat),
        })),
      };
    }

    if (slug === 'receivables-aging') {
      const invRows = await tx
        .select({ inv: invoices, customerName: customers.name })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.status, 'ISSUED')));

      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));
      const cns = await tx
        .select()
        .from(creditNotes)
        .where(and(eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')));
      const dns = await tx
        .select()
        .from(debitNotes)
        .where(and(eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')));

      const paidMap = new Map<string, bigint>();
      for (const a of allocs) paidMap.set(a.invoiceId, (paidMap.get(a.invoiceId) ?? 0n) + a.allocatedPaisa);
      const cnMap = new Map<string, bigint>();
      for (const c of cns) cnMap.set(c.originalInvoiceId, (cnMap.get(c.originalInvoiceId) ?? 0n) + c.grandTotalPaisa);
      const dnMap = new Map<string, bigint>();
      for (const d of dns) dnMap.set(d.originalInvoiceId, (dnMap.get(d.originalInvoiceId) ?? 0n) + d.grandTotalPaisa);

      const buckets = { cur: 0n, d30: 0n, d60: 0n, d90: 0n, d90p: 0n };
      const byCust = new Map<string, { cur: bigint; d30: bigint; d60: bigint; d90: bigint; d90p: bigint; total: bigint }>();

      for (const { inv, customerName } of invRows) {
        const bal =
          inv.grandTotalPaisa +
          (dnMap.get(inv.id) ?? 0n) -
          (cnMap.get(inv.id) ?? 0n) -
          (paidMap.get(inv.id) ?? 0n);
        if (bal <= 0n) continue;

        const due = inv.dueDateAd ?? inv.invoiceDateAd;
        const overdueDays = todayAd > due ? diffDays(todayAd, due) : 0;
        const entry = byCust.get(customerName) ?? { cur: 0n, d30: 0n, d60: 0n, d90: 0n, d90p: 0n, total: 0n };
        entry.total += bal;
        if (overdueDays === 0) { entry.cur += bal; buckets.cur += bal; }
        else if (overdueDays <= 30) { entry.d30 += bal; buckets.d30 += bal; }
        else if (overdueDays <= 60) { entry.d60 += bal; buckets.d60 += bal; }
        else if (overdueDays <= 90) { entry.d90 += bal; buckets.d90 += bal; }
        else { entry.d90p += bal; buckets.d90p += bal; }
        byCust.set(customerName, entry);
      }

      const totalRec = buckets.cur + buckets.d30 + buckets.d60 + buckets.d90 + buckets.d90p;
      return {
        slug,
        title: 'Receivables Aging',
        description: 'Open issued invoice balances grouped by overdue days (as of today, Asia/Kathmandu).',
        isStatutoryPreliminary: false,
        disclaimer: null,
        kpis: [
          { label: 'Total receivables', value: `Rs. ${fmt(totalRec)}`, tone: totalRec > 0n ? 'danger' : 'brand' },
          { label: 'Not yet due', value: `Rs. ${fmt(buckets.cur)}` },
          { label: '1–30 days overdue', value: `Rs. ${fmt(buckets.d30)}` },
          { label: '31+ days overdue', value: `Rs. ${fmt(buckets.d60 + buckets.d90 + buckets.d90p)}` },
        ],
        columns: [
          { key: 'customer', label: 'Customer' },
          { key: 'cur', label: 'Current', align: 'right' },
          { key: 'd30', label: '1–30 Days', align: 'right' },
          { key: 'd60', label: '31–60 Days', align: 'right' },
          { key: 'd90', label: '61–90 Days', align: 'right' },
          { key: 'd90p', label: '90+ Days', align: 'right' },
          { key: 'total', label: 'Total Due (NPR)', align: 'right' },
        ],
        rows: Array.from(byCust.entries()).map(([customer, b]) => ({
          customer,
          cur: fmt(b.cur),
          d30: fmt(b.d30),
          d60: fmt(b.d60),
          d90: fmt(b.d90),
          d90p: fmt(b.d90p),
          total: fmt(b.total),
        })),
      };
    }

    if (slug === 'payables') {
      const vRows = await tx.select().from(vendors).where(eq(vendors.tenantId, ctx.tenantId));
      const pRows = await tx.select().from(purchases).where(eq(purchases.tenantId, ctx.tenantId));
      const vpRows = await tx
        .select()
        .from(vendorPayments)
        .where(and(eq(vendorPayments.tenantId, ctx.tenantId), isNull(vendorPayments.reversedAt)));

      const purMap = new Map<string, bigint>();
      for (const p of pRows) purMap.set(p.vendorId, (purMap.get(p.vendorId) ?? 0n) + p.totalPaisa);
      const paidMap = new Map<string, bigint>();
      for (const vp of vpRows) paidMap.set(vp.vendorId, (paidMap.get(vp.vendorId) ?? 0n) + vp.amountPaisa);

      let sumPur = 0n;
      let sumPaid = 0n;
      let sumBal = 0n;

      const rows = vRows
        .map((v) => {
          const pur = purMap.get(v.id) ?? 0n;
          const paid = paidMap.get(v.id) ?? 0n;
          const bal = pur > paid ? pur - paid : 0n;
          sumPur += pur;
          sumPaid += paid;
          sumBal += bal;
          return {
            vendor: v.name,
            pan: v.panVatNumber ?? '—',
            purchased: fmt(pur),
            paid: fmt(paid),
            payable: fmt(bal),
          };
        })
        .filter((r) => r.purchased !== '0.00' || r.paid !== '0.00');

      return {
        slug,
        title: 'Outstanding Vendor Payables',
        description: 'Supplier-wise billed purchases, payments made, and remaining payable balances.',
        isStatutoryPreliminary: false,
        disclaimer: null,
        kpis: [
          { label: 'Total purchased', value: `Rs. ${fmt(sumPur)}` },
          { label: 'Total paid', value: `Rs. ${fmt(sumPaid)}` },
          { label: 'Net payable', value: `Rs. ${fmt(sumBal)}`, tone: sumBal > 0n ? 'danger' : 'brand' },
        ],
        columns: [
          { key: 'vendor', label: 'Vendor' },
          { key: 'pan', label: 'PAN / VAT' },
          { key: 'purchased', label: 'Purchased (NPR)', align: 'right' },
          { key: 'paid', label: 'Paid (NPR)', align: 'right' },
          { key: 'payable', label: 'Payable (NPR)', align: 'right' },
        ],
        rows,
      };
    }

    if (slug === 'collections' || slug === 'advances-deposits' || slug === 'cash-movement') {
      const pConds = [eq(payments.tenantId, ctx.tenantId), isNull(payments.reversedAt)];
      if (params.dateFrom) pConds.push(gte(payments.paymentDateAd, params.dateFrom));
      if (params.dateTo) pConds.push(lte(payments.paymentDateAd, params.dateTo));

      const payRows = await tx
        .select({ p: payments, customerName: customers.name })
        .from(payments)
        .innerJoin(customers, eq(customers.id, payments.customerId))
        .where(and(...pConds))
        .orderBy(desc(payments.paymentDateAd));

      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(and(eq(paymentAllocations.tenantId, ctx.tenantId), isNull(paymentAllocations.reversedAt)));
      const usedMap = new Map<string, bigint>();
      for (const a of allocs) usedMap.set(a.paymentId, (usedMap.get(a.paymentId) ?? 0n) + a.allocatedPaisa);

      if (slug === 'advances-deposits') {
        let sumAdvUnalloc = 0n;
        let sumSec = 0n;
        const rows = payRows
          .filter(
            ({ p }) =>
              p.chequeStatus !== 'BOUNCED' &&
              (p.ledgerType === 'CUSTOMER_ADVANCE' || p.ledgerType === 'SECURITY_DEPOSIT'),
          )
          .map(({ p, customerName }) => {
            const used = usedMap.get(p.id) ?? 0n;
            const unalloc = p.amountPaisa > used ? p.amountPaisa - used : 0n;
            if (p.ledgerType === 'CUSTOMER_ADVANCE') sumAdvUnalloc += unalloc;
            if (p.ledgerType === 'SECURITY_DEPOSIT') sumSec += p.amountPaisa;
            return {
              receiptNo: p.receiptNumber,
              dateBs: p.paymentDateBs,
              customer: customerName,
              type: p.ledgerType.replaceAll('_', ' '),
              method: p.method.replaceAll('_', ' '),
              received: fmt(p.amountPaisa),
              applied: fmt(used),
              held: fmt(p.ledgerType === 'SECURITY_DEPOSIT' ? p.amountPaisa : unalloc),
            };
          });

        return {
          slug,
          title: 'Advances & Security Deposits Held',
          description: 'Customer advances and refundable deposits tracked separately from earned sales revenue.',
          isStatutoryPreliminary: false,
          disclaimer: null,
          kpis: [
            { label: 'Unallocated advances', value: `Rs. ${fmt(sumAdvUnalloc)}` },
            { label: 'Security deposits held', value: `Rs. ${fmt(sumSec)}` },
          ],
          columns: [
            { key: 'receiptNo', label: 'Receipt No' },
            { key: 'dateBs', label: 'Date (BS)' },
            { key: 'customer', label: 'Customer' },
            { key: 'type', label: 'Ledger' },
            { key: 'method', label: 'Method' },
            { key: 'received', label: 'Received', align: 'right' },
            { key: 'applied', label: 'Applied', align: 'right' },
            { key: 'held', label: 'Held Balance', align: 'right' },
          ],
          rows,
        };
      }

      if (slug === 'cash-movement') {
        const expConds = [
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.paymentStatus, 'PAID'),
          ne(expenses.approvalStatus, 'REJECTED'),
        ];
        if (params.dateFrom) expConds.push(gte(expenses.expenseDateAd, params.dateFrom));
        if (params.dateTo) expConds.push(lte(expenses.expenseDateAd, params.dateTo));
        const expRows = await tx.select().from(expenses).where(and(...expConds));

        const vpConds = [eq(vendorPayments.tenantId, ctx.tenantId), isNull(vendorPayments.reversedAt)];
        if (params.dateFrom) vpConds.push(gte(vendorPayments.paymentDateAd, params.dateFrom));
        if (params.dateTo) vpConds.push(lte(vendorPayments.paymentDateAd, params.dateTo));
        const vpRows = await tx.select().from(vendorPayments).where(and(...vpConds));

        const byMethod = new Map<string, { in: bigint; out: bigint }>();
        for (const { p } of payRows) {
          if (p.chequeStatus === 'BOUNCED') continue;
          const cur = byMethod.get(p.method) ?? { in: 0n, out: 0n };
          if (p.ledgerType === 'REFUND') cur.out += p.amountPaisa;
          else cur.in += p.amountPaisa;
          byMethod.set(p.method, cur);
        }
        for (const e of expRows) {
          const m = (e.paymentMethod || 'CASH').toUpperCase();
          const cur = byMethod.get(m) ?? { in: 0n, out: 0n };
          cur.out += e.totalPaisa;
          byMethod.set(m, cur);
        }
        for (const vp of vpRows) {
          const cur = byMethod.get(vp.method) ?? { in: 0n, out: 0n };
          cur.out += vp.amountPaisa;
          byMethod.set(vp.method, cur);
        }

        let totIn = 0n;
        let totOut = 0n;
        const rows = Array.from(byMethod.entries()).map(([method, v]) => {
          totIn += v.in;
          totOut += v.out;
          return {
            method: method.replaceAll('_', ' '),
            inflow: fmt(v.in),
            outflow: fmt(v.out),
            net: fmt(v.in - v.out),
          };
        });

        return {
          slug,
          title: 'Cash & Payment Method Movement',
          description: 'Period inflows (receipts/advances/deposits) vs outflows (refunds/expenses/vendor payments).',
          isStatutoryPreliminary: false,
          disclaimer: null,
          kpis: [
            { label: 'Total inflow', value: `Rs. ${fmt(totIn)}`, tone: 'brand' },
            { label: 'Total outflow', value: `Rs. ${fmt(totOut)}`, tone: 'danger' },
            { label: 'Net movement', value: `Rs. ${fmt(totIn - totOut)}` },
          ],
          columns: [
            { key: 'method', label: 'Payment Method' },
            { key: 'inflow', label: 'Inflow (NPR)', align: 'right' },
            { key: 'outflow', label: 'Outflow (NPR)', align: 'right' },
            { key: 'net', label: 'Net (NPR)', align: 'right' },
          ],
          rows,
        };
      }

      // collections
      const byMethod = new Map<string, { count: number; total: bigint }>();
      let grand = 0n;
      for (const { p } of payRows) {
        if (p.chequeStatus === 'BOUNCED' || p.ledgerType === 'REFUND' || p.ledgerType === 'SECURITY_DEPOSIT') continue;
        const cur = byMethod.get(p.method) ?? { count: 0, total: 0n };
        cur.count += 1;
        cur.total += p.amountPaisa;
        grand += p.amountPaisa;
        byMethod.set(p.method, cur);
      }
      return {
        slug,
        title: 'Payment Collections Report',
        description: 'Active receivable payments and customer advances by method (excludes refunds, bounces & security deposits).',
        isStatutoryPreliminary: false,
        disclaimer: null,
        kpis: [{ label: 'Total collected', value: `Rs. ${fmt(grand)}`, tone: 'brand' }],
        columns: [
          { key: 'method', label: 'Method' },
          { key: 'count', label: 'Receipts', align: 'right' },
          { key: 'total', label: 'Amount (NPR)', align: 'right' },
        ],
        rows: Array.from(byMethod.entries()).map(([m, v]) => ({
          method: m.replaceAll('_', ' '),
          count: String(v.count),
          total: fmt(v.total),
        })),
      };
    }

    if (slug === 'expenses-by-category') {
      const conds = [eq(expenses.tenantId, ctx.tenantId), ne(expenses.approvalStatus, 'REJECTED')];
      if (params.dateFrom) conds.push(gte(expenses.expenseDateAd, params.dateFrom));
      if (params.dateTo) conds.push(lte(expenses.expenseDateAd, params.dateTo));

      const data = await tx
        .select({ e: expenses, catName: expenseCategories.name })
        .from(expenses)
        .leftJoin(expenseCategories, eq(expenseCategories.id, expenses.categoryId))
        .where(and(...conds));

      const byCat = new Map<string, { count: number; total: bigint; vat: bigint }>();
      let grand = 0n;
      for (const { e, catName } of data) {
        const key = catName ?? e.costCategory;
        const cur = byCat.get(key) ?? { count: 0, total: 0n, vat: 0n };
        cur.count += 1;
        cur.total += e.totalPaisa;
        cur.vat += e.vatPaisa;
        grand += e.totalPaisa;
        byCat.set(key, cur);
      }

      return {
        slug,
        title: 'Expenses by Category',
        description: 'Non-rejected operating expenses aggregated by category (excludes supplier purchase bills).',
        isStatutoryPreliminary: false,
        disclaimer: null,
        kpis: [
          { label: 'Total expenses', value: `Rs. ${fmt(grand)}` },
          { label: 'Categories', value: String(byCat.size) },
        ],
        columns: [
          { key: 'category', label: 'Category' },
          { key: 'count', label: 'Entries', align: 'right' },
          { key: 'vat', label: 'VAT (NPR)', align: 'right' },
          { key: 'total', label: 'Total (NPR)', align: 'right' },
        ],
        rows: Array.from(byCat.entries()).map(([category, v]) => ({
          category,
          count: String(v.count),
          vat: fmt(v.vat),
          total: fmt(v.total),
        })),
      };
    }

    // vat-summary
    const invRows = await tx.select().from(invoices).where(and(...invConds));
    const cnConds = [eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')];
    if (params.dateFrom) cnConds.push(gte(creditNotes.noteDateAd, params.dateFrom));
    if (params.dateTo) cnConds.push(lte(creditNotes.noteDateAd, params.dateTo));
    const cnRows = await tx.select().from(creditNotes).where(and(...cnConds));

    const dnConds = [eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')];
    if (params.dateFrom) dnConds.push(gte(debitNotes.noteDateAd, params.dateFrom));
    if (params.dateTo) dnConds.push(lte(debitNotes.noteDateAd, params.dateTo));
    const dnRows = await tx.select().from(debitNotes).where(and(...dnConds));

    const pConds = [eq(purchases.tenantId, ctx.tenantId)];
    if (params.dateFrom) pConds.push(gte(purchases.purchaseDateAd, params.dateFrom));
    if (params.dateTo) pConds.push(lte(purchases.purchaseDateAd, params.dateTo));
    const purRows = await tx.select().from(purchases).where(and(...pConds));

    const outputVat = invRows.reduce((s, r) => s + r.vatPaisa, 0n);
    const cnVat = cnRows.reduce((s, r) => s + r.vatPaisa, 0n);
    const dnVat = dnRows.reduce((s, r) => s + r.vatPaisa, 0n);
    const inputVat = purRows.reduce((s, r) => s + r.vatPaisa, 0n);
    const netVat = outputVat + dnVat - cnVat - inputVat;

    return {
      slug: 'vat-summary',
      title: 'VAT Summary (Preliminary)',
      description: 'Output VAT on sales adjusted for credit/debit notes minus input VAT on purchases.',
      isStatutoryPreliminary: true,
      disclaimer: PRELIMINARY_NOTE,
      kpis: [
        { label: 'Output VAT (sales)', value: `Rs. ${fmt(outputVat)}` },
        { label: 'Input VAT (purchases)', value: `Rs. ${fmt(inputVat)}` },
        {
          label: netVat >= 0n ? 'Net VAT payable' : 'Net VAT credit',
          value: `Rs. ${fmt(netVat >= 0n ? netVat : -netVat)}`,
          tone: netVat >= 0n ? 'danger' : 'brand',
        },
      ],
      columns: [
        { key: 'component', label: 'Component' },
        { key: 'amount', label: 'Taxable Base (NPR)', align: 'right' },
        { key: 'vat', label: 'VAT (NPR)', align: 'right' },
      ],
      rows: [
        { component: 'Issued Sales Invoices', amount: fmt(invRows.reduce((s, r) => s + r.taxablePaisa, 0n)), vat: fmt(outputVat) },
        { component: '+ Debit Notes', amount: fmt(dnRows.reduce((s, r) => s + r.taxablePaisa, 0n)), vat: fmt(dnVat) },
        { component: '− Credit Notes (Sales Return)', amount: fmt(cnRows.reduce((s, r) => s + r.taxablePaisa, 0n)), vat: `-${fmt(cnVat)}` },
        { component: '− Recorded Purchases (Input VAT)', amount: fmt(purRows.reduce((s, r) => s + r.taxablePaisa, 0n)), vat: `-${fmt(inputVat)}` },
        { component: netVat >= 0n ? 'Net VAT Payable (Demo Estimate)' : 'Net VAT Credit Carried Forward', amount: '—', vat: fmt(netVat) },
      ],
    };
  });
}
