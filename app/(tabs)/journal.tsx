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
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { api, subscribe, type JournalEntry, type CycleWithRule } from '@/services/api';
import { getCycleColor } from '@/constants/colors';
import { confirm, notify } from '@/lib/confirm';

/** Types the user writes by hand. Dose changes + cycle changes are logged automatically when a cycle is edited. */
const ENTRY_TYPES = [
  { value: 'general_note', label: 'Note', icon: 'file-text' },
  { value: 'observation', label: 'Observation', icon: 'eye' },
  { value: 'side_effect', label: 'Side Effect', icon: 'alert-circle' },
];
/** Tabs across the top of the Journal. */
const DISPLAY_ENTRY_TYPES = [
  { value: 'general_note', label: 'General Notes', icon: 'file-text' },
  { value: 'dose_change', label: 'Dose Changes', icon: 'trending-up' },
  { value: 'observation', label: 'Observations', icon: 'eye' },
  { value: 'side_effect', label: 'Side Effects', icon: 'alert-circle' },
  { value: 'cycle_update', label: 'Cycle Changes', icon: 'edit-3' },
];

const OBSERVATION_TAGS = ['Energy', 'Sleep', 'Appetite', 'Mood', 'Recovery', 'Pain', 'Digestion', 'Skin', 'Weight', 'Other'];
const SIDE_EFFECT_TAGS = ['Injection site', 'Nausea', 'Headache', 'Fatigue', 'Dizziness', 'Water retention', 'Flushing', 'Other'];

function entryTypeLabel(type: string): string {
  const single: Record<string, string> = {
    general_note: 'Note', dose_change: 'Dose Change', observation: 'Observation', side_effect: 'Side Effect', cycle_update: 'Cycle Change',
  };
  return single[type] ?? type;
}

function entryIcon(type: string): string {
  return DISPLAY_ENTRY_TYPES.find((t) => t.value === type)?.icon ?? 'file-text';
}

function entryColor(type: string, colors: any): string {
  if (type === 'dose_change') return colors.warning;
  if (type === 'side_effect') return colors.destructive;
  if (type === 'observation' || type === 'cycle_update') return colors.primary;
  return colors.success;
}

