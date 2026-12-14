import React, { useState, useCallback, useEffect } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { api, subscribe, type InjectionEvent, type CycleWithRule } from '@/services/api';
import { getCycleColor } from '@/constants/colors';
import { useSettings } from '@/contexts/SettingsContext';
import { parseLocalDate } from '@/lib/schedule';
import { notify } from '@/lib/confirm';
import { INJECTION_SITES, suggestNextSite } from '@/lib/sites';

const DAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

function isSameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function startOfWeek(d: Date, firstDay = 0) {
  const day = d.getDay();
  const diff = (day - firstDay + 7) % 7;
  const s = new Date(d);
  s.setDate(d.getDate() - diff);
  s.setHours(0, 0, 0, 0);
  return s;
}

function addDays(d: Date, n: number) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/** Let the modal finish closing before navigating (RN removed InteractionManager). */
function afterModalClose(fn: () => void) {
  setTimeout(fn, 300);
}

function isAllDay(scheduledAt: string): boolean {
  const d = new Date(scheduledAt);
  return d.getHours() === 0 && d.getMinutes() === 0;
}

function weekOfCycle(scheduledAt: string, cycleStartDate: string): number {
  const ev = new Date(scheduledAt);
  const cy = parseLocalDate(cycleStartDate);
  const diff = ev.getTime() - cy.getTime();
  return Math.floor(diff / (7 * 24 * 60 * 60 * 1000)) + 1;
}

function statusColor(status: string, colors: any) {
  switch (status) {
    case 'completed': return colors.success;
    case 'skipped': return colors.mutedForeground;
    case 'missed': return colors.destructive;
    default: return colors.primary;
  }
}

function CycleDot({ color }: { color?: string | null }) {
  return (
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: getCycleColor(color), marginRight: 4 }} />
  );
}

function EventLabel({ event, colors }: { event: InjectionEvent; colors: any }) {
  const name = event.cycleName || event.customCompoundName || 'Unknown';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}>
      <CycleDot color={event.cycleColor} />
      <Text numberOfLines={1} style={{ fontSize: 10, fontFamily: 'Inter_500Medium', color: colors.foreground, flex: 1 }}>
        {name} {event.plannedDose}{event.plannedDoseUnit}
      </Text>
    </View>
  );
}

