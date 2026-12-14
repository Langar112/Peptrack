/**
 * notifications.ts — Local push notification scheduling for injection reminders.
 * Native-only (iOS/Android). All functions are no-ops on web.
 *
 * iOS limits 64 pending local notifications per app; we schedule at most
 * MAX_PER_CYCLE upcoming events per cycle to leave room for multiple cycles.
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { lowSupplyMessage, type LowSupplyAlert } from '@/lib/lowSupply';

type NotificationsModule = typeof import('expo-notifications');
let notificationsModule: NotificationsModule | null | undefined;
let notificationsLoadFailure:
  | { attempts: number; retryAt: number }
  | undefined;
const NOTIFICATIONS_RETRY_DELAY_MS = 1_000;

type NotificationResponseListener = Parameters<
  NotificationsModule['addNotificationResponseReceivedListener']
>[0];
export type NotificationResponse = Parameters<NotificationResponseListener>[0];
/** Every reminder opens Today, on the day of the dose it's about. */
export type TodayRoute = '/' | `/?day=${string}`;

function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Expo Go on Android removed remote push notification support in SDK 53.
 * The module logs an ERROR at load time in that environment, so skip the
 * import entirely when running inside Expo Go. Local notification scheduling
 * (dose reminders) continues to work in development builds and production.
 */
async function getNotifications(): Promise<NotificationsModule | null> {
  if (Platform.OS === 'web') return null;
  if (notificationsModule !== undefined) return notificationsModule;
  if (
    notificationsLoadFailure &&
    Date.now() < notificationsLoadFailure.retryAt
  ) {
    return null;
  }

  // Guard: expo-notifications triggers DevicePushTokenAutoRegistration on load,
  // which throws on Android Expo Go. Bail out before the import to keep the
  // app error-free in that environment.
  //
  // Constants.executionEnvironment is the supported detection API (appOwnership
  // is deprecated). In Expo Go the value is 'storeClient'; EAS development and
  // production builds both report 'bare'.
  const isExpoGo = Constants.executionEnvironment === 'storeClient';
  if (isExpoGo && Platform.OS === 'android') {
    notificationsModule = null;
    notificationsLoadFailure = undefined;
    return null;
  }

  try {
    const Notifications = await import('expo-notifications');
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowList: true,
      }),
    });
    notificationsModule = Notifications;
    notificationsLoadFailure = undefined;
  } catch {
    const attempts = (notificationsLoadFailure?.attempts ?? 0) + 1;
    notificationsLoadFailure = {
      attempts,
      // Let the next call retry immediately after the first failure. If the
      // module keeps failing, use a short cooldown rather than retrying in a
      // tight loop on every notification-related call.
      retryAt: Date.now() + (attempts > 1 ? NOTIFICATIONS_RETRY_DELAY_MS : 0),
    };
  }

  return notificationsModule ?? null;
}

const NOTIF_MAP_KEY = '@peptidetracker/notif_ids';
const MAX_PER_CYCLE = 20; // stay well under iOS 64 limit

type NotificationPermissions = Awaited<
  ReturnType<NotificationsModule['getPermissionsAsync']>
>;

function hasNotificationPermission(
  Notifications: NotificationsModule,
  permissions: NotificationPermissions,
): boolean {
  if (Platform.OS === 'ios') {
    const status = permissions.ios?.status;
    return (
      status === Notifications.IosAuthorizationStatus.AUTHORIZED ||
      status === Notifications.IosAuthorizationStatus.PROVISIONAL
    );
  }

  return (permissions.android?.importance ?? 0) > 0;
}

export async function requestNotificationPermissions(): Promise<boolean> {
  const Notifications = await getNotifications();
  if (!Notifications) return false;
  const existing = await Notifications.getPermissionsAsync();
  if (hasNotificationPermission(Notifications, existing)) return true;
  const requested = await Notifications.requestPermissionsAsync();
  return hasNotificationPermission(Notifications, requested);
}

/**
 * Subscribe to notification taps without eagerly importing expo-notifications.
 * Returns null in environments where notifications are unavailable (web and
 * Android Expo Go), so callers can always treat this as a best-effort feature.
 */
export async function addNotificationResponseReceivedListener(
  listener: NotificationResponseListener,
): Promise<ReturnType<NotificationsModule['addNotificationResponseReceivedListener']> | null> {
  const Notifications = await getNotifications();
  if (!Notifications) return null;
  return Notifications.addNotificationResponseReceivedListener(listener);
}

/**
 * Where a tapped reminder should open: Today, on the dose's day when it has one.
 * Notifications from other apps (no PepTrack data) are ignored.
 */
export function getTodayRouteFromNotificationResponse(
  response: NotificationResponse,
): TodayRoute | null {
  const data = response.notification.request.content.data ?? {};
  const day = data.day;
  if (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)) return `/?day=${day}`;
  return typeof data.cycleId === 'string' && data.cycleId.length > 0 ? '/' : null;
}

/** Kept separate from the router so tap behavior can be tested without mounting the layout. */
export function routeNotificationResponse(
  response: NotificationResponse,
  navigate: (route: TodayRoute) => void,
): void {
  const route = getTodayRouteFromNotificationResponse(response);
  if (route) navigate(route);
}

// ─── AsyncStorage map: cycleId → scheduled notification IDs ──────────────────

