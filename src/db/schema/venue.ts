import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  bigint,
  bigserial,
  char,
  date,
  jsonb,
  timestamp,
  customType,
  unique,
} from 'drizzle-orm/pg-core';

const tstzrange = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tstzrange';
  },
});

export type VenueEventType =
  | 'WEDDING'
  | 'RECEPTION'
  | 'ENGAGEMENT'
  | 'BRATABANDHA'
  | 'BIRTHDAY'
  | 'ANNIVERSARY'
  | 'CORPORATE'
  | 'CONFERENCE'
  | 'SEMINAR'
  | 'MAINTENANCE'
  | 'OTHER';

export type VenueShiftType = 'MORNING' | 'DAY' | 'EVENING' | 'FULL_DAY' | 'CUSTOM';

export type VenueReservationStatus =
  | 'DRAFT'
  | 'TENTATIVE_HOLD'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'MAINTENANCE_BLOCK'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED_HOLD';

export type VenueInquiryStage =
  | 'INQUIRY'
  | 'SITE_VISIT'
  | 'QUOTATION'
  | 'QUOTED'
  | 'NEGOTIATION'
  | 'ADVANCE_RECEIVED'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'LOST'
  | 'CANCELLED';

export type MenuItemCategory =
  | 'WELCOME_DRINK'
  | 'VEG_STARTER'
  | 'NON_VEG_STARTER'
  | 'MAIN_COURSE'
  | 'RICE_BREAD'
  | 'SALAD'
  | 'DESSERT'
  | 'BEVERAGE'
  | 'LIVE_COUNTER'
  | 'CUSTOM';

export const venueHalls = pgTable(
  'venue_halls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    minCapacity: integer('min_capacity').notNull(),
    maxCapacity: integer('max_capacity').notNull(),
    seatingCapacity: integer('seating_capacity'),
    floatingCapacity: integer('floating_capacity'),
    baseRentPaisa: bigint('base_rent_paisa', { mode: 'bigint' }).notNull().default(0n),
    minBookingChargePaisa: bigint('min_booking_charge_paisa', { mode: 'bigint' }).notNull().default(0n),
    defaultPerPlatePaisa: bigint('default_per_plate_paisa', { mode: 'bigint' }).notNull().default(0n),
    acChargePaisa: bigint('ac_charge_paisa', { mode: 'bigint' }).notNull().default(0n),
    generatorChargePaisa: bigint('generator_charge_paisa', { mode: 'bigint' }).notNull().default(0n),
    parkingInfo: text('parking_info'),
    parkingCapacity: integer('parking_capacity'),
    facilities: jsonb('facilities').$type<string[]>().notNull().default([]),
    setupBufferMinutes: integer('setup_buffer_minutes').notNull().default(60),
    cleanupBufferMinutes: integer('cleanup_buffer_minutes').notNull().default(60),
    operationalHours: jsonb('operational_hours')
      .$type<{ open: string; close: string }>()
      .notNull()
      .default({ open: '06:00', close: '23:00' }),
    supportedShifts: jsonb('supported_shifts')
      .$type<string[]>()
      .notNull()
      .default(['MORNING', 'DAY', 'EVENING', 'FULL_DAY']),
    photoUrls: jsonb('photo_urls').$type<string[]>().notNull().default([]),
    isPublic: boolean('is_public').notNull().default(true),
    publicSlug: text('public_slug'),
    publicSummary: text('public_summary'),
    publicHighlights: jsonb('public_highlights').$type<string[]>().notNull().default([]),
    showBaseRentPublic: boolean('show_base_rent_public').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.code)],
);

export const venueShiftConfigs = pgTable(
  'venue_shift_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    code: text('code').notNull(),
    label: text('label').notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    spansNextDay: boolean('spans_next_day').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.branchId, t.code)],
);

