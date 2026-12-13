import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { api, subscribe, type CycleWithRule, type JournalEntry } from '@/services/api';
import { cancelCycleNotifications } from '@/services/notifications';
import { CYCLE_COLORS, CYCLE_COLOR_FOREGROUND, getCycleColor } from '@/constants/colors';
import { describeSchedule, parseLocalDate } from '@/lib/schedule';
import { confirm, notify } from '@/lib/confirm';

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return 'Ongoing';
  return (dateStr.length === 10 ? parseLocalDate(dateStr) : new Date(dateStr)).toLocaleDateString(undefined, {
    month: 'long', day: 'numeric', year: 'numeric',
  });
}

function weekOfCycle(startDate: string): number {
  const start = new Date(startDate + 'T00:00:00');
  const now = new Date();
  const diff = now.getTime() - start.getTime();
  return Math.max(1, Math.floor(diff / (7 * 24 * 60 * 60 * 1000)) + 1);
}

function statusColor(status: string, colors: any) {
  if (status === 'active') return colors.success;
  if (status === 'paused') return colors.warning;
  if (status === 'archived') return colors.mutedForeground;
  return colors.mutedForeground;
}

function freqLabel(cycle: CycleWithRule): string {
  return describeSchedule(cycle.scheduleRule);
}

function formatQuantity(value: number): string {
  return value.toFixed(2).replace(/\.?0+$/, '');
}

