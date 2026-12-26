import { and, desc, eq, isNull } from 'drizzle-orm';
import { withTenantTx } from '@/db';
import {
  inAppNotifications,
  notificationPreferences,
  venueBeos,
  venueInquiries,
  venueReservations,
} from '@/db/schema';
import { formatAdIso, getNepalAdParts } from '@/lib/nepali-date';

export async function listAndRefreshNotifications(ctx: {
  tenantId: string;
  userId: string;
  venueEnabled: boolean;
}) {
  const todayAd = formatAdIso(getNepalAdParts(new Date()));
  const in24h = new Date(Date.now() + 24 * 3600000);

  return withTenantTx(ctx, async (tx, client) => {
    // Generate deduplicated operational reminders on read
    if (ctx.venueEnabled) {
      const expiring = await tx
        .select()
        .from(venueReservations)
        .where(and(eq(venueReservations.tenantId, ctx.tenantId), eq(venueReservations.status, 'TENTATIVE_HOLD')));
      for (const r of expiring) {
        if (r.holdExpiresAt && r.holdExpiresAt <= in24h) {
          await client.query(
            `INSERT INTO in_app_notifications (tenant_id, category, title, message, href, severity, dedupe_key)
             VALUES ($1, 'EXPIRING_HOLD', $2, $3, $4, 'WARNING', $5)
             ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`,
            [
              ctx.tenantId,
              `Expiring hold: ${r.bookingCode}`,
              `${r.eventTitle} hold expires soon. Confirm or extend.`,
              `/venue/bookings/${r.id}`,
              `hold-exp:${r.id}:${todayAd}`,
            ],
          );
        }
      }

      const pendingBeos = await tx
        .select()
        .from(venueBeos)
        .where(and(eq(venueBeos.tenantId, ctx.tenantId), eq(venueBeos.status, 'DRAFT')));
      for (const b of pendingBeos.slice(0, 5)) {
        await client.query(
          `INSERT INTO in_app_notifications (tenant_id, category, title, message, href, severity, dedupe_key)
           VALUES ($1, 'PENDING_BEO', $2, $3, '/venue/event-orders', 'INFO', $4)
           ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`,
          [ctx.tenantId, `BEO awaiting approval: ${b.beoNumber}`, `Version ${b.versionNo} is in Draft.`, `beo-draft:${b.id}`],
        );
      }

      const inquiries = await tx
        .select()
        .from(venueInquiries)
        .where(eq(venueInquiries.tenantId, ctx.tenantId));
      for (const i of inquiries) {
        if (i.nextFollowUpAt && i.nextFollowUpAt <= in24h && !['CONFIRMED', 'COMPLETED', 'LOST', 'CANCELLED'].includes(i.stage)) {
          await client.query(
            `INSERT INTO in_app_notifications (tenant_id, category, title, message, href, severity, dedupe_key)
             VALUES ($1, 'FOLLOW_UP', $2, $3, '/venue/inquiries', 'INFO', $4)
             ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`,
            [ctx.tenantId, `Follow-up due: ${i.contactName}`, `${i.eventType} inquiry follow-up scheduled.`, `inq-fu:${i.id}:${todayAd}`],
          );
        }
      }
    }

    const items = await tx
      .select()
      .from(inAppNotifications)
      .where(eq(inAppNotifications.tenantId, ctx.tenantId))
      .orderBy(desc(inAppNotifications.createdAt))
      .limit(20);

    const unreadCount = items.filter((n) => !n.readAt).length;
    return {
      unreadCount,
      notifications: items.map((n) => ({
        id: n.id,
        category: n.category,
        title: n.title,
        message: n.message,
        href: n.href,
        severity: n.severity,
        readAt: n.readAt?.toISOString() ?? null,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  });
}

export async function markAllNotificationsRead(ctx: { tenantId: string; userId: string }) {
  return withTenantTx(ctx, async (tx) => {
    await tx
      .update(inAppNotifications)
      .set({ readAt: new Date() })
      .where(and(eq(inAppNotifications.tenantId, ctx.tenantId), isNull(inAppNotifications.readAt)));
    return { ok: true };
  });
}

export async function getNotificationPreferences(ctx: { tenantId: string; userId: string }) {
  return withTenantTx(ctx, async (tx) => {
    const [row] = await tx
      .select()
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.tenantId, ctx.tenantId),
          eq(notificationPreferences.userId, ctx.userId),
        ),
      )
      .limit(1);
    return (
      row ?? {
        expiringHolds: true,
        followUps: true,
        siteVisits: true,
        upcomingEvents: true,
        paymentMilestones: true,
        pendingApprovals: true,
      }
    );
  });
}
