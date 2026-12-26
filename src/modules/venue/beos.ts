import PDFDocument from 'pdfkit';
import { and, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenants, venueBeos, venueHalls, venueReservations } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';

export type BeoDepartment = 'all' | 'kitchen' | 'decoration' | 'floor' | 'management';

export async function listBeos(ctx: { tenantId: string; userId: string }, reservationId?: string) {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(venueBeos.tenantId, ctx.tenantId)];
    if (reservationId) conds.push(eq(venueBeos.reservationId, reservationId));

    const rows = await tx
      .select({
        b: venueBeos,
        bookingCode: venueReservations.bookingCode,
        eventTitle: venueReservations.eventTitle,
        eventDateBs: venueReservations.eventDateBs,
        eventDateAd: venueReservations.eventDateAd,
        shiftType: venueReservations.shiftType,
        hallName: venueHalls.name,
      })
      .from(venueBeos)
      .innerJoin(venueReservations, eq(venueReservations.id, venueBeos.reservationId))
      .innerJoin(venueHalls, eq(venueHalls.id, venueReservations.hallId))
      .where(and(...conds))
      .orderBy(desc(venueBeos.createdAt));

    return rows.map(({ b, bookingCode, eventTitle, eventDateBs, eventDateAd, shiftType, hallName }) => ({
      id: b.id,
      reservationId: b.reservationId,
      beoNumber: b.beoNumber,
      versionNo: b.versionNo,
      status: b.status,
      bookingCode,
      eventTitle,
      eventDateBs,
      eventDateAd,
      shiftType,
      hallName,
      guaranteedGuests: b.guaranteedGuests,
      bufferGuests: b.bufferGuests,
      vegCount: b.vegCount,
      nonVegCount: b.nonVegCount,
      menuSections: b.menuSections,
      foodPrepNotes: b.foodPrepNotes,
      dietaryNotes: b.dietaryNotes,
      decorationNotes: b.decorationNotes,
      seatingArrangement: b.seatingArrangement,
      serviceTimings: b.serviceTimings,
      floorNotes: b.floorNotes,
      managementNotes: b.managementNotes,
      operationalChecklist: b.operationalChecklist,
      specialRequirements: b.specialRequirements,
      approvedAt: b.approvedAt?.toISOString() ?? null,
    }));
  });
}

export async function createOrReviseBeo(
  ctx: { tenantId: string; userId: string },
  input: {
    reservationId: string;
    guaranteedGuests: number;
    bufferGuests: number;
    vegCount: number;
    nonVegCount: number;
    menuSections?: Array<Record<string, unknown>>;
    foodPrepNotes?: string | null;
    dietaryNotes?: string | null;
    decorationNotes?: string | null;
    seatingArrangement?: string | null;
    serviceTimings?: Array<Record<string, unknown>>;
    floorNotes?: string | null;
    managementNotes?: string | null;
    operationalChecklist?: Array<{ label: string; department: string; done: boolean }>;
    specialRequirements?: string | null;
  },
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [res] = await tx
      .select()
      .from(venueReservations)
      .where(and(eq(venueReservations.id, input.reservationId), eq(venueReservations.tenantId, ctx.tenantId)))
      .limit(1);
    if (!res) throw new Error('Booking not found');

    const prev = await tx
      .select({ id: venueBeos.id, versionNo: venueBeos.versionNo, status: venueBeos.status })
      .from(venueBeos)
      .where(and(eq(venueBeos.tenantId, ctx.tenantId), eq(venueBeos.reservationId, input.reservationId)))
      .orderBy(desc(venueBeos.versionNo));

    const nextVersion = (prev[0]?.versionNo ?? 0) + 1;
    const beoNumber = `BEO-${res.bookingCode}`;

    if (prev.length > 0) {
      await tx
        .update(venueBeos)
        .set({ status: 'SUPERSEDED' })
        .where(
          and(
            eq(venueBeos.tenantId, ctx.tenantId),
            eq(venueBeos.reservationId, input.reservationId),
            eq(venueBeos.status, 'APPROVED'),
          ),
        );
    }

    const [created] = await tx
      .insert(venueBeos)
      .values({
        tenantId: ctx.tenantId,
        reservationId: input.reservationId,
        beoNumber,
        versionNo: nextVersion,
        status: 'DRAFT',
        guaranteedGuests: input.guaranteedGuests,
        bufferGuests: input.bufferGuests,
        vegCount: input.vegCount,
        nonVegCount: input.nonVegCount,
        menuSections: input.menuSections ?? [],
        foodPrepNotes: input.foodPrepNotes?.trim() || null,
        dietaryNotes: input.dietaryNotes?.trim() || null,
        decorationNotes: input.decorationNotes?.trim() || null,
        seatingArrangement: input.seatingArrangement?.trim() || null,
        serviceTimings: input.serviceTimings ?? [],
        floorNotes: input.floorNotes?.trim() || null,
        managementNotes: input.managementNotes?.trim() || null,
        operationalChecklist: input.operationalChecklist ?? [],
        specialRequirements: input.specialRequirements?.trim() || null,
        createdBy: ctx.userId,
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_BEO_CREATED',
      entityType: 'venue_beo',
      entityId: created!.id,
      metadata: { beoNumber, versionNo: nextVersion },
      ipAddress,
    });
    return created!;
  });
}

