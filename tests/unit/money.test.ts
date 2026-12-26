import { describe, expect, it } from 'vitest';
import {
  calculateInvoiceTotals,
  decimalQtyToMilli,
  formatNpr,
  milliToQtyString,
  mulBpsRoundHalfUp,
  nprToPaisa,
  percentToBps,
} from '@/lib/money';

describe('money & tax calculations (integer paisa)', () => {
  it('formats South Asian grouping by default and supports International grouping', () => {
    expect(formatNpr(12000000n)).toBe('1,20,000.00');
    expect(formatNpr(56500000n, { includeSymbol: true })).toBe('NPR 5,65,000.00');
    expect(formatNpr(1234567800n)).toBe('1,23,45,678.00');
    expect(formatNpr(12000000n, { grouping: 'INTERNATIONAL' })).toBe('120,000.00');
    expect(formatNpr(56500000n, { grouping: 'INTERNATIONAL', includeSymbol: true })).toBe('NPR 565,000.00');
    expect(formatNpr(-1000000n)).toBe('-10,000.00');
  });

  it('parses NPR strings, fractional quantities, and percentages accurately', () => {
    expect(nprToPaisa('5,10,000.00')).toBe(51000000n);
    expect(nprToPaisa('1200.5')).toBe(120050n);
    expect(nprToPaisa('-10000')).toBe(-1000000n);
    expect(decimalQtyToMilli('2.375')).toBe(2375n);
    expect(decimalQtyToMilli('400')).toBe(400000n);
    expect(milliToQtyString(2500n)).toBe('2.5');
    expect(milliToQtyString(400000n)).toBe('400');
    expect(percentToBps('10.5')).toBe(1050n);
  });

  it('Fixture A: Section 15 full tax on final invoice (510k -> 445k)', () => {
    const res = calculateInvoiceTotals({
      invoiceType: 'TAX_INVOICE',
      vatRegistered: true,
      taxPointMode: 'FULL_AT_INVOICE',
      invoiceDiscountPaisa: 1000000n, // NPR 10,000.00
      allocatedAdvancePaisa: 12000000n, // NPR 120,000.00
      lines: [
        { quantityMilli: 400000n, ratePaisa: 120000n, taxClass: 'TAXABLE_13' }, // 480,000
        { quantityMilli: 1000n, ratePaisa: 2500000n, taxClass: 'TAXABLE_13' }, // 25,000
        { quantityMilli: 1000n, ratePaisa: 500000n, taxClass: 'TAXABLE_13' }, // 5,000
      ],
    });

    expect(res.subtotalPaisa).toBe(51000000n);
    expect(res.discountPaisa).toBe(1000000n);
    expect(res.taxablePaisa).toBe(50000000n);
    expect(res.vatPaisa).toBe(6500000n);
    expect(res.grandTotalPaisa).toBe(56500000n);
    expect(res.balanceDuePaisa).toBe(44500000n);
    expect(res.overpaymentPaisa).toBe(0n);
  });

  it('Fixture B: VAT already accounted on advance tax invoice (zero double taxation)', () => {
    const res = calculateInvoiceTotals({
      invoiceType: 'TAX_INVOICE',
      vatRegistered: true,
      taxPointMode: 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED',
      invoiceDiscountPaisa: 1000000n,
      priorTaxedAdvanceBasePaisa: 10619469n, // NPR 106,194.69
      priorTaxedAdvanceVatPaisa: 1380531n, // NPR 13,805.31
      lines: [
        { quantityMilli: 400000n, ratePaisa: 120000n, taxClass: 'TAXABLE_13' },
        { quantityMilli: 1000n, ratePaisa: 2500000n, taxClass: 'TAXABLE_13' },
        { quantityMilli: 1000n, ratePaisa: 500000n, taxClass: 'TAXABLE_13' },
      ],
    });

    expect(res.grossVatPaisa).toBe(6500000n);
    expect(res.vatPaisa).toBe(5119469n);
    expect(res.vatPaisa + res.priorTaxedAdvanceVatPaisa).toBe(6500000n);
    expect(res.balanceDuePaisa).toBe(44500000n);
  });

  it('Fixture C: PAN-only bill enforces 0 VAT server-side even if client passes TAXABLE_13', () => {
    const res = calculateInvoiceTotals({
      invoiceType: 'PAN_BILL',
      vatRegistered: false,
      invoiceDiscountPaisa: 500000n,
      lines: [{ quantityMilli: 1000n, ratePaisa: 10000000n, taxClass: 'TAXABLE_13' }],
    });

    expect(res.taxablePaisa).toBe(0n);
    expect(res.exemptPaisa).toBe(9500000n);
    expect(res.vatPaisa).toBe(0n);
    expect(res.grandTotalPaisa).toBe(9500000n);
  });

  it('Fixture D: ROUND_HALF_UP exact paisa rounding for 13% VAT', () => {
    expect(mulBpsRoundHalfUp(10005n, 1300)).toBe(1301n);
    expect(mulBpsRoundHalfUp(10004n, 1300)).toBe(1301n);
    expect(mulBpsRoundHalfUp(10003n, 1300)).toBe(1300n);
  });

  it('supports mixed taxable & exempt lines with proportional invoice discount allocation', () => {
    const res = calculateInvoiceTotals({
      invoiceType: 'TAX_INVOICE',
      vatRegistered: true,
      invoiceDiscountType: 'FIXED',
      invoiceDiscountValue: 300000n, // NPR 3,000.00 across 30,000 (10% each)
      lines: [
        { quantityMilli: 1000n, ratePaisa: 2000000n, taxClass: 'TAXABLE_13' }, // 20,000 -> -2,000 = 18,000 taxable
        { quantityMilli: 1000n, ratePaisa: 1000000n, taxClass: 'EXEMPT' }, // 10,000 -> -1,000 = 9,000 exempt
      ],
    });
    expect(res.taxablePaisa).toBe(1800000n);
    expect(res.exemptPaisa).toBe(900000n);
    expect(res.vatPaisa).toBe(234000n); // 13% of 18,000 = 2,340
    expect(res.grandTotalPaisa).toBe(2934000n);
  });

  it('supports TAX_INCLUSIVE pricing where taxable + VAT equals gross line total', () => {
    const res = calculateInvoiceTotals({
      invoiceType: 'TAX_INVOICE',
      vatRegistered: true,
      pricingMode: 'TAX_INCLUSIVE',
      lines: [{ quantityMilli: 1000n, ratePaisa: 11300000n, taxClass: 'TAXABLE_13' }], // NPR 1,13,000 inclusive
    });
    expect(res.taxablePaisa).toBe(10000000n); // NPR 1,00,000
    expect(res.vatPaisa).toBe(1300000n); // NPR 13,000
    expect(res.grandTotalPaisa).toBe(11300000n);
  });

  it('supports percentage line and invoice discounts plus fractional quantities', () => {
    const res = calculateInvoiceTotals({
      invoiceType: 'TAX_INVOICE',
      vatRegistered: true,
      invoiceDiscountType: 'PERCENT',
      invoiceDiscountValue: 1000n, // 10%
      lines: [
        {
          quantityMilli: 2500n, // 2.5 units
          ratePaisa: 400000n, // NPR 4,000 -> 10,000 subtotal
          lineDiscountType: 'PERCENT',
          lineDiscountValue: 1000n, // 10% -> -1,000 -> 9,000 net
          taxClass: 'TAXABLE_13',
        },
      ],
    });
    expect(res.subtotalPaisa).toBe(1000000n);
    expect(res.invoiceDiscountPaisa).toBe(90000n); // 10% of 9,000 = 900
    expect(res.discountPaisa).toBe(190000n); // 1,000 line + 900 invoice
    expect(res.taxablePaisa).toBe(810000n);
    expect(res.vatPaisa).toBe(105300n);
    expect(res.grandTotalPaisa).toBe(915300n);
  });

  it('reports overpayment separately without negative balance due', () => {
    const res = calculateInvoiceTotals({
      invoiceType: 'TAX_INVOICE',
      vatRegistered: true,
      allocatedAdvancePaisa: 1500000n, // NPR 15,000 paid on NPR 11,300 bill
      lines: [{ quantityMilli: 1000n, ratePaisa: 1000000n, taxClass: 'TAXABLE_13' }],
    });
    expect(res.grandTotalPaisa).toBe(1130000n);
    expect(res.balanceDuePaisa).toBe(0n);
    expect(res.overpaymentPaisa).toBe(370000n);
  });
});
