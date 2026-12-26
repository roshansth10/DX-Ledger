import { and, asc, desc, eq } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import { tenantBranches, venueHalls, venueReservations, venueShiftConfigs } from '@/db/schema';
import { writeAuditLog } from '@/lib/audit';

export interface HallDto {
  id: string;
  branchId: string;
  branchName: string;
  code: string;
  name: string;
  description: string | null;
  minCapacity: number;
  maxCapacity: number;
  seatingCapacity: number | null;
  floatingCapacity: number | null;
  baseRentPaisa: string;
  minBookingChargePaisa: string;
  defaultPerPlatePaisa: string;
  acChargePaisa: string;
  generatorChargePaisa: string;
  parkingInfo: string | null;
  parkingCapacity: number | null;
  facilities: string[];
  setupBufferMinutes: number;
  cleanupBufferMinutes: number;
  operationalHours: { open: string; close: string };
  supportedShifts: string[];
  photoUrls: string[];
  isActive: boolean;
}

export async function listHalls(
  ctx: { tenantId: string; userId: string },
  filters: { branchId?: string; includeArchived?: boolean } = {},
): Promise<HallDto[]> {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(venueHalls.tenantId, ctx.tenantId)];
    if (filters.branchId) conds.push(eq(venueHalls.branchId, filters.branchId));
    if (!filters.includeArchived) conds.push(eq(venueHalls.isActive, true));

    const rows = await tx
      .select({ h: venueHalls, branchName: tenantBranches.name })
      .from(venueHalls)
      .innerJoin(tenantBranches, eq(tenantBranches.id, venueHalls.branchId))
      .where(and(...conds))
      .orderBy(desc(tenantBranches.isDefault), asc(venueHalls.name));

    return rows.map(({ h, branchName }) => ({
      id: h.id,
      branchId: h.branchId,
      branchName,
      code: h.code,
      name: h.name,
      description: h.description,
      minCapacity: h.minCapacity,
      maxCapacity: h.maxCapacity,
      seatingCapacity: h.seatingCapacity,
      floatingCapacity: h.floatingCapacity,
      baseRentPaisa: h.baseRentPaisa.toString(),
      minBookingChargePaisa: h.minBookingChargePaisa.toString(),
      defaultPerPlatePaisa: h.defaultPerPlatePaisa.toString(),
      acChargePaisa: h.acChargePaisa.toString(),
      generatorChargePaisa: h.generatorChargePaisa.toString(),
      parkingInfo: h.parkingInfo,
      parkingCapacity: h.parkingCapacity,
      facilities: h.facilities,
      setupBufferMinutes: h.setupBufferMinutes,
      cleanupBufferMinutes: h.cleanupBufferMinutes,
      operationalHours: h.operationalHours,
      supportedShifts: h.supportedShifts,
      photoUrls: h.photoUrls,
      isActive: h.isActive,
    }));
  });
}