export const venueReservations = pgTable(
  'venue_reservations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    hallId: uuid('hall_id').notNull(),
    bookingCode: text('booking_code').notNull(),
    customerId: uuid('customer_id'),
    eventTitle: text('event_title').notNull(),
    eventType: text('event_type').$type<VenueEventType>().notNull(),
    eventDateBs: char('event_date_bs', { length: 10 }).notNull(),
    eventDateAd: date('event_date_ad').notNull(),
    shiftType: text('shift_type').$type<VenueShiftType>().notNull(),
    eventRange: tstzrange('event_range').notNull(),
    blockedRange: tstzrange('blocked_range').notNull(),
    status: text('status').$type<VenueReservationStatus>().notNull(),
    holdExpiresAt: timestamp('hold_expires_at', { withTimezone: true }),
    estimatedGuests: integer('estimated_guests'),
    guaranteedGuests: integer('guaranteed_guests'),
    bufferGuests: integer('buffer_guests').notNull().default(0),
    actualGuests: integer('actual_guests'),
    packageSnapshot: jsonb('package_snapshot').$type<Record<string, unknown> | null>(),
    addonsSnapshot: jsonb('addons_snapshot').$type<Array<Record<string, unknown>>>().notNull().default([]),
    estimatedTotalPaisa: bigint('estimated_total_paisa', { mode: 'bigint' }).notNull().default(0n),
    quotationId: uuid('quotation_id'),
    inquiryId: uuid('inquiry_id'),
    assignedManagerId: uuid('assigned_manager_id'),
    internalNotes: text('internal_notes'),
    customerNotes: text('customer_notes'),
    cancellationReason: text('cancellation_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by'),
    rescheduledFromRange: tstzrange('rescheduled_from_range'),
    settlementStatus: text('settlement_status')
      .$type<'PENDING' | 'IN_PROGRESS' | 'SETTLED'>()
      .notNull()
      .default('PENDING'),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    settlementIdempotencyKey: text('settlement_idempotency_key'),
    eventTimeline: jsonb('event_timeline').$type<Array<Record<string, unknown>>>().notNull().default([]),
    checklist: jsonb('checklist').$type<Array<Record<string, unknown>>>().notNull().default([]),
    teamAssignments: jsonb('team_assignments').$type<Array<Record<string, unknown>>>().notNull().default([]),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.bookingCode)],
);

export const venueHallAllocations = pgTable(
  'venue_hall_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    reservationId: uuid('reservation_id').notNull(),
    hallId: uuid('hall_id').notNull(),
    eventRange: tstzrange('event_range').notNull(),
    blockedRange: tstzrange('blocked_range').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.reservationId, t.hallId)],
);

