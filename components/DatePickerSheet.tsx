import React, { useEffect, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';

/**
 * Bottom sheet with a month calendar. Tap a day to select it, then Done.
 * Works with "YYYY-MM-DD" strings. Days before `minDate` are disabled.
 */

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatLongDate(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function parse(iso: string | undefined | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso + 'T00:00:00');
  return Number.isNaN(d.getTime()) ? null : d;
}

export function DatePickerSheet({ visible, value, minDate, title, footer, onDone, onClose }: {
  visible: boolean;
  value: string;
  minDate?: string;
  title: string;
  /** Optional line under the calendar, given the currently selected date. */
  footer?: (selected: string) => string | null;
  onDone: (date: string) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const initial = parse(value) ?? parse(minDate) ?? new Date();
  const [selected, setSelected] = useState<string>(value || '');
  const [month, setMonth] = useState(new Date(initial.getFullYear(), initial.getMonth(), 1));

  useEffect(() => {
    if (!visible) return;
    const d = parse(value) ?? parse(minDate) ?? new Date();
    setSelected(value || '');
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
  }, [visible, value, minDate]);

  const min = parse(minDate);
  const todayISO = toISODate(new Date());
  const first = month.getDay();
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);

  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const prevDisabled = !!min && new Date(month.getFullYear(), month.getMonth(), 0) < min;
  const footerText = selected && footer ? footer(selected) : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={st.backdrop}>
        <View style={[st.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 16 }]}>
          <View style={st.header}>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_500Medium', color: colors.mutedForeground }}>Cancel</Text>
            </TouchableOpacity>
            <Text style={{ fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{title}</Text>
            <TouchableOpacity
              disabled={!selected}
              onPress={() => selected && onDone(selected)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: selected ? colors.primary : colors.mutedForeground }}>Done</Text>
            </TouchableOpacity>
          </View>

          <View style={st.monthRow}>
            <TouchableOpacity onPress={() => shift(-1)} disabled={prevDisabled} accessibilityLabel="Previous month" style={st.arrow}>
              <Feather name="chevron-left" size={22} color={prevDisabled ? colors.border : colors.foreground} />
            </TouchableOpacity>
            <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground }}>
              {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </Text>
            <TouchableOpacity onPress={() => shift(1)} accessibilityLabel="Next month" style={st.arrow}>
              <Feather name="chevron-right" size={22} color={colors.foreground} />
            </TouchableOpacity>
          </View>

          <View style={st.grid}>
            {WEEKDAYS.map((w, i) => (
              <View key={`w${i}`} style={st.cell}>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>{w}</Text>
              </View>
            ))}
            {cells.map((day, i) => {
              if (day === null) return <View key={`e${i}`} style={st.cell} />;
              const iso = toISODate(new Date(month.getFullYear(), month.getMonth(), day));
              const disabled = !!min && iso < toISODate(min);
              const isSel = iso === selected;
              const isToday = iso === todayISO;
              return (
                <TouchableOpacity
                  key={iso}
                  style={st.cell}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={formatLongDate(iso)}
                  onPress={() => {
                    setSelected(iso);
                    if (Platform.OS !== 'web') Haptics.selectionAsync();
                  }}
                >
                  <View style={[
                    st.dayCircle,
                    isSel && { backgroundColor: colors.primary },
                    !isSel && isToday && { borderWidth: 1, borderColor: colors.primary },
                  ]}>
                    <Text style={{
                      fontSize: 15,
                      fontFamily: isSel ? 'Inter_700Bold' : 'Inter_500Medium',
                      color: isSel ? colors.primaryForeground : disabled ? colors.border : colors.foreground,
                    }}>{day}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[st.footer, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground, textAlign: 'center' }}>
              {selected ? formatLongDate(selected) : 'Tap a date'}
            </Text>
            {footerText ? (
              <Text style={{ fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.primary, textAlign: 'center', marginTop: 2 }}>{footerText}</Text>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, marginBottom: 4 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  arrow: { padding: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
  dayCircle: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  footer: { marginTop: 10, paddingVertical: 12, borderRadius: 14, borderWidth: 1 },
});
