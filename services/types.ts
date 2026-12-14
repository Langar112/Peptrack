/** Local settings (there are no accounts — "User" is just this device). */
export interface User {
  id: string;
  timezone: string;
  theme: string;
  firstDayOfWeek: string;
  defaultSyringeSize: string;
  disclaimerAccepted: boolean;
  reorderLeadDays: number;
  anyTimeReminderHour: number;
  createdAt: string;
}

export interface UserSettings {
  timezone: string;
  theme: string;
  firstDayOfWeek: string;
  defaultSyringeSize: string;
  disclaimerAccepted: boolean;
  /** Days before running out to remind the user to reorder. */
  reorderLeadDays: number;
  /** Hour (0-23) to send reminders for injections with no set time. */
  anyTimeReminderHour: number;
  /** Optional: ask for (and suggest) an injection site when logging. */
  trackInjectionSites: boolean;
  /** Hide the first-run checklist on the home screen. */
  onboardingDismissed: boolean;
  /** Which reminders to send. Each can be turned off on its own. */
  remindDoses: boolean;
  remindReorder: boolean;
  remindThreeWeeks: boolean;
  remindTwoWeeks: boolean;
  remindLastDose: boolean;
  /** Cycle ids hidden from the Calendar screen (still listed in its chip row). */
  calendarHiddenCycles: string[];
}

export interface PeptideCatalogItem {
  id: string;
  name: string;
  active: boolean;
  displayOrder: number;
}

export interface ScheduleRule {
  id: string;
  cycleId: string;
  frequencyType: string;
  injectionsPerWeek: number | null;
  daysOfWeek: string[] | null;
  intervalDays: number | null;
  injectionTimes: string[] | null;
  timezone: string;
}

export interface CycleWithRule {
  id: string;
  userId: string;
  peptideCatalogId: string | null;
  catalogName?: string | null;
  customCompoundName: string | null;
  cycleName: string | null;
  color: string;
  vialAmount: string;
  vialUnit: string;
  bacWaterMl: string;
  desiredDose: string;
  doseUnit: string;
  calculatedVolumeMl: string;
  calculatedSyringeUnits: string;
  syringeCapacityMl: string;
  startDate: string;
  endDate: string | null;
  durationWeeks: number | null;
  ongoing: boolean;
  status: string;
  /** When the current vial was opened; vial math counts doses from here. */
  vialStartedAt: string | null;
  createdAt: string;
  updatedAt: string;
  scheduleRule: ScheduleRule | null;
  vialTracking: VialTracking | null;
}

export interface VialTracking {
  totalDoses: number;
  usedDoses: number;
  remainingDoses: number;
  remainingAmount: number;
  remainingAmountUnit: string;
  runOutDate: string | null;
  reorderBy: string | null;
  lowSupplyAlerts: { kind: '3w' | '2w' | 'last'; scheduledAt: string }[];
}

export interface InjectionEvent {
  id: string;
  userId: string;
  cycleId: string;
  scheduledAt: string;
  plannedDose: string;
  plannedDoseUnit: string;
  plannedVolumeMl: string;
  plannedSyringeUnits: string;
  actualDose: string | null;
  actualDoseUnit: string | null;
  actualVolumeMl: string | null;
  actualSyringeUnits: string | null;
  status: string;
  injectionSite: string | null;
  note: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  cycleName?: string | null;
  customCompoundName?: string | null;
  cycleColor?: string | null;
  cycleStartDate?: string;
}

export interface JournalEntry {
  id: string;
  userId: string;
  cycleId: string | null;
  injectionEventId: string | null;
  entryType: string;
  entryDate: string;
  body: string | null;
  previousDose: string | null;
  newDose: string | null;
  doseUnit: string | null;
  previousSyringeUnits: string | null;
  newSyringeUnits: string | null;
  intensityRating: number | null;
  tags: string[] | null;
  /** Created by the app (cycle changes). Can't be edited or deleted. */
  auto?: boolean;
  /** Peptide/cycle name at the time of writing, kept if the cycle is deleted. */
  cycleLabelSnapshot?: string | null;
  createdAt: string;
  updatedAt: string;
  cycleName?: string | null;
  customCompoundName?: string | null;
  cycleColor?: string | null;
}

export interface CreateCycleInput {
  peptideCatalogId?: string;
  customCompoundName?: string;
  cycleName?: string | null;
  color?: string;
  vialAmount: number;
  vialUnit: string;
  bacWaterMl: number;
  desiredDose: number;
  doseUnit: string;
  calculatedVolumeMl: number;
  calculatedSyringeUnits: number;
  syringeCapacityMl?: number;
  startDate: string;
  endDate?: string | null;
  durationWeeks?: number | null;
  ongoing?: boolean;
  scheduleRule?: {
    frequencyType: string;
    injectionsPerWeek?: number;
    daysOfWeek?: string[];
    intervalDays?: number;
    injectionTimes?: string[];
    timezone?: string;
  };
}

export interface CompleteEventInput {
  actualDose?: number;
  actualDoseUnit?: string;
  actualVolumeMl?: number;
  actualSyringeUnits?: number;
  injectionSite?: string;
  note?: string;
  completedAt?: string;
}

export interface CreateJournalEntryInput {
  cycleId?: string;
  injectionEventId?: string;
  entryType: string;
  entryDate: string;
  body?: string;
  previousDose?: string;
  newDose?: string;
  doseUnit?: string;
  previousSyringeUnits?: string;
  newSyringeUnits?: string;
  intensityRating?: number;
  tags?: string[];
}
