export type NumberGrouping = 'SOUTH_ASIA' | 'INTERNATIONAL';
export type TaxClass = 'TAXABLE_13' | 'EXEMPT' | 'NON_VAT';
export type InvoiceType = 'TAX_INVOICE' | 'PAN_BILL' | 'ABBREVIATED';
export type PricingMode = 'TAX_EXCLUSIVE' | 'TAX_INCLUSIVE';
export type DiscountType = 'FIXED' | 'PERCENT';
export type TaxPointMode =
  | 'FULL_AT_INVOICE'
  | 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED'
  | 'EXEMPT'
  | 'PAN_NON_VAT';

export const VAT_RATE_BPS = 1300; // 13.00%
const BPS_DENOMINATOR = 10000n;
const QTY_SCALE = 1000n; // milli-units (1.000 = 1000n)

/**
 * Parses an NPR decimal string or integer into exact integer paisa (BigInt).
 * Never uses floating-point arithmetic.
 */
export function nprToPaisa(input: string | bigint | number): bigint {
  if (typeof input === 'bigint') return input;
  const raw = typeof input === 'number' ? input.toFixed(2) : input.trim();
  const normalized = raw.replaceAll(',', '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new Error(`Invalid NPR amount: "${raw}"`);
  }
  const negative = normalized.startsWith('-');
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [rupeesPart = '0', paisaPart = ''] = unsigned.split('.');
  const paddedPaisa = paisaPart.padEnd(2, '0');
  const result = BigInt(rupeesPart) * 100n + BigInt(paddedPaisa);
  return negative ? -result : result;
}

/**
 * Parses a decimal quantity string (up to 3 fractional places) into exact milli-units (1.000 = 1000n).
 */
export function decimalQtyToMilli(input: string | bigint | number): bigint {
  if (typeof input === 'bigint') return input;
  const raw = typeof input === 'number' ? input.toFixed(3) : input.trim();
  const normalized = raw.replaceAll(',', '');
  if (!/^\d+(\.\d{1,3})?$/.test(normalized)) {
    throw new Error(`Invalid quantity: "${raw}"`);
  }
  const [whole = '0', frac = ''] = normalized.split('.');
  const milli = BigInt(whole) * QTY_SCALE + BigInt(frac.padEnd(3, '0'));
  if (milli <= 0n) {
    throw new Error('Quantity must be greater than zero');
  }
  return milli;
}

/**
 * Formats integer milli-units back to a clean decimal quantity string (e.g. 2500n -> "2.5", 400000n -> "400").
 */
export function milliToQtyString(milli: bigint): string {
  const whole = milli / QTY_SCALE;
  const rem = milli % QTY_SCALE;
  if (rem === 0n) return whole.toString();
  return `${whole.toString()}.${rem.toString().padStart(3, '0').replace(/0+$/, '')}`;
}

/**
 * Parses a percentage string (up to 2 decimal places, 0..100) into basis points (10.5% -> 1050n).
 */
export function percentToBps(input: string | number): bigint {
  const raw = typeof input === 'number' ? input.toFixed(2) : input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Invalid percentage: "${raw}"`);
  }
  const [whole = '0', frac = ''] = raw.split('.');
  const bps = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  if (bps < 0n || bps > BPS_DENOMINATOR) {
    throw new Error('Percentage must be between 0 and 100');
  }
  return bps;
}

export function paisaToPlainString(paisa: bigint): string {
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;
  const rupees = abs / 100n;
  const rem = abs % 100n;
  const formatted = `${rupees.toString()}.${rem.toString().padStart(2, '0')}`;
  return negative ? `-${formatted}` : formatted;
}

function groupSouthAsia(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const leading = digits.slice(0, -3);
  const groupedLeading = leading.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedLeading},${lastThree}`;
}

