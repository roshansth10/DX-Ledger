/**
 * Deterministic Bikram Sambat (BS) <-> Gregorian (AD) converter and
 * Nepal Fiscal Year engine (Shrawan 1 rollover in Asia/Kathmandu, UTC+05:45).
 *
 * Lookup table covers BS 2000–2099 (12 month lengths: Baisakh..Chaitra).
 * Reference epoch: 2000-01-01 BS == 1943-04-14 AD.
 */

export const NEPAL_TIMEZONE = 'Asia/Kathmandu';
export const NEPAL_OFFSET_MINUTES = 5 * 60 + 45; // +05:45
export const NEPAL_OFFSET_MS = NEPAL_OFFSET_MINUTES * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const BS_MONTH_NAMES = [
  'Baisakh',
  'Jestha',
  'Ashadh',
  'Shrawan',
  'Bhadra',
  'Ashwin',
  'Kartik',
  'Mangsir',
  'Poush',
  'Magh',
  'Falgun',
  'Chaitra',
] as const;

const AD_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

// Month lengths [Baisakh..Chaitra] for BS 2000..2099 (standard Nepali Patro dataset)
const BS_MONTH_DAYS: Readonly<Record<number, readonly number[]>> = {
  2000: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2001: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2002: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2003: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2004: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2005: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2006: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2007: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2008: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2009: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2010: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2011: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2012: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2013: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2014: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2015: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2016: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2017: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2018: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2019: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2020: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2021: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2022: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2023: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2024: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2025: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2026: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2027: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2028: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2029: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2030: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2031: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2032: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2033: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2034: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2035: [30, 32, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2036: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2037: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2038: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2039: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2040: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2041: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2042: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2043: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2044: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2045: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2046: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2047: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2048: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2049: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2050: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2051: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2052: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2053: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2054: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2055: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2056: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2057: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2058: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2059: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2060: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2061: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2062: [30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31],
  2063: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2064: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2065: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2066: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2067: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2068: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2069: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2084: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2085: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2086: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2087: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2088: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2089: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2090: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2091: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2092: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2093: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2094: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2095: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2096: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2097: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2098: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2099: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
};

// Epoch: 2000-01-01 BS == 1943-04-14 AD (UTC midnight)
const EPOCH_BS_YEAR = 2000;
const EPOCH_AD_UTC_MS = Date.UTC(1943, 3, 14);

export interface BsDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..32
}

export interface AdDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export function getDaysInBsMonth(year: number, month: number): number {
  const row = BS_MONTH_DAYS[year];
  if (!row || month < 1 || month > 12) {
    throw new Error(`BS date out of supported range: ${year}-${month}`);
  }
  const days = row[month - 1];
  if (!days) {
    throw new Error(`Missing BS month data: ${year}-${month}`);
  }
  return days;
}

export function getDaysInBsYear(year: number): number {
  const row = BS_MONTH_DAYS[year];
  if (!row) throw new Error(`BS year out of supported range: ${year}`);
  return row.reduce((sum, d) => sum + d, 0);
}

/**
 * Extracts AD calendar Y-M-D in Asia/Kathmandu timezone from a UTC instant.
 */