export default function CalendarScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const topPad = Platform.OS === 'web' ? 16 : insets.top;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const { settings, updateSettings } = useSettings();
  const hiddenCycles = new Set(settings.calendarHiddenCycles ?? []);
  const toggleCycleVisible = (id: string) => {
    const next = new Set(hiddenCycles);
    if (next.has(id)) next.delete(id); else next.add(id);
    if (Platform.OS !== 'web') Haptics.selectionAsync();
    updateSettings({ calendarHiddenCycles: [...next] }).catch(() => {});
  };
  const firstDay = settings.firstDayOfWeek === 'monday' ? 1 : 0;
  const dayAbbr = firstDay === 1 ? [...DAY_ABBR.slice(1), DAY_ABBR[0]] : DAY_ABBR;

  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [events, setEvents] = useState<InjectionEvent[]>([]);
  const [cycles, setCycles] = useState<CycleWithRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedEvent, setSelectedEvent] = useState<InjectionEvent | null>(null);
  const [eventModal, setEventModal] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [completeNote, setCompleteNote] = useState('');
  const [completeSite, setCompleteSite] = useState('');
  const [suggestedSite, setSuggestedSite] = useState<string>(INJECTION_SITES[0]);
  // Pre-select the next site in the rotation when an injection is opened.
  useEffect(() => {
    if (!eventModal || !settings.trackInjectionSites) return;
    api.injectionEvents.lastSite().then((last) => {
      const next = suggestNextSite(last);
      setSuggestedSite(next);
      setCompleteSite((cur) => cur || next);
    });
  }, [eventModal, settings.trackInjectionSites]);

  const openEditCycle = useCallback((id: string) => {
    setEventModal(false);
    afterModalClose(() => {
      router.push({ pathname: '/add-cycle', params: { editId: id } });
    });
  }, [router]);

  const fetchData = useCallback(async () => {
    try {
      let fromDate: Date, toDate: Date;
      if (viewMode === 'monthly') {
        // Whole visible grid, including the spill-over days of adjacent months
        fromDate = startOfWeek(startOfMonth(currentDate), firstDay);
        toDate = addDays(fromDate, 42);
      } else if (viewMode === 'weekly') {
        fromDate = startOfWeek(currentDate, firstDay);
        toDate = addDays(fromDate, 7);
      } else {
        fromDate = new Date(currentDate);
        fromDate.setHours(0, 0, 0, 0);
        toDate = addDays(fromDate, 1);
      }
      const [evRes, cyRes] = await Promise.all([
        api.injectionEvents.list({ from: fromDate.toISOString(), to: new Date(toDate.getTime() - 1).toISOString() }),
        api.cycles.list(),
      ]);
      setEvents(evRes.events);
      setCycles(cyRes.cycles.filter((c) => c.status === 'active' || c.status === 'paused'));
    } catch {
      // storage read failures leave the last good data on screen
    } finally {
      setIsLoading(false);
    }
  }, [currentDate, viewMode, firstDay]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useFocusEffect(useCallback(() => { fetchData(); }, [fetchData]));
  useEffect(() => subscribe(fetchData), [fetchData]);

  const eventsOnDay = useCallback((date: Date) => {
    return events.filter((e) => !hiddenCycles.has(e.cycleId) && isSameDay(new Date(e.scheduledAt), date));
  }, [events, settings.calendarHiddenCycles]);

  const handleMarkComplete = async () => {
    if (!selectedEvent) return;
    setCompleting(true);
    try {
      await api.injectionEvents.complete(selectedEvent.id, {
        injectionSite: completeSite || undefined,
        note: completeNote || undefined,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEventModal(false);
      setSelectedEvent(null);
      setCompleteNote('');
      setCompleteSite('');
    } catch {
      notify('Error', 'Failed to mark as completed. Please try again.');
    } finally {
      setCompleting(false);
    }
  };

  const handleMarkSkipped = async () => {
    if (!selectedEvent) return;
    try {
      await api.injectionEvents.skip(selectedEvent.id);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setEventModal(false);
      setSelectedEvent(null);
    } catch {
      notify('Error', 'Failed to mark as skipped.');
    }
  };

  const handleUndo = async () => {
    if (!selectedEvent) return;
    try {
      await api.injectionEvents.undo(selectedEvent.id);
      Haptics.selectionAsync();
      setEventModal(false);
      setSelectedEvent(null);
    } catch {
      notify('Error', 'Could not undo.');
    }
  };

  const shift = (dir: 1 | -1) => {
    if (viewMode === 'monthly') {
      const d = new Date(currentDate.getFullYear(), currentDate.getMonth() + dir, 1);
      setCurrentDate(d);
    } else {
      setCurrentDate(addDays(currentDate, viewMode === 'weekly' ? 7 * dir : dir));
    }
  };

  const headerLabel = () => {
    if (viewMode === 'monthly') return `${MONTH_NAMES[currentDate.getMonth()]} ${currentDate.getFullYear()}`;
    if (viewMode === 'weekly') {
      const ws = startOfWeek(currentDate, firstDay);
      const we = addDays(ws, 6);
      return `${ws.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${we.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    return currentDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  };

  const s = makeStyles(colors);

  // ── Monthly View ──────────────────────────────────────────────────────────
  const renderMonthlyView = () => {
    const monthStart = startOfMonth(currentDate);
    const firstDayOfGrid = startOfWeek(monthStart, firstDay);
    const days: Date[] = [];
    for (let i = 0; i < 42; i++) days.push(addDays(firstDayOfGrid, i));

    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        {/* Day headers */}
        <View style={{ flexDirection: 'row' }}>
          {dayAbbr.map((d) => (
            <View key={d} style={{ flex: 1, alignItems: 'center', paddingVertical: 8 }}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>{d}</Text>
            </View>
          ))}
        </View>

        {/* Calendar grid */}
        {Array.from({ length: 6 }, (_, w) => (
          <View key={w} style={{ flexDirection: 'row' }}>
            {days.slice(w * 7, w * 7 + 7).map((d) => {
              const dayEvents = eventsOnDay(d);
              const hasEvents = dayEvents.length > 0;
              const isToday = isSameDay(d, today);
              const isSelected = selectedDate ? isSameDay(d, selectedDate) : false;
              const isCurrentMonth = d.getMonth() === currentDate.getMonth();

              // Determine dominant status colour for the day highlight
              const hasCompleted = dayEvents.some((e) => e.status === 'completed');
              const hasMissed = dayEvents.some((e) => e.status === 'missed');
              const hasScheduled = dayEvents.some((e) => e.status === 'scheduled');
              const dominantColor = hasCompleted
                ? colors.success
                : hasMissed
                ? colors.destructive
                : hasScheduled
                ? colors.primary
                : colors.mutedForeground;

              return (
                <TouchableOpacity
                  key={d.toISOString()}
                  style={[
                    s.dayCell,
                    hasEvents && !isSelected && { backgroundColor: dominantColor + '12' },
                    isSelected && { backgroundColor: colors.primary + '22' },
                    isToday && { borderColor: colors.primary, borderWidth: 1.5 },
                  ]}
                  onPress={() => setSelectedDate(isSelected ? null : d)}
                  onLongPress={() => { setCurrentDate(d); setViewMode('daily'); }}
                  activeOpacity={0.7}
                >
                  {/* Day number — circled on injection days */}
                  <View style={[
                    s.dayNumWrap,
                    isToday && { backgroundColor: colors.primary },
                    hasEvents && !isToday && { backgroundColor: dominantColor + '25' },
                  ]}>
                    <Text style={[
                      s.dayNum,
                      !isCurrentMonth && { color: colors.border },
                      hasEvents && !isToday && { color: dominantColor, fontFamily: 'Inter_700Bold' },
                      isToday && { color: colors.primaryForeground, fontFamily: 'Inter_700Bold' },
                    ]}>
                      {d.getDate()}
                    </Text>
                  </View>

                  {/* Status dots — one per event (max 4) */}
                  {hasEvents && (
                    <View style={s.dotRow}>
                      {dayEvents.slice(0, 4).map((ev) => (
                        <View
                          key={ev.id}
                          style={[s.eventDot, { backgroundColor: getCycleColor(ev.cycleColor) }]}
                        />
                      ))}
                      {dayEvents.length > 4 && (
                        <Text style={{ fontSize: 8, color: colors.mutedForeground, lineHeight: 8 }}>+{dayEvents.length - 4}</Text>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        ))}

        {/* Selected day detail */}
        {selectedDate && (
          <View style={s.dayDetail}>
            <TouchableOpacity onPress={() => { setCurrentDate(selectedDate); setViewMode('daily'); }}>
              <Text style={s.dayDetailTitle}>
                {selectedDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
              </Text>
            </TouchableOpacity>
            {eventsOnDay(selectedDate).length === 0 ? (
              <Text style={s.emptyDayText}>No injections scheduled</Text>
            ) : (
              eventsOnDay(selectedDate).map((ev) => (
                <TouchableOpacity
                  key={ev.id}
                  style={s.eventCard}
                  onPress={() => { setSelectedEvent(ev); setEventModal(true); }}
                  activeOpacity={0.75}
                >
                  <EventDetailRow event={ev} colors={colors} />
                </TouchableOpacity>
              ))
            )}
          </View>
        )}
      </ScrollView>
    );
  };

  // ── Weekly View ──────────────────────────────────────────────────────────
  const renderWeeklyView = () => {
    const weekStart = startOfWeek(currentDate, firstDay);
    const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        {weekDays.map((d) => {
          const dayEvents = eventsOnDay(d);
          const isToday = isSameDay(d, today);
          return (
            <View key={d.toISOString()} style={[s.weekDayRow, isToday && { backgroundColor: colors.primary + '08' }]}>
              <View style={s.weekDayLabel}>
                <Text style={[s.weekDayAbbr, isToday && { color: colors.primary }]}>
                  {d.toLocaleDateString(undefined, { weekday: 'short' })}
                </Text>
                <View style={[s.weekDayNum, isToday && { backgroundColor: colors.primary }]}>
                  <Text style={[s.weekDayNumText, isToday && { color: colors.primaryForeground }]}>
                    {d.getDate()}
                  </Text>
                </View>
              </View>
              <View style={s.weekDayEvents}>
                {dayEvents.length === 0 ? (
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.border, paddingVertical: 12 }}>—</Text>
                ) : (
                  dayEvents.map((ev) => (
                    <TouchableOpacity
                      key={ev.id}
                      style={s.weekEventCard}
                      onPress={() => { setSelectedEvent(ev); setEventModal(true); }}
                      activeOpacity={0.75}
                    >
                      <EventDetailRow event={ev} colors={colors} compact />
                    </TouchableOpacity>
                  ))
                )}
              </View>
            </View>
          );
        })}
      </ScrollView>
    );
  };

  // ── Daily View ───────────────────────────────────────────────────────────
  const renderDailyView = () => {
    const dayEvents = eventsOnDay(currentDate);
    const allDay = dayEvents.filter((e) => isAllDay(e.scheduledAt));
    const timed = dayEvents.filter((e) => !isAllDay(e.scheduledAt));
    const done = dayEvents.filter((e) => e.status === 'completed').length;
    const renderList = (list: InjectionEvent[]) =>
      list.map((ev) => (
        <TouchableOpacity key={ev.id} style={s.eventCard} onPress={() => { setSelectedEvent(ev); setEventModal(true); }} activeOpacity={0.75}>
          <EventDetailRow event={ev} colors={colors} />
        </TouchableOpacity>
      ));
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 16, paddingBottom: 120 }}>
        {dayEvents.length === 0 ? (
          <View style={{ alignItems: 'center', paddingTop: 48 }}>
            <Feather name="sun" size={36} color={colors.border} />
            <Text style={[s.emptyDayText, { marginTop: 12 }]}>No injections this day</Text>
          </View>
        ) : (
          <>
            <Text style={[s.label, { marginBottom: 12 }]}>{done} of {dayEvents.length} done</Text>
            {allDay.length ? <Text style={[s.label, { fontSize: 11, marginBottom: 8 }]}>Any time</Text> : null}
            {renderList(allDay)}
            {timed.length ? <Text style={[s.label, { fontSize: 11, marginVertical: 8 }]}>Scheduled</Text> : null}
            {renderList(timed)}
          </>
        )}
      </ScrollView>
    );
  };

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.navigate('/')} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', paddingVertical: 6, marginBottom: 4 }} accessibilityRole="button" accessibilityLabel="Back to Today">
          <Feather name="chevron-left" size={20} color={colors.primary} />
          <Text style={{ fontSize: 15, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>Today</Text>
        </TouchableOpacity>
        <View style={s.headerTop}>
          <TouchableOpacity onPress={() => shift(-1)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Previous">
            <Feather name="chevron-left" size={22} color={colors.foreground} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setCurrentDate(new Date()); setSelectedDate(null); }} accessibilityLabel="Jump to today">
            <Text style={s.headerMonth}>{headerLabel()}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => shift(1)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Next">
            <Feather name="chevron-right" size={22} color={colors.foreground} />
          </TouchableOpacity>
        </View>

        <View style={s.headerActions}>
          <View style={[s.viewToggle, { backgroundColor: colors.muted }]}>
            {(['daily', 'weekly', 'monthly'] as const).map((m) => (
              <TouchableOpacity
                key={m}
                style={[s.viewToggleBtn, viewMode === m && { backgroundColor: colors.card }]}
                onPress={() => { setViewMode(m); Haptics.selectionAsync(); }}
              >
                <Text style={[s.viewToggleTxt, viewMode === m && { color: colors.foreground, fontFamily: 'Inter_600SemiBold' }]}>
                  {m === 'monthly' ? 'Month' : m === 'weekly' ? 'Week' : 'Day'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <TouchableOpacity style={[s.addBtn, { marginLeft: 8 }]} onPress={() => router.push('/select-peptide')} accessibilityLabel="Add cycle">
            <Feather name="plus" size={18} color={colors.primaryForeground} />
            <Text style={s.addBtnText}>Cycle</Text>
          </TouchableOpacity>
        </View>

        {/* Active cycles — tap to change any setting */}
        {cycles.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 6 }}>
            {cycles.map((c) => {
              const off = hiddenCycles.has(c.id);
              const color = getCycleColor(c.color);
              const label = c.cycleName || c.customCompoundName || 'Cycle';
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[
                    s.cycleChip,
                    { borderColor: off ? colors.border : color + '80' },
                    off ? { backgroundColor: 'transparent', borderStyle: 'dashed' } : { backgroundColor: color + '18' },
                  ]}
                  onPress={() => toggleCycleVisible(c.id)}
                  onLongPress={() => openEditCycle(c.id)}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: !off }}
                  accessibilityLabel={`${off ? 'Show' : 'Hide'} ${label} on calendar`}
                >
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: off ? 'transparent' : color, borderWidth: off ? 1.5 : 0, borderColor: color }} />
                  <Text style={[s.cycleChipText, off && { color: colors.mutedForeground, textDecorationLine: 'line-through' }]} numberOfLines={1}>{label}</Text>
                  {off ? <Feather name="eye-off" size={11} color={colors.mutedForeground} /> : null}
                  {!off && c.status === 'paused' ? <Feather name="pause" size={11} color={colors.warning} /> : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}
        {cycles.length > 0 ? (
          <Text style={s.chipHint}>Tap to show or hide · hold to edit</Text>
        ) : null}
      </View>

      {isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : viewMode === 'monthly' ? renderMonthlyView() : viewMode === 'weekly' ? renderWeeklyView() : renderDailyView()}

      {/* Event Detail Modal */}
      <Modal visible={eventModal} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setEventModal(false)}>
        {selectedEvent && (
          <View style={[s.modal, { backgroundColor: colors.background }]}>
            <View style={[s.modalHeader, { borderTopWidth: 4, borderTopColor: getCycleColor(selectedEvent.cycleColor) }]}>
              <Text style={s.modalTitle}>Injection Details</Text>
              <TouchableOpacity onPress={() => { setEventModal(false); setCompleteNote(''); setCompleteSite(''); }}>
                <Feather name="x" size={22} color={colors.foreground} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
              {/* Info rows */}
              <View style={s.infoGrid}>
                <InfoRow label="Compound" value={selectedEvent.cycleName || selectedEvent.customCompoundName || 'Unknown'} colors={colors} />
                <InfoRow label="Planned Dose" value={`${selectedEvent.plannedDose} ${selectedEvent.plannedDoseUnit}`} colors={colors} />
                {parseFloat(selectedEvent.plannedSyringeUnits) > 0 ? (
                  <InfoRow label="Syringe Units" value={`${parseFloat(selectedEvent.plannedSyringeUnits).toFixed(1)} units`} colors={colors} />
                ) : null}
                <InfoRow label="Scheduled" value={new Date(selectedEvent.scheduledAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: isAllDay(selectedEvent.scheduledAt) ? undefined : 'short' })} colors={colors} />
                {selectedEvent.cycleStartDate && (
                  <InfoRow label="Cycle Week" value={`Week ${weekOfCycle(selectedEvent.scheduledAt, selectedEvent.cycleStartDate)}`} colors={colors} />
                )}
                <InfoRow label="Status" value={selectedEvent.status.charAt(0).toUpperCase() + selectedEvent.status.slice(1)} colors={colors} valueColor={statusColor(selectedEvent.status, colors)} />
              </View>

              {selectedEvent.status === 'scheduled' || selectedEvent.status === 'missed' ? (
                <>
                  <View style={s.divider} />
                  <Text style={[s.label, { marginBottom: 12 }]}>Mark Completed</Text>

                  {settings.trackInjectionSites ? (<>
                  <Text style={[s.label, { marginBottom: 6, fontSize: 11 }]}>Injection Site · suggested {suggestedSite}</Text>
                  <View style={s.chipRow}>
                    {INJECTION_SITES.map((site) => (
                      <TouchableOpacity
                        key={site}
                        style={[s.siteChip, completeSite === site && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                        onPress={() => setCompleteSite(completeSite === site ? '' : site)}
                      >
                        <Text style={[s.siteChipText, completeSite === site && { color: colors.primaryForeground }]}>{site}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  </>) : null}

                  <Text style={[s.label, { marginBottom: 6, fontSize: 11, marginTop: 12 }]}>Note (optional)</Text>
                  <TextInput
                    style={[s.textArea, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
                    value={completeNote}
                    onChangeText={setCompleteNote}
                    placeholder="Add a note..."
                    placeholderTextColor={colors.mutedForeground}
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                  />

                  <TouchableOpacity
                    style={[s.primaryBtn, { marginTop: 16 }, completing && { opacity: 0.7 }]}
                    onPress={handleMarkComplete}
                    disabled={completing}
                  >
                    {completing ? <ActivityIndicator color={colors.primaryForeground} /> : (
                      <>
                        <Feather name="check" size={18} color={colors.primaryForeground} />
                        <Text style={s.primaryBtnText}>Mark Completed</Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity style={[s.secondaryBtn, { marginTop: 10 }]} onPress={handleMarkSkipped}>
                    <Text style={s.secondaryBtnText}>Mark Skipped</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  {selectedEvent.injectionSite ? <InfoRow label="Site" value={selectedEvent.injectionSite} colors={colors} /> : null}
                  {selectedEvent.note ? <InfoRow label="Note" value={selectedEvent.note} colors={colors} /> : null}
                  <TouchableOpacity style={[s.secondaryBtn, { marginTop: 16 }]} onPress={handleUndo}>
                    <Text style={s.secondaryBtnText}>Undo — mark not done</Text>
                  </TouchableOpacity>
                </>
              )}

              <View style={s.divider} />
              <TouchableOpacity style={s.linkRow} onPress={() => openEditCycle(selectedEvent.cycleId)}>
                <Feather name="sliders" size={16} color={colors.primary} />
                <Text style={s.linkText}>Change cycle settings</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={s.linkRow}
                onPress={() => { setEventModal(false); afterModalClose(() => router.push(`/cycle/${selectedEvent.cycleId}`)); }}
              >
                <Feather name="info" size={16} color={colors.primary} />
                <Text style={s.linkText}>View cycle, vial & notes</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        )}
      </Modal>

    </View>
  );
}

function InfoRow({ label, value, colors, valueColor }: { label: string; value: string; colors: any; valueColor?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
      <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{label}</Text>
      <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: valueColor ?? colors.foreground, maxWidth: '60%', textAlign: 'right' }}>{value}</Text>
    </View>
  );
}

function EventDetailRow({ event, colors, compact = false }: { event: InjectionEvent; colors: any; compact?: boolean }) {
  const name = event.cycleName || event.customCompoundName || 'Unknown';
  const cycleColor = getCycleColor(event.cycleColor);
  const status = statusColor(event.status, colors);
  const t = isAllDay(event.scheduledAt) ? null : new Date(event.scheduledAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const units = parseFloat(event.plannedSyringeUnits);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 3, borderRadius: 2, backgroundColor: cycleColor, alignSelf: 'stretch', minHeight: 32 }} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: compact ? 13 : 15, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{name}</Text>
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
          {event.plannedDose} {event.plannedDoseUnit}{units > 0 ? ` · ${units.toFixed(1)}u` : ''}{t ? ` · ${t}` : ''}
        </Text>
        {!compact && (
          <View style={{ alignSelf: 'flex-start', marginTop: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: status + '20' }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: status }}>{event.status}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { paddingHorizontal: 16, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
    headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
    headerMonth: { fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground },
    headerActions: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
    viewToggle: { flexDirection: 'row', borderRadius: 8, padding: 2, flex: 1 },
    viewToggleBtn: { flex: 1, paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
    viewToggleTxt: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.mutedForeground },
    iconBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
    addBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
    addBtnText: { fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.primaryForeground },
    dayCell: { flex: 1, minHeight: 72, borderWidth: 0.5, borderColor: colors.border + '40', padding: 4, alignItems: 'center' },
    dayNumWrap: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
    dayNum: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.foreground },
    dotRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 3 },
    eventDot: { width: 7, height: 7, borderRadius: 3.5 },
    dayDetail: { backgroundColor: colors.card, margin: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 16 },
    dayDetailTitle: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground, marginBottom: 12 },
    emptyDayText: { fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground },
    eventCard: { backgroundColor: colors.muted, borderRadius: colors.radius - 4, padding: 12, marginBottom: 8 },
    weekDayRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, minHeight: 64 },
    weekDayLabel: { width: 56, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 12, paddingLeft: 8 },
    weekDayAbbr: { fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, textTransform: 'uppercase' },
    weekDayNum: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    weekDayNumText: { fontSize: 15, fontFamily: 'Inter_600SemiBold', color: colors.foreground },
    weekDayEvents: { flex: 1, padding: 8, gap: 6 },
    weekEventCard: { backgroundColor: colors.muted, borderRadius: colors.radius - 6, padding: 10 },
    // modals
    modal: { flex: 1, paddingTop: 20 },
    modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
    modalTitle: { fontSize: 20, fontFamily: 'Inter_700Bold', color: colors.foreground },
    infoGrid: { marginBottom: 8 },
    divider: { height: 1, backgroundColor: colors.border, marginVertical: 16 },
    label: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.8 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    siteChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    siteChipText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.foreground },
    textArea: { borderWidth: 1, borderRadius: colors.radius, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, fontSize: 15, fontFamily: 'Inter_400Regular', minHeight: 80, textAlignVertical: 'top' },
    headerTitle: { fontSize: 28, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: -0.5 },
    subtitle: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground },
    primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 14, paddingHorizontal: 24 },
    primaryBtnText: { fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.primaryForeground },
    secondaryBtn: { alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 14, borderWidth: 1, borderColor: colors.border },
    secondaryBtnText: { fontSize: 15, fontFamily: 'Inter_500Medium', color: colors.foreground },
    cycleChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, borderWidth: 1, backgroundColor: colors.card, maxWidth: 180 },
    chipHint: { fontSize: 11, fontFamily: 'Inter_500Medium', color: colors.mutedForeground, marginTop: 2 },
    cycleChipText: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground, flexShrink: 1 },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
    linkText: { fontSize: 15, fontFamily: 'Inter_600SemiBold', color: colors.primary },
  });
}
