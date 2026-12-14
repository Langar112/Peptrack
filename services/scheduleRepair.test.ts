import { beforeEach, expect, it } from 'vitest';
import * as db from './localDb';
import { toLocalDateString } from '@/lib/schedule';

function mem() { const m = new Map<string, string>(); return { m, getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); }, removeItem: async (k: string) => { m.delete(k); } }; }
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return toLocalDateString(d); };

it('repairs a schedule saved with both "any time" and 8:00 (older builds)', async () => {
  const store = mem();
  db.__setStorageForTests(store as any);
  const c = await db.createCycle({
    customCompoundName: 'TRT', color: 'rose', desiredDose: 56, doseUnit: 'mg', startDate: yesterday(), ongoing: true,
    scheduleRule: { frequencyType: 'specific_days', daysOfWeek: ['tuesday', 'thursday', 'saturday'], injectionTimes: ['08:00'] },
  } as any);

  // Recreate the old bad data: rule with both times + a midnight copy of every upcoming dose.
  const raw = JSON.parse(store.m.get('@peptrack/db/v1')!);
  raw.rules[0].injectionTimes = ['08:00', 'any'];
  const extra = raw.events.filter((e: any) => e.status === 'scheduled').map((e: any) => {
    const d = new Date(e.scheduledAt); d.setHours(0, 0, 0, 0);
    return { ...e, id: e.id + '-any', scheduledAt: d.toISOString() };
  });
  raw.events.push(...extra);
  store.m.set('@peptrack/db/v1', JSON.stringify(raw));
  db.__setStorageForTests(store as any); // reload from storage like an app restart

  const events = (await db.listEvents({ cycleId: c.id })).filter((e) => e.status === 'scheduled');
  const perDay = new Map<string, number>();
  for (const e of events) { const k = toLocalDateString(new Date(e.scheduledAt)); perDay.set(k, (perDay.get(k) ?? 0) + 1); }
  expect([...perDay.values()].every((n) => n === 1)).toBe(true);
  expect(events.every((e) => new Date(e.scheduledAt).getHours() === 8)).toBe(true);
  expect((await db.getCycle(c.id)).scheduleRule?.injectionTimes).toEqual(['08:00']);
});

it('never saves "any time" alongside a set time', async () => {
  db.__setStorageForTests(mem() as any);
  const c = await db.createCycle({
    customCompoundName: 'X', desiredDose: 1, doseUnit: 'mg', startDate: toLocalDateString(new Date()), durationWeeks: 2,
    scheduleRule: { frequencyType: 'daily', injectionTimes: ['any', '20:00', '08:00'] },
  } as any);
  expect((await db.getCycle(c.id)).scheduleRule?.injectionTimes).toEqual(['08:00', '20:00']);
  expect(db.normalizeTimes([])).toEqual(['any']);
  expect(db.normalizeTimes(['any'])).toEqual(['any']);
});