export const venueBookingHistory = pgTable('venue_booking_history', {
  id: bigserial('id', { mode: 'bigint' }).primaryKey(),
  tenantId: uuid('tenant_id').notNull(),
  reservationId: uuid('reservation_id').notNull(),
  action: text('action').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  actorUserId: uuid('actor_user_id'),
  reason: text('reason'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const venuePaymentMilestones = pgTable('venue_payment_milestones', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  reservationId: uuid('reservation_id').notNull(),
  sortOrder: integer('sort_order').notNull().default(1),
  title: text('title').notNull(),
  milestoneType: text('milestone_type').$type<'PERCENT' | 'FIXED'>().notNull(),
  percentBps: integer('percent_bps'),
  amountPaisa: bigint('amount_paisa', { mode: 'bigint' }).notNull(),
  dueDateAd: date('due_date_ad'),
  dueDateBs: char('due_date_bs', { length: 10 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const venueLaganDates = pgTable(
  'venue_lagan_dates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    dateBs: char('date_bs', { length: 10 }).notNull(),
    dateAd: date('date_ad').notNull(),
    label: text('label').notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.dateAd)],
);

export const venueInquiries = pgTable('venue_inquiries', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  customerId: uuid('customer_id'),
  interestedHallId: uuid('interested_hall_id'),
  contactName: text('contact_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  eventType: text('event_type').notNull(),
  stage: text('stage').$type<VenueInquiryStage>().notNull().default('INQUIRY'),
  source: text('source')
    .$type<'WALK_IN' | 'PHONE' | 'WEBSITE' | 'WHATSAPP' | 'REFERRAL' | 'SOCIAL'>()
    .notNull(),
  preferredDateBs: char('preferred_date_bs', { length: 10 }),
  preferredDateAd: date('preferred_date_ad'),
  altDatesJson: jsonb('alt_dates_json').$type<string[]>().notNull().default([]),
  preferredShift: text('preferred_shift'),
  estimatedGuests: integer('estimated_guests'),
  estimatedValuePaisa: bigint('estimated_value_paisa', { mode: 'bigint' }),
  budgetMinPaisa: bigint('budget_min_paisa', { mode: 'bigint' }),
  budgetMaxPaisa: bigint('budget_max_paisa', { mode: 'bigint' }),
  assignedTo: uuid('assigned_to'),
  nextFollowUpAt: timestamp('next_follow_up_at', { withTimezone: true }),
  siteVisitAt: timestamp('site_visit_at', { withTimezone: true }),
  lostReason: text('lost_reason'),
  notes: text('notes'),
  activityLog: jsonb('activity_log').$type<Array<Record<string, unknown>>>().notNull().default([]),
  convertedQuotationId: uuid('converted_quotation_id'),
  convertedReservationId: uuid('converted_reservation_id'),
  publicReference: text('public_reference'),
  idempotencyKey: text('idempotency_key'),
  selectedPackageId: uuid('selected_package_id'),
  selectedPackageVersionId: uuid('selected_package_version_id'),
  selectedAddonsJson: jsonb('selected_addons_json')
    .$type<Array<{ id: string; name: string; quantity?: number }>>()
    .notNull()
    .default([]),
  estimateSnapshot: jsonb('estimate_snapshot').$type<Record<string, unknown> | null>(),
  preferredContactMethod: text('preferred_contact_method'),
  privacyAcceptedAt: timestamp('privacy_accepted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const venueMenuItems = pgTable(
  'venue_menu_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    name: text('name').notNull(),
    category: text('category').$type<MenuItemCategory>().notNull(),
    description: text('description'),
    isVeg: boolean('is_veg').notNull().default(true),
    dietaryNotes: text('dietary_notes'),
    allergens: text('allergens'),
    estimatedCostPaisa: bigint('estimated_cost_paisa', { mode: 'bigint' }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const venuePackages = pgTable(
  'venue_packages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    code: text('code').notNull(),
    tier: text('tier').$type<'SILVER' | 'GOLD' | 'PLATINUM' | 'CUSTOM'>().notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    isPublic: boolean('is_public').notNull().default(true),
    publicSortOrder: integer('public_sort_order').notNull().default(0),
    publicConditions: text('public_conditions'),
    currentVersionNo: integer('current_version_no').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.code)],
);

export const venuePackageVersions = pgTable(
  'venue_package_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    packageId: uuid('package_id').notNull(),
    versionNo: integer('version_no').notNull(),
    perPlatePricePaisa: bigint('per_plate_price_paisa', { mode: 'bigint' }).notNull(),
    minGuests: integer('min_guests').notNull().default(50),
    includedMenuItemIds: jsonb('included_menu_item_ids').$type<string[]>().notNull().default([]),
    includedMenuSnapshot: jsonb('included_menu_snapshot')
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    allowedSubstitutions: text('allowed_substitutions'),
    includedServices: jsonb('included_services').$type<string[]>().notNull().default([]),
    surchargesJson: jsonb('surcharges_json').$type<Array<Record<string, unknown>>>().notNull().default([]),
    effectiveFrom: date('effective_from').notNull(),
    isPublic: boolean('is_public').notNull().default(true),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.packageId, t.versionNo)],
);

export const venueBeos = pgTable(
  'venue_beos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    reservationId: uuid('reservation_id').notNull(),
    beoNumber: text('beo_number').notNull(),
    versionNo: integer('version_no').notNull().default(1),
    status: text('status').$type<'DRAFT' | 'APPROVED' | 'SUPERSEDED'>().notNull().default('DRAFT'),
    guaranteedGuests: integer('guaranteed_guests').notNull().default(0),
    bufferGuests: integer('buffer_guests').notNull().default(0),
    vegCount: integer('veg_count').notNull().default(0),
    nonVegCount: integer('non_veg_count').notNull().default(0),
    menuSections: jsonb('menu_sections').$type<Array<Record<string, unknown>>>().notNull().default([]),
    foodPrepNotes: text('food_prep_notes'),
    dietaryNotes: text('dietary_notes'),
    decorationNotes: text('decoration_notes'),
    seatingArrangement: text('seating_arrangement'),
    serviceTimings: jsonb('service_timings').$type<Array<Record<string, unknown>>>().notNull().default([]),
    floorNotes: text('floor_notes'),
    managementNotes: text('management_notes'),
    operationalChecklist: jsonb('operational_checklist')
      .$type<Array<{ label: string; department: string; done: boolean }>>()
      .notNull()
      .default([]),
    specialRequirements: text('special_requirements'),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.beoNumber, t.versionNo)],
);

export const venueSettlements = pgTable(
  'venue_settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    reservationId: uuid('reservation_id').notNull(),
    status: text('status').$type<'DRAFT' | 'FINALIZED'>().notNull().default('DRAFT'),
    agreedBasePaisa: bigint('agreed_base_paisa', { mode: 'bigint' }).notNull().default(0n),
    minGuaranteeGuests: integer('min_guarantee_guests').notNull().default(0),
    actualGuests: integer('actual_guests').notNull().default(0),
    perPlateRatePaisa: bigint('per_plate_rate_paisa', { mode: 'bigint' }).notNull().default(0n),
    extraPlatesPaisa: bigint('extra_plates_paisa', { mode: 'bigint' }).notNull().default(0n),
    extraChargesJson: jsonb('extra_charges_json')
      .$type<Array<{ label: string; amountPaisa: string; category: string }>>()
      .notNull()
      .default([]),
    extraChargesTotalPaisa: bigint('extra_charges_total_paisa', { mode: 'bigint' }).notNull().default(0n),
    approvedDiscountPaisa: bigint('approved_discount_paisa', { mode: 'bigint' }).notNull().default(0n),
    grossSettlementPaisa: bigint('gross_settlement_paisa', { mode: 'bigint' }).notNull().default(0n),
    previouslyInvoicedPaisa: bigint('previously_invoiced_paisa', { mode: 'bigint' }).notNull().default(0n),
    deltaAmountPaisa: bigint('delta_amount_paisa', { mode: 'bigint' }).notNull().default(0n),
    generatedDocumentType: text('generated_document_type').$type<
      'INVOICE_DRAFT' | 'DEBIT_NOTE' | 'CREDIT_NOTE' | 'NONE'
    >(),
    generatedDocumentId: uuid('generated_document_id'),
    idempotencyKey: text('idempotency_key'),
    notes: text('notes'),
    approvedBy: uuid('approved_by'),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.reservationId)],
);

