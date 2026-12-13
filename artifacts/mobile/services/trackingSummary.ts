import type { InjectionEvent } from './api';
export function trackingWindow(now: Date) {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const tomorrow = new Date(start); tomorrow.setDate(tomorrow.getDate() + 1);
  const end = new Date(start); end.setDate(end.getDate() + 8); end.setMilliseconds(-1);
  return { start, tomorrow, end };
}
export function summarizeTracking(events: readonly InjectionEvent[], now: Date) {
  const { start, tomorrow, end } = trackingWindow(now);
  const ordered = [...events].filter(e => Number.isFinite(Date.parse(e.scheduledAt)))
    .sort((a,b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  const today = ordered.filter(e => new Date(e.scheduledAt) >= start && new Date(e.scheduledAt) < tomorrow);
  const upcoming = ordered.filter(e => new Date(e.scheduledAt) >= tomorrow && new Date(e.scheduledAt) <= end && e.status === 'scheduled');
  return { today, upcoming, completed: today.filter(e => e.status === 'completed').length };
}
