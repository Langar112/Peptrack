/**
 * Injection site rotation (optional — Settings → "Track injection sites").
 * Suggests the next site in a fixed left/right rotation after the last one used.
 */

export const INJECTION_SITES = [
  'Abdomen · left',
  'Abdomen · right',
  'Thigh · left',
  'Thigh · right',
  'Arm · left',
  'Arm · right',
  'Glute · left',
  'Glute · right',
] as const;

/** Old logs stored plain areas ("Abdomen") — map them onto the rotation. */
function indexOfSite(site: string | null | undefined): number {
  if (!site) return -1;
  const exact = INJECTION_SITES.indexOf(site as (typeof INJECTION_SITES)[number]);
  if (exact >= 0) return exact;
  const area = site.split(/[ ·-]/)[0].toLowerCase();
  return INJECTION_SITES.findIndex((s) => s.toLowerCase().startsWith(area));
}

/** Next site after the last one used; the first site when nothing was logged yet. */
export function suggestNextSite(lastSite: string | null | undefined): string {
  const i = indexOfSite(lastSite);
  return INJECTION_SITES[(i + 1) % INJECTION_SITES.length];
}
