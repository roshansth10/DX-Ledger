import { and, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNoteItems,
  creditNotes,
  customers,
  debitNoteItems,
  debitNotes,
  fiscalYears,
  invoices,
  tenants,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { paisaToNepaliWords } from '@/lib/amount-in-words';
import { calculateInvoiceTotals, type TaxClass } from '@/lib/money';
import { adToBs, formatBsIso } from '@/lib/nepali-date';
import { allocateSequenceNumber } from './sequences';

export interface AdjustmentLineInput {
  title: string;
  unit: string;
  quantityMilli: bigint;
  ratePaisa: bigint;
  taxClass: TaxClass;
}

export async function listAdjustments(
  ctx: { tenantId: string; userId: string },
  type: 'CREDIT' | 'DEBIT',
) {
  return withTenantTx(ctx, async (tx) => {
    if (type === 'CREDIT') {
      const rows = await tx
        .select({
          note: creditNotes,
          invoiceNumber: invoices.invoiceNumber,
          customerName: customers.name,
        })
        .from(creditNotes)
        .innerJoin(invoices, eq(invoices.id, creditNotes.originalInvoiceId))
        .innerJoin(customers, eq(customers.id, creditNotes.customerId))
        .where(eq(creditNotes.tenantId, ctx.tenantId))
        .orderBy(desc(creditNotes.noteDateAd), desc(creditNotes.createdAt));

      return rows.map(({ note, invoiceNumber, customerName }) => ({
        id: note.id,
        noteNumber: note.noteNumber,
        originalInvoiceId: note.originalInvoiceId,
        originalInvoiceNumber: invoiceNumber,
        customerName,
        status: note.status,
        complianceMode: note.complianceMode,
        noteDateBs: note.noteDateBs,
        noteDateAd: note.noteDateAd,
        reason: note.reason,
        subtotalPaisa: note.subtotalPaisa.toString(),
        taxablePaisa: note.taxablePaisa.toString(),
        exemptPaisa: note.exemptPaisa.toString(),
        vatPaisa: note.vatPaisa.toString(),
        grandTotalPaisa: note.grandTotalPaisa.toString(),
      }));
    }

    const rows = await tx
      .select({
        note: debitNotes,
        invoiceNumber: invoices.invoiceNumber,
        customerName: customers.name,
      })
      .from(debitNotes)
      .innerJoin(invoices, eq(invoices.id, debitNotes.originalInvoiceId))
      .innerJoin(customers, eq(customers.id, debitNotes.customerId))
      .where(eq(debitNotes.tenantId, ctx.tenantId))
      .orderBy(desc(debitNotes.noteDateAd), desc(debitNotes.createdAt));

    return rows.map(({ note, invoiceNumber, customerName }) => ({
      id: note.id,
      noteNumber: note.noteNumber,
      originalInvoiceId: note.originalInvoiceId,
      originalInvoiceNumber: invoiceNumber,
      customerName,
      status: note.status,
      complianceMode: note.complianceMode,
      noteDateBs: note.noteDateBs,
      noteDateAd: note.noteDateAd,
      reason: note.reason,
      subtotalPaisa: note.subtotalPaisa.toString(),
      taxablePaisa: note.taxablePaisa.toString(),
      exemptPaisa: note.exemptPaisa.toString(),
      vatPaisa: note.vatPaisa.toString(),
      grandTotalPaisa: note.grandTotalPaisa.toString(),
    }));
  });
}

export async function issueAdjustmentNote(
  ctx: { tenantId: string; userId: string },
  type: 'CREDIT' | 'DEBIT',
  input: {
    originalInvoiceId: string;
    noteDateAd: string;
    reason: string;
    lines: AdjustmentLineInput[];
    ipAddress?: string | null;
  },
) {
  if (!input.reason.trim()) throw new Error('Adjustment reason is mandatory');
  if (!input.lines.length) throw new Error('At least one line item is required');

  return withTenantTx(ctx, async (tx, client) => {
    // Lock original invoice row so concurrent credit notes cannot exceed original value
    const invRes = await client.query<{
      id: string;
      status: string;
      branch_id: string;
      fiscal_year_id: string;
      customer_id: string;
      invoice_type: 'TAX_INVOICE' | 'PAN_BILL' | 'ABBREVIATED';
      invoice_number: string;
      grand_total_paisa: string;
      compliance_mode: 'DEMO' | 'INTERNAL' | 'IRD_LIVE';
    }>(
      `SELECT id, status, branch_id, fiscal_year_id, customer_id, invoice_type, invoice_number, grand_total_paisa::text, compliance_mode
       FROM invoices WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [input.originalInvoiceId, ctx.tenantId],
    );
    const orig = invRes.rows[0];
    if (!orig) throw new Error('Original invoice not found');
    if (orig.status !== 'ISSUED') {
      throw new Error('Adjustments can only be issued against finalized (ISSUED) invoices.');
    }

    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    const [fy] = await tx
      .select({ id: fiscalYears.id, code: fiscalYears.code })
      .from(fiscalYears)
      .where(and(eq(fiscalYears.id, orig.fiscal_year_id), eq(fiscalYears.tenantId, ctx.tenantId)))
      .limit(1);
    if (!tenant || !fy) throw new Error('Missing workspace or fiscal year');

    const calc = calculateInvoiceTotals({
      invoiceType: orig.invoice_type,
      vatRegistered: tenant.vatRegistered && orig.invoice_type !== 'PAN_BILL',
      lines: input.lines.map((l) => ({
        quantityMilli: l.quantityMilli,
        ratePaisa: l.ratePaisa,
        taxClass: l.taxClass,
      })),
    });

    if (type === 'CREDIT') {
      const existingRes = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(grand_total_paisa), 0)::text AS total
         FROM credit_notes
         WHERE tenant_id = $1 AND original_invoice_id = $2 AND status = 'ISSUED'`,
        [ctx.tenantId, orig.id],
      );
      const alreadyCredited = BigInt(existingRes.rows[0]?.total ?? '0');
      const maxAllowed = BigInt(orig.grand_total_paisa) - alreadyCredited;
      if (calc.grandTotalPaisa > maxAllowed) {
        throw new Error(
          `Credit note exceeds remaining allowable invoice value (max NPR ${(maxAllowed / 100n).toString()}.00).`,
        );
      }
    }

    const complianceMode: 'DEMO' | 'IRD_LIVE' =
      process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true' && orig.compliance_mode === 'IRD_LIVE'
        ? 'IRD_LIVE'
        : 'DEMO';
    const seriesCode = type === 'CREDIT' ? (complianceMode === 'DEMO' ? 'DCN' : 'CN') : complianceMode === 'DEMO' ? 'DDN' : 'DN';
    const seq = await allocateSequenceNumber(client, {
      tenantId: ctx.tenantId,
      fiscalYearId: fy.id,
      seriesCode,
      prefix: `${seriesCode}-${fy.code}-`,
      padding: 6,
    });
    const bsIso = formatBsIso(adToBs(input.noteDateAd));
    const words = paisaToNepaliWords(calc.grandTotalPaisa);

    // IMPORTANT: Insert as DRAFT -> insert items -> UPDATE to ISSUED so item immutability triggers allow insertion!
    if (type === 'CREDIT') {
      const [cn] = await tx
        .insert(creditNotes)
        .values({
          tenantId: ctx.tenantId,
          branchId: orig.branch_id,
          fiscalYearId: fy.id,
          originalInvoiceId: orig.id,
          customerId: orig.customer_id,
          status: 'DRAFT',
          complianceMode,
          noteDateBs: bsIso,
          noteDateAd: input.noteDateAd,
          reason: input.reason.trim(),
          subtotalPaisa: calc.subtotalPaisa,
          taxablePaisa: calc.taxablePaisa,
          exemptPaisa: calc.exemptPaisa,
          vatPaisa: calc.vatPaisa,
          grandTotalPaisa: calc.grandTotalPaisa,
          amountInWords: words,
          createdBy: ctx.userId,
        })
        .returning();
      if (!cn) throw new Error('Failed to create credit note');

      await tx.insert(creditNoteItems).values(
        input.lines.map((l, idx) => {
          const cl = calc.lines[idx]!;
          return {
            tenantId: ctx.tenantId,
            creditNoteId: cn.id,
            sortOrder: idx + 1,
            title: l.title.trim(),
            unit: l.unit.trim() || 'Unit',
            quantityMilli: l.quantityMilli,
            ratePaisa: l.ratePaisa,
            taxClass: cl.effectiveTaxClass,
            taxRateBps: cl.taxRateBps,
            lineSubtotalPaisa: cl.lineSubtotalPaisa,
            lineVatPaisa: cl.lineVatPaisa,
            lineTotalPaisa: cl.lineTotalPaisa,
          };
        }),
      );

      await tx
        .update(creditNotes)
        .set({
          status: 'ISSUED',
          seriesCode,
          sequenceNumber: seq.sequenceNumber,
          noteNumber: seq.formattedNumber,
          approvedBy: ctx.userId,
          issuedAt: new Date(),
          issuedBy: ctx.userId,
        })
        .where(eq(creditNotes.id, cn.id));

      await writeAuditLog(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'CREDIT_NOTE_ISSUED',
        entityType: 'credit_note',
        entityId: cn.id,
        metadata: {
          noteNumber: seq.formattedNumber,
          originalInvoiceNumber: orig.invoice_number,
          reason: input.reason.trim(),
          grandTotalPaisa: calc.grandTotalPaisa.toString(),
        },
        ipAddress: input.ipAddress,
      });

      return { id: cn.id, noteNumber: seq.formattedNumber };
    }

    const [dn] = await tx
      .insert(debitNotes)
      .values({
        tenantId: ctx.tenantId,
        branchId: orig.branch_id,
        fiscalYearId: fy.id,
        originalInvoiceId: orig.id,
        customerId: orig.customer_id,
        status: 'DRAFT',
        complianceMode,
        noteDateBs: bsIso,
        noteDateAd: input.noteDateAd,
        reason: input.reason.trim(),
        subtotalPaisa: calc.subtotalPaisa,
        taxablePaisa: calc.taxablePaisa,
        exemptPaisa: calc.exemptPaisa,
        vatPaisa: calc.vatPaisa,
        grandTotalPaisa: calc.grandTotalPaisa,
        amountInWords: words,
        createdBy: ctx.userId,
      })
      .returning();
    if (!dn) throw new Error('Failed to create debit note');

    await tx.insert(debitNoteItems).values(
      input.lines.map((l, idx) => {
        const cl = calc.lines[idx]!;
        return {
          tenantId: ctx.tenantId,
          debitNoteId: dn.id,
          sortOrder: idx + 1,
          title: l.title.trim(),
          unit: l.unit.trim() || 'Unit',
          quantityMilli: l.quantityMilli,
          ratePaisa: l.ratePaisa,
          taxClass: cl.effectiveTaxClass,
          taxRateBps: cl.taxRateBps,
          lineSubtotalPaisa: cl.lineSubtotalPaisa,
          lineVatPaisa: cl.lineVatPaisa,
          lineTotalPaisa: cl.lineTotalPaisa,
        };
      }),
    );

    await tx
      .update(debitNotes)
      .set({
        status: 'ISSUED',
        seriesCode,
        sequenceNumber: seq.sequenceNumber,
        noteNumber: seq.formattedNumber,
        approvedBy: ctx.userId,
        issuedAt: new Date(),
        issuedBy: ctx.userId,
      })
      .where(eq(debitNotes.id, dn.id));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'DEBIT_NOTE_ISSUED',
      entityType: 'debit_note',
      entityId: dn.id,
      metadata: {
        noteNumber: seq.formattedNumber,
        originalInvoiceNumber: orig.invoice_number,
        reason: input.reason.trim(),
        grandTotalPaisa: calc.grandTotalPaisa.toString(),
      },
      ipAddress: input.ipAddress,
    });

    return { id: dn.id, noteNumber: seq.formattedNumber };
  });
}