export async function approveBeo(
  ctx: { tenantId: string; userId: string },
  beoId: string,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [b] = await tx
      .select()
      .from(venueBeos)
      .where(and(eq(venueBeos.id, beoId), eq(venueBeos.tenantId, ctx.tenantId)))
      .limit(1);
    if (!b) return null;

    await tx
      .update(venueBeos)
      .set({ status: 'APPROVED', approvedBy: ctx.userId, approvedAt: new Date() })
      .where(and(eq(venueBeos.id, beoId), eq(venueBeos.tenantId, ctx.tenantId)));

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_BEO_APPROVED',
      entityType: 'venue_beo',
      entityId: beoId,
      metadata: { beoNumber: b.beoNumber, versionNo: b.versionNo },
      ipAddress,
    });
    return { ok: true };
  });
}

/**
 * Generates printable A4 Banquet Event Order PDF strictly containing ZERO financial data
 * (no selling prices, no costs, no customer balances, no revenue, no margins).
 */
export async function generateBeoPdf(
  ctx: { tenantId: string; userId: string },
  beoId: string,
  dept: BeoDepartment = 'all',
): Promise<Buffer | null> {
  const data = await withTenantTx(ctx, async (tx) => {
    const [row] = await tx
      .select({
        b: venueBeos,
        bookingCode: venueReservations.bookingCode,
        eventTitle: venueReservations.eventTitle,
        eventType: venueReservations.eventType,
        eventDateBs: venueReservations.eventDateBs,
        eventDateAd: venueReservations.eventDateAd,
        shiftType: venueReservations.shiftType,
        hallName: venueHalls.name,
        tenantName: tenants.displayName,
      })
      .from(venueBeos)
      .innerJoin(venueReservations, eq(venueReservations.id, venueBeos.reservationId))
      .innerJoin(venueHalls, eq(venueHalls.id, venueReservations.hallId))
      .innerJoin(tenants, eq(tenants.id, venueBeos.tenantId))
      .where(and(eq(venueBeos.id, beoId), eq(venueBeos.tenantId, ctx.tenantId)))
      .limit(1);
    return row ?? null;
  });

  if (!data) return null;
  const { b } = data;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const w = doc.page.width - 80;
    const x = 40;

    doc.fontSize(16).font('Helvetica-Bold').fillColor('#172B40').text(data.tenantName, x, 38);
    doc
      .fontSize(11)
      .font('Helvetica-Bold')
      .fillColor('#16734D')
      .text(`BANQUET EVENT ORDER — ${dept.toUpperCase()} SHEET`, x, 58);
    doc
      .fontSize(9)
      .font('Helvetica')
      .fillColor('#64748B')
      .text(`${b.beoNumber} · Version ${b.versionNo} · Status: ${b.status} · Operational Copy (No Pricing)`, x, 74);

    doc.moveTo(x, 92).lineTo(x + w, 92).strokeColor('#DFE4E8').stroke();

    let y = 104;
    doc.fontSize(10).font('Helvetica-Bold').fillColor('#172B40').text(data.eventTitle, x, y);
    y += 16;
    doc.fontSize(9).font('Helvetica').fillColor('#334155');
    doc.text(`Booking: ${data.bookingCode}   |   Event Type: ${data.eventType}   |   Hall: ${data.hallName}`, x, y);
    y += 14;
    doc.text(`Date: ${data.eventDateBs} BS (${data.eventDateAd} AD)   |   Shift: ${data.shiftType}`, x, y);
    y += 14;
    doc
      .font('Helvetica-Bold')
      .text(
        `Guaranteed Guests: ${b.guaranteedGuests}   |   Buffer: +${b.bufferGuests}   |   Veg: ${b.vegCount}   |   Non-Veg: ${b.nonVegCount}`,
        x,
        y,
      );
    y += 22;

    const section = (title: string, body: string | null | undefined) => {
      if (!body) return;
      doc.rect(x, y, w, 18).fill('#F1F5F9');
      doc.fontSize(9).font('Helvetica-Bold').fillColor('#172B40').text(title, x + 6, y + 5);
      y += 22;
      doc.fontSize(8.5).font('Helvetica').fillColor('#1E293B').text(body, x + 4, y, { width: w - 8 });
      y = doc.y + 12;
    };

    if (dept === 'all' || dept === 'kitchen') {
      const menuText = (b.menuSections as Array<{ category?: string; items?: string[] }>)
        .map((m) => `• ${m.category ?? 'Menu'}: ${(m.items ?? []).join(', ')}`)
        .join('\n');
      section('CONFIRMED MENU', menuText || 'Refer to confirmed kitchen menu sheet.');
      section('FOOD PREPARATION & DIETARY INSTRUCTIONS', [b.foodPrepNotes, b.dietaryNotes].filter(Boolean).join('\n'));
    }

    if (dept === 'all' || dept === 'decoration') {
      section('DECORATION & SEATING', [b.decorationNotes, b.seatingArrangement ? `Seating: ${b.seatingArrangement}` : null].filter(Boolean).join('\n'));
    }

    if (dept === 'all' || dept === 'floor' || dept === 'management') {
      const timingText = (b.serviceTimings as Array<{ time?: string; task?: string }>)
        .map((t) => `${t.time ?? '--:--'}  —  ${t.task ?? ''}`)
        .join('\n');
      section('SERVICE TIMINGS', timingText || null);
      section('FLOOR SERVICE NOTES', b.floorNotes);
    }

    if (dept === 'all' || dept === 'management') {
      section('MANAGEMENT & SPECIAL REQUIREMENTS', [b.managementNotes, b.specialRequirements].filter(Boolean).join('\n'));
    }

    if (b.operationalChecklist?.length) {
      const filtered =
        dept === 'all'
          ? b.operationalChecklist
          : b.operationalChecklist.filter((c) => c.department.toLowerCase() === dept);
      if (filtered.length > 0) {
        const lines = filtered.map((c) => `[${c.done ? 'X' : ' '}] (${c.department}) ${c.label}`).join('\n');
        section('OPERATIONAL CHECKLIST', lines);
      }
    }

    doc
      .fontSize(7.5)
      .fillColor('#64748B')
      .text(
        `Generated by DX Ledger (Operational BEO — Strictly No Financial Data) at ${new Date().toISOString()}`,
        x,
        doc.page.height - 34,
        { width: w, align: 'center' },
      );

    doc.end();
  });
}
