/**
 * App data API. Same shape as the old REST client, but everything is stored
 * on the device (see services/localDb.ts). No server, no login.
 */
import * as db from './localDb';
import type {
  CompleteEventInput,
  CreateCycleInput,
  CreateJournalEntryInput,
  UserSettings,
} from './types';

export * from './types';
export { LocalDbError as ApiError, subscribe } from './localDb';

export const api = {
  settings: {
    get: () => db.getSettings(),
    update: (patch: Partial<UserSettings>) => db.updateSettings(patch),
    deleteAll: () => db.deleteAllData(),
    exportJson: () => db.exportData(),
    importJson: (json: string) => db.importData(json),
  },

  cycles: {
    list: async () => ({ cycles: await db.listCycles() }),
    get: async (id: string) => ({ cycle: await db.getCycle(id) }),
    create: async (data: CreateCycleInput) => ({ cycle: await db.createCycle(data) }),
    update: async (id: string, data: Partial<CreateCycleInput> & { applyFrom?: string }) => ({
      cycle: await db.updateCycle(id, data),
    }),
    delete: async (id: string) => {
      await db.deleteCycle(id);
      return { success: true };
    },
    archive: async (id: string) => ({ cycle: await db.setCycleStatus(id, 'archived') }),
    pause: async (id: string) => ({ cycle: await db.setCycleStatus(id, 'paused') }),
    resume: async (id: string) => ({ cycle: await db.setCycleStatus(id, 'active') }),
    lastSetupFor: (peptideId?: string | null, name?: string | null) => db.lastSetupFor(peptideId, name),
    newVial: async (id: string, vial?: { vialAmount?: number; vialUnit?: string; bacWaterMl?: number }) => ({
      cycle: await db.startNewVial(id, vial),
    }),
  },

  injectionEvents: {
    list: async (params?: { cycleId?: string; from?: string; to?: string }) => ({
      events: await db.listEvents(params),
    }),
    complete: async (id: string, data?: CompleteEventInput) => ({ event: await db.completeEvent(id, data) }),
    skip: async (id: string, note?: string) => ({ event: await db.skipEvent(id, note) }),
    undo: async (id: string) => ({ event: await db.undoEvent(id) }),
    lastSite: () => db.lastInjectionSite(),
  },

  journal: {
    list: async (params?: { type?: string; cycleId?: string; search?: string; from?: string; to?: string }) => ({
      entries: await db.listJournal(params),
    }),
    create: async (data: CreateJournalEntryInput) => ({ entry: await db.createJournal(data) }),
    update: async (id: string, data: Partial<CreateJournalEntryInput>) => ({ entry: await db.updateJournal(id, data) }),
    delete: async (id: string) => {
      await db.deleteJournal(id);
      return { success: true };
    },
  },
};