export async function getAdjustmentDetailForPdf(
  ctx: { tenantId: string; userId: string },
  type: 'CREDIT' | 'DEBIT',
  id: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1);
    if (type === 'CREDIT') {
      const [note] = await tx
        .select()
        .from(creditNotes)
        .where(and(eq(creditNotes.id, id), eq(creditNotes.tenantId, ctx.tenantId)))
        .limit(1);
      if (!note) return null;
      const items = await tx
        .select()
        .from(creditNoteItems)
        .where(and(eq(creditNoteItems.tenantId, ctx.tenantId), eq(creditNoteItems.creditNoteId, id)))
        .orderBy(creditNoteItems.sortOrder);
      const [cust] = await tx.select().from(customers).where(eq(customers.id, note.customerId)).limit(1);
      const [orig] = await tx
        .select({ invoiceNumber: invoices.invoiceNumber })
        .from(invoices)
        .where(eq(invoices.id, note.originalInvoiceId))
        .limit(1);
      return { note, items, cust, tenant, originalInvoiceNumber: orig?.invoiceNumber ?? '' };
    }

    const [note] = await tx
      .select()
      .from(debitNotes)
      .where(and(eq(debitNotes.id, id), eq(debitNotes.tenantId, ctx.tenantId)))
      .limit(1);
    if (!note) return null;
    const items = await tx
      .select()
      .from(debitNoteItems)
      .where(and(eq(debitNoteItems.tenantId, ctx.tenantId), eq(debitNoteItems.debitNoteId, id)))
      .orderBy(debitNoteItems.sortOrder);
    const [cust] = await tx.select().from(customers).where(eq(customers.id, note.customerId)).limit(1);
    const [orig] = await tx
      .select({ invoiceNumber: invoices.invoiceNumber })
      .from(invoices)
      .where(eq(invoices.id, note.originalInvoiceId))
      .limit(1);
    return { note, items, cust, tenant, originalInvoiceNumber: orig?.invoiceNumber ?? '' };
  });
}
