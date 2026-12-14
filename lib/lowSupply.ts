/**
 * Low-supply alerts: which upcoming injections should also warn that the
 * current vial is running low. Pure date math on the user's own schedule.
 *
 *  - "3 weeks": the last dose that is at least 21 days before the vial runs out
 *  - "2 weeks": the last dose that is at least 14 days before it runs out
 *  - "last":    the final dose the vial covers
 *
 * Only applies when the vial runs out before the schedule does (runOutDate set).
 */

export type LowSupplyKind = '3w' | '2w' | 'last';
export type LowSupplyAlert = { kind: LowSupplyKind; scheduledAt: string };

const DAY = 24 * 60 * 60 * 1000;

function dayStart(iso: string): number {
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function lowSupplyAlerts(
  upcomingScheduledAt: string[],
  remainingDoses: number,
  runOutDate: string | null,
): LowSupplyAlert[] {
  if (!runOutDate || remainingDoses <= 0) return [];
  const covered = [...upcomingScheduledAt].sort().slice(0, remainingDoses);
  if (covered.length === 0) return [];

  const runOut = dayStart(runOutDate);
  const lastIdx = covered.length - 1;
  const used = new Set<number>([lastIdx]);
  const alerts: LowSupplyAlert[] = [];

  for (const [kind, days] of [['3w', 21], ['2w', 14]] as const) {
    let pick = -1;
    for (let i = 0; i < lastIdx; i++) {
      if (runOut - dayStart(covered[i]) >= days * DAY) pick = i;
    }
    if (pick >= 0 && !used.has(pick)) {
      used.add(pick);
      alerts.push({ kind, scheduledAt: covered[pick] });
    }
  }
  alerts.push({ kind: 'last', scheduledAt: covered[lastIdx] });
  return alerts;
}

/** "8 weeks", "1 week", "6 weeks, 3 days", "5 days" between two YYYY-MM-DD dates. */
export function durationLabel(startISO: string, endISO: string): string | null {
  const ms = dayStart(endISO + 'T00:00:00') - dayStart(startISO + 'T00:00:00');
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const days = Math.round(ms / DAY);
  const w = Math.floor(days / 7);
  const d = days % 7;
  const wk = w > 0 ? `${w} ${w === 1 ? 'week' : 'weeks'}` : '';
  const dy = d > 0 ? `${d} ${d === 1 ? 'day' : 'days'}` : '';
  return [wk, dy].filter(Boolean).join(', ');
}

/** Notification wording. Plain facts about the user's own vial — no dosing advice. */
export function lowSupplyMessage(kind: LowSupplyKind, cycleName: string): { title: string; body: string } {
  if (kind === 'last') {
    return {
      title: '🧪 Last dose in this vial',
      body: `${cycleName}: today's dose finishes your vial. Tap "I started a new vial" when you open the next one.`,
    };
  }
  return {
    title: '🧪 Vial running low',
    body: `${cycleName}: about ${kind === '3w' ? '3 weeks' : '2 weeks'} of doses left in this vial.`,
  };
}

/** Keep only the low-supply alerts the user has switched on. */
export function enabledLowSupplyAlerts(
  alerts: LowSupplyAlert[],
  on: { remindThreeWeeks: boolean; remindTwoWeeks: boolean; remindLastDose: boolean },
): LowSupplyAlert[] {
  return alerts.filter((a) =>
    a.kind === '3w' ? on.remindThreeWeeks : a.kind === '2w' ? on.remindTwoWeeks : on.remindLastDose,
  );
}
