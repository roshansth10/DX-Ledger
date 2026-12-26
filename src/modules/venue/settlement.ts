import { and, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  creditNotes,
  debitNotes,
  invoices,
  tenants,
  venueBookingHistory,
  venueReservations,
  venueSettlements,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { createDraftInvoice } from '@/modules/billing/invoices';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';

export interface ExtraChargeItem {
  label: string;
  amountPaisa: string;
  category: 'EXTRA_BEVERAGE' | 'OVERTIME' | 'GENERATOR' | 'DAMAGE' | 'DECORATION' | 'SERVICE' | 'OTHER';
}

export async function getSettlementWorkspace(
  ctx: { tenantId: string; userId: string },
  reservationId: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const [res] = await tx
      .select()
      .from(venueReservations)
      .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)))
      .limit(1);
    if (!res) return null;

    const [existing] = await tx
      .select()
      .from(venueSettlements)
      .where(and(eq(venueSettlements.tenantId, ctx.tenantId), eq(venueSettlements.reservationId, reservationId)))
      .limit(1);

    const invRows = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.reservationId, reservationId)));
    const issuedIds = new Set(invRows.filter((i) => i.status === 'ISSUED').map((i) => i.id));
    let previouslyInvoiced = invRows
      .filter((i) => i.status === 'ISSUED')
      .reduce((s, i) => s + i.grandTotalPaisa, 0n);

    if (issuedIds.size > 0) {
      const cns = await tx
        .select()
        .from(creditNotes)
        .where(and(eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')));
      const dns = await tx
        .select()
        .from(debitNotes)
        .where(and(eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')));
      for (const c of cns) if (issuedIds.has(c.originalInvoiceId)) previouslyInvoiced -= c.grandTotalPaisa;
      for (const d of dns) if (issuedIds.has(d.originalInvoiceId)) previouslyInvoiced += d.grandTotalPaisa;
    }

    const pkgSnap = res.packageSnapshot as { perPlatePricePaisa?: string } | null;
    const perPlatePaisa = BigInt(existing?.perPlateRatePaisa ?? pkgSnap?.perPlatePricePaisa ?? 0);
    const minGuarantee = existing?.minGuaranteeGuests ?? res.guaranteedGuests ?? 0;

    return {
      reservation: {
        id: res.id,
        bookingCode: res.bookingCode,
        eventTitle: res.eventTitle,
        eventDateBs: res.eventDateBs,
        eventDateAd: res.eventDateAd,
        customerId: res.customerId,
        branchId: res.branchId,
        status: res.status,
        settlementStatus: res.settlementStatus,
        guaranteedGuests: res.guaranteedGuests ?? 0,
        actualGuests: res.actualGuests ?? res.guaranteedGuests ?? 0,
        estimatedTotalPaisa: res.estimatedTotalPaisa.toString(),
      },
      agreedPerPlatePaisa: perPlatePaisa.toString(),
      minGuaranteeGuests: minGuarantee,
      previouslyInvoicedPaisa: previouslyInvoiced.toString(),
      existingSettlement: existing
        ? {
            id: existing.id,
            status: existing.status,
            agreedBasePaisa: existing.agreedBasePaisa.toString(),
            minGuaranteeGuests: existing.minGuaranteeGuests,
            actualGuests: existing.actualGuests,
            perPlateRatePaisa: existing.perPlateRatePaisa.toString(),
            extraPlatesPaisa: existing.extraPlatesPaisa.toString(),
            extraChargesJson: existing.extraChargesJson,
            extraChargesTotalPaisa: existing.extraChargesTotalPaisa.toString(),
            approvedDiscountPaisa: existing.approvedDiscountPaisa.toString(),
            grossSettlementPaisa: existing.grossSettlementPaisa.toString(),
            previouslyInvoicedPaisa: existing.previouslyInvoicedPaisa.toString(),
            deltaAmountPaisa: existing.deltaAmountPaisa.toString(),
            generatedDocumentType: existing.generatedDocumentType,
            generatedDocumentId: existing.generatedDocumentId,
            finalizedAt: existing.finalizedAt?.toISOString() ?? null,
          }
        : null,
    };
  });
}

export async function finalizeEventSettlement(
  ctx: { tenantId: string; userId: string },
  reservationId: string,
  input: {
    agreedBasePaisa: bigint;
    minGuaranteeGuests: number;
    actualGuests: number;
    perPlateRatePaisa: bigint;
    extraCharges: ExtraChargeItem[];
    approvedDiscountPaisa: bigint;
    idempotencyKey: string;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  const idem = input.idempotencyKey.trim();
  if (!idem) throw new Error('Idempotency key is required for settlement finalization.');

  // Lock reservation & compute idempotent delta
  const result = await withTenantTx(ctx, async (tx, client) => {
    const lockRes = await client.query<{
      id: string;
      booking_code: string;
      event_title: string;
      customer_id: string | null;
      branch_id: string;
      status: string;
      settlement_status: string;
      settlement_idempotency_key: string | null;
    }>(
      `SELECT id, booking_code, event_title, customer_id, branch_id, status, settlement_status, settlement_idempotency_key
       FROM venue_reservations WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
      [reservationId, ctx.tenantId],
    );
    const res = lockRes.rows[0];
    if (!res) throw new Error('Booking not found');
    if (res.settlement_status === 'SETTLED') {
      const [prevSettle] = await tx
        .select()
        .from(venueSettlements)
        .where(and(eq(venueSettlements.tenantId, ctx.tenantId), eq(venueSettlements.reservationId, reservationId)))
        .limit(1);
      if (prevSettle) {
        return {
          replayed: true,
          settlementId: prevSettle.id,
          deltaAmountPaisa: prevSettle.deltaAmountPaisa.toString(),
          generatedDocumentType: prevSettle.generatedDocumentType,
          generatedDocumentId: prevSettle.generatedDocumentId,
          customerId: res.customer_id,
          branchId: res.branch_id,
          bookingCode: res.booking_code,
          eventTitle: res.event_title,
          grossSettlementPaisa: prevSettle.grossSettlementPaisa,
        };
      }
    }

    const extraPlatesCount = Math.max(0, input.actualGuests - input.minGuaranteeGuests);
    const extraPlatesPaisa = BigInt(extraPlatesCount) * input.perPlateRatePaisa;
    const extraChargesTotalPaisa = input.extraCharges.reduce(
      (s, c) => s + BigInt(c.amountPaisa || '0'),
      0n,
    );
    const grossSettlementPaisa =
      input.agreedBasePaisa + extraPlatesPaisa + extraChargesTotalPaisa - input.approvedDiscountPaisa;
    if (grossSettlementPaisa < 0n) {
      throw new Error('Discount exceeds gross settlement total.');
    }

    const invRows = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.tenantId, ctx.tenantId), eq(invoices.reservationId, reservationId)));
    const issuedIds = new Set(invRows.filter((i) => i.status === 'ISSUED').map((i) => i.id));
    let previouslyInvoicedPaisa = invRows
      .filter((i) => i.status === 'ISSUED')
      .reduce((s, i) => s + i.grandTotalPaisa, 0n);

    if (issuedIds.size > 0) {
      const cns = await tx
        .select()
        .from(creditNotes)
        .where(and(eq(creditNotes.tenantId, ctx.tenantId), eq(creditNotes.status, 'ISSUED')));
      const dns = await tx
        .select()
        .from(debitNotes)
        .where(and(eq(debitNotes.tenantId, ctx.tenantId), eq(debitNotes.status, 'ISSUED')));
      for (const c of cns) if (issuedIds.has(c.originalInvoiceId)) previouslyInvoicedPaisa -= c.grandTotalPaisa;
      for (const d of dns) if (issuedIds.has(d.originalInvoiceId)) previouslyInvoicedPaisa += d.grandTotalPaisa;
    }

    const deltaAmountPaisa = grossSettlementPaisa - previouslyInvoicedPaisa;
    const [existingDraft] = await tx
      .select({ id: venueSettlements.id })
      .from(venueSettlements)
      .where(and(eq(venueSettlements.tenantId, ctx.tenantId), eq(venueSettlements.reservationId, reservationId)))
      .limit(1);

    let settlementId: string;
    const docType: 'INVOICE_DRAFT' | 'NONE' = deltaAmountPaisa > 0n && res.customer_id ? 'INVOICE_DRAFT' : 'NONE';

    if (existingDraft) {
      await tx
        .update(venueSettlements)
        .set({
          status: 'FINALIZED',
          agreedBasePaisa: input.agreedBasePaisa,
          minGuaranteeGuests: input.minGuaranteeGuests,
          actualGuests: input.actualGuests,
          perPlateRatePaisa: input.perPlateRatePaisa,
          extraPlatesPaisa,
          extraChargesJson: input.extraCharges,
          extraChargesTotalPaisa,
          approvedDiscountPaisa: input.approvedDiscountPaisa,
          grossSettlementPaisa,
          previouslyInvoicedPaisa,
          deltaAmountPaisa,
          generatedDocumentType: docType,
          idempotencyKey: idem,
          notes: input.notes?.trim() || null,
          approvedBy: ctx.userId,
          finalizedAt: new Date(),
        })
        .where(and(eq(venueSettlements.id, existingDraft.id), eq(venueSettlements.tenantId, ctx.tenantId)));
      settlementId = existingDraft.id;
    } else {
      const [created] = await tx
        .insert(venueSettlements)
        .values({
          tenantId: ctx.tenantId,
          reservationId,
          status: 'FINALIZED',
          agreedBasePaisa: input.agreedBasePaisa,
          minGuaranteeGuests: input.minGuaranteeGuests,
          actualGuests: input.actualGuests,
          perPlateRatePaisa: input.perPlateRatePaisa,
          extraPlatesPaisa,
          extraChargesJson: input.extraCharges,
          extraChargesTotalPaisa,
          approvedDiscountPaisa: input.approvedDiscountPaisa,
          grossSettlementPaisa,
          previouslyInvoicedPaisa,
          deltaAmountPaisa,
          generatedDocumentType: docType,
          idempotencyKey: idem,
          notes: input.notes?.trim() || null,
          approvedBy: ctx.userId,
          finalizedAt: new Date(),
          createdBy: ctx.userId,
        })
        .returning({ id: venueSettlements.id });
      settlementId = created!.id;
    }

    await tx
      .update(venueReservations)
      .set({
        actualGuests: input.actualGuests,
        settlementStatus: 'SETTLED',
        settledAt: new Date(),
        settlementIdempotencyKey: idem,
        updatedAt: new Date(),
      })
      .where(and(eq(venueReservations.id, reservationId), eq(venueReservations.tenantId, ctx.tenantId)));

    await tx.insert(venueBookingHistory).values({
      tenantId: ctx.tenantId,
      reservationId,
      action: 'EVENT_SETTLED',
      fromStatus: res.status,
      toStatus: res.status,
      actorUserId: ctx.userId,
      metadata: {
        grossSettlementPaisa: grossSettlementPaisa.toString(),
        previouslyInvoicedPaisa: previouslyInvoicedPaisa.toString(),
        deltaAmountPaisa: deltaAmountPaisa.toString(),
      },
    });

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_SETTLEMENT_FINALIZED',
      entityType: 'venue_settlement',
      entityId: settlementId,
      metadata: {
        bookingCode: res.booking_code,
        deltaAmountPaisa: deltaAmountPaisa.toString(),
        docType,
      },
      ipAddress,
    });

    return {
      replayed: false,
      settlementId,
      deltaAmountPaisa: deltaAmountPaisa.toString(),
      generatedDocumentType: docType,
      generatedDocumentId: null as string | null,
      customerId: res.customer_id,
      branchId: res.branch_id,
      bookingCode: res.booking_code,
      eventTitle: res.event_title,
      grossSettlementPaisa,
    };
  });

  // If delta > 0 and not replayed, create a single DEMO draft invoice for ONLY the delta balance!
  if (!result.replayed && result.generatedDocumentType === 'INVOICE_DRAFT' && result.customerId) {
    const delta = BigInt(result.deltaAmountPaisa);
    const [tenant] = await withTenantTx(ctx, async (tx) =>
      tx.select({ vatRegistered: tenants.vatRegistered }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1),
    );
    const todayAd = formatAdIso(getNepalAdParts(new Date()));
    const draft = await createDraftInvoice(
      ctx,
      {
        customerId: result.customerId,
        branchId: result.branchId,
        invoiceType: tenant?.vatRegistered ? 'TAX_INVOICE' : 'PAN_BILL',
        pricingMode: 'TAX_INCLUSIVE',
        taxPointMode: tenant?.vatRegistered ? 'FULL_AT_INVOICE' : 'PAN_NON_VAT',
        invoiceDateAd: todayAd,
        referenceCode: result.bookingCode,
        reservationId,
        notes: `Final settlement delta for ${result.eventTitle} (${result.bookingCode}). Previously issued invoices are excluded.`,
        invoiceDiscountType: 'FIXED',
        invoiceDiscountValue: 0n,
        lines: [
          {
            title: `Final event settlement balance (${result.bookingCode})`,
            description: `${input.actualGuests} actual guests vs ${input.minGuaranteeGuests} guaranteed`,
            unit: 'Settlement',
            quantityMilli: 1000n,
            ratePaisa: delta,
            lineDiscountType: 'FIXED',
            lineDiscountValue: 0n,
            taxClass: tenant?.vatRegistered ? 'TAXABLE_13' : 'NON_VAT',
          },
        ],
      },
      ipAddress,
    );

    await withTenantTx(ctx, async (tx) => {
      await tx
        .update(venueSettlements)
        .set({ generatedDocumentId: draft.id })
        .where(and(eq(venueSettlements.id, result.settlementId), eq(venueSettlements.tenantId, ctx.tenantId)));
    });
    result.generatedDocumentId = draft.id;
  }

  return result;
}
