const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n] ?? '';
  const ten = Math.floor(n / 10);
  const one = n % 10;
  return one === 0 ? (TENS[ten] ?? '') : `${TENS[ten] ?? ''}-${ONES[one] ?? ''}`;
}

function threeDigitWords(n: number): string {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundred > 0) parts.push(`${ONES[hundred] ?? ''} Hundred`);
  if (rest > 0) parts.push(twoDigitWords(rest));
  return parts.join(' ');
}

function integerToNepaliWords(n: bigint): string {
  if (n === 0n) return 'Zero';
  let remaining = n;
  const parts: string[] = [];

  const arab = remaining / 1000000000n;
  remaining %= 1000000000n;
  if (arab > 0n) {
    parts.push(`${integerToNepaliWords(arab)} Arab`);
  }

  const crore = remaining / 10000000n;
  remaining %= 10000000n;
  if (crore > 0n) {
    parts.push(`${twoDigitWords(Number(crore))} Crore`);
  }

  const lakh = remaining / 100000n;
  remaining %= 100000n;
  if (lakh > 0n) {
    parts.push(`${twoDigitWords(Number(lakh))} Lakh`);
  }

  const thousand = remaining / 1000n;
  remaining %= 1000n;
  if (thousand > 0n) {
    parts.push(`${twoDigitWords(Number(thousand))} Thousand`);
  }

  if (remaining > 0n) {
    parts.push(threeDigitWords(Number(remaining)));
  }

  return parts.join(' ').trim();
}

/**
 * Converts integer paisa (BigInt) to Nepali-friendly words (Arab/Crore/Lakh/Thousand).
 * Example: 56500000n -> "Five Lakh Sixty-Five Thousand Rupees Only"
 */
export function paisaToNepaliWords(paisa: bigint): string {
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;
  const rupees = abs / 100n;
  const remPaisa = Number(abs % 100n);

  const prefix = negative ? 'Minus ' : '';
  const rupeeLabel = rupees === 1n ? 'Rupee' : 'Rupees';

  if (rupees === 0n && remPaisa === 0) {
    return 'Zero Rupees Only';
  }

  const parts: string[] = [];
  if (rupees > 0n) {
    parts.push(`${integerToNepaliWords(rupees)} ${rupeeLabel}`);
  }
  if (remPaisa > 0) {
    parts.push(`${twoDigitWords(remPaisa)} Paisa`);
  }

  return `${prefix}${parts.join(' and ')} Only`;
}
