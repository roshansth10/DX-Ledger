import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  bigint,
  char,
  date,
  jsonb,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    code: text('code'),
    name: text('name').notNull(),
    customerType: text('customer_type')
      .$type<'INDIVIDUAL' | 'BUSINESS'>()
      .notNull()
      .default('INDIVIDUAL'),
    panVatNumber: text('pan_vat_number'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    creditLimitPaisa: bigint('credit_limit_paisa', { mode: 'bigint' }).notNull().default(0n),
    defaultPaymentTermsDays: integer('default_payment_terms_days').notNull().default(15),
    openingBalancePaisa: bigint('opening_balance_paisa', { mode: 'bigint' }).notNull().default(0n),
    openingBalanceDate: date('opening_balance_date'),
    openingBalanceNote: text('opening_balance_note'),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const catalogItems = pgTable(
  'catalog_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    sku: text('sku'),
    name: text('name').notNull(),
    category: text('category').notNull().default('General'),
    itemType: text('item_type')
      .$type<'PRODUCT' | 'SERVICE' | 'PACKAGE' | 'ADDON'>()
      .notNull()
      .default('SERVICE'),
    unit: text('unit').notNull().default('Unit'),
    sellingPricePaisa: bigint('selling_price_paisa', { mode: 'bigint' }).notNull().default(0n),
    purchaseCostPaisa: bigint('purchase_cost_paisa', { mode: 'bigint' }),
    pricingMethod: text('pricing_method')
      .$type<'FIXED' | 'PER_GUEST' | 'PER_PLATE' | 'PER_HOUR' | 'PER_QUANTITY' | 'CUSTOM'>()
      .notNull()
      .default('FIXED'),
    isVenueAddon: boolean('is_venue_addon').notNull().default(false),
    isPublicAddon: boolean('is_public_addon').notNull().default(false),
    publicDescription: text('public_description'),
    taxClass: text('tax_class').$type<'TAXABLE_13' | 'EXEMPT' | 'NON_VAT'>().notNull().default('TAXABLE_13'),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const quotations = pgTable(
  'quotations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    fiscalYearId: uuid('fiscal_year_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    quoteNumber: text('quote_number').notNull(),
    status: text('status')
      .$type<'DRAFT' | 'SENT' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CONVERTED'>()
      .notNull()
      .default('DRAFT'),
    pricingMode: text('pricing_mode')
      .$type<'TAX_EXCLUSIVE' | 'TAX_INCLUSIVE'>()
      .notNull()
      .default('TAX_EXCLUSIVE'),
    quoteDateBs: char('quote_date_bs', { length: 10 }).notNull(),
    quoteDateAd: date('quote_date_ad').notNull(),
    validUntilAd: date('valid_until_ad'),
    invoiceDiscountType: text('invoice_discount_type')
      .$type<'FIXED' | 'PERCENT'>()
      .notNull()
      .default('FIXED'),
    invoiceDiscountValue: bigint('invoice_discount_value', { mode: 'bigint' }).notNull().default(0n),
    subtotalPaisa: bigint('subtotal_paisa', { mode: 'bigint' }).notNull(),
    discountPaisa: bigint('discount_paisa', { mode: 'bigint' }).notNull().default(0n),
    taxablePaisa: bigint('taxable_paisa', { mode: 'bigint' }).notNull(),
    exemptPaisa: bigint('exempt_paisa', { mode: 'bigint' }).notNull().default(0n),
    vatPaisa: bigint('vat_paisa', { mode: 'bigint' }).notNull().default(0n),
    grandTotalPaisa: bigint('grand_total_paisa', { mode: 'bigint' }).notNull(),
    terms: text('terms'),
    notes: text('notes'),
    venueMetadata: jsonb('venue_metadata').$type<Record<string, unknown> | null>(),
    reservationId: uuid('reservation_id'),
    inquiryId: uuid('inquiry_id'),
    convertedInvoiceId: uuid('converted_invoice_id').unique(),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.quoteNumber)],
);