export const venueExpenseAllocations = pgTable(
  'venue_expense_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    expenseId: uuid('expense_id').notNull(),
    reservationId: uuid('reservation_id').notNull(),
    allocatedPaisa: bigint('allocated_paisa', { mode: 'bigint' }).notNull(),
    costBucket: text('cost_bucket').$type<'FOOD' | 'DECORATION' | 'STAFFING' | 'OTHER'>().notNull(),
    notes: text('notes'),
    allocatedBy: uuid('allocated_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.expenseId, t.reservationId)],
);

export const inAppNotifications = pgTable(
  'in_app_notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id'),
    category: text('category').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    href: text('href'),
    severity: text('severity').$type<'INFO' | 'WARNING' | 'URGENT'>().notNull().default('INFO'),
    dedupeKey: text('dedupe_key'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.dedupeKey)],
);

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    expiringHolds: boolean('expiring_holds').notNull().default(true),
    followUps: boolean('follow_ups').notNull().default(true),
    siteVisits: boolean('site_visits').notNull().default(true),
    upcomingEvents: boolean('upcoming_events').notNull().default(true),
    paymentMilestones: boolean('payment_milestones').notNull().default(true),
    pendingApprovals: boolean('pending_approvals').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.userId)],
);

export type GalleryCategory =
  | 'WEDDINGS'
  | 'RECEPTIONS'
  | 'HALL_INTERIORS'
  | 'GARDEN_EVENTS'
  | 'DECORATION'
  | 'FOOD'
  | 'CORPORATE';

export const venueWebsites = pgTable('venue_websites', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().unique(),
  customDomain: text('custom_domain').unique(),
  status: text('status').$type<'DRAFT' | 'PUBLISHED'>().notNull().default('DRAFT'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedBy: uuid('published_by'),
  noindex: boolean('noindex').notNull().default(true),
  draftConfig: jsonb('draft_config').$type<Record<string, unknown>>().notNull().default({}),
  publishedConfig: jsonb('published_config').$type<Record<string, unknown> | null>(),
  updatedBy: uuid('updated_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const venueGalleryItems = pgTable(
  'venue_gallery_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    category: text('category').$type<GalleryCategory>().notNull(),
    title: text('title').notNull(),
    caption: text('caption'),
    altText: text('alt_text').notNull(),
    imageUrl: text('image_url').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    isPublished: boolean('is_published').notNull().default(true),
    isFeatured: boolean('is_featured').notNull().default(false),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const venueMediaAssets = pgTable(
  'venue_media_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256Hex: char('sha256_hex', { length: 64 }).notNull(),
    isPublic: boolean('is_public').notNull().default(true),
    uploadedBy: uuid('uploaded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const publicRateLimits = pgTable('public_rate_limits', {
  scope: text('scope').notNull(),
  keyHash: char('key_hash', { length: 64 }).notNull(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  hitCount: integer('hit_count').notNull().default(1),
});
