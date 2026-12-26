import { describe, expect, it } from 'vitest';
import { paisaToNepaliWords } from '@/lib/amount-in-words';

describe('paisaToNepaliWords', () => {
  it('formats Nepali lakh/crore amounts accurately', () => {
    expect(paisaToNepaliWords(56500000n)).toBe('Five Lakh Sixty-Five Thousand Rupees Only');
    expect(paisaToNepaliWords(12000000n)).toBe('One Lakh Twenty Thousand Rupees Only');
    expect(paisaToNepaliWords(1000000000n)).toBe('One Crore Rupees Only');
    expect(paisaToNepaliWords(125050n)).toBe('One Thousand Two Hundred Fifty Rupees and Fifty Paisa Only');
    expect(paisaToNepaliWords(0n)).toBe('Zero Rupees Only');
  });
});