export const quotationItems = pgTable('quotation_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  quotationId: uuid('quotation_id').notNull(),
  catalogItemId: uuid('catalog_item_id'),
  sortOrder: integer('sort_order').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  unit: text('unit').notNull().default('Unit'),
  quantityMilli: bigint('quantity_milli', { mode: 'bigint' }).notNull(),
  ratePaisa: bigint('rate_paisa', { mode: 'bigint' }).notNull(),
  lineDiscountType: text('line_discount_type')
    .$type<'FIXED' | 'PERCENT'>()
    .notNull()
    .default('FIXED'),
  lineDiscountValue: bigint('line_discount_value', { mode: 'bigint' }).notNull().default(0n),
  lineDiscountPaisa: bigint('line_discount_paisa', { mode: 'bigint' }).notNull().default(0n),
  taxClass: text('tax_class').$type<'TAXABLE_13' | 'EXEMPT' | 'NON_VAT'>().notNull(),
  lineSubtotalPaisa: bigint('line_subtotal_paisa', { mode: 'bigint' }).notNull(),
  lineVatPaisa: bigint('line_vat_paisa', { mode: 'bigint' }).notNull(),
  lineTotalPaisa: bigint('line_total_paisa', { mode: 'bigint' }).notNull(),
});

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    fiscalYearId: uuid('fiscal_year_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    status: text('status').$type<'DRAFT' | 'ISSUED'>().notNull().default('DRAFT'),
    complianceMode: text('compliance_mode')
      .$type<'DEMO' | 'INTERNAL' | 'IRD_LIVE'>()
      .notNull()
      .default('DEMO'),
    invoiceType: text('invoice_type')
      .$type<'TAX_INVOICE' | 'PAN_BILL' | 'ABBREVIATED'>()
      .notNull(),
    pricingMode: text('pricing_mode')
      .$type<'TAX_EXCLUSIVE' | 'TAX_INCLUSIVE'>()
      .notNull()
      .default('TAX_EXCLUSIVE'),
    taxPointMode: text('tax_point_mode')
      .$type<'FULL_AT_INVOICE' | 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED' | 'EXEMPT' | 'PAN_NON_VAT'>()
      .notNull(),
    seriesCode: text('series_code'),
    sequenceNumber: bigint('sequence_number', { mode: 'bigint' }),
    invoiceNumber: text('invoice_number'),
    invoiceDateBs: char('invoice_date_bs', { length: 10 }).notNull(),
    invoiceDateAd: date('invoice_date_ad').notNull(),
    dueDateAd: date('due_date_ad'),
    paymentTerms: text('payment_terms'),
    referenceCode: text('reference_code'),
    sourceQuotationId: uuid('source_quotation_id'),
    notes: text('notes'),
    reservationId: uuid('reservation_id'),
    invoiceDiscountType: text('invoice_discount_type')
      .$type<'FIXED' | 'PERCENT'>()
      .notNull()
      .default('FIXED'),
    invoiceDiscountValue: bigint('invoice_discount_value', { mode: 'bigint' }).notNull().default(0n),
    subtotalPaisa: bigint('subtotal_paisa', { mode: 'bigint' }).notNull(),
    discountPaisa: bigint('discount_paisa', { mode: 'bigint' }).notNull().default(0n),
    taxablePaisa: bigint('taxable_paisa', { mode: 'bigint' }).notNull(),
    exemptPaisa: bigint('exempt_paisa', { mode: 'bigint' }).notNull().default(0n),
    vatPaisa: bigint('vat_paisa', { mode: 'bigint' }).notNull().default(0n),
    priorTaxedAdvanceBasePaisa: bigint('prior_taxed_advance_base_paisa', { mode: 'bigint' })
      .notNull()
      .default(0n),
    priorTaxedAdvanceVatPaisa: bigint('prior_taxed_advance_vat_paisa', { mode: 'bigint' })
      .notNull()
      .default(0n),
    grandTotalPaisa: bigint('grand_total_paisa', { mode: 'bigint' }).notNull(),
    amountInWords: text('amount_in_words').notNull(),
    buyerSnapshot: jsonb('buyer_snapshot').$type<Record<string, unknown>>().notNull(),
    sellerSnapshot: jsonb('seller_snapshot').$type<Record<string, unknown>>().notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    issuedBy: uuid('issued_by'),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const invoiceItems = pgTable('invoice_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  invoiceId: uuid('invoice_id').notNull(),
  catalogItemId: uuid('catalog_item_id'),
  sortOrder: integer('sort_order').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  unit: text('unit').notNull().default('Unit'),
  quantityMilli: bigint('quantity_milli', { mode: 'bigint' }).notNull(),
  ratePaisa: bigint('rate_paisa', { mode: 'bigint' }).notNull(),
  lineDiscountType: text('line_discount_type')
    .$type<'FIXED' | 'PERCENT'>()
    .notNull()
    .default('FIXED'),
  lineDiscountValue: bigint('line_discount_value', { mode: 'bigint' }).notNull().default(0n),
  lineDiscountPaisa: bigint('line_discount_paisa', { mode: 'bigint' }).notNull().default(0n),
  allocatedInvoiceDiscountPaisa: bigint('allocated_invoice_discount_paisa', { mode: 'bigint' })
    .notNull()
    .default(0n),
  taxClass: text('tax_class').$type<'TAXABLE_13' | 'EXEMPT' | 'NON_VAT'>().notNull(),
  taxRateBps: integer('tax_rate_bps').notNull(),
  lineSubtotalPaisa: bigint('line_subtotal_paisa', { mode: 'bigint' }).notNull(),
  lineTaxablePaisa: bigint('line_taxable_paisa', { mode: 'bigint' }).notNull(),
  lineVatPaisa: bigint('line_vat_paisa', { mode: 'bigint' }).notNull(),
  lineTotalPaisa: bigint('line_total_paisa', { mode: 'bigint' }).notNull(),
});