export async function createHall(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    code: string;
    name: string;
    description?: string | null;
    minCapacity: number;
    maxCapacity: number;
    seatingCapacity?: number | null;
    floatingCapacity?: number | null;
    baseRentPaisa: bigint;
    minBookingChargePaisa?: bigint;
    defaultPerPlatePaisa: bigint;
    acChargePaisa?: bigint;
    generatorChargePaisa?: bigint;
    parkingInfo?: string | null;
    parkingCapacity?: number | null;
    facilities?: string[];
    setupBufferMinutes?: number;
    cleanupBufferMinutes?: number;
    operationalHours?: { open: string; close: string };
    supportedShifts?: string[];
  },
  ipAddress?: string | null,
) {
  if (input.maxCapacity < input.minCapacity) {
    throw new Error('Maximum capacity must be greater than or equal to minimum capacity.');
  }
  return withTenantTx(ctx, async (tx) => {
    const [created] = await tx
      .insert(venueHalls)
      .values({
        tenantId: ctx.tenantId,
        branchId: input.branchId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        description: input.description?.trim() || null,
        minCapacity: input.minCapacity,
        maxCapacity: input.maxCapacity,
        seatingCapacity: input.seatingCapacity ?? input.maxCapacity,
        floatingCapacity: input.floatingCapacity ?? null,
        baseRentPaisa: input.baseRentPaisa,
        minBookingChargePaisa: input.minBookingChargePaisa ?? 0n,
        defaultPerPlatePaisa: input.defaultPerPlatePaisa,
        acChargePaisa: input.acChargePaisa ?? 0n,
        generatorChargePaisa: input.generatorChargePaisa ?? 0n,
        parkingInfo: input.parkingInfo?.trim() || null,
        parkingCapacity: input.parkingCapacity ?? null,
        facilities: input.facilities ?? [],
        setupBufferMinutes: input.setupBufferMinutes ?? 60,
        cleanupBufferMinutes: input.cleanupBufferMinutes ?? 60,
        operationalHours: input.operationalHours ?? { open: '06:00', close: '23:00' },
        supportedShifts: input.supportedShifts ?? ['MORNING', 'DAY', 'EVENING', 'FULL_DAY'],
      })
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_HALL_CREATED',
      entityType: 'venue_hall',
      entityId: created!.id,
      metadata: { code: created!.code, name: created!.name },
      ipAddress,
    });
    return created!;
  });
}

export async function updateHall(
  ctx: { tenantId: string; userId: string },
  id: string,
  patch: Partial<{
    name: string;
    description: string | null;
    minCapacity: number;
    maxCapacity: number;
    seatingCapacity: number | null;
    floatingCapacity: number | null;
    baseRentPaisa: bigint;
    minBookingChargePaisa: bigint;
    defaultPerPlatePaisa: bigint;
    acChargePaisa: bigint;
    generatorChargePaisa: bigint;
    parkingInfo: string | null;
    parkingCapacity: number | null;
    facilities: string[];
    setupBufferMinutes: number;
    cleanupBufferMinutes: number;
    operationalHours: { open: string; close: string };
    supportedShifts: string[];
    isActive: boolean;
  }>,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select()
      .from(venueHalls)
      .where(and(eq(venueHalls.id, id), eq(venueHalls.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return null;

    const minC = patch.minCapacity ?? existing.minCapacity;
    const maxC = patch.maxCapacity ?? existing.maxCapacity;
    if (maxC < minC) throw new Error('Max capacity cannot be less than min capacity.');

    const [updated] = await tx
      .update(venueHalls)
      .set({
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        description: patch.description !== undefined ? patch.description?.trim() || null : existing.description,
        minCapacity: minC,
        maxCapacity: maxC,
        seatingCapacity: patch.seatingCapacity !== undefined ? patch.seatingCapacity : existing.seatingCapacity,
        floatingCapacity: patch.floatingCapacity !== undefined ? patch.floatingCapacity : existing.floatingCapacity,
        baseRentPaisa: patch.baseRentPaisa ?? existing.baseRentPaisa,
        minBookingChargePaisa: patch.minBookingChargePaisa ?? existing.minBookingChargePaisa,
        defaultPerPlatePaisa: patch.defaultPerPlatePaisa ?? existing.defaultPerPlatePaisa,
        acChargePaisa: patch.acChargePaisa ?? existing.acChargePaisa,
        generatorChargePaisa: patch.generatorChargePaisa ?? existing.generatorChargePaisa,
        parkingInfo: patch.parkingInfo !== undefined ? patch.parkingInfo?.trim() || null : existing.parkingInfo,
        parkingCapacity: patch.parkingCapacity !== undefined ? patch.parkingCapacity : existing.parkingCapacity,
        facilities: patch.facilities ?? existing.facilities,
        setupBufferMinutes: patch.setupBufferMinutes ?? existing.setupBufferMinutes,
        cleanupBufferMinutes: patch.cleanupBufferMinutes ?? existing.cleanupBufferMinutes,
        operationalHours: patch.operationalHours ?? existing.operationalHours,
        supportedShifts: patch.supportedShifts ?? existing.supportedShifts,
        isActive: patch.isActive ?? existing.isActive,
        archivedAt:
          patch.isActive === false ? new Date() : patch.isActive === true ? null : existing.archivedAt,
      })
      .where(and(eq(venueHalls.id, id), eq(venueHalls.tenantId, ctx.tenantId)))
      .returning();

    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_HALL_UPDATED',
      entityType: 'venue_hall',
      entityId: id,
      metadata: { name: updated!.name, isActive: updated!.isActive },
      ipAddress,
    });
    return updated!;
  });
}

