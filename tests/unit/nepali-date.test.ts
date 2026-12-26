import { describe, expect, it } from 'vitest';
import {
  adToBs,
  bsToAd,
  formatAdIso,
  formatBsDisplay,
  formatBsIso,
  getFiscalYearBounds,
  getFiscalYearForInstant,
} from '@/lib/nepali-date';

describe('nepali-date (BS/AD conversion & Shrawan 1 fiscal year rollover)', () => {
  it('matches reference invoice dates exactly', () => {
    const invBs = adToBs('2026-12-26');
    expect(formatBsIso(invBs)).toBe('2083-09-11');
    expect(formatBsDisplay(invBs)).toBe('11 Poush 2083');

    const advBs = adToBs('2026-12-13');
    expect(formatBsIso(advBs)).toBe('2083-08-27');
    expect(formatBsDisplay(advBs)).toBe('27 Mangsir 2083');
  });

  it('round-trips AD -> BS -> AD across month and year boundaries', () => {
    const dates = [
      '2024-04-13',
      '2025-04-14',
      '2025-07-16',
      '2026-04-14',
      '2026-07-16',
      '2026-07-17',
      '2026-12-26',
      '2027-01-01',
      '2027-04-14',
    ];
    for (const d of dates) {
      const bs = adToBs(d);
      const back = formatAdIso(bsToAd(bs.year, bs.month, bs.day));
      expect(back).toBe(d);
    }
  });

  it('rolls over fiscal year strictly on Shrawan 1 in Asia/Kathmandu', () => {
    const bounds = getFiscalYearBounds('2083/84');
    // 1 second before Shrawan 1 00:00 +05:45 belongs to 2082/83
    const before = new Date(bounds.adStartAt.getTime() - 1000);
    expect(getFiscalYearForInstant(before)).toBe('2082/83');
    // Exact Shrawan 1 00:00 +05:45 belongs to 2083/84
    expect(getFiscalYearForInstant(bounds.adStartAt)).toBe('2083/84');
    // End of Ashadh 2084 belongs to 2083/84
    expect(getFiscalYearForInstant(new Date(bounds.adEndAt.getTime() - 1000))).toBe('2083/84');
    // Shrawan 1 2084 belongs to 2084/85
    expect(getFiscalYearForInstant(bounds.adEndAt)).toBe('2084/85');
  });
});
