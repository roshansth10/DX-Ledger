import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  customers,
  venueHalls,
  venueInquiries,
  type VenueInquiryStage,
} from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';
import { adToBs, formatBsIso } from '@/lib/nepali-date';

function normalizePhone(phone: string): string {
  return phone.replace(/\D+/g, '').slice(-10);
}

export interface InquiryDto {
  id: string;
  branchId: string;
  customerId: string | null;
  interestedHallId: string | null;
  interestedHallName: string | null;
  contactName: string;
  phone: string;
  email: string | null;
  eventType: string;
  stage: VenueInquiryStage;
  source: string;
  preferredDateBs: string | null;
  preferredDateAd: string | null;
  altDatesJson: string[];
  preferredShift: string | null;
  estimatedGuests: number | null;
  estimatedValuePaisa: string | null;
  budgetMinPaisa: string | null;
  budgetMaxPaisa: string | null;
  nextFollowUpAt: string | null;
  siteVisitAt: string | null;
  lostReason: string | null;
  notes: string | null;
  activityLog: Array<Record<string, unknown>>;
  convertedQuotationId: string | null;
  convertedReservationId: string | null;
  duplicateCustomers: Array<{ id: string; name: string; phone: string | null }>;
  createdAt: string;
}

export async function listInquiries(
  ctx: { tenantId: string; userId: string },
  filters: { search?: string; stage?: string } = {},
): Promise<InquiryDto[]> {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(venueInquiries.tenantId, ctx.tenantId)];
    if (filters.stage) conds.push(eq(venueInquiries.stage, filters.stage as VenueInquiryStage));
    if (filters.search?.trim()) {
      const p = `%${filters.search.trim()}%`;
      conds.push(
        or(
          ilike(venueInquiries.contactName, p),
          ilike(venueInquiries.phone, p),
          ilike(venueInquiries.eventType, p),
        )!,
      );
    }

    const rows = await tx
      .select({ i: venueInquiries, hallName: venueHalls.name })
      .from(venueInquiries)
      .leftJoin(venueHalls, eq(venueHalls.id, venueInquiries.interestedHallId))
      .where(and(...conds))
      .orderBy(desc(venueInquiries.createdAt));

    const custRows = await tx
      .select({ id: customers.id, name: customers.name, phone: customers.phone })
      .from(customers)
      .where(eq(customers.tenantId, ctx.tenantId));

    const custByNormPhone = new Map<string, Array<{ id: string; name: string; phone: string | null }>>();
    for (const c of custRows) {
      if (!c.phone) continue;
      const norm = normalizePhone(c.phone);
      if (norm.length < 7) continue;
      const list = custByNormPhone.get(norm) ?? [];
      list.push(c);
      custByNormPhone.set(norm, list);
    }

    return rows.map(({ i, hallName }) => {
      const norm = normalizePhone(i.phone);
      const dups = !i.customerId && norm.length >= 7 ? custByNormPhone.get(norm) ?? [] : [];
      return {
        id: i.id,
        branchId: i.branchId,
        customerId: i.customerId,
        interestedHallId: i.interestedHallId,
        interestedHallName: hallName,
        contactName: i.contactName,
        phone: i.phone,
        email: i.email,
        eventType: i.eventType,
        stage: i.stage,
        source: i.source,
        preferredDateBs: i.preferredDateBs,
        preferredDateAd: i.preferredDateAd,
        altDatesJson: i.altDatesJson,
        preferredShift: i.preferredShift,
        estimatedGuests: i.estimatedGuests,
        estimatedValuePaisa: i.estimatedValuePaisa?.toString() ?? null,
        budgetMinPaisa: i.budgetMinPaisa?.toString() ?? null,
        budgetMaxPaisa: i.budgetMaxPaisa?.toString() ?? null,
        nextFollowUpAt: i.nextFollowUpAt?.toISOString() ?? null,
        siteVisitAt: i.siteVisitAt?.toISOString() ?? null,
        lostReason: i.lostReason,
        notes: i.notes,
        activityLog: i.activityLog,
        convertedQuotationId: i.convertedQuotationId,
        convertedReservationId: i.convertedReservationId,
        duplicateCustomers: dups,
        createdAt: i.createdAt.toISOString(),
      };
    });
  });
}