export async function archiveOrDeleteHall(
  ctx: { tenantId: string; userId: string },
  id: string,
  ipAddress?: string | null,
) {
  return withTenantTx(ctx, async (tx) => {
    const [existing] = await tx
      .select({ id: venueHalls.id, name: venueHalls.name })
      .from(venueHalls)
      .where(and(eq(venueHalls.id, id), eq(venueHalls.tenantId, ctx.tenantId)))
      .limit(1);
    if (!existing) return { ok: false, error: 'NOT_FOUND' as const };

    const [linked] = await tx
      .select({ id: venueReservations.id })
      .from(venueReservations)
      .where(and(eq(venueReservations.tenantId, ctx.tenantId), eq(venueReservations.hallId, id)))
      .limit(1);

    if (linked) {
      await tx
        .update(venueHalls)
        .set({ isActive: false, archivedAt: new Date() })
        .where(and(eq(venueHalls.id, id), eq(venueHalls.tenantId, ctx.tenantId)));
      await writeAuditLog(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'VENUE_HALL_ARCHIVED',
        entityType: 'venue_hall',
        entityId: id,
        metadata: { name: existing.name },
        ipAddress,
      });
      return { ok: true as const, action: 'ARCHIVED' as const };
    }

    await tx
      .delete(venueHalls)
      .where(and(eq(venueHalls.id, id), eq(venueHalls.tenantId, ctx.tenantId)));
    await writeAuditLog(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'VENUE_HALL_DELETED',
      entityType: 'venue_hall',
      entityId: id,
      metadata: { name: existing.name },
      ipAddress,
    });
    return { ok: true as const, action: 'DELETED' as const };
  });
}

export async function listShifts(ctx: { tenantId: string; userId: string }, branchId?: string) {
  return withTenantTx(ctx, async (tx) => {
    const conds = [eq(venueShiftConfigs.tenantId, ctx.tenantId)];
    if (branchId) conds.push(eq(venueShiftConfigs.branchId, branchId));
    return tx
      .select()
      .from(venueShiftConfigs)
      .where(and(...conds))
      .orderBy(asc(venueShiftConfigs.sortOrder), asc(venueShiftConfigs.startTime));
  });
}

export async function upsertShift(
  ctx: { tenantId: string; userId: string },
  input: {
    branchId: string;
    code: string;
    label: string;
    startTime: string;
    endTime: string;
    spansNextDay?: boolean;
    sortOrder?: number;
  },
) {
  return withTenantTx(ctx, async (_tx, client) => {
    const res = await client.query(
      `INSERT INTO venue_shift_configs (tenant_id, branch_id, code, label, start_time, end_time, spans_next_day, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (tenant_id, branch_id, code)
       DO UPDATE SET label = EXCLUDED.label, start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time, spans_next_day = EXCLUDED.spans_next_day, sort_order = EXCLUDED.sort_order
       RETURNING *`,
      [
        ctx.tenantId,
        input.branchId,
        input.code.trim().toUpperCase(),
        input.label.trim(),
        input.startTime,
        input.endTime,
        Boolean(input.spansNextDay),
        input.sortOrder ?? 0,
      ],
    );
    return res.rows[0];
  });
}
