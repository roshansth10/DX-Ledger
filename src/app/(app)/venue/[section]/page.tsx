import React from 'react';
import { notFound, redirect } from 'next/navigation';
import { getAuthContext } from '@/lib/auth/session';
import { PhaseNotice } from '@/components/shared/phase-notice';

const SECTION_COPY: Record<string, { title: string; description: string; features: string[] }> = {
  calendar: {
    title: 'Booking Calendar',
    description:
      'BS and AD multi-hall reservation calendar backed by PostgreSQL GiST exclusion constraints preventing overlapping shifts and full-day conflicts.',
    features: ['Day, Week & Month views', 'Morning, Day, Evening & Full-Day shifts', 'Tentative hold expiry', 'Configurable lagan date markers'],
  },
  bookings: {
    title: 'Bookings & Events',
    description: 'Manage confirmed reservations, tentative holds, maintenance blocks, and final event settlements.',
    features: ['Hall & shift scheduling', 'PostgreSQL overlap protection', 'Advance & deposit linking', 'Final event settlement'],
  },
  inquiries: {
    title: 'Inquiries (CRM)',
    description: 'Lead pipeline tracking inquiries from walk-ins, phone, WhatsApp, and public website forms.',
    features: ['Inquiry → Site Visit → Quotation → Confirmed', 'Follow-up reminders', 'Interaction notes', 'Conversion tracking'],
  },
  halls: {
    title: 'Halls & Branches',
    description: 'Configure multi-branch halls, capacities, base rentals, per-plate pricing, AC/generator charges, and maintenance blocks.',
    features: ['Min/max guest capacity', 'Base rent & per-plate rates', 'Facilities & parking info', 'Custom availability blocks'],
  },
  packages: {
    title: 'Menus & Packages',
    description: 'Versioned Silver, Gold, Platinum, and custom packages with extras catalogue and instant quote calculations.',
    features: ['Veg & non-veg menu sections', 'Versioned package pricing', 'Extras & overtime catalogue', 'Shareable PDF & WhatsApp link'],
  },
  'event-orders': {
    title: 'Banquet Event Orders (BEO)',
    description: 'Printable kitchen and operations execution sheets with server-side margin redaction for kitchen and event staff.',
    features: ['Guaranteed + buffer guest count', 'Service timings & menu sheet', 'Decoration checklist', 'Zero financial margin exposure'],
  },
  profitability: {
    title: 'Event Profitability',
    description: 'Event-level recognized revenue minus direct food, decoration, staffing, and sound/lighting costs — accurately labeled as Event Contribution Margin.',
    features: ['Direct cost categorization', 'Event contribution margin', 'Reconciled with expenses ledger', 'Overhead separation'],
  },
};

export default async function VenueSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx) redirect('/login');
  // Strict server-side module gating: return 404 when venue_banquet is disabled
  if (!ctx.enabledModules.has('venue_banquet')) {
    notFound();
  }

  const { section } = await params;
  const info = SECTION_COPY[section];
  if (!info) notFound();

  return (
    <PhaseNotice
      title={info.title}
      phase="Phase 3"
      description={info.description}
      features={info.features}
    />
  );
}
