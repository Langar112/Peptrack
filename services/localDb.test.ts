import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));

import * as db from './localDb';
import { toLocalDateString } from '@/lib/schedule';

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => { m.set(k, v); },
    removeItem: async (k: string) => { m.delete(k); },
  };
}

const today = () => toLocalDateString(new Date());

async function makeCycle(overrides: Record<string, unknown> = {}) {
  return db.createCycle({
    peptideCatalogId: 'bpc-157',
    customCompoundName: 'BPC-157',
    color: 'teal',
    vialAmount: 5,
    vialUnit: 'mg',
    bacWaterMl: 2,
    desiredDose: 250,
    doseUnit: 'mcg',
    calculatedVolumeMl: 0.1,
    calculatedSyringeUnits: 10,
    startDate: today(),
    durationWeeks: 4,
    scheduleRule: { frequencyType: 'daily', injectionTimes: ['any'] },
    ...overrides,
  } as any);
}

beforeEach(() => {
  db.__setStorageForTests(memoryStorage());
});

describe('cycles', () => {
  it('creates a cycle with its injections and a "cycle started" journal note', async () => {
    const c = await makeCycle();
    const events = await db.listEvents({ cycleId: c.id });
    expect(events).toHaveLength(28);
    expect(c.vialTracking?.remainingDoses).toBe(20);
    const journal = await db.listJournal();
    expect(journal).toHaveLength(1);
    expect(journal[0].auto).toBe(true);
    expect(journal[0].body).toMatch(/Cycle started/);
  });

  it('changing ONLY the color does not write to the journal', async () => {
    const c = await makeCycle();
    await db.updateCycle(c.id, { color: 'violet' });
    expect((await db.getCycle(c.id)).color).toBe('violet');
    expect(await db.listJournal()).toHaveLength(1); // just "cycle started"
  });

  it('a dose change logs a Dose Change entry with the date and old → new values, and re-plans future injections', async () => {
    const c = await makeCycle();
    await db.updateCycle(c.id, { desiredDose: 500, calculatedSyringeUnits: 20 });
    const doseEntries = await db.listJournal({ type: 'dose_change' });
    expect(doseEntries).toHaveLength(1);
    expect(doseEntries[0].previousDose).toBe('250');
    expect(doseEntries[0].newDose).toBe('500');
    expect(doseEntries[0].body).toContain(`Changed on ${today()}`);
    expect(doseEntries[0].body).toContain('Dose: 250 → 500');
    const events = await db.listEvents({ cycleId: c.id });
    expect(events.every((e) => e.plannedDose === '500')).toBe(true);
  });

  it('other setting changes log a Cycle Change entry', async () => {
    const c = await makeCycle();
    await db.updateCycle(c.id, { scheduleRule: { frequencyType: 'every_x_days', intervalDays: 2, injectionTimes: ['any'] } });
    const entries = await db.listJournal({ type: 'cycle_update' });
    expect(entries[0].body).toContain('Schedule: Every day → Every other day');
    expect(await db.listEvents({ cycleId: c.id })).toHaveLength(14);
  });

  it('completed injections reduce what is left in the vial; a new vial resets it', async () => {
    const c = await makeCycle();
    const [first] = await db.listEvents({ cycleId: c.id });
    await db.completeEvent(first.id);
    expect((await db.getCycle(c.id)).vialTracking?.remainingDoses).toBe(19);
    await new Promise((r) => setTimeout(r, 5));
    await db.startNewVial(c.id);
    expect((await db.getCycle(c.id)).vialTracking?.remainingDoses).toBe(20);
  });

  it('predicts run-out and reorder dates from the schedule', async () => {
    // 1 mg / 250 mcg = 4 doses, daily → the 5th day is uncovered
    const c = await makeCycle({ vialAmount: 1 });
    await db.updateSettings({ reorderLeadDays: 2 });
    const t = (await db.getCycle(c.id)).vialTracking!;
    const runOut = new Date(t.runOutDate!);
    const expected = new Date();
    expected.setHours(0, 0, 0, 0);
    expected.setDate(expected.getDate() + 4);
    expect(runOut.getTime()).toBe(expected.getTime());
    expect(new Date(t.reorderBy!).getDate()).toBe(new Date(expected.getTime() - 2 * 86_400_000).getDate());
  });

  it('flags low-supply alerts 3 weeks out, 2 weeks out, and on the last dose', async () => {
    // 6 mg / 250 mcg = 24 daily doses; the 28-day cycle runs out on day 24
    const c = await makeCycle({ vialAmount: 6 });
    const t = (await db.getCycle(c.id)).vialTracking!;
    expect(t.lowSupplyAlerts.map((a) => a.kind)).toEqual(['3w', '2w', 'last']);
    const day = (iso: string) => Math.round((new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
    expect(t.lowSupplyAlerts.map((a) => day(a.scheduledAt))).toEqual([3, 10, 23]);
  });

  it('reminder choices default on, save, and survive a restart', async () => {
    const st = await db.getSettings();
    expect([st.remindDoses, st.remindReorder, st.remindThreeWeeks, st.remindTwoWeeks, st.remindLastDose]).toEqual([true, true, true, true, true]);
    await db.updateSettings({ remindTwoWeeks: false, remindReorder: false });
    const after = await db.getSettings();
    expect(after.remindTwoWeeks).toBe(false);
    expect(after.remindReorder).toBe(false);
    expect(after.remindThreeWeeks).toBe(true);
  });

  it('no low-supply alerts when the vial lasts the whole cycle', async () => {
    const c = await makeCycle({ vialAmount: 10 });
    expect((await db.getCycle(c.id)).vialTracking!.lowSupplyAlerts).toEqual([]);
  });

  it('pausing removes future reminders; resuming brings them back from today', async () => {
    const c = await makeCycle();
    await db.setCycleStatus(c.id, 'paused');
    expect((await db.listEvents({ cycleId: c.id })).filter((e) => e.status === 'scheduled')).toHaveLength(0);
    await db.setCycleStatus(c.id, 'active');
    expect((await db.listEvents({ cycleId: c.id })).filter((e) => e.status === 'scheduled')).toHaveLength(28);
    const updates = await db.listJournal({ type: 'cycle_update' });
    expect(updates.map((u) => u.body)).toEqual(expect.arrayContaining(['Cycle paused.', 'Cycle active.']));
  });

  it('deleting a cycle keeps the journal notes (with the peptide name)', async () => {
    const c = await makeCycle();
    await db.createJournal({ entryType: 'observation', entryDate: new Date().toISOString(), body: 'Slept better', cycleId: c.id });
    await db.deleteCycle(c.id);
    const notes = await db.listJournal({ type: 'observation' });
    expect(notes).toHaveLength(1);
    expect(notes[0].customCompoundName).toBe('BPC-157');
  });

  it('ongoing cycles generate injections ahead', async () => {
    const c = await makeCycle({ durationWeeks: null, ongoing: true });
    const events = await db.listEvents({ cycleId: c.id });
    expect(events.length).toBeGreaterThan(100);
  });
});

describe('alternating-day schedules (competitor 1-star bug)', () => {
  it('one daily + two every-other-day on alternating days never collide, even after edits', async () => {
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    await makeCycle({ customCompoundName: 'Daily', ongoing: true, durationWeeks: null });
    const b = await makeCycle({ customCompoundName: 'B', ongoing: true, durationWeeks: null, scheduleRule: { frequencyType: 'every_x_days', intervalDays: 2, injectionTimes: ['any'] } });
    await makeCycle({ customCompoundName: 'C', ongoing: true, durationWeeks: null, startDate: toLocalDateString(tomorrow), scheduleRule: { frequencyType: 'every_x_days', intervalDays: 2, injectionTimes: ['any'] } });

    const check = async () => {
      const byDay = new Map<string, string[]>();
      for (const e of await db.listEvents()) {
        const day = toLocalDateString(new Date(e.scheduledAt));
        byDay.set(day, [...(byDay.get(day) ?? []), e.customCompoundName ?? '']);
      }
      const days = [...byDay.keys()].sort().slice(0, 60);
      for (const d of days.slice(1)) {
        const names = byDay.get(d)!;
        expect(names.filter((n) => n === 'Daily')).toHaveLength(1);
        // exactly one of the alternating pair each day
        expect(names.filter((n) => n === 'B' || n === 'C')).toHaveLength(1);
      }
    };
    await check();
    // Editing a dose mid-cycle must not shift B onto C's days
    await db.updateCycle(b.id, { desiredDose: 500 });
    await check();
  });
});

describe('no duplicate doses', () => {
  it('never has two doses for the same cycle at the same moment, through edits, pauses and new vials', async () => {
    const c = await makeCycle({ customCompoundName: 'TRT', ongoing: true, durationWeeks: null, scheduleRule: { frequencyType: 'specific_days', daysOfWeek: ['monday', 'thursday'], injectionTimes: ['08:00'] } });
    const [first] = await db.listEvents({ cycleId: c.id });
    await db.completeEvent(first.id);
    await db.updateCycle(c.id, { desiredDose: 120 });
    await db.updateCycle(c.id, { scheduleRule: { frequencyType: 'specific_days', daysOfWeek: ['tuesday', 'friday'], injectionTimes: ['08:00'] } });
    await db.setCycleStatus(c.id, 'paused');
    await db.setCycleStatus(c.id, 'active');
    await db.startNewVial(c.id);
    await db.updateCycle(c.id, { color: 'rose' });
    const events = await db.listEvents({ cycleId: c.id });
    const keys = events.map((e) => e.scheduledAt);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('remembering your own dose', () => {
  it('returns your most recent setup for the same peptide, and nothing for a new one', async () => {
    await makeCycle({ desiredDose: 250 });
    await new Promise((r) => setTimeout(r, 5));
    await makeCycle({ desiredDose: 300, bacWaterMl: 3 });
    const last = await db.lastSetupFor('bpc-157', 'BPC-157');
    expect(last?.desiredDose).toBe('300');
    expect(last?.bacWaterMl).toBe('3');
    expect(await db.lastSetupFor('tb-500', 'TB-500')).toBeNull();
  });
  it('matches custom peptides by name, ignoring case', async () => {
    await makeCycle({ peptideCatalogId: undefined, customCompoundName: 'My Blend', desiredDose: 100 });
    expect((await db.lastSetupFor(null, 'my blend'))?.desiredDose).toBe('100');
  });
});

describe('journal', () => {
  it('automatic entries cannot be edited or deleted; user notes can', async () => {
    await makeCycle();
    const [auto] = await db.listJournal();
    await expect(db.deleteJournal(auto.id)).rejects.toThrow();
    const note = await db.createJournal({ entryType: 'general_note', entryDate: new Date().toISOString(), body: 'hi' });
    await db.deleteJournal(note.id);
    expect(await db.listJournal({ type: 'general_note' })).toHaveLength(0);
  });

  it('users cannot fake a cycle-change entry', async () => {
    await expect(db.createJournal({ entryType: 'cycle_update', entryDate: new Date().toISOString(), body: 'x' })).rejects.toThrow();
  });

  it('filters by peptide and searches text', async () => {
    const a = await makeCycle();
    const b = await makeCycle({ customCompoundName: 'TB-500', peptideCatalogId: 'tb-500' });
    await db.createJournal({ entryType: 'general_note', entryDate: new Date().toISOString(), body: 'knee feels good', cycleId: a.id });
    await db.createJournal({ entryType: 'general_note', entryDate: new Date().toISOString(), body: 'shoulder', cycleId: b.id });
    expect(await db.listJournal({ cycleId: a.id, type: 'general_note' })).toHaveLength(1);
    expect((await db.listJournal({ search: 'knee' }))[0].body).toBe('knee feels good');
  });
});

describe('backup', () => {
  it('round-trips export → delete → import', async () => {
    await makeCycle();
    const json = await db.exportData();
    await db.deleteAllData();
    expect(await db.listCycles()).toHaveLength(0);
    await db.importData(json);
    expect(await db.listCycles()).toHaveLength(1);
  });

  it('rejects files that are not backups', async () => {
    await expect(db.importData('{"hello":1}')).rejects.toThrow(/not a PepTrack backup/);
  });
});