export function getNepalAdParts(instant: Date): AdDateParts {
  const shifted = new Date(instant.getTime() + NEPAL_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export function parseAdDateString(dateStr: string): AdDateParts {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) throw new Error(`Invalid AD date string: ${dateStr}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

export function formatAdIso(parts: AdDateParts): string {
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function formatBsIso(bs: BsDate): string {
  return `${bs.year}-${String(bs.month).padStart(2, '0')}-${String(bs.day).padStart(2, '0')}`;
}

export function formatBsDisplay(bs: BsDate): string {
  const monthName = BS_MONTH_NAMES[bs.month - 1] ?? '';
  return `${bs.day} ${monthName} ${bs.year}`;
}

export function formatAdDisplay(parts: AdDateParts): string {
  const monthName = AD_MONTH_SHORT[parts.month - 1] ?? '';
  return `${parts.day} ${monthName} ${parts.year}`;
}

export function adToBs(input: Date | string): BsDate {
  const parts = typeof input === 'string' ? parseAdDateString(input) : getNepalAdParts(input);
  const targetUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
  let remainingDays = Math.round((targetUtc - EPOCH_AD_UTC_MS) / MS_PER_DAY);
  if (remainingDays < 0) {
    throw new Error(`AD date before BS 2000-01-01 is not supported: ${formatAdIso(parts)}`);
  }

  let year = EPOCH_BS_YEAR;
  while (BS_MONTH_DAYS[year]) {
    const yearDays = getDaysInBsYear(year);
    if (remainingDays < yearDays) break;
    remainingDays -= yearDays;
    year += 1;
  }

  if (!BS_MONTH_DAYS[year]) {
    throw new Error(`AD date beyond BS 2099 is not supported: ${formatAdIso(parts)}`);
  }

  let month = 1;
  while (month <= 12) {
    const mDays = getDaysInBsMonth(year, month);
    if (remainingDays < mDays) break;
    remainingDays -= mDays;
    month += 1;
  }

  return { year, month, day: remainingDays + 1 };
}

export function bsToAd(year: number, month: number, day: number): AdDateParts {
  const maxDay = getDaysInBsMonth(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Invalid BS day ${day} for ${year}-${month} (max ${maxDay})`);
  }

  let totalDays = 0;
  for (let y = EPOCH_BS_YEAR; y < year; y++) {
    totalDays += getDaysInBsYear(y);
  }
  for (let m = 1; m < month; m++) {
    totalDays += getDaysInBsMonth(year, m);
  }
  totalDays += day - 1;

  const d = new Date(EPOCH_AD_UTC_MS + totalDays * MS_PER_DAY);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Returns the UTC timestamp for 00:00:00 Asia/Kathmandu on the given AD date.
 */
export function nepalStartOfDayUtc(ad: AdDateParts): Date {
  return new Date(Date.UTC(ad.year, ad.month - 1, ad.day) - NEPAL_OFFSET_MS);
}

/**
 * Returns the Nepal Fiscal Year code (e.g., "2083/84") for any UTC instant,
 * evaluating Shrawan 1 rollover strictly in Asia/Kathmandu timezone.
 */
export function getFiscalYearCodeForBs(bs: BsDate): string {
  const startYear = bs.month >= 4 ? bs.year : bs.year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}/${endShort}`;
}

export function getFiscalYearForInstant(instant: Date): string {
  return getFiscalYearCodeForBs(adToBs(instant));
}

export interface FiscalYearBounds {
  code: string;
  bsStartDate: string;
  bsEndDate: string;
  adStartAt: Date; // inclusive (Shrawan 1 00:00 +05:45)
  adEndAt: Date; // exclusive (next Shrawan 1 00:00 +05:45)
}

export function getFiscalYearBounds(fyCode: string): FiscalYearBounds {
  const m = /^(\d{4})\/(\d{2})$/.exec(fyCode.trim());
  if (!m) throw new Error(`Invalid fiscal year code: ${fyCode}`);
  const startYear = Number(m[1]);
  const endYear = startYear + 1;
  const endAshadhDays = getDaysInBsMonth(endYear, 3);
  const startAd = bsToAd(startYear, 4, 1);
  const nextStartAd = bsToAd(endYear, 4, 1);

  return {
    code: `${startYear}/${String(endYear % 100).padStart(2, '0')}`,
    bsStartDate: `${startYear}-04-01`,
    bsEndDate: `${endYear}-03-${String(endAshadhDays).padStart(2, '0')}`,
    adStartAt: nepalStartOfDayUtc(startAd),
    adEndAt: nepalStartOfDayUtc(nextStartAd),
  };
}

export function formatDualDate(input: Date | string): { bs: string; ad: string; bsIso: string; adIso: string } {
  const parts = typeof input === 'string' ? parseAdDateString(input) : getNepalAdParts(input);
  const bs = adToBs(formatAdIso(parts));
  return {
    bs: formatBsDisplay(bs),
    ad: formatAdDisplay(parts),
    bsIso: formatBsIso(bs),
    adIso: formatAdIso(parts),
  };
}
