/**
 * localDb — on-device storage for everything in the app.
 *
 * Replaces the old Express + Postgres server. All data lives in a single JSON
 * document in AsyncStorage on the phone: no account, no network, nothing
 * leaves the device unless the user exports it.
 *
 * The public surface (`api` in services/api.ts) mirrors the old REST client so
 * screens didn't need to be rewritten.
 */

import { generateScheduleDates, cycleEndDate, describeSchedule, toLocalDateString, parseLocalDate, ONGOING_HORIZON_DAYS } from '@/lib/schedule';
import { calculateVialTracking } from '@/lib/vialTracking';
import { findPeptide } from '@/constants/peptides';
import type {
  CompleteEventInput,
  CreateCycleInput,
  CreateJournalEntryInput,
  CycleWithRule,
  InjectionEvent,
  JournalEntry,
  ScheduleRule,
  UserSettings,
} from './types';

// ─── Storage adapter ─────────────────────────────────────────────────────────

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const DB_KEY = '@peptrack/db/v1';
let storage: KeyValueStorage | null = null;

async function getStorage(): Promise<KeyValueStorage> {
  if (!storage) {
    const mod = await import('@react-native-async-storage/async-storage');
    storage = mod.default as KeyValueStorage;
  }
  return storage;
}

/** Tests inject an in-memory store. */
export function __setStorageForTests(s: KeyValueStorage) {
  storage = s;
  cache = null;
}

// ─── Schema ──────────────────────────────────────────────────────────────────

export type CycleRecord = Omit<CycleWithRule, 'scheduleRule' | 'vialTracking' | 'catalogName'>;

interface ChangeHistory {
  id: string;
  cycleId: string;
  fieldChanged: string;
  previousValue: string;
  newValue: string;
  effectiveDate: string;
  createdAt: string;
}

export interface DbShape {
  version: 1;
  settings: UserSettings;
  cycles: CycleRecord[];
  rules: ScheduleRule[];
  events: InjectionEvent[];
  journal: JournalEntry[];
  history: ChangeHistory[];
}

export const DEFAULT_SETTINGS: UserSettings = {
  timezone: 'local',
  theme: 'system',
  firstDayOfWeek: 'sunday',
  defaultSyringeSize: '1.0',
  disclaimerAccepted: false,
  reorderLeadDays: 7,
  anyTimeReminderHour: 9,
  trackInjectionSites: false,
  onboardingDismissed: false,
  remindDoses: true,
  remindReorder: true,
  remindThreeWeeks: true,
  remindTwoWeeks: true,
  remindLastDose: true,
  calendarHiddenCycles: [],
};

function emptyDb(): DbShape {
  return { version: 1, settings: { ...DEFAULT_SETTINGS }, cycles: [], rules: [], events: [], journal: [], history: [] };
}

let cache: DbShape | null = null;
let writeChain: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

/** Subscribe to any data change (used to refresh screens + reschedule reminders). */
export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function load(): Promise<DbShape> {
  if (cache) return cache;
  const s = await getStorage();
  const raw = await s.getItem(DB_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as DbShape;
      cache = { ...emptyDb(), ...parsed, settings: { ...DEFAULT_SETTINGS, ...parsed.settings } };
    } catch {
      cache = emptyDb();
    }
  } else {
    cache = emptyDb();
  }
  return cache;
}

/** Run a mutation against the DB and persist it. Writes are serialized. */
async function mutate<T>(fn: (db: DbShape) => T): Promise<T> {
  const db = await load();
  const result = fn(db);
  const snapshot = JSON.stringify(db);
  writeChain = writeChain.then(async () => {
    const s = await getStorage();
    await s.setItem(DB_KEY, snapshot);
  });
  await writeChain;
  listeners.forEach((l) => {
    try { l(); } catch { /* listener errors never break writes */ }
  });
  return result;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

export class LocalDbError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'LocalDbError';
  }
}

