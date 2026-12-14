import { toMcg } from './dosageCalc';
import { lowSupplyAlerts, type LowSupplyAlert } from './lowSupply';

/**
 * Vial math: how much is left in the current vial, how many doses that covers,
 * when it runs out against the schedule, and when to reorder.
 * Pure arithmetic on numbers the user entered — no dosing advice.
 */

type CycleVialInput = {
  vialAmount: string | number | null;
  vialUnit: string | null;
  desiredDose: string | number | null;
  doseUnit: string | null;
};

type CompletedInjectionInput = {
  actualDose: string | number | null;
  actualDoseUnit: string | null;
  plannedDose: string | number;
  plannedDoseUnit: string;
};

export type VialTracking = {
  totalDoses: number;
  usedDoses: number;
  remainingDoses: number;
  remainingAmount: number;
  remainingAmountUnit: string;
  /** Date of the first scheduled dose the current vial can't cover, or null if it lasts the cycle. */
  runOutDate: string | null;
  /** runOutDate minus the user's reorder lead time. */
  reorderBy: string | null;
  /** Doses that should also warn the vial is low (3 weeks out, 2 weeks out, last dose). */
  lowSupplyAlerts: LowSupplyAlert[];
};

function comparableAmount(amount: number, unit: string): number | null {
  if (unit === 'IU') return amount;
  if (unit === 'mg' || unit === 'mcg') return toMcg(amount, unit);
  return null;
}

function amountFromComparable(amount: number, unit: string): number {
  return unit === 'mg' ? amount / 1000 : amount;
}

export function calculateVialTracking(
  cycle: CycleVialInput,
  completedInjections: CompletedInjectionInput[],
  upcomingScheduledAt: string[] = [],
  reorderLeadDays = 7,
): VialTracking | null {
  const vialAmount = Number(cycle.vialAmount);
  const desiredDose = Number(cycle.desiredDose);
  const vialUnit = cycle.vialUnit ?? '';
  const doseUnit = cycle.doseUnit ?? '';

  if (!Number.isFinite(vialAmount) || vialAmount <= 0 || !Number.isFinite(desiredDose) || desiredDose <= 0) {
    return null;
  }
  if ((vialUnit === 'IU') !== (doseUnit === 'IU')) return null;

  const totalAmount = comparableAmount(vialAmount, vialUnit);
  const doseAmount = comparableAmount(desiredDose, doseUnit);
  if (totalAmount === null || doseAmount === null) return null;

  const usedAmount = completedInjections.reduce((sum, injection) => {
    const amount = Number(injection.actualDose ?? injection.plannedDose);
    const unit = injection.actualDoseUnit ?? injection.plannedDoseUnit;
    if (!Number.isFinite(amount) || amount <= 0) return sum;
    const comparable = comparableAmount(amount, unit);
    return comparable === null ? sum : sum + comparable;
  }, 0);

  const remainingAmount = Math.max(0, totalAmount - usedAmount);
  const remainingDoses = Math.max(0, Math.floor(remainingAmount / doseAmount + 1e-9));

  const upcoming = [...upcomingScheduledAt].sort();
  const runOut = upcoming[remainingDoses] ?? null;
  let reorderBy: string | null = null;
  if (runOut) {
    const d = new Date(runOut);
    d.setDate(d.getDate() - Math.max(0, reorderLeadDays));
    reorderBy = d.toISOString();
  }

  return {
    totalDoses: totalAmount / doseAmount,
    usedDoses: usedAmount / doseAmount,
    remainingDoses,
    remainingAmount: amountFromComparable(remainingAmount, vialUnit),
    remainingAmountUnit: vialUnit,
    runOutDate: runOut,
    reorderBy,
    lowSupplyAlerts: lowSupplyAlerts(upcoming, remainingDoses, runOut),
  };
}
