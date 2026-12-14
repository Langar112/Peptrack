import { describe, expect, it } from 'vitest';
import { cycleEndDate, describeSchedule, generateScheduleDates, toLocalDateString } from './schedule';

const cycle = (o: Partial<{ startDate: string; endDate: string | null; durationWeeks: number | null }> = {}) => ({
  startDate: '2026-01-05', // a Monday
  endDate: null,
  durationWeeks: 4,
  ...o,
});
const days = (dates: Date[]) => dates.map(toLocalDateString);

describe('generateScheduleDates', () => {
  it('daily for 4 weeks = exactly 28 injections', () => {
    const d = generateScheduleDates(cycle(), { frequencyType: 'daily' });
    expect(d).toHaveLength(28);
    expect(toLocalDateString(d[0])).toBe('2026-01-05');
    expect(toLocalDateString(d[27])).toBe('2026-02-01');
  });

  it('honours an explicit end date (inclusive)', () => {
    const d = generateScheduleDates(cycle({ endDate: '2026-01-07', durationWeeks: null }), { frequencyType: 'daily' });
    expect(days(d)).toEqual(['2026-01-05', '2026-01-06', '2026-01-07']);
  });

  it('specific days only lands on those weekdays', () => {
    const d = generateScheduleDates(cycle({ durationWeeks: 1 }), { frequencyType: 'specific_days', daysOfWeek: ['monday', 'thursday'] });
    expect(days(d)).toEqual(['2026-01-05', '2026-01-08']);
  });

  it('every X days stays on the original rhythm when regenerating mid-cycle', () => {
    const d = generateScheduleDates(cycle({ durationWeeks: 2 }), { frequencyType: 'every_x_days', intervalDays: 3 }, { fromDate: new Date(2026, 0, 9) });
    // start Jan 5 → 5, 8, 11, 14, 17 ; from Jan 9 → 11, 14, 17
    expect(days(d)).toEqual(['2026-01-11', '2026-01-14', '2026-01-17']);
  });

  it('creates one injection per time of day', () => {
    const d = generateScheduleDates(cycle({ durationWeeks: null, endDate: '2026-01-05' }), { frequencyType: 'daily', injectionTimes: ['08:00', '20:30'] });
    expect(d.map((x) => `${x.getHours()}:${x.getMinutes()}`)).toEqual(['8:0', '20:30']);
  });

  it('ongoing cycles stop at the generation horizon', () => {
    const now = new Date(2026, 0, 5);
    const end = cycleEndDate({ startDate: '2026-01-05', endDate: null, durationWeeks: null }, now);
    expect(Math.round((end.getTime() - now.getTime()) / 86_400_000)).toBe(121);
  });
});

describe('describeSchedule', () => {
  it('reads naturally', () => {
    expect(describeSchedule({ frequencyType: 'daily', injectionTimes: ['any'] })).toBe('Every day');
    expect(describeSchedule({ frequencyType: 'every_x_days', intervalDays: 3, injectionTimes: ['08:00'] })).toBe('Every 3 days at 08:00');
    expect(describeSchedule({ frequencyType: 'specific_days', daysOfWeek: ['monday', 'friday'] })).toBe('Mon, Fri');
    expect(describeSchedule({ frequencyType: 'every_x_days', intervalDays: 2 })).toBe('Every other day');
  });
});