function groupInternational(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export interface FormatNprOptions {
  grouping?: NumberGrouping;
  includeSymbol?: boolean;
  showSign?: boolean;
}

export function formatNpr(paisa: bigint, options: FormatNprOptions = {}): string {
  const { grouping = 'SOUTH_ASIA', includeSymbol = false, showSign = false } = options;
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;
  const rupees = (abs / 100n).toString();
  const rem = (abs % 100n).toString().padStart(2, '0');
  const grouped = grouping === 'INTERNATIONAL' ? groupInternational(rupees) : groupSouthAsia(rupees);
  const sign = negative ? '-' : showSign && paisa > 0n ? '+' : '';
  const symbol = includeSymbol ? 'NPR ' : '';
  return `${sign}${symbol}${grouped}.${rem}`;
}

export function formatCompactNpr(paisa: bigint, grouping: NumberGrouping = 'SOUTH_ASIA'): string {
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;
  const rupees = abs / 100n;
  const sign = negative ? '-' : '';
  if (grouping === 'SOUTH_ASIA') {
    if (rupees >= 10000000n) {
      const val = (Number(rupees) / 10000000).toFixed(2).replace(/\.00$/, '');
      return `${sign}NPR ${val} Cr`;
    }
    if (rupees >= 100000n) {
      const val = (Number(rupees) / 100000).toFixed(2).replace(/\.00$/, '');
      return `${sign}NPR ${val} L`;
    }
  } else {
    if (rupees >= 1000000n) {
      const val = (Number(rupees) / 1000000).toFixed(2).replace(/\.00$/, '');
      return `${sign}NPR ${val}M`;
    }
    if (rupees >= 1000n) {
      const val = (Number(rupees) / 1000).toFixed(1).replace(/\.0$/, '');
      return `${sign}NPR ${val}K`;
    }
  }
  return formatNpr(paisa, { grouping, includeSymbol: true });
}

export function addPaisa(...values: bigint[]): bigint {
  return values.reduce((acc, v) => acc + v, 0n);
}

export function subPaisa(a: bigint, b: bigint): bigint {
  return a - b;
}

/**
 * Exact integer division with ROUND_HALF_UP for BigInt values.
 */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error('Denominator must be positive');
  }
  const negative = numerator < 0n;
  const absNum = negative ? -numerator : numerator;
  const quotient = absNum / denominator;
  const remainder = absNum % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

/**
 * Multiplies integer paisa by basis points (e.g., 1300 = 13%) using ROUND_HALF_UP.
 */
export function mulBpsRoundHalfUp(paisa: bigint, bps: number | bigint): bigint {
  return divRoundHalfUp(paisa * BigInt(bps), BPS_DENOMINATOR);
}

/**
 * Computes line subtotal from milli-quantity (1000 = 1.000) and rate in paisa.
 */
export function calcLineSubtotalPaisa(quantityMilli: bigint, ratePaisa: bigint): bigint {
  if (quantityMilli < 0n || ratePaisa < 0n) {
    throw new Error('Quantity and rate must be non-negative');
  }
  return divRoundHalfUp(quantityMilli * ratePaisa, QTY_SCALE);
}

export interface InvoiceLineInput {
  quantityMilli: bigint;
  ratePaisa: bigint;
  lineDiscountPaisa?: bigint;
  lineDiscountType?: DiscountType;
  lineDiscountValue?: bigint; // paisa for FIXED, basis points (0..10000) for PERCENT
  taxClass: TaxClass;
}

export interface CalculatedInvoiceLine {
  lineSubtotalPaisa: bigint;
  lineDiscountType: DiscountType;
  lineDiscountValue: bigint;
  lineDiscountPaisa: bigint;
  allocatedInvoiceDiscountPaisa: bigint;
  lineTaxablePaisa: bigint;
  lineExemptPaisa: bigint;
  effectiveTaxClass: TaxClass;
  taxRateBps: number;
  lineVatPaisa: bigint;
  lineTotalPaisa: bigint;
}

export interface InvoiceCalculationInput {
  lines: InvoiceLineInput[];
  pricingMode?: PricingMode;
  invoiceDiscountPaisa?: bigint;
  invoiceDiscountType?: DiscountType;
  invoiceDiscountValue?: bigint; // paisa for FIXED, basis points (0..10000) for PERCENT
  invoiceType: InvoiceType;
  vatRegistered: boolean;
  taxPointMode?: TaxPointMode;
  priorTaxedAdvanceBasePaisa?: bigint;
  priorTaxedAdvanceVatPaisa?: bigint;
  allocatedAdvancePaisa?: bigint;
  vatRateBps?: number;
}

export interface InvoiceCalculationResult {
  pricingMode: PricingMode;
  lines: CalculatedInvoiceLine[];
  subtotalPaisa: bigint;
  invoiceDiscountType: DiscountType;
  invoiceDiscountValue: bigint;
  invoiceDiscountPaisa: bigint;
  discountPaisa: bigint; // total line + invoice discounts
  taxablePaisa: bigint;
  exemptPaisa: bigint;
  grossVatPaisa: bigint;
  priorTaxedAdvanceBasePaisa: bigint;
  priorTaxedAdvanceVatPaisa: bigint;
  vatPaisa: bigint;
  grandTotalPaisa: bigint;
  allocatedAdvancePaisa: bigint;
  balanceDuePaisa: bigint;
  overpaymentPaisa: bigint;
}