export async function createInquiry(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    contactName: string;
    phone: string;
    email?: string | null;
    eventType: string;
    source: 'WALK_IN' | 'PHONE' | 'WEBSITE' | 'WHATSAPP' | 'REFERRAL' | 'SOCIAL';
    preferredDateAd?: string | null;
    preferredShift?: string | null;
    interestedHallId?: string | null;
    estimatedGuests?: number | null;
    estimatedValuePaisa?: bigint | null;
    budgetMinPaisa?: bigint | null;
    budgetMaxPaisa?: bigint | null;
    nextFollowUpAt?: string | null;
    siteVisitAt?: string | null;
    notes?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const preferredDateBs = input.preferredDateAd
      ? formatBsIso(adToBs(input.preferredDateAd))
      : null;

    const [created] = await tx
      .insert(venueInquiries)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        contactName: input.contactName.trim(),
        phone: input.phone.trim(),
        email: input.email?.trim() || null,
        eventType: input.eventType.trim().toUpperCase(),
        stage: 'INQUIRY',
        source: input.source,
        preferredDateAd: input.preferredDateAd || null,
        preferredDateBs,
        preferredShift: input.preferredShift || null,
        interestedHallId: input.interestedHallId || null,
        estimatedGuests: input.estimatedGuests ?? null,
        estimatedValuePaisa: input.estimatedValuePaisa ?? null,
        budgetMinPaisa: input.budgetMinPaisa ?? null,
        budgetMaxPaisa: input.budgetMaxPaisa ?? null,
        assignedTo: ctx.userId,
        nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null,
        siteVisitAt: input.siteVisitAt ? new Date(input.siteVisitAt) : null,
        notes: input.notes?.trim() || null,
        activityLog: [
          {
            at: new Date().toISOString(),
            actorUserId: ctx.userId,
            text: `Inquiry created via ${input.source}`,
          },
        ],
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_INQUIRY_CREATED',
      entityType: 'venue_inquiry',
      entityId: created!.id,
      metadata: { contactName: created!.contactName, eventType: created!.eventType },
      ipAddress,
    });
    return created!;
  });
}

export async function updateInquiry(
  ctx: { tenantId: string; userId: string },
  id: string,
  patch: {
    stage?: VenueInquiryStage;
    interestedHallId?: string | null;
    preferredDateAd?: string | null;
    preferredShift?: string | null;
    nextFollowUpAt?: string | null;
    siteVisitAt?: string | null;
    lostReason?: string | null;
    notes?: string | null;
    activityNote?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(venueInquiries)
      .where(and(eq(venueInquiries.id, id), eq(venueInquiries.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return null;

    const nextLog = [...(existing.activityLog ?? [])];
    if (patch.stage && patch.stage !== existing.stage) {
      nextLog.unshift({
        at: new Date().toISOString(),
        actorUserId: ctx.userId,
        text: `Stage moved: ${existing.stage} → ${patch.stage}${patch.lostReason ? ` (${patch.lostReason})` : ''}`,
      });
    }
    if (patch.activityNote?.trim()) {
      nextLog.unshift({
        at: new Date().toISOString(),
        actorUserId: ctx.userId,
        text: patch.activityNote.trim(),
      });
    }

    const nextDateAd =
      patch.preferredDateAd !== undefined ? patch.preferredDateAd : existing.preferredDateAd;
    const nextDateBs = nextDateAd ? formatBsIso(adToBs(nextDateAd)) : null;

    const [updated] = await tx
      .update(venueInquiries)
      .set({
        stage: patch.stage ?? existing.stage,
        interestedHallId:
          patch.interestedHallId !== undefined ? patch.interestedHallId : existing.interestedHallId,
        preferredDateAd: nextDateAd,
        preferredDateBs: nextDateBs,
        preferredShift:
          patch.preferredShift !== undefined ? patch.preferredShift : existing.preferredShift,
        nextFollowUpAt:
          patch.nextFollowUpAt !== undefined
            ? patch.nextFollowUpAt
              ? new Date(patch.nextFollowUpAt)
              : null
            : existing.nextFollowUpAt,
        siteVisitAt:
          patch.siteVisitAt !== undefined
            ? patch.siteVisitAt
              ? new Date(patch.siteVisitAt)
              : null
            : existing.siteVisitAt,
        lostReason: patch.lostReason !== undefined ? patch.lostReason : existing.lostReason,
        notes: patch.notes !== undefined ? patch.notes : existing.notes,
        activityLog: nextLog.slice(0, 50),
        updatedAt: new Date(),
      })
      .where(and(eq(venueInquiries.id, id), eq(venueInquiries.tenantId, ctx.tenantId)))
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_INQUIRY_UPDATED',
      entityType: 'venue_inquiry',
      entityId: id,
      metadata: { stage: updated!.stage },
      ipAddress,
    });
    return updated!;
  });
}

export async function ensureCustomerForInquiry(
  ctx: { tenantId: string; userId: string },
  inquiryId: string,
  useCustomerId?: string,
) {
  return withTenantTx(ctx, async (tx) => {
    const [inq] = await tx
      .select()
      .from(venueInquiries)
      .where(and(eq(venueInquiries.id, inquiryId), eq(venueInquiries.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inq) throw new Error('Inquiry not found');

    let customerId = useCustomerId || inq.customerId;
    if (!customerId) {
      const [created] = await tx
        .insert(customers)
        .values({
          tenantId: ctx.tenantId,
          name: inq.contactName,
          customerType: 'INDIVIDUAL',
          phone: inq.phone,
          email: inq.email,
        })
        .returning({ id: customers.id });
      customerId = created!.id;
    }

    await tx
      .update(venueInquiries)
      .set({ customerId, updatedAt: new Date() })
      .where(and(eq(venueInquiries.id, inquiryId), eq(venueInquiries.tenantId, ctx.tenantId)));

    return { inquiry: inq, customerId };
  });
}
