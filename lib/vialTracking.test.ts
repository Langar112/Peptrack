import { describe, expect, it } from 'vitest';
import { calculateVialTracking } from './vialTracking';

const done = (dose = '250', unit = 'mcg') => ({ actualDose: dose, actualDoseUnit: unit, plannedDose: dose, plannedDoseUnit: unit });

describe('calculateVialTracking', () => {
  it('subtracts completed injections from the vial', () => {
    const t = calculateVialTracking({ vialAmount: '5', vialUnit: 'mg', desiredDose: '250', doseUnit: 'mcg' }, [done(), done()]);
    expect(t?.totalDoses).toBeCloseTo(20);
    expect(t?.remainingDoses).toBe(18);
    expect(t?.remainingAmount).toBeCloseTo(4.5);
    expect(t?.remainingAmountUnit).toBe('mg');
  });

  it('uses the actual dose taken when it differs from the plan', () => {
    const t = calculateVialTracking({ vialAmount: '10000', vialUnit: 'IU', desiredDose: '500', doseUnit: 'IU' }, [done('1000', 'IU')]);
    expect(t?.remainingDoses).toBe(18);
  });

  it('returns null when units cannot be compared', () => {
    expect(calculateVialTracking({ vialAmount: '5', vialUnit: 'mg', desiredDose: '5', doseUnit: 'IU' }, [])).toBeNull();
  });

  it('finds the run-out date and subtracts the reorder lead time', () => {
    // 1 mg vial, 250 mcg doses → 4 doses. 6 upcoming daily doses → 5th (index 4) is uncovered.
    const upcoming = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'].map((d) => `${d}T12:00:00.000Z`);
    const t = calculateVialTracking({ vialAmount: '1', vialUnit: 'mg', desiredDose: '250', doseUnit: 'mcg' }, [], upcoming, 3);
    expect(t?.remainingDoses).toBe(4);
    expect(t?.runOutDate).toBe('2026-03-05T12:00:00.000Z');
    expect(t?.reorderBy?.slice(0, 10)).toBe('2026-03-02');
  });

  it('has no run-out date when the vial covers the rest of the cycle', () => {
    const t = calculateVialTracking({ vialAmount: '5', vialUnit: 'mg', desiredDose: '250', doseUnit: 'mcg' }, [], ['2026-03-01T12:00:00Z']);
    expect(t?.runOutDate).toBeNull();
    expect(t?.reorderBy).toBeNull();
  });
});