export const creditNotes = pgTable(
  'credit_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    fiscalYearId: uuid('fiscal_year_id').notNull(),
    originalInvoiceId: uuid('original_invoice_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    status: text('status').$type<'DRAFT' | 'ISSUED'>().notNull().default('DRAFT'),
    complianceMode: text('compliance_mode')
      .$type<'DEMO' | 'INTERNAL' | 'IRD_LIVE'>()
      .notNull()
      .default('DEMO'),
    seriesCode: text('series_code'),
    sequenceNumber: bigint('sequence_number', { mode: 'bigint' }),
    noteNumber: text('note_number'),
    noteDateBs: char('note_date_bs', { length: 10 }).notNull(),
    noteDateAd: date('note_date_ad').notNull(),
    reason: text('reason').notNull(),
    subtotalPaisa: bigint('subtotal_paisa', { mode: 'bigint' }).notNull(),
    taxablePaisa: bigint('taxable_paisa', { mode: 'bigint' }).notNull(),
    exemptPaisa: bigint('exempt_paisa', { mode: 'bigint' }).notNull().default(0n),
    vatPaisa: bigint('vat_paisa', { mode: 'bigint' }).notNull().default(0n),
    grandTotalPaisa: bigint('grand_total_paisa', { mode: 'bigint' }).notNull(),
    amountInWords: text('amount_in_words').notNull(),
    approvedBy: uuid('approved_by'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    issuedBy: uuid('issued_by'),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const creditNoteItems = pgTable('credit_note_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  creditNoteId: uuid('credit_note_id').notNull(),
  sortOrder: integer('sort_order').notNull(),
  title: text('title').notNull(),
  unit: text('unit').notNull().default('Unit'),
  quantityMilli: bigint('quantity_milli', { mode: 'bigint' }).notNull(),
  ratePaisa: bigint('rate_paisa', { mode: 'bigint' }).notNull(),
  taxClass: text('tax_class').$type<'TAXABLE_13' | 'EXEMPT' | 'NON_VAT'>().notNull(),
  taxRateBps: integer('tax_rate_bps').notNull(),
  lineSubtotalPaisa: bigint('line_subtotal_paisa', { mode: 'bigint' }).notNull(),
  lineVatPaisa: bigint('line_vat_paisa', { mode: 'bigint' }).notNull(),
  lineTotalPaisa: bigint('line_total_paisa', { mode: 'bigint' }).notNull(),
});

export const debitNotes = pgTable(
  'debit_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    fiscalYearId: uuid('fiscal_year_id').notNull(),
    originalInvoiceId: uuid('original_invoice_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    status: text('status').$type<'DRAFT' | 'ISSUED'>().notNull().default('DRAFT'),
    complianceMode: text('compliance_mode')
      .$type<'DEMO' | 'INTERNAL' | 'IRD_LIVE'>()
      .notNull()
      .default('DEMO'),
    seriesCode: text('series_code'),
    sequenceNumber: bigint('sequence_number', { mode: 'bigint' }),
    noteNumber: text('note_number'),
    noteDateBs: char('note_date_bs', { length: 10 }).notNull(),
    noteDateAd: date('note_date_ad').notNull(),
    reason: text('reason').notNull(),
    subtotalPaisa: bigint('subtotal_paisa', { mode: 'bigint' }).notNull(),
    taxablePaisa: bigint('taxable_paisa', { mode: 'bigint' }).notNull(),
    exemptPaisa: bigint('exempt_paisa', { mode: 'bigint' }).notNull().default(0n),
    vatPaisa: bigint('vat_paisa', { mode: 'bigint' }).notNull().default(0n),
    grandTotalPaisa: bigint('grand_total_paisa', { mode: 'bigint' }).notNull(),
    amountInWords: text('amount_in_words').notNull(),
    approvedBy: uuid('approved_by'),
    issuedAt: timestamp('issued_at', { withTimezone: true }),
    issuedBy: uuid('issued_by'),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const debitNoteItems = pgTable('debit_note_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  debitNoteId: uuid('debit_note_id').notNull(),
  sortOrder: integer('sort_order').notNull(),
  title: text('title').notNull(),
  unit: text('unit').notNull().default('Unit'),
  quantityMilli: bigint('quantity_milli', { mode: 'bigint' }).notNull(),
  ratePaisa: bigint('rate_paisa', { mode: 'bigint' }).notNull(),
  taxClass: text('tax_class').$type<'TAXABLE_13' | 'EXEMPT' | 'NON_VAT'>().notNull(),
  taxRateBps: integer('tax_rate_bps').notNull(),
  lineSubtotalPaisa: bigint('line_subtotal_paisa', { mode: 'bigint' }).notNull(),
  lineVatPaisa: bigint('line_vat_paisa', { mode: 'bigint' }).notNull(),
  lineTotalPaisa: bigint('line_total_paisa', { mode: 'bigint' }).notNull(),
});

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    fiscalYearId: uuid('fiscal_year_id').notNull(),
    customerId: uuid('customer_id').notNull(),
    receiptNumber: text('receipt_number').notNull(),
    ledgerType: text('ledger_type')
      .$type<'RECEIVABLE_PAYMENT' | 'CUSTOMER_ADVANCE' | 'SECURITY_DEPOSIT' | 'REFUND'>()
      .notNull(),
    method: text('method')
      .$type<'CASH' | 'BANK_TRANSFER' | 'FONEPAY_QR' | 'ESEWA' | 'KHALTI' | 'CARD' | 'CHEQUE' | 'OTHER'>()
      .notNull(),
    otherMethodLabel: text('other_method_label'),
    amountPaisa: bigint('amount_paisa', { mode: 'bigint' }).notNull(),
    taxAlreadyAccounted: boolean('tax_already_accounted').notNull().default(false),
    taxBasePaisa: bigint('tax_base_paisa', { mode: 'bigint' }).notNull().default(0n),
    taxVatPaisa: bigint('tax_vat_paisa', { mode: 'bigint' }).notNull().default(0n),
    paymentDateBs: char('payment_date_bs', { length: 10 }).notNull(),
    paymentDateAd: date('payment_date_ad').notNull(),
    referenceNo: text('reference_no'),
    bankName: text('bank_name'),
    chequeNo: text('cheque_no'),
    chequeDate: date('cheque_date'),
    chequeStatus: text('cheque_status').$type<'PENDING' | 'CLEARED' | 'BOUNCED'>(),
    reservationId: uuid('reservation_id'),
    idempotencyKey: text('idempotency_key'),
    notes: text('notes'),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversalReason: text('reversal_reason'),
    reversedBy: uuid('reversed_by'),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.receiptNumber)],
);