export default function CycleDetailScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const topPad = Platform.OS === 'web' ? 20 : insets.top;

  const [cycle, setCycle] = useState<CycleWithRule | null>(null);
  const [notes, setNotes] = useState<JournalEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isActing, setIsActing] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [{ cycle }, { entries }] = await Promise.all([api.cycles.get(id), api.journal.list({ cycleId: id })]);
      setCycle(cycle);
      setNotes(entries);
    } catch {
      setCycle(null);
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => subscribe(load), [load]);

  // Color is cosmetic — saved instantly, never written to the journal.
  const setColor = async (color: string) => {
    if (!cycle || cycle.color === color) return;
    Haptics.selectionAsync();
    setCycle({ ...cycle, color });
    try { await api.cycles.update(cycle.id, { color }); } catch { load(); }
  };

  const handleNewVial = async () => {
    if (!cycle) return;
    const ok = await confirm(
      'Start a new vial?',
      `Resets “left in vial” to a full ${cycle.vialAmount} ${cycle.vialUnit} vial from today. Logged in your journal.`,
      'New vial',
    );
    if (!ok) return;
    await api.cycles.newVial(cycle.id);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleAction = async (action: 'pause' | 'resume' | 'archive' | 'delete') => {
    const labels = {
      pause: { title: 'Pause Cycle', msg: 'Pause this cycle? Reminders stop until you resume.', btn: 'Pause', danger: false },
      resume: { title: 'Resume Cycle', msg: 'Resume this cycle from today?', btn: 'Resume', danger: false },
      archive: { title: 'Archive Cycle', msg: 'Archive this cycle? History and notes are kept.', btn: 'Archive', danger: false },
      delete: { title: 'Delete Cycle', msg: 'Permanently delete this cycle and its injection history? Journal notes are kept. This cannot be undone.', btn: 'Delete', danger: true },
    }[action];
    if (!(await confirm(labels.title, labels.msg, labels.btn, labels.danger))) return;

    setIsActing(true);
    try {
      if (action === 'pause') await api.cycles.pause(id!);
      else if (action === 'resume') await api.cycles.resume(id!);
      else if (action === 'archive') await api.cycles.archive(id!);
      else await api.cycles.delete(id!);
      if (action !== 'resume') await cancelCycleNotifications(id!);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (action === 'delete' || action === 'archive') router.back();
    } catch {
      notify('Error', `Failed to ${action} cycle.`);
    } finally {
      setIsActing(false);
    }
  };

  const s = makeStyles(colors);

  if (isLoading) {
    return (
      <View style={[s.container, { paddingTop: topPad, alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!cycle) {
    return (
      <View style={[s.container, { paddingTop: topPad, alignItems: 'center', justifyContent: 'center' }]}>
        <Feather name="alert-circle" size={48} color={colors.border} />
        <Text style={[s.name, { marginTop: 16, textAlign: 'center' }]}>Cycle not found</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 16 }}>
          <Text style={{ color: colors.primary, fontFamily: 'Inter_500Medium' }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const name = cycle.cycleName || cycle.customCompoundName || 'Cycle';
  const currentWeek = cycle.status === 'active' ? weekOfCycle(cycle.startDate) : null;
  const cycleColor = getCycleColor(cycle.color);

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Feather name="chevron-left" size={26} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={s.headerTitle} numberOfLines={1}>{name}</Text>
        <TouchableOpacity
          onPress={() => router.push({ pathname: '/add-cycle', params: { editId: cycle.id } })}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Feather name="edit-2" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 80 }}>
        {/* Hero */}
        <View style={[s.hero, { borderTopColor: cycleColor }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <View style={[s.statusBadge, { backgroundColor: statusColor(cycle.status, colors) + '20' }]}>
              <View style={[s.statusDot, { backgroundColor: statusColor(cycle.status, colors) }]} />
              <Text style={[s.statusText, { color: statusColor(cycle.status, colors) }]}>
                {cycle.status.charAt(0).toUpperCase() + cycle.status.slice(1)}
              </Text>
            </View>
            {currentWeek && (
              <View style={[s.statusBadge, { backgroundColor: cycleColor + '18' }]}>
                <Text style={[s.statusText, { color: cycleColor }]}>Week {currentWeek}{cycle.durationWeeks ? ` of ${cycle.durationWeeks}` : ''}</Text>
              </View>
            )}
          </View>
          <Text style={s.dose}>{cycle.desiredDose} {cycle.doseUnit}</Text>
          <Text style={s.doseLabel}>
            per injection{parseFloat(cycle.calculatedSyringeUnits) > 0 ? ` · ${parseFloat(cycle.calculatedSyringeUnits).toFixed(1)} units` : ''}
          </Text>
          {cycle.cycleName && cycle.customCompoundName ? (
            <Text style={[s.doseLabel, { marginTop: 2 }]}>{cycle.customCompoundName}</Text>
          ) : null}
          <View style={s.swatchRow}>
            {CYCLE_COLORS.map((opt) => {
              const selected = cycle.color === opt.value;
              return (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => setColor(opt.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${opt.label} color`}
                  style={[s.swatch, { backgroundColor: opt.color }, selected && s.swatchSelected]}
                >
                  {selected ? <Feather name="check" size={13} color={CYCLE_COLOR_FOREGROUND} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Info Grid */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Cycle Details</Text>
          <View style={s.card}>
            <InfoRow label="Start Date" value={formatDate(cycle.startDate)} colors={colors} />
            <InfoRow label="End Date" value={formatDate(cycle.endDate)} colors={colors} />
            <InfoRow label="Duration" value={cycle.ongoing ? 'Ongoing' : cycle.durationWeeks ? `${cycle.durationWeeks} weeks` : '—'} colors={colors} />
            <InfoRow label="Schedule" value={freqLabel(cycle)} colors={colors} last />
          </View>
        </View>

        <View style={s.section}>
          <Text style={s.sectionTitle}>Vial Information</Text>
          <View style={s.card}>
            <InfoRow label="Vial Strength" value={`${cycle.vialAmount} ${cycle.vialUnit}`} colors={colors} />
            <InfoRow label="BAC Water" value={`${cycle.bacWaterMl} mL`} colors={colors} />
            {parseFloat(cycle.calculatedVolumeMl) > 0 ? (
              <InfoRow label="Volume" value={`${parseFloat(cycle.calculatedVolumeMl).toFixed(3)} mL`} colors={colors} />
            ) : null}
            <InfoRow label="Syringe" value={`${parseFloat(cycle.syringeCapacityMl) === 0.5 ? '0.5' : '1.0'} mL U-100`} colors={colors} />
            <InfoRow label="Vial opened" value={formatDate(cycle.vialStartedAt)} colors={colors} last />
          </View>
          <View style={[s.remainingCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[s.remainingIcon, { backgroundColor: cycleColor + '18' }]}>
              <Feather name="droplet" size={18} color={cycleColor} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[s.remainingLabel, { color: colors.mutedForeground }]}>Doses left in vial</Text>
              {cycle.vialTracking ? (
                <>
                  <Text style={[s.remainingValue, { color: colors.foreground }]}>
                    {cycle.vialTracking.remainingDoses} {cycle.vialTracking.remainingDoses === 1 ? 'dose' : 'doses'}
                  </Text>
                  <Text style={[s.remainingHint, { color: colors.mutedForeground }]}>
                    {formatQuantity(cycle.vialTracking.remainingAmount)} {cycle.vialTracking.remainingAmountUnit} remaining
                    {' · '}
                    {formatQuantity(cycle.vialTracking.usedDoses)} of {formatQuantity(cycle.vialTracking.totalDoses)} used
                  </Text>
                  {cycle.status === 'active' ? (
                    <Text style={[s.remainingHint, { color: cycle.vialTracking.reorderBy && new Date(cycle.vialTracking.reorderBy) <= new Date() ? colors.destructive : colors.primary, fontFamily: 'Inter_600SemiBold', marginTop: 6 }]}>
                      {cycle.vialTracking.runOutDate
                        ? `Runs out ${formatDate(cycle.vialTracking.runOutDate)} · reorder by ${formatDate(cycle.vialTracking.reorderBy)}`
                        : 'This vial covers the rest of the cycle'}
                    </Text>
                  ) : null}
                </>
              ) : (
                <Text style={[s.remainingHint, { color: colors.mutedForeground }]}>
                  Add a valid vial strength and dose to track remaining doses.
                </Text>
              )}
            </View>
          </View>
          {cycle.vialTracking ? (
            <TouchableOpacity style={[s.inlineBtn, { borderColor: cycleColor }]} onPress={handleNewVial} activeOpacity={0.8}>
              <Feather name="refresh-cw" size={15} color={cycleColor} />
              <Text style={[s.inlineBtnText, { color: cycleColor }]}>I started a new vial</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Notes for this peptide */}
        <View style={s.section}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <Text style={[s.sectionTitle, { marginBottom: 0 }]}>Notes & Changes</Text>
            <TouchableOpacity onPress={() => router.push({ pathname: '/journal', params: { cycleId: cycle.id, compose: '1' } })}>
              <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>+ Add note</Text>
            </TouchableOpacity>
          </View>
          <View style={s.card}>
            {notes.length === 0 ? (
              <Text style={{ padding: 16, fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>No notes yet.</Text>
            ) : (
              notes.slice(0, 5).map((n, i) => (
                <View key={n.id} style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: i === Math.min(notes.length, 5) - 1 ? 0 : StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>
                    {new Date(n.entryDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} · {n.auto ? 'Auto' : n.entryType.replace('_', ' ')}
                  </Text>
                  <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground, marginTop: 3 }} numberOfLines={4}>
                    {n.body || (n.previousDose ? `${n.previousDose} → ${n.newDose} ${n.doseUnit ?? ''}` : '—')}
                  </Text>
                </View>
              ))
            )}
            {notes.length > 5 ? (
              <TouchableOpacity onPress={() => router.push({ pathname: '/journal', params: { cycleId: cycle.id } })} style={{ padding: 14, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
                <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>See all {notes.length} in Journal</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Actions */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Actions</Text>
          <View style={s.card}>
            {cycle.status === 'active' && (
              <ActionRow icon="pause-circle" label="Pause Cycle" onPress={() => handleAction('pause')} colors={colors} />
            )}
            {cycle.status === 'paused' && (
              <ActionRow icon="play-circle" label="Resume Cycle" onPress={() => handleAction('resume')} colors={colors} />
            )}
            {cycle.status !== 'archived' && (
              <ActionRow icon="archive" label="Archive Cycle" onPress={() => handleAction('archive')} colors={colors} />
            )}
            <ActionRow icon="trash-2" label="Delete Cycle" onPress={() => handleAction('delete')} colors={colors} danger last />
          </View>
        </View>

        {isActing && (
          <View style={{ alignItems: 'center', paddingVertical: 16 }}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function InfoRow({ label, value, colors, last }: { label: string; value: string; colors: any; last?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
      <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{label}</Text>
      <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground, maxWidth: '55%', textAlign: 'right' }}>{value}</Text>
    </View>
  );
}

function ActionRow({ icon, label, onPress, colors, danger = false, last = false }: any) {
  return (
    <TouchableOpacity
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Feather name={icon} size={18} color={danger ? colors.destructive : colors.foreground} />
      <Text style={{ fontSize: 15, fontFamily: 'Inter_400Regular', color: danger ? colors.destructive : colors.foreground }}>{label}</Text>
    </TouchableOpacity>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
    headerTitle: { fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground, flex: 1, textAlign: 'center', marginHorizontal: 12 },
    hero: { padding: 24, borderBottomWidth: 1, borderBottomColor: colors.border, borderTopWidth: 4 },
    statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    statusText: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
    dose: { fontSize: 40, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: -1, marginTop: 8 },
    doseLabel: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 4 },
    section: { paddingHorizontal: 20, marginTop: 24 },
    sectionTitle: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 },
    card: { backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
    name: { fontSize: 22, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: -0.3 },
    remainingCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, padding: 16, borderRadius: colors.radius, borderWidth: 1 },
    remainingIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    remainingLabel: { fontSize: 12, fontFamily: 'Inter_600SemiBold', textTransform: 'uppercase', letterSpacing: 0.6 },
    remainingValue: { fontSize: 23, fontFamily: 'Inter_700Bold', marginTop: 3 },
    remainingHint: { fontSize: 12, fontFamily: 'Inter_400Regular', marginTop: 3 },
    swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
    swatch: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
    swatchSelected: { borderWidth: 2, borderColor: colors.foreground },
    inlineBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10, paddingVertical: 12, borderRadius: colors.radius, borderWidth: 1.5 },
    inlineBtnText: { fontSize: 14, fontFamily: 'Inter_600SemiBold' },
  });
}
