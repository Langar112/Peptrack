import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { api, subscribe, type CycleWithRule } from '@/services/api';
import { getCycleColor } from '@/constants/colors';
import { CALCULATOR_ENABLED } from '@/constants/features';
import { describeSchedule, parseLocalDate } from '@/lib/schedule';
import { CycleIcon } from '@/components/TabIcons';

const fmtDate = (d?: string | null, withYear = false) =>
  d
    ? (d.length === 10 ? parseLocalDate(d) : new Date(d)).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        ...(withYear ? { year: 'numeric' } : {}),
      })
    : '—';

const fmtQty = (n: number) => (Math.round(n * 100) / 100).toString();

function cycleWeek(c: CycleWithRule): { week: number; total: number | null; pct: number | null } {
  const start = parseLocalDate(c.startDate).getTime();
  const week = Math.max(1, Math.floor((Date.now() - start) / (7 * 86_400_000)) + 1);
  if (c.endDate) {
    const end = parseLocalDate(c.endDate).getTime() + 86_400_000;
    const total = Math.max(1, Math.round((end - start) / (7 * 86_400_000)));
    const pct = Math.min(1, Math.max(0, (Date.now() - start) / (end - start)));
    return { week: Math.min(week, total), total, pct };
  }
  return { week, total: null, pct: null };
}

