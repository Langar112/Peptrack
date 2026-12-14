import { describe, expect, it } from 'vitest';
import { INJECTION_SITES, suggestNextSite } from './sites';

describe('suggestNextSite', () => {
  it('starts at the first site', () => expect(suggestNextSite(null)).toBe('Abdomen · left'));
  it('alternates sides, then moves to the next area', () => {
    expect(suggestNextSite('Abdomen · left')).toBe('Abdomen · right');
    expect(suggestNextSite('Abdomen · right')).toBe('Thigh · left');
  });
  it('wraps around', () => expect(suggestNextSite(INJECTION_SITES[INJECTION_SITES.length - 1])).toBe('Abdomen · left'));
  it('understands older plain-area logs', () => expect(suggestNextSite('Thigh')).toBe('Thigh · right'));
});
