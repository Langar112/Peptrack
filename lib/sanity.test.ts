import { describe, expect, it } from 'vitest';
import { sanityWarnings } from './sanity';

describe('sanityWarnings', () => {
  it('passes normal numbers', () => {
    expect(sanityWarnings({ vialAmount: 5, vialUnit: 'mg', bacWaterMl: 2, desiredDose: 250, doseUnit: 'mcg', syringeUnits: 10, syringeCapacityUnits: 100 })).toEqual([]);
  });
  it('flags a 5000 mg vial (the competitor screenshot typo)', () => {
    expect(sanityWarnings({ vialAmount: 5000, vialUnit: 'mg' })[0]).toMatch(/Did you mean 5 mg/);
  });
  it('flags a dose bigger than the vial', () => {
    expect(sanityWarnings({ vialAmount: 5, vialUnit: 'mg', desiredDose: 10, doseUnit: 'mg' })).toHaveLength(1);
  });
  it('flags a draw that overflows the syringe', () => {
    expect(sanityWarnings({ syringeUnits: 75, syringeCapacityUnits: 50 })[0]).toMatch(/won't fit/);
  });
  it('flags too much water', () => {
    expect(sanityWarnings({ bacWaterMl: 30 })).toHaveLength(1);
  });
});
