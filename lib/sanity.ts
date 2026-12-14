/**
 * Catches likely typos in what the user entered (e.g. "5000 mg" for a 5 mg vial).
 * Warnings only — the user can always continue. No dosing advice: we only flag
 * numbers that are physically impossible or far outside typical vial labels.
 */
import { toMcg } from './dosageCalc';

export interface SanityInput {
  vialAmount?: number;
  vialUnit?: string;
  bacWaterMl?: number;
  desiredDose?: number;
  doseUnit?: string;
  syringeUnits?: number;
  syringeCapacityUnits?: number; // 100 for a 1 mL U-100 syringe, 50 for 0.5 mL
}

const ok = (n?: number): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

export function sanityWarnings(i: SanityInput): string[] {
  const w: string[] = [];
  const massUnits = (u?: string) => u === 'mg' || u === 'mcg';

  if (ok(i.vialAmount) && i.vialUnit === 'mg' && i.vialAmount > 100) {
    w.push(`${i.vialAmount} mg is a lot for one vial — most are labelled 2–60 mg. Did you mean ${i.vialAmount / 1000} mg (or mcg)?`);
  }
  if (ok(i.vialAmount) && i.vialUnit === 'mcg' && i.vialAmount < 100) {
    w.push(`${i.vialAmount} mcg is very small for a vial. Did you mean ${i.vialAmount} mg?`);
  }
  if (ok(i.bacWaterMl) && i.bacWaterMl > 10) {
    w.push(`${i.bacWaterMl} mL of water is more than most vials hold. Double-check it.`);
  }
  if (ok(i.vialAmount) && ok(i.desiredDose) && massUnits(i.vialUnit) && massUnits(i.doseUnit)) {
    const vial = toMcg(i.vialAmount, i.vialUnit as 'mg' | 'mcg');
    const dose = toMcg(i.desiredDose, i.doseUnit as 'mg' | 'mcg');
    if (dose !== null && vial !== null && dose > vial) {
      w.push(`Each dose (${i.desiredDose} ${i.doseUnit}) is more than the whole vial (${i.vialAmount} ${i.vialUnit}). Check the units.`);
    }
  }
  if (ok(i.vialAmount) && ok(i.desiredDose) && i.vialUnit === 'IU' && i.doseUnit === 'IU' && i.desiredDose > i.vialAmount) {
    w.push(`Each dose (${i.desiredDose} IU) is more than the whole vial (${i.vialAmount} IU).`);
  }
  if (ok(i.syringeUnits) && ok(i.syringeCapacityUnits) && i.syringeUnits > i.syringeCapacityUnits) {
    w.push(`${i.syringeUnits} units won't fit in a ${i.syringeCapacityUnits}-unit syringe.`);
  }
  return w;
}
