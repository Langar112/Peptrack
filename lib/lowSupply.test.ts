import { describe, expect, it } from 'vitest';
import { durationLabel, enabledLowSupplyAlerts, lowSupplyAlerts, lowSupplyMessage } from './lowSupply';

const at = (d: string) => `${d}T08:00:00.000`;

describe('lowSupplyAlerts', () => {
  it('weekly doses: alerts 3 weeks out, 2 weeks out, and on the last dose', () => {
    // Doses Jan 1..Feb 19 weekly; vial covers 6 doses, runs out on the 7th (Feb 12)
    const doses = ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22', '2027-01-29', '2027-02-05', '2027-02-12', '2027-02-19'].map(at);
    const alerts = lowSupplyAlerts(doses, 6, doses[6]);
    expect(alerts).toEqual([
      { kind: '3w', scheduledAt: at('2027-01-22') },
      { kind: '2w', scheduledAt: at('2027-01-29') },
      { kind: 'last', scheduledAt: at('2027-02-05') },
    ]);
  });

  it('daily doses pick the exact day 21 and 14 days before run-out', () => {
    const doses = Array.from({ length: 40 }, (_, i) => at(new Date(2027, 0, 1 + i).toISOString().slice(0, 10)));
    const alerts = lowSupplyAlerts(doses, 30, doses[30]);
    expect(alerts.map((a) => a.scheduledAt.slice(0, 10))).toEqual([
      doses[9].slice(0, 10), doses[16].slice(0, 10), doses[29].slice(0, 10),
    ]);
  });

  it('skips week alerts the vial can no longer reach, keeps the last-dose alert', () => {
    const doses = ['2027-01-01', '2027-01-08', '2027-01-15', '2027-01-22'].map(at);
    const alerts = lowSupplyAlerts(doses, 2, doses[2]);
    expect(alerts).toEqual([{ kind: '2w', scheduledAt: at('2027-01-01') }, { kind: 'last', scheduledAt: at('2027-01-08') }]);
  });

  it('never sends two alerts for the same dose', () => {
    // Every 10 days: the same dose would satisfy both 3w and 2w rules
    const doses = ['2027-01-01', '2027-01-11', '2027-01-21', '2027-01-31', '2027-02-10'].map(at);
    const alerts = lowSupplyAlerts(doses, 4, doses[4]);
    const dates = alerts.map((a) => a.scheduledAt);
    expect(new Set(dates).size).toBe(dates.length);
    expect(alerts.at(-1)).toEqual({ kind: 'last', scheduledAt: at('2027-01-31') });
  });

  it('no alerts when the vial outlasts the schedule', () => {
    expect(lowSupplyAlerts([at('2027-01-01')], 5, null)).toEqual([]);
  });
});

describe('durationLabel', () => {
  it('formats weeks and days', () => {
    expect(durationLabel('2027-01-01', '2027-02-26')).toBe('8 weeks');
    expect(durationLabel('2027-01-01', '2027-01-08')).toBe('1 week');
    expect(durationLabel('2027-01-01', '2027-01-25')).toBe('3 weeks, 3 days');
    expect(durationLabel('2027-01-01', '2027-01-02')).toBe('1 day');
    expect(durationLabel('2027-01-05', '2027-01-01')).toBeNull();
  });
});

describe('lowSupplyMessage', () => {
  it('words each alert plainly', () => {
    expect(lowSupplyMessage('3w', 'BPC-157').body).toBe('BPC-157: about 3 weeks of doses left in this vial.');
    expect(lowSupplyMessage('2w', 'TRT').body).toContain('about 2 weeks');
    expect(lowSupplyMessage('last', 'TRT').title).toBe('🧪 Last dose in this vial');
  });
});

describe('enabledLowSupplyAlerts', () => {
  const all = [
    { kind: '3w' as const, scheduledAt: 'a' },
    { kind: '2w' as const, scheduledAt: 'b' },
    { kind: 'last' as const, scheduledAt: 'c' },
  ];
  it('keeps only the alerts switched on', () => {
    expect(enabledLowSupplyAlerts(all, { remindThreeWeeks: true, remindTwoWeeks: true, remindLastDose: true })).toHaveLength(3);
    expect(enabledLowSupplyAlerts(all, { remindThreeWeeks: false, remindTwoWeeks: true, remindLastDose: false }).map((a) => a.kind)).toEqual(['2w']);
    expect(enabledLowSupplyAlerts(all, { remindThreeWeeks: false, remindTwoWeeks: false, remindLastDose: false })).toEqual([]);
  });
});
