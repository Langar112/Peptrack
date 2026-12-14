/**
 * Keeps on-device reminders in sync with the data. Called on app start and
 * (debounced) after every data change, so a rolling window of the next
 * injections + each cycle's reorder date is always scheduled.
 */
import { api } from './api';
import { enabledLowSupplyAlerts } from '@/lib/lowSupply';
import { cancelCycleNotifications, scheduleCycleNotifications, scheduleLowSupplyAlerts, scheduleReorderReminder } from './notifications';

const WINDOW_DAYS = 45;

export async function syncAllReminders(): Promise<void> {
  const [{ cycles }, settings] = await Promise.all([api.cycles.list(), api.settings.get()]);
  const now = new Date();
  const until = new Date(now);
  until.setDate(until.getDate() + WINDOW_DAYS);

  for (const cycle of cycles) {
    const name = cycle.cycleName || cycle.customCompoundName || 'Cycle';
    if (cycle.status !== 'active') {
      await cancelCycleNotifications(cycle.id);
      continue;
    }
    const { events } = await api.injectionEvents.list({
      cycleId: cycle.id,
      from: new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(),
      to: until.toISOString(),
    });
    await scheduleCycleNotifications(
      cycle.id,
      name,
      settings.remindDoses ? events.filter((e) => e.status === 'scheduled') : [],
      settings.anyTimeReminderHour,
    );
    await scheduleReorderReminder(
      cycle.id,
      name,
      settings.remindReorder ? cycle.vialTracking?.reorderBy ?? null : null,
      settings.anyTimeReminderHour,
    );
    await scheduleLowSupplyAlerts(
      cycle.id,
      name,
      enabledLowSupplyAlerts(cycle.vialTracking?.lowSupplyAlerts ?? [], settings),
      settings.anyTimeReminderHour,
    );
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
export function syncRemindersSoon(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    syncAllReminders().catch(() => { /* reminders are best-effort */ });
  }, 800);
}
