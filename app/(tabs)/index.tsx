import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { useSettings } from '@/contexts/SettingsContext';
import { api, subscribe, type CycleWithRule, type InjectionEvent } from '@/services/api';
import { getCycleColor } from '@/constants/colors';
import { toLocalDateString } from '@/lib/schedule';
import { INJECTION_SITES, suggestNextSite } from '@/lib/sites';
import { confirm, notify } from '@/lib/confirm';

/**
 * Home: today's doses with one-tap logging, a week strip, reorder heads-up,
 * what's coming up, and a first-run checklist. Full calendar is one tap away.
 */

type Ev = InjectionEvent & { cycleName?: string | null; customCompoundName?: string | null; cycleColor?: string | null };

const DAY = 86_400_000;
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const sameDay = (a: Date, b: Date) => toLocalDateString(a) === toLocalDateString(b);
const isAllDay = (iso: string) => { const d = new Date(iso); return d.getHours() === 0 && d.getMinutes() === 0; };
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const nameOf = (e: Ev) => e.cycleName || e.customCompoundName || 'Dose';
const fmtShort = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function relDay(d: Date, today: Date): string {
  const diff = Math.round((startOfDay(d).getTime() - today.getTime()) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff > 1 && diff < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return fmtShort(d);
}

type Status = { label: string; tone: 'done' | 'late' | 'due' | 'missed' | 'muted' };

function statusOf(e: Ev, now: Date): Status {
  if (e.status === 'completed') return { label: 'Done', tone: 'done' };
  if (e.status === 'skipped') return { label: 'Skipped', tone: 'muted' };
  if (e.status === 'missed') return { label: 'Missed', tone: 'missed' };
  const at = new Date(e.scheduledAt);
  if (!sameDay(at, now)) return { label: at > now ? 'Scheduled' : 'Missed', tone: at > now ? 'muted' : 'missed' };
  if (isAllDay(e.scheduledAt)) return { label: 'Due today', tone: 'due' };
  return at <= now ? { label: `Late · ${fmtTime(e.scheduledAt)}`, tone: 'late' } : { label: `Due ${fmtTime(e.scheduledAt)}`, tone: 'due' };
}

export default function TodayScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { settings, updateSettings } = useSettings();
  const topPad = Platform.OS === 'web' ? 12 : insets.top + 8;

  const [events, setEvents] = useState<Ev[]>([]);
  const [cycles, setCycles] = useState<CycleWithRule[]>([]);
  const [anyLogged, setAnyLogged] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  // A tapped reminder opens Today on that dose's day (?day=YYYY-MM-DD).
  const { day } = useLocalSearchParams<{ day?: string }>();
  useEffect(() => {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    const d = new Date(day + 'T00:00:00');
    if (!Number.isNaN(d.getTime())) setSelected(startOfDay(d));
    router.setParams({ day: undefined });
  }, [day]);
  const [siteFor, setSiteFor] = useState<Ev | null>(null);
  const [site, setSite] = useState<string>(INJECTION_SITES[0]);
  const [suggested, setSuggested] = useState<string>(INJECTION_SITES[0]);

  const today = startOfDay(new Date());
  const now = new Date();

  const load = useCallback(async () => {
    try {
      const t = startOfDay(new Date());
      const [ev, cy, all] = await Promise.all([
        api.injectionEvents.list({ from: addDays(t, -3).toISOString(), to: addDays(t, 45).toISOString() }),
        api.cycles.list(),
        api.injectionEvents.list(),
      ]);
      setEvents(ev.events as Ev[]);
      setCycles(cy.cycles);
      setAnyLogged(all.events.some((e) => e.status === 'completed'));
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => subscribe(load), [load]);

  const onDay = useCallback(
    (d: Date) => events.filter((e) => sameDay(new Date(e.scheduledAt), d)).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
    [events],
  );

  // Week strip: 3 days back, today, 3 ahead.
  const week = useMemo(() => {
    return [-3, -2, -1, 0, 1, 2, 3].map((off) => {
      const d = addDays(today, off);
      const list = onDay(d);
      const done = list.filter((e) => e.status === 'completed' || e.status === 'skipped').length;
      let mark: 'none' | 'done' | 'missed' | 'progress' | 'future' = 'none';
      if (list.length) {
        if (off < 0) mark = list.some((e) => e.status === 'missed' || e.status === 'scheduled') ? 'missed' : 'done';
        else if (off === 0) mark = done === list.length ? 'done' : 'progress';
        else mark = 'future';
      }
      return { d, off, mark, done, total: list.length };
    });
  }, [today.getTime(), onDay]);

  const dayEvents = onDay(selected);
  const viewingToday = sameDay(selected, today);
  const doneCount = dayEvents.filter((e) => e.status === 'completed').length;

  // Next dose (shown when nothing is due on the selected day).
  const upcoming = events.filter((e) => e.status === 'scheduled' && startOfDay(new Date(e.scheduledAt)) > selected);
  const nextDay = upcoming.length ? startOfDay(new Date(upcoming[0].scheduledAt)) : null;
  const nextDayEvents = nextDay ? upcoming.filter((e) => sameDay(new Date(e.scheduledAt), nextDay)) : [];
  // Coming up: one row per peptide — its next dose — soonest first.
  const nextDoseCardShown = dayEvents.length === 0 && !!nextDay;
  const seenCycles = new Set<string>(nextDoseCardShown ? nextDayEvents.map((e) => e.cycleId) : []);
  const comingUp = upcoming.filter((e) => {
    if (seenCycles.has(e.cycleId)) return false;
    seenCycles.add(e.cycleId);
    return true;
  }).slice(0, 5);

  // Reorder heads-up: overdue or due within 3 days.
  const soon = addDays(today, 3);
  const reorders = cycles
    .filter((c) => c.status === 'active' && c.vialTracking?.reorderBy && new Date(c.vialTracking.reorderBy) <= soon)
    .sort((a, b) => (a.vialTracking!.reorderBy! < b.vialTracking!.reorderBy! ? -1 : 1))
    .slice(0, 2);

  // First-run checklist.
  const steps = [
    { label: 'Started', done: true },
    { label: 'Add a cycle', done: cycles.length > 0 },
    { label: 'Log first dose', done: anyLogged },
  ];
  const showChecklist = !settings.onboardingDismissed && !steps.every((s) => s.done);

  const logNow = async (e: Ev, injectionSite?: string) => {
    try {
      await api.injectionEvents.complete(e.id, injectionSite ? { injectionSite } : {});
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      notify('Error', 'Could not log that dose. Please try again.');
    }
  };

  const onLog = async (e: Ev) => {
    if (!settings.trackInjectionSites) return logNow(e);
    const next = suggestNextSite(await api.injectionEvents.lastSite());
    setSuggested(next);
    setSite(next);
    setSiteFor(e);
  };

  const onUndo = async (e: Ev) => {
    if (!(await confirm('Undo this log?', `${nameOf(e)} goes back to not done.`, 'Undo'))) return;
    await api.injectionEvents.undo(e.id);
    Haptics.selectionAsync();
  };

  const s = makeStyles(colors);
  const toneColor = (t: Status['tone']) =>
    ({ done: colors.success, late: '#B45309', due: colors.primary, missed: colors.destructive, muted: colors.mutedForeground })[t];

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={s.header}>
          <View style={{ flex: 1 }}>
            <Text style={s.date}>{selected.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</Text>
            <TouchableOpacity disabled={viewingToday} onPress={() => setSelected(today)} accessibilityRole="button">
              <Text style={s.title}>{viewingToday ? 'Today' : relDay(selected, today)}</Text>
              {!viewingToday ? <Text style={s.backToday}>Back to today</Text> : null}
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={s.monthBtn} onPress={() => router.navigate('/calendar')} accessibilityLabel="Month view">
            <Feather name="calendar" size={17} color={colors.primary} />
            <Text style={s.monthBtnText}>Month</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.iconBtn} onPress={() => router.push('/settings')} accessibilityLabel="Settings">
            <Feather name="settings" size={19} color={colors.foreground} />
          </TouchableOpacity>
        </View>

        {/* First-run checklist */}
        {showChecklist ? (
          <View style={s.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={s.cardTitle}>Getting started</Text>
              <TouchableOpacity onPress={() => updateSettings({ onboardingDismissed: true })} accessibilityLabel="Hide getting started" hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Feather name="x" size={18} color={colors.mutedForeground} />
              </TouchableOpacity>
            </View>
            <View style={s.steps}>
              {steps.map((st, i) => (
                <View key={st.label} style={s.step}>
                  <View style={[s.stepDot, st.done ? { backgroundColor: colors.success, borderColor: colors.success } : { borderColor: colors.primary }]}>
                    {st.done ? <Feather name="check" size={13} color="#FFFFFF" /> : <Text style={{ color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold' }}>{i + 1}</Text>}
                  </View>
                  <Text style={[s.stepLabel, st.done && { color: colors.mutedForeground }]}>{st.label}</Text>
                </View>
              ))}
            </View>
            {!steps[1].done ? (
              <TouchableOpacity style={s.primaryBtn} onPress={() => router.push('/select-peptide')}>
                <Feather name="plus" size={18} color={colors.primaryForeground} />
                <Text style={s.primaryBtnText}>Add your first cycle</Text>
              </TouchableOpacity>
            ) : (
              <Text style={s.hint}>Tap <Text style={{ fontFamily: 'Inter_700Bold' }}>Log</Text> on a dose below when you take it.</Text>
            )}
          </View>
        ) : null}

        {/* Week strip */}
        {cycles.length > 0 ? (
          <View style={[s.card, { paddingHorizontal: 6, paddingVertical: 10 }]}>
            <View style={s.week}>
              {week.map((w) => {
                const sel = sameDay(w.d, selected);
                const isToday = w.off === 0;
                return (
                  <TouchableOpacity
                    key={w.off}
                    style={[s.dayCell, sel && { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]}
                    onPress={() => { setSelected(w.d); Haptics.selectionAsync(); }}
                    accessibilityRole="button"
                    accessibilityLabel={`${w.d.toDateString()}, ${w.total} doses`}
                  >
                    <Text style={[s.dayLabel, isToday && { color: colors.primary }]}>{w.d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3)}</Text>
                    <Text style={[s.dayNum, isToday && { color: colors.primary, fontFamily: 'Inter_800ExtraBold' }]}>{w.d.getDate()}</Text>
                    {w.mark === 'done' ? (
                      <View style={[s.mark, { backgroundColor: colors.success }]}><Feather name="check" size={11} color="#FFFFFF" /></View>
                    ) : w.mark === 'missed' ? (
                      <View style={[s.mark, { backgroundColor: colors.destructive + '22' }]}><Text style={{ color: colors.destructive, fontSize: 12, fontFamily: 'Inter_800ExtraBold' }}>!</Text></View>
                    ) : w.mark === 'progress' ? (
                      <View style={[s.mark, { width: 30, backgroundColor: colors.primary + '22' }]}><Text style={{ color: colors.primary, fontSize: 10.5, fontFamily: 'Inter_800ExtraBold' }}>{w.done}/{w.total}</Text></View>
                    ) : w.mark === 'future' ? (
                      <View style={s.mark}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.mutedForeground }} /></View>
                    ) : (
                      <View style={s.mark} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        {loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} /> : null}

        {/* Doses for the selected day */}
        {!loading && dayEvents.length > 0 ? (
          <View style={{ gap: 10 }}>
            <View style={s.sectionHead}>
              <Text style={s.sectionTitle}>{viewingToday ? 'Due today' : selected < today ? 'That day' : 'Scheduled'}</Text>
              <Text style={s.sectionMeta}>{doneCount} of {dayEvents.length} done</Text>
            </View>
            {dayEvents.map((e) => {
              const st = statusOf(e, now);
              const color = getCycleColor(e.cycleColor);
              const done = e.status === 'completed';
              const units = parseFloat(e.plannedSyringeUnits);
              const canLog = e.status === 'scheduled' ? startOfDay(new Date(e.scheduledAt)) <= today : e.status === 'missed';
              return (
                <View key={e.id} style={[s.doseCard, { borderLeftColor: color }, done && { backgroundColor: colors.success + '0D', borderColor: colors.success + '55' }]}>
                  <TouchableOpacity style={s.doseBlock} onPress={() => router.push(`/cycle/${e.cycleId}`)} accessibilityLabel={`Open ${nameOf(e)}`}>
                    <Text style={[s.doseVal, done && { opacity: 0.6 }]} numberOfLines={1} adjustsFontSizeToFit>{e.plannedDose}</Text>
                    <Text style={s.doseUnits}>{e.plannedDoseUnit}{units > 0 ? ` · ${Math.round(units * 10) / 10}u` : ''}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={{ flex: 1, minWidth: 0 }} onPress={() => router.push(`/cycle/${e.cycleId}`)}>
                    <Text style={s.doseName} numberOfLines={1}>{nameOf(e)}</Text>
                    <View style={[s.badge, { backgroundColor: toneColor(st.tone) + '1F' }]}>
                      <Text style={[s.badgeText, { color: toneColor(st.tone) }]}>
                        {done && e.completedAt ? `Done · ${fmtTime(e.completedAt)}` : st.label}
                      </Text>
                    </View>
                    {done && e.injectionSite ? <Text style={s.siteText}>{e.injectionSite}</Text> : null}
                  </TouchableOpacity>
                  {done ? (
                    <TouchableOpacity style={[s.logBtn, s.logBtnDone]} onPress={() => onUndo(e)} accessibilityLabel={`Undo ${nameOf(e)}`}>
                      <Feather name="check" size={22} color={colors.success} />
                    </TouchableOpacity>
                  ) : canLog ? (
                    <TouchableOpacity style={s.logBtn} onPress={() => onLog(e)} accessibilityLabel={`Log ${nameOf(e)} ${e.plannedDose} ${e.plannedDoseUnit}`}>
                      <MaterialCommunityIcons name="needle" size={20} color={colors.primaryForeground} />
                      <Text style={s.logBtnText}>{e.status === 'missed' ? 'Late' : 'Log'}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {/* Nothing due: next dose countdown */}
        {!loading && dayEvents.length === 0 && cycles.length > 0 ? (
          nextDay ? (
            <View style={s.card}>
              <Text style={s.nextLabel}>{viewingToday ? 'Nothing due today' : 'Nothing scheduled this day'}</Text>
              <Text style={s.nextBig}>
                {Math.round((nextDay.getTime() - selected.getTime()) / DAY) === 1 ? 'Next dose tomorrow' : `Next dose in ${Math.round((nextDay.getTime() - selected.getTime()) / DAY)} days`}
              </Text>
              <Text style={s.nextDate}>{nextDay.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</Text>
              {nextDayEvents.map((e) => (
                <View key={e.id} style={s.upRow}>
                  <View style={[s.dot, { backgroundColor: getCycleColor(e.cycleColor) }]} />
                  <Text style={s.upName}>{nameOf(e)} · {e.plannedDose} {e.plannedDoseUnit}</Text>
                  {!isAllDay(e.scheduledAt) ? <Text style={s.upWhen}>{fmtTime(e.scheduledAt)}</Text> : null}
                </View>
              ))}
            </View>
          ) : (
            <View style={s.card}>
              <Text style={s.nextLabel}>Nothing scheduled</Text>
              <Text style={s.hint}>All your cycles are paused or finished.</Text>
            </View>
          )
        ) : null}

        {/* Reorder heads-up */}
        {reorders.map((c) => {
          const vt = c.vialTracking!;
          const pct = vt.totalDoses > 0 ? Math.max(0.04, Math.min(1, vt.remainingDoses / vt.totalDoses)) : 0;
          const overdue = new Date(vt.reorderBy!) <= today;
          return (
            <TouchableOpacity key={c.id} style={s.reorder} onPress={() => router.push(`/cycle/${c.id}`)} activeOpacity={0.85}>
              <View style={s.vial} accessibilityElementsHidden>
                <View style={[s.vialFill, { height: `${pct * 100}%` }]} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.reorderTitle}>
                  {overdue ? `Reorder ${c.cycleName || c.customCompoundName} now` : `Reorder ${c.cycleName || c.customCompoundName} by ${fmtShort(new Date(vt.reorderBy!))}`}
                </Text>
                <Text style={s.reorderSub}>
                  {vt.remainingDoses} {vt.remainingDoses === 1 ? 'dose' : 'doses'} left{vt.runOutDate ? ` · runs out ${fmtShort(new Date(vt.runOutDate))}` : ''}
                </Text>
              </View>
              <Feather name="chevron-right" size={18} color="#9A3412" />
            </TouchableOpacity>
          );
        })}

        {/* Coming up */}
        {comingUp.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text style={s.sectionTitle}>Coming up</Text>
            <View style={[s.card, { padding: 0 }]}>
              {comingUp.map((e, i) => (
                <TouchableOpacity key={e.id} style={[s.upRow, { paddingHorizontal: 14, paddingVertical: 12, marginTop: 0 }, i < comingUp.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border }]} onPress={() => router.push(`/cycle/${e.cycleId}`)}>
                  <View style={[s.dot, { backgroundColor: getCycleColor(e.cycleColor) }]} />
                  <Text style={s.upName} numberOfLines={1}>{nameOf(e)} · {e.plannedDose} {e.plannedDoseUnit}</Text>
                  <Text style={s.upWhen}>{relDay(new Date(e.scheduledAt), today)}{isAllDay(e.scheduledAt) ? '' : ` ${fmtTime(e.scheduledAt)}`}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Injection site picker (only when site tracking is on) */}
      <Modal visible={!!siteFor} transparent animationType="slide" onRequestClose={() => setSiteFor(null)}>
        <View style={s.sheetBackdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 20 }]}>
            <Text style={s.sheetTitle}>Where did you inject?</Text>
            <Text style={s.hint}>Suggested next: {suggested}</Text>
            <View style={s.siteGrid}>
              {INJECTION_SITES.map((opt) => (
                <TouchableOpacity
                  key={opt}
                  style={[s.siteChip, site === opt && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => setSite(opt)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: site === opt }}
                >
                  <Text style={[s.siteChipText, site === opt && { color: colors.primaryForeground }]}>{opt}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              style={s.primaryBtn}
              onPress={async () => { const e = siteFor!; setSiteFor(null); await logNow(e, site); }}
            >
              <Text style={s.primaryBtnText}>Log dose</Text>
            </TouchableOpacity>
            <TouchableOpacity style={{ alignItems: 'center', paddingVertical: 12 }} onPress={() => setSiteFor(null)}>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 15 }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 120, gap: 16 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    date: { fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground },
    title: { fontSize: 30, fontFamily: 'Inter_800ExtraBold', color: colors.foreground, letterSpacing: -0.6, marginTop: 2 },
    backToday: { fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.primary, marginTop: 2 },
    monthBtn: { height: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '14', flexDirection: 'row', alignItems: 'center', gap: 7 },
    monthBtnText: { fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary },
    iconBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
    card: { backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 16 },
    cardTitle: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground },
    steps: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 14 },
    step: { alignItems: 'center', gap: 6, flex: 1 },
    stepDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
    stepLabel: { fontSize: 12.5, fontFamily: 'Inter_600SemiBold', color: colors.foreground, textAlign: 'center' },
    hint: { fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, lineHeight: 18 },
    primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.primary, borderRadius: 14, paddingVertical: 14, marginTop: 4 },
    primaryBtnText: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primaryForeground },
    week: { flexDirection: 'row' },
    dayCell: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 6, borderRadius: 12, borderWidth: 1.5, borderColor: 'transparent', minHeight: 44 },
    dayLabel: { fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground },
    dayNum: { fontSize: 17, fontFamily: 'Inter_600SemiBold', color: colors.foreground },
    mark: { height: 20, minWidth: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    sectionTitle: { fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground },
    sectionMeta: { fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground },
    doseCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 6, padding: 10, paddingLeft: 12, minHeight: 78 },
    doseBlock: { width: 72, alignItems: 'center', justifyContent: 'center', paddingRight: 10, borderRightWidth: 1, borderRightColor: colors.border, alignSelf: 'stretch' },
    doseVal: { fontSize: 19, fontFamily: 'Inter_800ExtraBold', color: colors.foreground, textAlign: 'center' },
    doseUnits: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, marginTop: 2 },
    doseName: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground },
    badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, marginTop: 5 },
    badgeText: { fontSize: 12, fontFamily: 'Inter_700Bold' },
    siteText: { fontSize: 12, fontFamily: 'Inter_500Medium', color: colors.mutedForeground, marginTop: 4 },
    logBtn: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', gap: 1 },
    logBtnDone: { backgroundColor: colors.success + '1F', borderWidth: 2, borderColor: colors.success },
    logBtnText: { fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primaryForeground },
    nextLabel: { fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground },
    nextBig: { fontSize: 26, fontFamily: 'Inter_800ExtraBold', color: colors.foreground, marginTop: 4, letterSpacing: -0.4 },
    nextDate: { fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.mutedForeground, marginTop: 2, marginBottom: 6 },
    upRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
    dot: { width: 10, height: 10, borderRadius: 5 },
    upName: { flex: 1, fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground },
    upWhen: { fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground },
    reorder: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFF7ED', borderWidth: 1, borderColor: '#FED7AA', borderRadius: 16, padding: 12 },
    vial: { width: 24, height: 42, borderRadius: 6, borderWidth: 2, borderColor: '#C2410C', backgroundColor: '#FFFFFF', overflow: 'hidden', justifyContent: 'flex-end' },
    vialFill: { backgroundColor: '#F97316', width: '100%' },
    reorderTitle: { fontSize: 14, fontFamily: 'Inter_700Bold', color: '#7C2D12' },
    reorderSub: { fontSize: 12.5, fontFamily: 'Inter_500Medium', color: '#9A3412', marginTop: 2 },
    sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.background, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, gap: 10 },
    sheetTitle: { fontSize: 19, fontFamily: 'Inter_700Bold', color: colors.foreground },
    siteGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 6 },
    siteChip: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, minHeight: 40 },
    siteChipText: { fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.foreground },
  });
}
