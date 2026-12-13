import React, { useMemo, useState } from 'react';
import { Platform, SectionList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { PEPTIDE_CATEGORIES, searchPeptides, type PeptidePreset } from '@/constants/peptides';

/** Step 1 of "Add Cycle": pick a preset peptide or Custom. */
export default function SelectPeptideScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const topPad = Platform.OS === 'web' ? 20 : insets.top;
  const [query, setQuery] = useState('');
  const s = makeStyles(colors);

  const sections = useMemo(() => {
    const results = searchPeptides(query);
    return PEPTIDE_CATEGORIES.map((cat) => ({ title: cat, data: results.filter((p) => p.category === cat) })).filter(
      (sec) => sec.data.length > 0,
    );
  }, [query]);

  const choose = (preset: PeptidePreset | null) => {
    Haptics.selectionAsync();
    const doseUnit = preset?.defaultUnit === 'IU' ? 'IU' : preset?.category === 'Metabolic & GLP-1' ? 'mg' : 'mcg';
    router.replace({
      pathname: '/add-cycle',
      params: preset
        ? { prefillPeptide: preset.name, prefillPeptideId: preset.id, prefillVialUnit: preset.defaultUnit, prefillDoseUnit: doseUnit }
        : { prefillPeptide: query.trim(), custom: '1' },
    });
  };

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={s.cancel}>Cancel</Text>
        </TouchableOpacity>
        <Text style={s.title}>Choose Peptide</Text>
        <View style={{ width: 50 }} />
      </View>

      <View style={s.searchBox}>
        <Feather name="search" size={16} color={colors.mutedForeground} />
        <TextInput
          style={s.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search peptides or categories"
          placeholderTextColor={colors.mutedForeground}
          autoCorrect={false}
          autoCapitalize="none"
        />
        {query ? (
          <TouchableOpacity onPress={() => setQuery('')}>
            <Feather name="x" size={15} color={colors.mutedForeground} />
          </TouchableOpacity>
        ) : null}
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 60 }}
        ListHeaderComponent={
          <TouchableOpacity style={s.customRow} onPress={() => choose(null)} activeOpacity={0.8}>
            <View style={[s.customIcon, { backgroundColor: colors.primary + '18' }]}>
              <Feather name="edit-3" size={16} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.rowTitle}>Custom{query.trim() ? `: “${query.trim()}”` : ''}</Text>
              <Text style={s.rowSub}>Not on the list? Name it yourself.</Text>
            </View>
            <Feather name="chevron-right" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>
        }
        renderSectionHeader={({ section }) => <Text style={s.sectionHeader}>{section.title}</Text>}
        renderItem={({ item }) => (
          <TouchableOpacity style={s.row} onPress={() => choose(item)} activeOpacity={0.7}>
            <Text style={s.rowTitle}>{item.name}</Text>
            <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
          </TouchableOpacity>
        )}
        ListEmptyComponent={<Text style={s.emptyText}>No matches. Use Custom above.</Text>}
      />
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 12 },
    cancel: { fontSize: 16, fontFamily: 'Inter_400Regular', color: colors.mutedForeground },
    title: { fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground },
    searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius - 4, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
    searchInput: { flex: 1, fontSize: 15, fontFamily: 'Inter_400Regular', color: colors.foreground, padding: 0 },
    customRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginVertical: 8, padding: 14, borderRadius: colors.radius, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.primary + '55' },
    customIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    sectionHeader: { fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 6, backgroundColor: colors.background },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    rowTitle: { fontSize: 15, fontFamily: 'Inter_500Medium', color: colors.foreground },
    rowSub: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 },
    emptyText: { textAlign: 'center', marginTop: 24, fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground },
  });
}