/**
 * Deterministic invoice tax & rounding calculator in integer paisa.
 * Server-side authoritative: PAN_BILL or vatRegistered=false always forces 0 VAT.
 * Supports TAX_EXCLUSIVE and TAX_INCLUSIVE pricing, FIXED and PERCENT discounts,
 * fractional quantities (milli-units), mixed taxable/exempt lines, previously taxed
 * advances, and overpayment calculation.
 */
export function calculateInvoiceTotals(input: InvoiceCalculationInput): InvoiceCalculationResult {
  const {
    lines,
    pricingMode = 'TAX_EXCLUSIVE',
    invoiceDiscountPaisa: rawInvDiscPaisa,
    invoiceDiscountType = 'FIXED',
    invoiceDiscountValue = rawInvDiscPaisa ?? 0n,
    invoiceType,
    vatRegistered,
    taxPointMode = vatRegistered && invoiceType !== 'PAN_BILL' ? 'FULL_AT_INVOICE' : 'PAN_NON_VAT',
    priorTaxedAdvanceBasePaisa = 0n,
    priorTaxedAdvanceVatPaisa = 0n,
    allocatedAdvancePaisa = 0n,
    vatRateBps = VAT_RATE_BPS,
  } = input;

  if (invoiceDiscountValue < 0n) {
    throw new Error('Invoice discount cannot be negative');
  }
  if (invoiceDiscountType === 'PERCENT' && invoiceDiscountValue > BPS_DENOMINATOR) {
    throw new Error('Invoice discount percentage cannot exceed 100%');
  }

  const allowVat = vatRegistered && invoiceType !== 'PAN_BILL' && taxPointMode !== 'PAN_NON_VAT';

  const baseLines = lines.map((line) => {
    const subtotal = calcLineSubtotalPaisa(line.quantityMilli, line.ratePaisa);
    const lType: DiscountType = line.lineDiscountType ?? 'FIXED';
    const lVal: bigint = line.lineDiscountValue ?? line.lineDiscountPaisa ?? 0n;
    if (lVal < 0n) {
      throw new Error('Line discount cannot be negative');
    }
    if (lType === 'PERCENT' && lVal > BPS_DENOMINATOR) {
      throw new Error('Line discount percentage cannot exceed 100%');
    }
    const lineDisc = lType === 'PERCENT' ? mulBpsRoundHalfUp(subtotal, lVal) : lVal;
    if (lineDisc > subtotal) {
      throw new Error('Line discount must be between 0 and line subtotal');
    }
    const netBeforeInvoiceDisc = subtotal - lineDisc;
    return {
      subtotal,
      lineDiscType: lType,
      lineDiscValue: lVal,
      lineDisc,
      netBeforeInvoiceDisc,
      taxClass: allowVat ? line.taxClass : ('NON_VAT' as TaxClass),
    };
  });

  const subtotalPaisa = baseLines.reduce((sum, l) => sum + l.subtotal, 0n);
  const totalLineDiscount = baseLines.reduce((sum, l) => sum + l.lineDisc, 0n);
  const netBeforeInvoiceDiscTotal = baseLines.reduce((sum, l) => sum + l.netBeforeInvoiceDisc, 0n);

  const invoiceDiscountPaisa =
    invoiceDiscountType === 'PERCENT'
      ? mulBpsRoundHalfUp(netBeforeInvoiceDiscTotal, invoiceDiscountValue)
      : invoiceDiscountValue;

  if (invoiceDiscountPaisa > netBeforeInvoiceDiscTotal) {
    throw new Error('Invoice discount cannot exceed net subtotal');
  }

  // Proportional invoice discount allocation with deterministic remainder on largest line
  const allocatedDiscounts: bigint[] = baseLines.map(() => 0n);
  if (invoiceDiscountPaisa > 0n && netBeforeInvoiceDiscTotal > 0n) {
    let allocatedSum = 0n;
    let largestIdx = 0;
    let largestVal = -1n;

    baseLines.forEach((l, idx) => {
      const share = divRoundHalfUp(invoiceDiscountPaisa * l.netBeforeInvoiceDisc, netBeforeInvoiceDiscTotal);
      allocatedDiscounts[idx] = share;
      allocatedSum += share;
      if (l.netBeforeInvoiceDisc > largestVal) {
        largestVal = l.netBeforeInvoiceDisc;
        largestIdx = idx;
      }
    });

    const remainder = invoiceDiscountPaisa - allocatedSum;
    if (remainder !== 0n) {
      allocatedDiscounts[largestIdx] = (allocatedDiscounts[largestIdx] ?? 0n) + remainder;
    }
  }

  let taxablePaisa = 0n;
  let exemptPaisa = 0n;
  let grossVatPaisa = 0n;

  const computedLines: CalculatedInvoiceLine[] = baseLines.map((l, idx) => {
    const allocDisc = allocatedDiscounts[idx] ?? 0n;
    const netAfterAllDisc = l.netBeforeInvoiceDisc - allocDisc;
    const isTaxable = allowVat && l.taxClass === 'TAXABLE_13';
    const rateBps = isTaxable ? vatRateBps : 0;

    let lineTaxablePaisa = 0n;
    let lineExemptPaisa = 0n;
    let lineVatPaisa = 0n;

    if (isTaxable) {
      if (pricingMode === 'TAX_INCLUSIVE') {
        lineTaxablePaisa = divRoundHalfUp(
          netAfterAllDisc * BPS_DENOMINATOR,
          BPS_DENOMINATOR + BigInt(vatRateBps),
        );
        lineVatPaisa = netAfterAllDisc - lineTaxablePaisa;
      } else {
        lineTaxablePaisa = netAfterAllDisc;
      }
    } else {
      lineExemptPaisa = netAfterAllDisc;
    }

    taxablePaisa += lineTaxablePaisa;
    exemptPaisa += lineExemptPaisa;
    grossVatPaisa += lineVatPaisa;

    return {
      lineSubtotalPaisa: l.subtotal,
      lineDiscountType: l.lineDiscType,
      lineDiscountValue: l.lineDiscValue,
      lineDiscountPaisa: l.lineDisc,
      allocatedInvoiceDiscountPaisa: allocDisc,
      lineTaxablePaisa,
      lineExemptPaisa,
      effectiveTaxClass: l.taxClass,
      taxRateBps: rateBps,
      lineVatPaisa,
      lineTotalPaisa: netAfterAllDisc,
    };
  });

  if (pricingMode === 'TAX_EXCLUSIVE') {
    // Compute VAT on total taxable base so invoice-level rounding matches statutory expectation
    grossVatPaisa = allowVat ? mulBpsRoundHalfUp(taxablePaisa, vatRateBps) : 0n;

    if (grossVatPaisa > 0n && taxablePaisa > 0n) {
      let vatSum = 0n;
      let largestTaxableIdx = -1;
      let largestTaxableVal = -1n;

      computedLines.forEach((cl, idx) => {
        if (cl.lineTaxablePaisa > 0n) {
          const lineVat = mulBpsRoundHalfUp(cl.lineTaxablePaisa, cl.taxRateBps);
          cl.lineVatPaisa = lineVat;
          vatSum += lineVat;
          if (cl.lineTaxablePaisa > largestTaxableVal) {
            largestTaxableVal = cl.lineTaxablePaisa;
            largestTaxableIdx = idx;
          }
        }
      });

      const vatRem = grossVatPaisa - vatSum;
      if (vatRem !== 0n && largestTaxableIdx >= 0) {
        const target = computedLines[largestTaxableIdx];
        if (target) {
          target.lineVatPaisa += vatRem;
        }
      }
    }
  }

  for (const cl of computedLines) {
    cl.lineTotalPaisa = cl.lineTaxablePaisa + cl.lineExemptPaisa + cl.lineVatPaisa;
  }

  const effectivePriorBase =
    taxPointMode === 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED' ? priorTaxedAdvanceBasePaisa : 0n;
  const effectivePriorVat =
    taxPointMode === 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED' ? priorTaxedAdvanceVatPaisa : 0n;

  const netVatPaisa = grossVatPaisa - effectivePriorVat;
  const grandTotalPaisa = taxablePaisa + exemptPaisa + grossVatPaisa;
  const rawBalance =
    taxPointMode === 'VAT_ON_ADVANCE_ALREADY_ACCOUNTED'
      ? taxablePaisa - effectivePriorBase + exemptPaisa + netVatPaisa
      : grandTotalPaisa - allocatedAdvancePaisa;

  const balanceDuePaisa = rawBalance > 0n ? rawBalance : 0n;
  const overpaymentPaisa = rawBalance < 0n ? -rawBalance : 0n;

  return {
    pricingMode,
    lines: computedLines,
    subtotalPaisa,
    invoiceDiscountType,
    invoiceDiscountValue,
    invoiceDiscountPaisa,
    discountPaisa: totalLineDiscount + invoiceDiscountPaisa,
    taxablePaisa,
    exemptPaisa,
    grossVatPaisa,
    priorTaxedAdvanceBasePaisa: effectivePriorBase,
    priorTaxedAdvanceVatPaisa: effectivePriorVat,
    vatPaisa: netVatPaisa,
    grandTotalPaisa,
    allocatedAdvancePaisa,
    balanceDuePaisa,
    overpaymentPaisa,
  };
}