export default function CyclesScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const topPad = Platform.OS === 'web' ? 8 : insets.top;

  const [cycles, setCycles] = useState<CycleWithRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showPast, setShowPast] = useState(false);

  const load = useCallback(async () => {
    try {
      const { cycles } = await api.cycles.list();
      setCycles(cycles);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => subscribe(load), [load]);

  const active = cycles.filter((c) => c.status === 'active');
  const paused = cycles.filter((c) => c.status === 'paused');
  const past = cycles.filter((c) => c.status === 'archived' || c.status === 'completed');
  const s = makeStyles(colors);

  const renderCard = (c: CycleWithRule) => {
    const color = getCycleColor(c.color);
    const title = c.cycleName || c.customCompoundName || 'Cycle';
    const subtitle = c.cycleName ? c.customCompoundName : null;
    const wk = cycleWeek(c);
    const vt = c.vialTracking;
    const now = new Date();
    const reorderDue = vt?.reorderBy ? new Date(vt.reorderBy) <= now : false;
    const vialPct = vt && vt.totalDoses > 0 ? Math.max(0, Math.min(1, vt.remainingDoses / vt.totalDoses)) : 0;

    return (
      <TouchableOpacity
        key={c.id}
        style={[s.card, { borderLeftColor: color }]}
        activeOpacity={0.8}
        onPress={() => router.push(`/cycle/${c.id}`)}
        accessibilityRole="button"
        accessibilityLabel={`Open ${title}`}
      >
        <View style={s.cardTop}>
          <View style={[s.swatch, { backgroundColor: color }]} />
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle} numberOfLines={1}>{title}</Text>
            {subtitle ? <Text style={s.cardSub} numberOfLines={1}>{subtitle}</Text> : null}
          </View>
          {c.status === 'paused' ? (
            <View style={[s.badge, { backgroundColor: colors.warning + '22' }]}>
              <Text style={[s.badgeText, { color: colors.warning }]}>Paused</Text>
            </View>
          ) : c.status !== 'active' ? (
            <View style={[s.badge, { backgroundColor: colors.muted }]}>
              <Text style={[s.badgeText, { color: colors.mutedForeground }]}>{c.status}</Text>
            </View>
          ) : null}
          <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
        </View>

        <Text style={s.meta}>
          {c.desiredDose} {c.doseUnit} · {describeSchedule(c.scheduleRule)}
        </Text>

        {/* Dates */}
        <View style={s.datesRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.miniLabel}>Started</Text>
            <Text style={s.miniValue}>{fmtDate(c.startDate, true)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.miniLabel}>Ends</Text>
            <Text style={s.miniValue}>{c.ongoing || !c.endDate ? 'Ongoing' : fmtDate(c.endDate, true)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.miniLabel}>Week</Text>
            <Text style={s.miniValue}>{wk.total ? `${wk.week} of ${wk.total}` : wk.week}</Text>
          </View>
        </View>
        {wk.pct !== null && c.status === 'active' ? (
          <View style={s.track}><View style={[s.fill, { width: `${wk.pct * 100}%`, backgroundColor: color }]} /></View>
        ) : null}

        {/* Vial */}
        {vt ? (
          <View style={s.vialBox}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <MaterialCommunityIcons name="flask-outline" size={16} color={vt.remainingDoses <= 2 ? colors.warning : colors.foreground} />
              <Text style={s.vialText}>
                {fmtQty(vt.remainingAmount)} {vt.remainingAmountUnit} left · {vt.remainingDoses} {vt.remainingDoses === 1 ? 'dose' : 'doses'}
              </Text>
            </View>
            <View style={[s.track, { marginTop: 8 }]}>
              <View style={[s.fill, { width: `${vialPct * 100}%`, backgroundColor: vt.remainingDoses <= 2 ? colors.warning : color }]} />
            </View>
            {c.status === 'active' ? (
              reorderDue ? (
                <View style={[s.reorder, { backgroundColor: colors.destructive + '18' }]}>
                  <Feather name="alert-triangle" size={13} color={colors.destructive} />
                  <Text style={[s.reorderText, { color: colors.destructive }]}>
                    Reorder now — runs out {fmtDate(vt.runOutDate)}
                  </Text>
                </View>
              ) : vt.reorderBy ? (
                <View style={[s.reorder, { backgroundColor: colors.primary + '14' }]}>
                  <Feather name="package" size={13} color={colors.primary} />
                  <Text style={[s.reorderText, { color: colors.primary }]}>
                    Reorder by {fmtDate(vt.reorderBy)} · runs out {fmtDate(vt.runOutDate)}
                  </Text>
                </View>
              ) : (
                <Text style={[s.reorderText, { color: colors.success, marginTop: 8 }]}>Vial covers the rest of this cycle</Text>
              )
            ) : null}
          </View>
        ) : (
          <Text style={[s.meta, { marginTop: 10, fontStyle: 'italic' }]}>Add vial size to track what’s left and when to reorder.</Text>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>Cycles</Text>
          <Text style={s.subtitle}>{active.length} active{paused.length ? ` · ${paused.length} paused` : ''}</Text>
        </View>
        {CALCULATOR_ENABLED ? (
          <TouchableOpacity style={s.iconBtn} onPress={() => router.push('/calculator')} accessibilityLabel="Dosage calculator">
            <MaterialCommunityIcons name="calculator-variant-outline" size={20} color={colors.foreground} />
          </TouchableOpacity>
        ) : null}
        {Platform.OS !== 'web' ? (
          <TouchableOpacity style={[s.iconBtn, { marginLeft: 8 }]} onPress={() => router.push('/settings')} accessibilityLabel="Settings">
            <Feather name="settings" size={18} color={colors.foreground} />
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 140 }}
        refreshControl={<RefreshControl refreshing={false} onRefresh={load} tintColor={colors.primary} />}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity style={s.addBtn} onPress={() => router.push('/select-peptide')} activeOpacity={0.85}>
          <Feather name="plus" size={18} color={colors.primaryForeground} />
          <Text style={s.addBtnText}>Add Cycle</Text>
        </TouchableOpacity>

        {isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
        ) : cycles.length === 0 ? (
          <View style={s.empty}>
            <CycleIcon size={44} color={colors.border} />
            <Text style={s.emptyTitle}>No cycles yet</Text>
            <Text style={s.emptyText}>Add your first cycle to get reminders, track what’s left in the vial, and know when to reorder.</Text>
          </View>
        ) : (
          <>
            {active.map(renderCard)}
            {paused.map(renderCard)}
            {past.length > 0 ? (
              <>
                <TouchableOpacity style={s.pastToggle} onPress={() => setShowPast((v) => !v)}>
                  <Text style={s.pastToggleText}>Past cycles ({past.length})</Text>
                  <Feather name={showPast ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
                </TouchableOpacity>
                {showPast ? past.map(renderCard) : null}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
    headerTitle: { fontSize: 28, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: -0.5 },
    subtitle: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 },
    iconBtn: { width: 38, height: 38, borderRadius: 10, backgroundColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
    addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 14, marginBottom: 16 },
    addBtnText: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primaryForeground },
    card: { backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 5, padding: 16, marginBottom: 12 },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    swatch: { width: 12, height: 12, borderRadius: 6 },
    cardTitle: { fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground },
    cardSub: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.mutedForeground, marginTop: 1 },
    badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
    badgeText: { fontSize: 11, fontFamily: 'Inter_600SemiBold', textTransform: 'capitalize' },
    meta: { fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 8 },
    datesRow: { flexDirection: 'row', marginTop: 12 },
    miniLabel: { fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.6 },
    miniValue: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground, marginTop: 2 },
    track: { height: 6, borderRadius: 3, backgroundColor: colors.muted, overflow: 'hidden', marginTop: 10 },
    fill: { height: 6, borderRadius: 3 },
    vialBox: { marginTop: 14, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    vialText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground },
    reorder: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginTop: 10 },
    reorderText: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
    empty: { alignItems: 'center', paddingTop: 48, paddingHorizontal: 24 },
    emptyTitle: { fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.foreground, marginTop: 14 },
    emptyText: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center', marginTop: 6, lineHeight: 20 },
    pastToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, marginTop: 4 },
    pastToggleText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground },
  });
}
