/**
 * Pure schedule logic — turns a cycle + schedule rule into dated injection slots.
 * No React / storage dependencies so it can be unit tested in Node.
 */

export const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export type FrequencyType = 'daily' | 'specific_days' | 'times_per_week' | 'every_x_days';

export interface ScheduleCycleInput {
  startDate: string; // YYYY-MM-DD
  endDate: string | null;
  durationWeeks: number | null;
}

export interface ScheduleRuleInput {
  frequencyType: string;
  daysOfWeek?: string[] | null;
  intervalDays?: number | null;
  injectionsPerWeek?: number | null;
  injectionTimes?: string[] | null;
}

/** How far ahead events are generated for ongoing cycles. */
export const ONGOING_HORIZON_DAYS = 120;

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
}

export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Last day (inclusive) on which injections can be scheduled. */
export function cycleEndDate(cycle: ScheduleCycleInput, now: Date = new Date()): Date {
  if (cycle.endDate) {
    const end = parseLocalDate(cycle.endDate);
    end.setHours(23, 59, 59, 999);
    return end;
  }
  if (cycle.durationWeeks) {
    // An N-week cycle covers N*7 days starting on the start date.
    const end = parseLocalDate(cycle.startDate);
    end.setDate(end.getDate() + cycle.durationWeeks * 7 - 1);
    end.setHours(23, 59, 59, 999);
    return end;
  }
  const end = new Date(now);
  end.setDate(end.getDate() + ONGOING_HORIZON_DAYS);
  end.setHours(23, 59, 59, 999);
  return end;
}

/**
 * Returns every scheduled injection datetime between `fromDate` (inclusive,
 * clamped to the cycle start) and the cycle end (or `until`, whichever is first).
 * Times of "any" are stored at local midnight and treated as all-day.
 */
export function generateScheduleDates(
  cycle: ScheduleCycleInput,
  rule: ScheduleRuleInput,
  opts: { fromDate?: Date; until?: Date; now?: Date } = {},
): Date[] {
  const startDate = parseLocalDate(cycle.startDate);
  const effectiveStart = opts.fromDate && opts.fromDate > startDate ? new Date(opts.fromDate) : new Date(startDate);
  effectiveStart.setHours(0, 0, 0, 0);

  let endDate = cycleEndDate(cycle, opts.now);
  if (opts.until && opts.until < endDate) endDate = opts.until;

  const days: Date[] = [];
  const { frequencyType } = rule;

  if (frequencyType === 'daily') {
    for (let cur = new Date(effectiveStart); cur <= endDate; cur.setDate(cur.getDate() + 1)) {
      days.push(new Date(cur));
    }
  } else if (frequencyType === 'specific_days' || frequencyType === 'times_per_week') {
    const dayIndices = new Set((rule.daysOfWeek ?? []).map((d) => DAY_NAMES.indexOf(d.toLowerCase())));
    for (let cur = new Date(effectiveStart); cur <= endDate; cur.setDate(cur.getDate() + 1)) {
      if (dayIndices.has(cur.getDay())) days.push(new Date(cur));
    }
  } else if (frequencyType === 'every_x_days') {
    const interval = Math.max(1, rule.intervalDays ?? 1);
    const cur = new Date(startDate);
    if (cur < effectiveStart) {
      const daysSinceStart = Math.round((effectiveStart.getTime() - cur.getTime()) / 86_400_000);
      cur.setDate(cur.getDate() + Math.ceil(daysSinceStart / interval) * interval);
    }
    for (; cur <= endDate; cur.setDate(cur.getDate() + interval)) {
      days.push(new Date(cur));
    }
  }

  const times = rule.injectionTimes?.length ? rule.injectionTimes : ['any'];
  const result: Date[] = [];
  for (const day of days) {
    for (const time of times) {
      const at = new Date(day);
      if (time !== 'any') {
        const [h, m] = time.split(':').map(Number);
        at.setHours(h ?? 0, m ?? 0, 0, 0);
      }
      result.push(at);
    }
  }
  return result.sort((a, b) => a.getTime() - b.getTime());
}

export function describeSchedule(rule: ScheduleRuleInput | null): string {
  if (!rule) return 'Not set';
  const times = (rule.injectionTimes ?? []).filter((t) => t !== 'any');
  const time = times.length ? ` at ${times.join(', ')}` : '';
  const days = (rule.daysOfWeek ?? []).map((d) => d.charAt(0).toUpperCase() + d.slice(1, 3));
  if (rule.frequencyType === 'daily') return `Every day${time}`;
  if (rule.frequencyType === 'specific_days') return `${days.join(', ') || 'Specific days'}${time}`;
  if (rule.frequencyType === 'times_per_week') {
    return `${rule.injectionsPerWeek ?? days.length}x per week${days.length ? ` (${days.join(', ')})` : ''}${time}`;
  }
  if (rule.frequencyType === 'every_x_days') {
    const n = rule.intervalDays ?? 1;
    return n === 2 ? `Every other day${time}` : n === 1 ? `Every day${time}` : `Every ${n} days${time}`;
  }
  return `${rule.frequencyType}${time}`;
}