export const paymentAllocations = pgTable('payment_allocations', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  paymentId: uuid('payment_id').notNull(),
  invoiceId: uuid('invoice_id').notNull(),
  allocatedPaisa: bigint('allocated_paisa', { mode: 'bigint' }).notNull(),
  allocatedAt: timestamp('allocated_at', { withTimezone: true }).notNull().defaultNow(),
  allocatedBy: uuid('allocated_by').notNull(),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  reversalReason: text('reversal_reason'),
});

export const vendors = pgTable(
  'vendors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    code: text('code'),
    name: text('name').notNull(),
    contactPerson: text('contact_person'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    panVatNumber: text('pan_vat_number'),
    paymentTermsDays: integer('payment_terms_days').notNull().default(15),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

export const purchases = pgTable(
  'purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    fiscalYearId: uuid('fiscal_year_id').notNull(),
    vendorId: uuid('vendor_id').notNull(),
    supplierInvoiceNo: text('supplier_invoice_no').notNull(),
    purchaseDateBs: char('purchase_date_bs', { length: 10 }).notNull(),
    purchaseDateAd: date('purchase_date_ad').notNull(),
    dueDateAd: date('due_date_ad'),
    subtotalPaisa: bigint('subtotal_paisa', { mode: 'bigint' }).notNull(),
    taxablePaisa: bigint('taxable_paisa', { mode: 'bigint' }).notNull(),
    exemptPaisa: bigint('exempt_paisa', { mode: 'bigint' }).notNull().default(0n),
    vatPaisa: bigint('vat_paisa', { mode: 'bigint' }).notNull().default(0n),
    totalPaisa: bigint('total_paisa', { mode: 'bigint' }).notNull(),
    notes: text('notes'),
    attachmentPath: text('attachment_path'),
    recordedBy: uuid('recorded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.vendorId, t.supplierInvoiceNo)],
);

export const purchaseItems = pgTable('purchase_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  purchaseId: uuid('purchase_id').notNull(),
  sortOrder: integer('sort_order').notNull(),
  description: text('description').notNull(),
  unit: text('unit').notNull().default('Unit'),
  quantityMilli: bigint('quantity_milli', { mode: 'bigint' }).notNull(),
  ratePaisa: bigint('rate_paisa', { mode: 'bigint' }).notNull(),
  taxClass: text('tax_class').$type<'TAXABLE_13' | 'EXEMPT' | 'NON_VAT'>().notNull(),
  lineSubtotalPaisa: bigint('line_subtotal_paisa', { mode: 'bigint' }).notNull(),
  lineVatPaisa: bigint('line_vat_paisa', { mode: 'bigint' }).notNull(),
  lineTotalPaisa: bigint('line_total_paisa', { mode: 'bigint' }).notNull(),
});

export const vendorPayments = pgTable('vendor_payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  fiscalYearId: uuid('fiscal_year_id').notNull(),
  vendorId: uuid('vendor_id').notNull(),
  purchaseId: uuid('purchase_id'),
  voucherNumber: text('voucher_number').notNull(),
  amountPaisa: bigint('amount_paisa', { mode: 'bigint' }).notNull(),
  method: text('method')
    .$type<'CASH' | 'BANK_TRANSFER' | 'FONEPAY_QR' | 'ESEWA' | 'KHALTI' | 'CARD' | 'CHEQUE' | 'OTHER'>()
    .notNull(),
  paymentDateBs: char('payment_date_bs', { length: 10 }).notNull(),
  paymentDateAd: date('payment_date_ad').notNull(),
  referenceNo: text('reference_no'),
  notes: text('notes'),
  reversedAt: timestamp('reversed_at', { withTimezone: true }),
  reversalReason: text('reversal_reason'),
  recordedBy: uuid('recorded_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const expenseCategories = pgTable(
  'expense_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [unique().on(t.tenantId, t.id), unique().on(t.tenantId, t.code)],
);

export const expenses = pgTable('expenses', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull(),
  branchId: uuid('branch_id').notNull(),
  fiscalYearId: uuid('fiscal_year_id').notNull(),
  vendorId: uuid('vendor_id'),
  vendorName: text('vendor_name'),
  categoryId: uuid('category_id'),
  reservationId: uuid('reservation_id'),
  billNumber: text('bill_number'),
  expenseDateBs: char('expense_date_bs', { length: 10 }).notNull(),
  expenseDateAd: date('expense_date_ad').notNull(),
  dueDateAd: date('due_date_ad'),
  costCategory: text('cost_category')
    .$type<
      | 'FOOD'
      | 'FLOWERS'
      | 'DECORATION'
      | 'GAS_FUEL'
      | 'FREELANCE_WORKERS'
      | 'EVENT_STAFF'
      | 'SOUND_LIGHTING'
      | 'UTILITIES'
      | 'OVERHEAD'
      | 'OTHER'
    >()
    .notNull(),
  isDirectEventCost: boolean('is_direct_event_cost').notNull().default(false),
  approvalStatus: text('approval_status')
    .$type<'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED'>()
    .notNull()
    .default('APPROVED'),
  paymentStatus: text('payment_status')
    .$type<'UNPAID' | 'PARTIAL' | 'PAID'>()
    .notNull()
    .default('PAID'),
  subtotalPaisa: bigint('subtotal_paisa', { mode: 'bigint' }).notNull(),
  vatPaisa: bigint('vat_paisa', { mode: 'bigint' }).notNull().default(0n),
  totalPaisa: bigint('total_paisa', { mode: 'bigint' }).notNull(),
  paymentMethod: text('payment_method'),
  attachmentPath: text('attachment_path'),
  notes: text('notes'),
  recordedBy: uuid('recorded_by').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const daybookSessions = pgTable(
  'daybook_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    registerCode: text('register_code').notNull().default('MAIN'),
    businessDateBs: char('business_date_bs', { length: 10 }).notNull(),
    businessDateAd: date('business_date_ad').notNull(),
    openingCashPaisa: bigint('opening_cash_paisa', { mode: 'bigint' }).notNull().default(0n),
    cashSalesPaisa: bigint('cash_sales_paisa', { mode: 'bigint' }).notNull().default(0n),
    cashAdvancesPaisa: bigint('cash_advances_paisa', { mode: 'bigint' }).notNull().default(0n),
    otherCashInPaisa: bigint('other_cash_in_paisa', { mode: 'bigint' }).notNull().default(0n),
    cashExpensesPaisa: bigint('cash_expenses_paisa', { mode: 'bigint' }).notNull().default(0n),
    cashRefundsPaisa: bigint('cash_refunds_paisa', { mode: 'bigint' }).notNull().default(0n),
    vendorCashPaisa: bigint('vendor_cash_paisa', { mode: 'bigint' }).notNull().default(0n),
    expectedClosingPaisa: bigint('expected_closing_paisa', { mode: 'bigint' }).notNull().default(0n),
    actualClosingPaisa: bigint('actual_closing_paisa', { mode: 'bigint' }),
    variancePaisa: bigint('variance_paisa', { mode: 'bigint' }),
    status: text('status').$type<'OPEN' | 'CLOSED' | 'APPROVED'>().notNull().default('OPEN'),
    closedBy: uuid('closed_by'),
    approvedBy: uuid('approved_by'),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.tenantId, t.branchId, t.registerCode, t.businessDateAd)],
);
