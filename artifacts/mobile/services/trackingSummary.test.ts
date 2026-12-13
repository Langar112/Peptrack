import { describe, expect, it } from 'vitest';
import type { InjectionEvent } from './api';
import { summarizeTracking, trackingWindow } from './trackingSummary';
const now = new Date(2026, 11, 13, 12);
const event = (id: string, at: Date, status = 'scheduled') => ({ id, scheduledAt: at.toISOString(), status } as InjectionEvent);
describe('tracking dashboard', () => {
  it('uses local calendar boundaries and includes the entire seventh upcoming day', () => {
    const {start, tomorrow, end} = trackingWindow(now);
    expect(start.getHours()).toBe(0); expect(tomorrow.getDate()).toBe(14);
    expect(end.getDate()).toBe(20); expect(end.getHours()).toBe(23); expect(end.getMilliseconds()).toBe(999);
  });
  it('orders events and counts completed only', () => {
    const input = [event('next', new Date(2026,11,15,8)), event('late', new Date(2026,11,13,18),'skipped'),
      event('first',new Date(2026,11,13,8),'completed'), event('outside',new Date(2026,11,21,0)),
      event('future-skipped',new Date(2026,11,14,9),'skipped')];
    const result = summarizeTracking(input,now);
    expect(result.today.map(e=>e.id)).toEqual(['first','late']);
    expect(result.upcoming.map(e=>e.id)).toEqual(['next']);
    expect(result.completed).toBe(1); expect(input[0].id).toBe('next');
  });
  it('handles empty records', () => expect(summarizeTracking([],now)).toEqual({today:[],upcoming:[],completed:0}));
});