function formatEntryDate(d: string): string {
  return new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function JournalScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ cycleId?: string; compose?: string }>();

  const topPad = Platform.OS === 'web' ? 8 : insets.top;

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [cycles, setCycles] = useState<CycleWithRule[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterCycleId, setFilterCycleId] = useState('');
  const [newEntryModal, setNewEntryModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // New entry form
  const [entryType, setEntryType] = useState('general_note');
  const [entryBody, setEntryBody] = useState('');
  const [linkedCycleId, setLinkedCycleId] = useState('');
  const [intensityRating, setIntensityRating] = useState(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [cyclePickerModal, setCyclePickerModal] = useState(false);

  const fetchEntries = useCallback(async () => {
    setIsLoading(true);
    try {
      const params: any = {};
      if (filterType) params.type = filterType;
      if (filterCycleId) params.cycleId = filterCycleId;
      if (search) params.search = search;
      const { entries } = await api.journal.list(params);
      setEntries(entries);
    } catch { } finally { setIsLoading(false); }
  }, [filterType, filterCycleId, search]);

  useEffect(() => {
    fetchEntries();
    api.cycles.list().then(({ cycles }) => setCycles(cycles)).catch(() => {});
  }, [fetchEntries]);
  useFocusEffect(useCallback(() => { fetchEntries(); }, [fetchEntries]));
  useEffect(() => subscribe(fetchEntries), [fetchEntries]);

  // Opened from a cycle ("Add note" / "See all"): filter to it, optionally open the composer.
  useEffect(() => {
    if (params.cycleId) setFilterCycleId(params.cycleId);
    if (params.compose === '1') {
      resetForm();
      if (params.cycleId) setLinkedCycleId(params.cycleId);
      setNewEntryModal(true);
      router.setParams({ compose: undefined });
    }
  }, [params.cycleId, params.compose]);

  const resetForm = () => {
    setEntryType('general_note');
    setEntryBody('');
    setLinkedCycleId('');
    setIntensityRating(0);
    setSelectedTags([]);
  };

  const handleSaveEntry = async () => {
    const rated = entryType === 'observation' || entryType === 'side_effect';
    if (!entryBody.trim() && !(rated && (selectedTags.length > 0 || intensityRating > 0))) {
      notify('Empty Entry', 'Write something (or pick a tag) before saving.');
      return;
    }
    setIsSaving(true);
    try {
      await api.journal.create({
        entryType,
        entryDate: new Date().toISOString(),
        body: entryBody || undefined,
        cycleId: linkedCycleId || undefined,
        intensityRating: rated && intensityRating > 0 ? intensityRating : undefined,
        tags: rated && selectedTags.length > 0 ? selectedTags.map(t => t.toLowerCase()) : undefined,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNewEntryModal(false);
      resetForm();
      fetchEntries();
    } catch {
      notify('Error', 'Failed to save journal entry.');
    } finally { setIsSaving(false); }
  };

  const handleDeleteEntry = async (entry: JournalEntry) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!(await confirm('Delete Entry', 'Remove this journal entry?', 'Delete', true))) return;
    try {
      await api.journal.delete(entry.id);
    } catch {
      notify('Error', 'Failed to delete entry.');
    }
  };

  const s = makeStyles(colors);

  const linkedCycle = cycles.find((c) => c.id === linkedCycleId);

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      {/* Header */}
      <View style={s.header}>
        <View>
          <Text style={s.headerTitle}>Journal</Text>
          <Text style={s.subtitle}>{entries.length} {entries.length === 1 ? 'entry' : 'entries'}</Text>
        </View>
        <TouchableOpacity style={s.addBtn} onPress={() => { resetForm(); setNewEntryModal(true); }} activeOpacity={0.8}>
          <Feather name="plus" size={22} color={colors.primaryForeground} />
        </TouchableOpacity>
      </View>

      {/* Search + Filters */}
      <View style={s.searchBar}>
        <View style={[s.searchBox, { flex: 1 }]}>
          <Feather name="search" size={15} color={colors.mutedForeground} />
          <TextInput
            style={[s.searchInput, { color: colors.foreground }]}
            value={search}
            onChangeText={(t) => { setSearch(t); }}
            onEndEditing={fetchEntries}
            placeholder="Search..."
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="search"
            onSubmitEditing={fetchEntries}
          />
          {search ? (
            <TouchableOpacity onPress={() => { setSearch(''); fetchEntries(); }}>
              <Feather name="x" size={14} color={colors.mutedForeground} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Type tabs */}
      <View style={s.tabsWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabsRow}>
          {[{ value: '', label: 'All' }, ...DISPLAY_ENTRY_TYPES].map((t) => {
            const on = filterType === t.value;
            return (
              <TouchableOpacity key={t.value || 'all'} style={[s.tab, on && { borderBottomColor: colors.primary }]} onPress={() => setFilterType(t.value)}>
                <Text style={[s.tabText, on && { color: colors.foreground, fontFamily: 'Inter_700Bold' }]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Peptide filter */}
      {cycles.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterRow}>
          <TouchableOpacity
            style={[s.filterChip, !filterCycleId && { backgroundColor: colors.primary, borderColor: colors.primary }]}
            onPress={() => setFilterCycleId('')}
          >
            <Text style={[s.filterChipText, !filterCycleId && { color: colors.primaryForeground }]}>All peptides</Text>
          </TouchableOpacity>
          {cycles.map((c) => {
            const on = filterCycleId === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[s.filterChip, { flexDirection: 'row', alignItems: 'center', gap: 6 }, on && { backgroundColor: getCycleColor(c.color), borderColor: getCycleColor(c.color) }]}
                onPress={() => setFilterCycleId(on ? '' : c.id)}
              >
                {!on ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: getCycleColor(c.color) }} /> : null}
                <Text style={[s.filterChipText, on && { color: '#FFFFFF' }]}>{c.cycleName || c.customCompoundName}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {isLoading ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[s.list, { paddingBottom: 120 }]}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => {
            const cycleLabel = item.cycleName || item.customCompoundName;
            const color = entryColor(item.entryType, colors);
            return (
              <View style={[s.entryCard, { borderLeftColor: cycleLabel ? getCycleColor(item.cycleColor) : color }]}>
                <View style={s.entryTop}>
                  <View style={s.entryMeta}>
                    <View style={[s.typeBadge, { backgroundColor: color + '20' }]}>
                      <Feather name={entryIcon(item.entryType) as any} size={12} color={color} />
                      <Text style={[s.typeBadgeText, { color }]}>{entryTypeLabel(item.entryType)}</Text>
                    </View>
                    {cycleLabel && (
                      <Text style={s.cycleLabel} numberOfLines={1}>{cycleLabel}</Text>
                    )}
                  </View>
                  {item.auto ? (
                    <View style={[s.tag, { marginRight: 0 }]}><Text style={s.tagText}>Auto</Text></View>
                  ) : (
                    <TouchableOpacity onPress={() => handleDeleteEntry(item)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Feather name="trash-2" size={15} color={colors.mutedForeground} />
                    </TouchableOpacity>
                  )}
                </View>

                <Text style={s.entryDate}>{formatEntryDate(item.entryDate)}</Text>

                {item.body ? (
                  <Text style={s.entryBody} numberOfLines={item.auto ? undefined : 6}>
                    {item.body}
                  </Text>
                ) : null}

                {item.entryType === 'dose_change' && item.previousDose && !item.body && (
                  <View style={s.doseChangeRow}>
                    <Text style={s.doseChangeText}>{item.previousDose} {item.doseUnit}</Text>
                    <Feather name="arrow-right" size={13} color={colors.mutedForeground} />
                    <Text style={[s.doseChangeText, { color: colors.foreground, fontFamily: 'Inter_600SemiBold' }]}>{item.newDose} {item.doseUnit}</Text>
                  </View>
                )}

                {(item.entryType === 'observation' || item.entryType === 'side_effect') && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {item.intensityRating != null && (
                      <View style={[s.tag, { backgroundColor: colors.primary + '18' }]}>
                        <Text style={[s.tagText, { color: colors.primary }]}>{item.entryType === 'side_effect' ? 'Severity' : 'Intensity'}: {item.intensityRating}/10</Text>
                      </View>
                    )}
                    {(item.tags ?? []).map((t) => (
                      <View key={t} style={s.tag}>
                        <Text style={s.tagText}>{t}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={s.emptyState}>
              <Feather name="book-open" size={48} color={colors.border} />
              <Text style={s.emptyTitle}>No entries yet</Text>
              <Text style={s.emptyText}>Tap + to add a note, observation or side effect. Dose and cycle changes are logged here automatically.</Text>
            </View>
          }
        />
      )}

      {/* New Entry Modal */}
      <Modal visible={newEntryModal} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setNewEntryModal(false)}>
        <View style={[s.modal, { backgroundColor: colors.background }]}>
          <View style={s.modalHeader}>
            <TouchableOpacity onPress={() => setNewEntryModal(false)}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Cancel</Text>
            </TouchableOpacity>
            <Text style={s.modalTitle}>New Entry</Text>
            <TouchableOpacity onPress={handleSaveEntry} disabled={isSaving}>
              {isSaving ? <ActivityIndicator color={colors.primary} /> : (
                <Text style={{ fontSize: 16, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>Save</Text>
              )}
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
            {/* Entry type */}
            <Text style={s.fieldLabel}>Entry Type</Text>
            <View style={s.typeRow}>
              {ENTRY_TYPES.map((t) => (
                <TouchableOpacity
                  key={t.value}
                  style={[s.typeChip, entryType === t.value && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => { setEntryType(t.value); setSelectedTags([]); setIntensityRating(0); Haptics.selectionAsync(); }}
                >
                  <Feather name={t.icon as any} size={14} color={entryType === t.value ? colors.primaryForeground : colors.foreground} />
                  <Text style={[s.typeChipText, entryType === t.value && { color: colors.primaryForeground }]}>{t.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Linked cycle */}
            <Text style={[s.fieldLabel, { marginTop: 16 }]}>Peptide / Cycle (optional)</Text>
            <TouchableOpacity style={s.selector} onPress={() => setCyclePickerModal(true)} activeOpacity={0.7}>
              <Text style={[s.selectorText, !linkedCycleId && { color: colors.mutedForeground }]}>
                {linkedCycle ? (linkedCycle.cycleName || linkedCycle.customCompoundName || 'Cycle') : 'Select cycle...'}
              </Text>
              <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>

            {/* Notes / body */}
            <Text style={[s.fieldLabel, { marginTop: 16 }]}>Note</Text>
            <TextInput
              style={[s.textArea, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
              value={entryBody}
              onChangeText={setEntryBody}
              placeholder={entryType === 'observation' ? 'Describe what you noticed...' : entryType === 'side_effect' ? 'What happened, when, how long it lasted...' : 'Write your note...'}
              placeholderTextColor={colors.mutedForeground}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
            />

            {/* Observation-specific fields */}
            {(entryType === 'observation' || entryType === 'side_effect') && (
              <>
                <Text style={[s.fieldLabel, { marginTop: 16 }]}>{entryType === 'side_effect' ? 'Severity' : 'Intensity'} (optional)</Text>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                    <TouchableOpacity
                      key={n}
                      style={[s.ratingBtn, intensityRating === n && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                      onPress={() => setIntensityRating(intensityRating === n ? 0 : n)}
                    >
                      <Text style={[s.ratingBtnText, intensityRating === n && { color: colors.primaryForeground }]}>{n}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={[s.fieldLabel, { marginTop: 16 }]}>Tags (optional)</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {(entryType === 'side_effect' ? SIDE_EFFECT_TAGS : OBSERVATION_TAGS).map((tag) => (
                    <TouchableOpacity
                      key={tag}
                      style={[s.tagChip, selectedTags.includes(tag) && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                      onPress={() => setSelectedTags((prev) => prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag])}
                    >
                      <Text style={[s.tagChipText, selectedTags.includes(tag) && { color: colors.primaryForeground }]}>{tag}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Cycle Picker Modal */}
      <Modal visible={cyclePickerModal} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setCyclePickerModal(false)}>
        <View style={[s.modal, { backgroundColor: colors.background }]}>
          <View style={s.modalHeader}>
            <Text style={s.modalTitle}>Select Cycle</Text>
            <TouchableOpacity onPress={() => setCyclePickerModal(false)}>
              <Feather name="x" size={22} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={[s.listRow, !linkedCycleId && { backgroundColor: colors.primary + '18' }]}
            onPress={() => { setLinkedCycleId(''); setCyclePickerModal(false); }}
          >
            <Text style={[s.listRowText, { color: colors.mutedForeground }]}>None</Text>
          </TouchableOpacity>
          {cycles.map((c) => {
            const name = c.cycleName || c.customCompoundName || 'Cycle';
            return (
              <TouchableOpacity
                key={c.id}
                style={[s.listRow, linkedCycleId === c.id && { backgroundColor: colors.primary + '18' }]}
                onPress={() => { setLinkedCycleId(c.id); setCyclePickerModal(false); }}
              >
                <Text style={[s.listRowText, linkedCycleId === c.id && { color: colors.primary, fontFamily: 'Inter_600SemiBold' }]}>{name}</Text>
                {linkedCycleId === c.id && <Feather name="check" size={18} color={colors.primary} />}
              </TouchableOpacity>
            );
          })}
        </View>
      </Modal>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    tabsWrap: { borderBottomWidth: 1, borderBottomColor: colors.border },
    tabsRow: { paddingHorizontal: 12, gap: 4 },
    tab: { paddingHorizontal: 10, paddingVertical: 10, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
    tabText: { fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.mutedForeground },
    container: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
    headerTitle: { fontSize: 28, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: -0.5 },
    subtitle: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 },
    addBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    searchBar: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, marginBottom: 8 },
    searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.muted, borderRadius: colors.radius - 4, paddingHorizontal: 12, paddingVertical: 9 },
    searchInput: { flex: 1, fontSize: 15, fontFamily: 'Inter_400Regular' },
    filterRow: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 10, gap: 8 },
    filterChip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    filterChipText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.foreground },
    list: { paddingHorizontal: 20 },
    entryCard: { backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 3, padding: 14, marginBottom: 10 },
    entryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 },
    entryMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
    typeBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
    typeBadgeText: { fontSize: 11, fontFamily: 'Inter_600SemiBold' },
    cycleLabel: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, flex: 1 },
    entryDate: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginBottom: 6 },
    entryBody: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.foreground, lineHeight: 20 },
    doseChangeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
    doseChangeText: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground },
    tag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: colors.muted },
    tagText: { fontSize: 11, fontFamily: 'Inter_500Medium', color: colors.mutedForeground },
    emptyState: { alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: 12 },
    emptyTitle: { fontSize: 18, fontFamily: 'Inter_600SemiBold', color: colors.foreground },
    emptyText: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center', paddingHorizontal: 40, lineHeight: 20 },
    // Modal
    modal: { flex: 1, paddingTop: 20 },
    modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
    modalTitle: { fontSize: 20, fontFamily: 'Inter_700Bold', color: colors.foreground },
    fieldLabel: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 },
    typeRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    typeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card },
    typeChipText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.foreground },
    selector: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingVertical: 14 },
    selectorText: { fontSize: 15, fontFamily: 'Inter_400Regular', color: colors.foreground },
    textArea: { borderWidth: 1, borderRadius: colors.radius, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, fontSize: 15, fontFamily: 'Inter_400Regular', minHeight: 120, textAlignVertical: 'top' },
    ratingBtn: { width: 38, height: 38, borderRadius: 8, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
    ratingBtnText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground },
    tagChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
    tagChipText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.foreground },
    listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    listRowText: { fontSize: 16, fontFamily: 'Inter_400Regular', color: colors.foreground },
    primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 14 },
    primaryBtnText: { fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.primaryForeground },
  });
}