function uid(): string {
  const rnd = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rnd()}-${rnd()}`;
}

const nowIso = () => new Date().toISOString();

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

const VALID_COLORS = new Set(['teal', 'violet', 'rose', 'amber', 'emerald', 'blue', 'orange', 'pink', 'lime', 'slate']);

function cycleLabel(c: Pick<CycleRecord, 'cycleName' | 'customCompoundName'>): string {
  return c.cycleName || c.customCompoundName || 'Cycle';
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Not set';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

/** A set time and "any time" can't both apply to the same day: keep the set times. */
export function normalizeTimes(times: string[] | null | undefined): string[] {
  const list = Array.from(new Set((times ?? []).filter(Boolean)));
  const set = list.filter((t) => t !== 'any').sort();
  return set.length ? set : ['any'];
}

function validateScheduleRule(rule: CreateCycleInput['scheduleRule']): string | null {
  const validTypes = ['daily', 'specific_days', 'times_per_week', 'every_x_days'];
  const validDays = new Set(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']);
  if (!rule || !validTypes.includes(rule.frequencyType)) return 'Select a valid injection frequency.';
  const times = rule.injectionTimes ?? ['any'];
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (times.length === 0 || times.some((t) => t !== 'any' && !timePattern.test(String(t)))) {
    return 'Enter a valid injection time (HH:MM) or use "any".';
  }
  const days = (rule.daysOfWeek ?? []).map((d) => d.toLowerCase());
  if (
    (rule.frequencyType === 'specific_days' || rule.frequencyType === 'times_per_week') &&
    (days.length === 0 || days.some((d) => !validDays.has(d)) || new Set(days).size !== days.length)
  ) {
    return 'Select at least one valid day of the week.';
  }
  if (rule.frequencyType === 'times_per_week') {
    const n = Number(rule.injectionsPerWeek);
    if (!Number.isInteger(n) || n < 1 || n > 7) return 'Enter between 1 and 7 injections per week.';
    if (days.length !== n) return 'Select one day for each injection per week.';
  }
  if (rule.frequencyType === 'every_x_days') {
    const n = Number(rule.intervalDays);
    if (!Number.isInteger(n) || n < 1) return 'Enter an interval of at least 1 day.';
  }
  return null;
}

function buildEvents(cycle: CycleRecord, rule: ScheduleRule, fromDate?: Date, until?: Date): InjectionEvent[] {
  const ts = nowIso();
  return generateScheduleDates(cycle, rule, { fromDate, until }).map((at) => ({
    id: uid(),
    userId: 'local',
    cycleId: cycle.id,
    scheduledAt: at.toISOString(),
    plannedDose: String(cycle.desiredDose),
    plannedDoseUnit: cycle.doseUnit,
    plannedVolumeMl: String(cycle.calculatedVolumeMl),
    plannedSyringeUnits: String(cycle.calculatedSyringeUnits),
    actualDose: null,
    actualDoseUnit: null,
    actualVolumeMl: null,
    actualSyringeUnits: null,
    status: 'scheduled',
    injectionSite: null,
    note: null,
    completedAt: null,
    createdAt: ts,
    updatedAt: ts,
  }));
}

function addJournal(db: DbShape, entry: Partial<JournalEntry> & Pick<JournalEntry, 'entryType'>): JournalEntry {
  const ts = nowIso();
  const cycle = entry.cycleId ? db.cycles.find((c) => c.id === entry.cycleId) : undefined;
  const full: JournalEntry = {
    id: uid(),
    userId: 'local',
    cycleId: entry.cycleId ?? null,
    injectionEventId: entry.injectionEventId ?? null,
    entryType: entry.entryType,
    entryDate: entry.entryDate ?? ts,
    body: entry.body ?? null,
    previousDose: entry.previousDose ?? null,
    newDose: entry.newDose ?? null,
    doseUnit: entry.doseUnit ?? null,
    previousSyringeUnits: entry.previousSyringeUnits ?? null,
    newSyringeUnits: entry.newSyringeUnits ?? null,
    intensityRating: entry.intensityRating ?? null,
    tags: entry.tags ?? null,
    auto: entry.auto ?? false,
    // Snapshot so the note still says which peptide it was about if the cycle is deleted
    cycleLabelSnapshot: cycle ? cycleLabel(cycle) : entry.cycleLabelSnapshot ?? null,
    createdAt: ts,
    updatedAt: ts,
  };
  db.journal.push(full);
  return full;
}

/** Keep ongoing cycles stocked with future events, and mark past ones missed. */
function maintain(db: DbShape): boolean {
  let changed = false;
  const today = startOfToday();

  // A day with no completion is "missed" only once that day is over.
  for (const ev of db.events) {
    if (ev.status === 'scheduled' && new Date(ev.scheduledAt) < today) {
      ev.status = 'missed';
      ev.updatedAt = nowIso();
      changed = true;
    }
  }

  // Repair schedules saved with both "any time" and a set time (older builds):
  // keep the set time and rebuild that cycle's upcoming doses.
  for (const rule of db.rules) {
    const fixed = normalizeTimes(rule.injectionTimes);
    if (sameList(rule.injectionTimes, fixed)) continue;
    rule.injectionTimes = fixed;
    changed = true;
    const cycle = db.cycles.find((c) => c.id === rule.cycleId);
    db.events = db.events.filter(
      (e) => !(e.cycleId === rule.cycleId && e.status === 'scheduled' && new Date(e.scheduledAt) >= today),
    );
    if (cycle && cycle.status === 'active') {
      const taken = new Set(db.events.filter((e) => e.cycleId === cycle.id).map((e) => e.scheduledAt));
      db.events.push(...buildEvents(cycle, rule, today).filter((e) => !taken.has(e.scheduledAt)));
    }
  }

  const horizon = new Date(today);
  horizon.setDate(horizon.getDate() + ONGOING_HORIZON_DAYS);
  for (const cycle of db.cycles) {
    if (!cycle.ongoing || cycle.status !== 'active') continue;
    const rule = db.rules.find((r) => r.cycleId === cycle.id);
    if (!rule) continue;
    const last = db.events
      .filter((e) => e.cycleId === cycle.id)
      .reduce<Date | null>((max, e) => {
        const d = new Date(e.scheduledAt);
        return !max || d > max ? d : max;
      }, null);
    const threshold = new Date(today);
    threshold.setDate(threshold.getDate() + ONGOING_HORIZON_DAYS - 30);
    if (last && last >= threshold) continue;
    const from = last ? new Date(last) : new Date(today);
    if (last) { from.setDate(from.getDate() + 1); from.setHours(0, 0, 0, 0); }
    const fresh = buildEvents(cycle, rule, from < today ? today : from, horizon);
    if (fresh.length) {
      db.events.push(...fresh);
      changed = true;
    }
  }
  return changed;
}

async function loadMaintained(): Promise<DbShape> {
  const db = await load();
  if (maintain(db)) {
    await mutate(() => undefined);
  }
  return db;
}

function hydrateCycle(db: DbShape, c: CycleRecord): CycleWithRule {
  const rule = db.rules.find((r) => r.cycleId === c.id) ?? null;
  const vialStart = c.vialStartedAt ? new Date(c.vialStartedAt) : null;
  const cycleEvents = db.events.filter((e) => e.cycleId === c.id);
  const completed = cycleEvents.filter(
    (e) => e.status === 'completed' && (!vialStart || new Date(e.completedAt ?? e.scheduledAt) >= vialStart),
  );
  const today = startOfToday();
  const upcoming =
    c.status === 'active'
      ? cycleEvents.filter((e) => e.status === 'scheduled' && new Date(e.scheduledAt) >= today).map((e) => e.scheduledAt)
      : [];
  return {
    ...c,
    catalogName: findPeptide(c.peptideCatalogId)?.name ?? null,
    scheduleRule: rule,
    vialTracking: calculateVialTracking(c, completed, upcoming, db.settings.reorderLeadDays),
  };
}

function withCycleInfo<T extends { cycleId: string | null }>(db: DbShape, item: T) {
  const c = item.cycleId ? db.cycles.find((x) => x.id === item.cycleId) : undefined;
  return {
    ...item,
    cycleName: c?.cycleName ?? null,
    customCompoundName: c?.customCompoundName ?? (item as any).cycleLabelSnapshot ?? null,
    cycleColor: c?.color ?? null,
    cycleStartDate: c?.startDate,
  };
}

// ─── Settings ────────────────────────────────────────────────────────────────

export async function getSettings(): Promise<UserSettings> {
  return { ...(await load()).settings };
}

export async function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  return mutate((db) => {
    db.settings = { ...db.settings, ...patch };
    return { ...db.settings };
  });
}

export async function deleteAllData(): Promise<void> {
  const s = await getStorage();
  await s.removeItem(DB_KEY);
  cache = emptyDb();
  listeners.forEach((l) => l());
}

export async function exportData(): Promise<string> {
  const db = await load();
  return JSON.stringify({ app: 'PepTrack', exportedAt: nowIso(), ...db }, null, 2);
}

export async function importData(json: string): Promise<void> {
  let parsed: any;
  try { parsed = JSON.parse(json); } catch { throw new LocalDbError(400, 'That file is not a PepTrack backup.'); }
  if (parsed?.version !== 1 || !Array.isArray(parsed.cycles) || !Array.isArray(parsed.events)) {
    throw new LocalDbError(400, 'That file is not a PepTrack backup.');
  }
  await mutate((db) => {
    db.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
    db.cycles = parsed.cycles;
    db.rules = parsed.rules ?? [];
    db.events = parsed.events;
    db.journal = parsed.journal ?? [];
    db.history = parsed.history ?? [];
  });
}

// ─── Cycles ──────────────────────────────────────────────────────────────────

export async function listCycles(): Promise<CycleWithRule[]> {
  const db = await loadMaintained();
  return [...db.cycles]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((c) => hydrateCycle(db, c));
}

export async function getCycle(id: string): Promise<CycleWithRule> {
  const db = await loadMaintained();
  const c = db.cycles.find((x) => x.id === id);
  if (!c) throw new LocalDbError(404, 'Cycle not found');
  return hydrateCycle(db, c);
}

export async function createCycle(input: CreateCycleInput): Promise<CycleWithRule> {
  if (!String(input.customCompoundName ?? '').trim()) throw new LocalDbError(400, 'Enter the peptide name.');
  const dose = Number(input.desiredDose);
  if (!Number.isFinite(dose) || dose <= 0) throw new LocalDbError(400, 'Enter a valid dose.');
  const scheduleError = validateScheduleRule(input.scheduleRule);
  if (scheduleError) throw new LocalDbError(400, scheduleError);
  if (input.color !== undefined && !VALID_COLORS.has(input.color)) throw new LocalDbError(400, 'Choose a valid color.');

  return mutate((db) => {
    const ts = nowIso();
    const cycle: CycleRecord = {
      id: uid(),
      userId: 'local',
      peptideCatalogId: input.peptideCatalogId ?? null,
      customCompoundName: input.customCompoundName!.trim(),
      cycleName: input.cycleName ?? null,
      color: input.color ?? 'teal',
      vialAmount: String(input.vialAmount || 0),
      vialUnit: input.vialUnit ?? 'mg',
      bacWaterMl: String(input.bacWaterMl || 0),
      desiredDose: String(dose),
      doseUnit: input.doseUnit ?? 'mcg',
      calculatedVolumeMl: String(input.calculatedVolumeMl || 0),
      calculatedSyringeUnits: String(input.calculatedSyringeUnits || 0),
      syringeCapacityMl: String(input.syringeCapacityMl ?? '1.0'),
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      durationWeeks: input.durationWeeks ?? null,
      ongoing: input.ongoing ?? false,
      status: 'active',
      vialStartedAt: ts,
      createdAt: ts,
      updatedAt: ts,
    };
    db.cycles.push(cycle);
    const r = input.scheduleRule!;
    const rule: ScheduleRule = {
      id: uid(),
      cycleId: cycle.id,
      frequencyType: r.frequencyType,
      injectionsPerWeek: r.injectionsPerWeek ?? null,
      daysOfWeek: r.daysOfWeek ?? null,
      intervalDays: r.intervalDays ?? null,
      injectionTimes: normalizeTimes(r.injectionTimes),
      timezone: r.timezone ?? 'local',
    };
    db.rules.push(rule);
    db.events.push(...buildEvents(cycle, rule));
    addJournal(db, {
      entryType: 'cycle_update',
      cycleId: cycle.id,
      auto: true,
      body: `Cycle started: ${cycle.desiredDose} ${cycle.doseUnit}, ${describeSchedule(rule)}, starting ${cycle.startDate}.`,
    });
    maintain(db);
    return hydrateCycle(db, cycle);
  });
}

const FIELD_LABELS: Record<string, string> = {
  cycleName: 'Cycle name',
  customCompoundName: 'Peptide',
  vialAmount: 'Vial amount',
  vialUnit: 'Vial unit',
  bacWaterMl: 'BAC water (mL)',
  desiredDose: 'Dose',
  doseUnit: 'Dose unit',
  calculatedVolumeMl: 'Volume (mL)',
  calculatedSyringeUnits: 'Syringe units',
  syringeCapacityMl: 'Syringe size (mL)',
  startDate: 'Start date',
  endDate: 'End date',
  durationWeeks: 'Duration (weeks)',
  ongoing: 'Ongoing',
  status: 'Status',
  peptideCatalogId: 'Preset',
};
const NUMERIC_FIELDS = new Set(['vialAmount', 'bacWaterMl', 'desiredDose', 'calculatedVolumeMl', 'calculatedSyringeUnits', 'syringeCapacityMl', 'durationWeeks']);
/** Fields that change which/what injections are planned. */
const SCHEDULE_FIELDS = new Set(['desiredDose', 'doseUnit', 'calculatedVolumeMl', 'calculatedSyringeUnits', 'startDate', 'endDate', 'durationWeeks', 'ongoing']);

function sameNumeric(a: unknown, b: unknown) {
  const blank = (v: unknown) => v === null || v === undefined || v === '' ;
  if (blank(a) || blank(b)) return blank(a) === blank(b) || Number(a || 0) === Number(b || 0);
  return Number(a) === Number(b);
}

function sameList(a?: string[] | null, b?: string[] | null, sort = false) {
  const l = [...(a ?? [])];
  const r = [...(b ?? [])];
  if (sort) { l.sort(); r.sort(); }
  return JSON.stringify(l) === JSON.stringify(r);
}

export async function updateCycle(
  id: string,
  input: Partial<CreateCycleInput> & { applyFrom?: string; status?: string },
): Promise<CycleWithRule> {
  if (input.scheduleRule) {
    const err = validateScheduleRule(input.scheduleRule);
    if (err) throw new LocalDbError(400, err);
  }
  if (input.color !== undefined && !VALID_COLORS.has(String(input.color))) {
    throw new LocalDbError(400, 'Choose a valid color.');
  }

  return mutate((db) => {
    const existing = db.cycles.find((c) => c.id === id);
    if (!existing) throw new LocalDbError(404, 'Cycle not found');
    const before = { ...existing };
    const existingRule = db.rules.find((r) => r.cycleId === id) ?? null;
    const { applyFrom, scheduleRule, color, ...fields } = input as any;

    // Color is cosmetic: saved, but never journaled.
    if (color !== undefined) existing.color = color;

    const changes: { field: string; label: string; prev: string; next: string }[] = [];
    for (const field of Object.keys(FIELD_LABELS)) {
      if (fields[field] === undefined) continue;
      const next = typeof fields[field] === 'number' ? String(fields[field]) : fields[field];
      const current = (existing as any)[field];
      const unchanged = NUMERIC_FIELDS.has(field)
        ? sameNumeric(current, next)
        : String(current ?? '') === String(next ?? '');
      if (unchanged) continue;
      (existing as any)[field] = next;
      if (field === 'peptideCatalogId') continue; // implied by the name change
      changes.push({ field, label: FIELD_LABELS[field], prev: displayValue(current), next: displayValue(next) });
    }

    const scheduleChanged = Boolean(scheduleRule) && (
      !existingRule ||
      existingRule.frequencyType !== scheduleRule.frequencyType ||
      (existingRule.injectionsPerWeek ?? null) !== (scheduleRule.injectionsPerWeek ?? null) ||
      (existingRule.intervalDays ?? null) !== (scheduleRule.intervalDays ?? null) ||
      !sameList(existingRule.daysOfWeek, scheduleRule.daysOfWeek, true) ||
      !sameList(existingRule.injectionTimes, normalizeTimes(scheduleRule.injectionTimes))
    );

    let rule = existingRule;
    if (scheduleChanged) {
      const values = {
        frequencyType: scheduleRule.frequencyType,
        injectionsPerWeek: scheduleRule.injectionsPerWeek ?? null,
        daysOfWeek: scheduleRule.daysOfWeek ?? null,
        intervalDays: scheduleRule.intervalDays ?? null,
        injectionTimes: normalizeTimes(scheduleRule.injectionTimes),
        timezone: scheduleRule.timezone ?? 'local',
      };
      changes.push({ field: 'schedule', label: 'Schedule', prev: describeSchedule(existingRule), next: describeSchedule(values) });
      if (existingRule) Object.assign(existingRule, values);
      else {
        rule = { id: uid(), cycleId: id, ...values };
        db.rules.push(rule);
      }
    }

    if (changes.length === 0) {
      existing.updatedAt = nowIso();
      return hydrateCycle(db, existing);
    }
    existing.updatedAt = nowIso();

    const effectiveDate = applyFrom ?? toLocalDateString(new Date());
    for (const ch of changes) {
      db.history.push({ id: uid(), cycleId: id, fieldChanged: ch.field, previousValue: ch.prev, newValue: ch.next, effectiveDate, createdAt: nowIso() });
    }

    // Auto journal note. A dose change gets its own "Dose Change" entry type.
    const doseChanged = changes.some((c) => c.field === 'desiredDose' || c.field === 'doseUnit');
    const statusOnly = changes.every((c) => c.field === 'status');
    addJournal(db, {
      entryType: doseChanged ? 'dose_change' : 'cycle_update',
      cycleId: id,
      auto: true,
      body: statusOnly
        ? `Cycle ${String(existing.status)}.`
        : `Changed on ${effectiveDate}:\n${changes.map((c) => `${c.label}: ${c.prev} → ${c.next}`).join('\n')}`,
      previousDose: doseChanged ? before.desiredDose : null,
      newDose: doseChanged ? existing.desiredDose : null,
      doseUnit: doseChanged ? existing.doseUnit : null,
      previousSyringeUnits: doseChanged ? before.calculatedSyringeUnits : null,
      newSyringeUnits: doseChanged ? existing.calculatedSyringeUnits : null,
    });

    // Rebuild future scheduled injections; completed/skipped history is untouched.
    const needsRegen = scheduleChanged || changes.some((c) => SCHEDULE_FIELDS.has(c.field)) ||
      changes.some((c) => c.field === 'status' && existing.status === 'active');
    if (rule && needsRegen) {
      const from = applyFrom ? parseLocalDate(applyFrom) : startOfToday();
      db.events = db.events.filter(
        (e) => !(e.cycleId === id && e.status === 'scheduled' && new Date(e.scheduledAt) >= from),
      );
      if (existing.status === 'active') {
        // Don't duplicate a slot that was already completed/skipped today.
        const taken = new Set(db.events.filter((e) => e.cycleId === id).map((e) => e.scheduledAt));
        db.events.push(...buildEvents(existing, rule, from).filter((e) => !taken.has(e.scheduledAt)));
      }
    }
    if (existing.status !== 'active') {
      // Paused/archived/completed cycles keep history but drop future reminders.
      db.events = db.events.filter((e) => !(e.cycleId === id && e.status === 'scheduled'));
    }
    maintain(db);
    return hydrateCycle(db, existing);
  });
}

export async function setCycleStatus(id: string, status: 'active' | 'paused' | 'archived' | 'completed') {
  return updateCycle(id, { status });
}

/** User opened a fresh vial: vial math restarts from now. */
export async function startNewVial(id: string, vial?: { vialAmount?: number; vialUnit?: string; bacWaterMl?: number }) {
  return mutate((db) => {
    const c = db.cycles.find((x) => x.id === id);
    if (!c) throw new LocalDbError(404, 'Cycle not found');
    if (vial?.vialAmount) c.vialAmount = String(vial.vialAmount);
    if (vial?.vialUnit) c.vialUnit = vial.vialUnit;
    if (vial?.bacWaterMl) c.bacWaterMl = String(vial.bacWaterMl);
    c.vialStartedAt = nowIso();
    c.updatedAt = nowIso();
    addJournal(db, {
      entryType: 'cycle_update',
      cycleId: id,
      auto: true,
      body: `New vial started (${c.vialAmount} ${c.vialUnit}${Number(c.bacWaterMl) ? `, ${c.bacWaterMl} mL BAC water` : ''}).`,
    });
    return hydrateCycle(db, c);
  });
}

export async function deleteCycle(id: string): Promise<void> {
  await mutate((db) => {
    const c = db.cycles.find((x) => x.id === id);
    if (!c) throw new LocalDbError(404, 'Cycle not found');
    addJournal(db, { entryType: 'cycle_update', cycleId: id, auto: true, body: `Cycle deleted: ${cycleLabel(c)}.` });
    db.cycles = db.cycles.filter((x) => x.id !== id);
    db.rules = db.rules.filter((r) => r.cycleId !== id);
    db.events = db.events.filter((e) => e.cycleId !== id);
    db.history = db.history.filter((h) => h.cycleId !== id);
    // Journal notes are kept (with the cycle name snapshot) — they're the user's record.
    for (const j of db.journal) if (j.cycleId === id) j.cycleId = null;
  });
}

// ─── Injection events ────────────────────────────────────────────────────────

export async function listEvents(params: { cycleId?: string; from?: string; to?: string } = {}) {
  const db = await loadMaintained();
  const from = params.from ? new Date(params.from) : null;
  const to = params.to ? new Date(params.to) : null;
  return db.events
    .filter((e) => (!params.cycleId || e.cycleId === params.cycleId))
    .filter((e) => {
      const d = new Date(e.scheduledAt);
      return (!from || d >= from) && (!to || d <= to);
    })
    .filter((e) => db.cycles.some((c) => c.id === e.cycleId))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((e) => withCycleInfo(db, e));
}

export async function completeEvent(id: string, data: CompleteEventInput = {}) {
  return mutate((db) => {
    const ev = db.events.find((e) => e.id === id);
    if (!ev) throw new LocalDbError(404, 'Injection not found');
    ev.status = 'completed';
    ev.actualDose = data.actualDose !== undefined ? String(data.actualDose) : ev.plannedDose;
    ev.actualDoseUnit = data.actualDoseUnit ?? ev.plannedDoseUnit;
    ev.actualVolumeMl = data.actualVolumeMl !== undefined ? String(data.actualVolumeMl) : ev.plannedVolumeMl;
    ev.actualSyringeUnits = data.actualSyringeUnits !== undefined ? String(data.actualSyringeUnits) : ev.plannedSyringeUnits;
    ev.injectionSite = data.injectionSite ?? null;
    ev.note = data.note ?? null;
    ev.completedAt = data.completedAt ?? nowIso();
    ev.updatedAt = nowIso();
    if (data.note) {
      addJournal(db, { entryType: 'general_note', cycleId: ev.cycleId, injectionEventId: ev.id, body: data.note });
    }
    return withCycleInfo(db, ev);
  });
}

export async function skipEvent(id: string, note?: string) {
  return mutate((db) => {
    const ev = db.events.find((e) => e.id === id);
    if (!ev) throw new LocalDbError(404, 'Injection not found');
    ev.status = 'skipped';
    ev.note = note ?? null;
    ev.updatedAt = nowIso();
    return withCycleInfo(db, ev);
  });
}

/** Put a completed/skipped/missed injection back to scheduled (fixes mis-taps). */
export async function undoEvent(id: string) {
  return mutate((db) => {
    const ev = db.events.find((e) => e.id === id);
    if (!ev) throw new LocalDbError(404, 'Injection not found');
    ev.status = new Date(ev.scheduledAt) < startOfToday() ? 'missed' : 'scheduled';
    ev.actualDose = ev.actualDoseUnit = ev.actualVolumeMl = ev.actualSyringeUnits = null;
    ev.completedAt = null;
    ev.updatedAt = nowIso();
    return withCycleInfo(db, ev);
  });
}

/**
 * The user's own setup from their most recent cycle of this peptide (matched by
 * preset id, else by name). Pre-fills a new cycle with what THEY used before —
 * the app never suggests doses of its own.
 */
export async function lastSetupFor(peptideId?: string | null, name?: string | null) {
  const db = await load();
  const n = (name ?? '').trim().toLowerCase();
  const match = db.cycles
    .filter((c) => (peptideId && c.peptideCatalogId === peptideId) || (n && (c.customCompoundName ?? '').trim().toLowerCase() === n))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!match) return null;
  return {
    desiredDose: match.desiredDose,
    doseUnit: match.doseUnit,
    vialAmount: match.vialAmount,
    vialUnit: match.vialUnit,
    bacWaterMl: match.bacWaterMl,
    syringeUnits: match.calculatedSyringeUnits,
    volumeMl: match.calculatedVolumeMl,
    startedOn: match.startDate,
  };
}

/** Most recent injection site the user logged (for rotation suggestions). */
export async function lastInjectionSite(): Promise<string | null> {
  const db = await load();
  const last = db.events
    .filter((e) => e.status === 'completed' && e.injectionSite)
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))[0];
  return last?.injectionSite ?? null;
}

// ─── Journal ─────────────────────────────────────────────────────────────────

export async function listJournal(params: { type?: string; cycleId?: string; search?: string; from?: string; to?: string } = {}) {
  const db = await load();
  const q = params.search?.trim().toLowerCase();
  const order = new Map(db.journal.map((j, i) => [j.id, i]));
  return db.journal
    .filter((j) => !params.type || j.entryType === params.type)
    .filter((j) => !params.cycleId || j.cycleId === params.cycleId)
    .filter((j) => !q || (j.body ?? '').toLowerCase().includes(q) || (j.tags ?? []).some((t) => t.includes(q)) || (j.cycleLabelSnapshot ?? '').toLowerCase().includes(q))
    .filter((j) => !params.from || j.entryDate >= params.from)
    .filter((j) => !params.to || j.entryDate <= params.to)
    // Newest first; entries written in the same instant keep the order they were written in.
    .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || order.get(b.id)! - order.get(a.id)!)
    .map((j) => withCycleInfo(db, j));
}

export async function createJournal(input: CreateJournalEntryInput) {
  if (!input.entryType || !input.entryDate) throw new LocalDbError(400, 'Entry type and date are required.');
  if (input.entryType === 'cycle_update') throw new LocalDbError(403, 'Cycle updates are created automatically.');
  return mutate((db) => {
    if (input.cycleId && !db.cycles.some((c) => c.id === input.cycleId)) {
      throw new LocalDbError(400, 'The selected cycle was not found.');
    }
    return withCycleInfo(db, addJournal(db, { ...input, auto: false }));
  });
}

export async function updateJournal(id: string, input: Partial<CreateJournalEntryInput>) {
  return mutate((db) => {
    const j = db.journal.find((x) => x.id === id);
    if (!j) throw new LocalDbError(404, 'Entry not found');
    if (j.auto) throw new LocalDbError(403, 'Automatic entries can’t be edited.');
    Object.assign(j, input, { updatedAt: nowIso() });
    return withCycleInfo(db, j);
  });
}

export async function deleteJournal(id: string) {
  await mutate((db) => {
    const j = db.journal.find((x) => x.id === id);
    if (!j) throw new LocalDbError(404, 'Entry not found');
    if (j.auto) throw new LocalDbError(403, 'Automatic entries can’t be deleted.');
    db.journal = db.journal.filter((x) => x.id !== id);
  });
}

/** Exposed for tests. */
export const __internals = { cycleEndDate, maintain };