async function loadMap(): Promise<Record<string, string[]>> {
  try {
    const raw = await AsyncStorage.getItem(NOTIF_MAP_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

async function saveMap(map: Record<string, string[]>): Promise<void> {
  await AsyncStorage.setItem(NOTIF_MAP_KEY, JSON.stringify(map));
}

// ─── Scheduling ───────────────────────────────────────────────────────────────

export interface NotifEvent {
  scheduledAt: string;        // ISO datetime string
  plannedDose: string;
  plannedDoseUnit: string;
  plannedSyringeUnits: string;
}

/**
 * Cancel any previously scheduled notifications for this cycle, then schedule
 * the next MAX_PER_CYCLE future injection events as local notifications.
 */
export async function scheduleCycleNotifications(
  cycleId: string,
  cycleName: string,
  events: NotifEvent[],
  anyTimeReminderHour = 9,
): Promise<void> {
  const Notifications = await getNotifications();
  if (!Notifications) return;

  // Always cancel old ones first so we don't double-schedule on updates
  await cancelCycleNotifications(cycleId);

  const now = new Date();
  // Injections with no set time are stored at midnight — remind at a sane hour instead.
  const reminderTime = (e: NotifEvent) => {
    const d = new Date(e.scheduledAt);
    if (d.getHours() === 0 && d.getMinutes() === 0) d.setHours(anyTimeReminderHour, 0, 0, 0);
    return d;
  };
  const upcoming = events
    .filter((e) => reminderTime(e) > now)
    .slice(0, MAX_PER_CYCLE);

  if (upcoming.length === 0) return;

  const ids: string[] = [];

  for (const event of upcoming) {
    const triggerDate = reminderTime(event);
    const dose = `${event.plannedDose} ${event.plannedDoseUnit}`;
    const unitsNum = parseFloat(event.plannedSyringeUnits);
    const units = unitsNum > 0 ? ` (${unitsNum.toFixed(1)} units)` : '';

    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: '💉 Injection Time',
          body: `${cycleName} — ${dose}${units}`,
          sound: true,
          data: { cycleId, day: localDay(triggerDate) },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
        },
      });
      ids.push(id);
    } catch {
      // Silently skip events that can't be scheduled (e.g. trigger in the past)
    }
  }

  if (ids.length > 0) {
    const map = await loadMap();
    map[cycleId] = ids;
    await saveMap(map);
  }
}

// ─── Cancellation ─────────────────────────────────────────────────────────────

/**
 * Cancel all pending local notifications for a cycle (on delete/pause/archive).
 */
export async function cancelCycleNotifications(cycleId: string): Promise<void> {
  const Notifications = await getNotifications();
  if (!Notifications) return;
  const map = await loadMap();
  const ids = [...(map[cycleId] ?? []), ...(map[reorderKey(cycleId)] ?? []), ...(map[lowKey(cycleId)] ?? [])];
  delete map[reorderKey(cycleId)];
  delete map[lowKey(cycleId)];
  await Promise.all(
    ids.map((id) =>
      Notifications.cancelScheduledNotificationAsync(id).catch(() => {}),
    ),
  );
  delete map[cycleId];
  await saveMap(map);
}

// ─── Reorder reminders ────────────────────────────────────────────────────────

const reorderKey = (cycleId: string) => `reorder:${cycleId}`;

/**
 * One reminder on the "reorder by" date so a new vial arrives before the current
 * one runs out. Pass null to clear it.
 */
export async function scheduleReorderReminder(
  cycleId: string,
  cycleName: string,
  reorderBy: string | null,
  hour = 9,
): Promise<void> {
  const Notifications = await getNotifications();
  if (!Notifications) return;
  const map = await loadMap();
  await Promise.all(
    (map[reorderKey(cycleId)] ?? []).map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
  );
  delete map[reorderKey(cycleId)];

  const when = reorderBy ? new Date(reorderBy) : null;
  when?.setHours(hour, 0, 0, 0);
  // Past dates aren't re-notified (the Cycle tab shows a "Reorder now" badge instead).
  if (when && when > new Date()) {
    const trigger = when;
    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: '📦 Time to reorder',
          body: `${cycleName} is running low. Reorder now so it arrives before your vial runs out.`,
          data: { cycleId },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: trigger },
      });
      map[reorderKey(cycleId)] = [id];
    } catch { /* best-effort */ }
  }
  await saveMap(map);
}

// ─── Low-supply alerts ────────────────────────────────────────────────────────

const lowKey = (cycleId: string) => `low:${cycleId}`;
type LowSupplyNotif = LowSupplyAlert;

/**
 * On injection days 3 weeks out, 2 weeks out, and the last dose before the vial
 * runs out, send a low-supply alert at that injection's reminder time.
 */
export async function scheduleLowSupplyAlerts(
  cycleId: string,
  cycleName: string,
  alerts: LowSupplyNotif[],
  anyTimeReminderHour = 9,
): Promise<void> {
  const Notifications = await getNotifications();
  if (!Notifications) return;
  const map = await loadMap();
  await Promise.all(
    (map[lowKey(cycleId)] ?? []).map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})),
  );
  delete map[lowKey(cycleId)];

  const ids: string[] = [];
  const now = new Date();
  for (const a of alerts) {
    const when = new Date(a.scheduledAt);
    if (when.getHours() === 0 && when.getMinutes() === 0) when.setHours(anyTimeReminderHour, 0, 0, 0);
    when.setSeconds(when.getSeconds() + 5); // land just after the injection reminder
    if (when <= now) continue;
    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: { ...lowSupplyMessage(a.kind, cycleName), sound: true, data: { cycleId, day: localDay(when) } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
      });
      ids.push(id);
    } catch { /* best-effort */ }
  }
  if (ids.length > 0) map[lowKey(cycleId)] = ids;
  await saveMap(map);
}

/** Cancel every reminder this app scheduled (used by "Delete all data"). */
export async function cancelAllNotifications(): Promise<void> {
  const Notifications = await getNotifications();
  if (!Notifications) return;
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await saveMap({});
}
