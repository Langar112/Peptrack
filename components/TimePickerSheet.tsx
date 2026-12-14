import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';

/**
 * Bottom sheet with scroll wheels: hour (1–12), minute (5-min steps), AM/PM.
 * Returns 24-hour "HH:MM", or "any" for no set time.
 */

const ROW = 44;
const VISIBLE = 5;
const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
const PERIODS = ['AM', 'PM'];

export function to12h(time: string): string {
  if (!time || time === 'any') return 'Any time';
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  const period = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${period}`;
}

function parts(time: string): { h: number; m: number; p: number } {
  if (!time || time === 'any') return { h: 7, m: 0, p: 0 }; // 8:00 AM default
  const [hh, mm] = time.split(':').map(Number);
  const p = hh >= 12 ? 1 : 0;
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return { h: h12 - 1, m: Math.min(11, Math.round((mm || 0) / 5)), p };
}

function Wheel({ items, index, onChange, label, colors }: {
  items: string[]; index: number; onChange: (i: number) => void; label: string; colors: ReturnType<typeof useColors>;
}) {
  // RN 0.88 exposes ScrollView as a function component; type the ref by what we call on it.
  const ref = useRef<{ scrollTo: (o: { y: number; animated?: boolean }) => void } | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef(index);

  useEffect(() => {
    // Position the wheel on open (after layout).
    const t = setTimeout(() => ref.current?.scrollTo({ y: index * ROW, animated: false }), 0);
    return () => clearTimeout(t);
  }, []);

  const pick = (i: number, scroll = true) => {
    const clamped = Math.max(0, Math.min(items.length - 1, i));
    if (clamped !== current.current) {
      current.current = clamped;
      onChange(clamped);
      if (Platform.OS !== 'web') Haptics.selectionAsync();
    }
    if (scroll) ref.current?.scrollTo({ y: clamped * ROW, animated: true });
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    // Web has no momentum-end event: settle shortly after scrolling stops.
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => pick(Math.round(y / ROW)), 120);
  };

  return (
    <View style={{ flex: 1, height: ROW * VISIBLE }} accessibilityLabel={label}>
      <ScrollView
        ref={ref as any}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW}
        decelerationRate="fast"
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingVertical: ROW * 2 }}
      >
        {items.map((it, i) => (
          <TouchableOpacity key={it} style={{ height: ROW, alignItems: 'center', justifyContent: 'center' }} onPress={() => pick(i)} accessibilityRole="button" accessibilityLabel={`${label} ${it}`}>
            <Text style={{ fontSize: 22, fontFamily: index === i ? 'Inter_700Bold' : 'Inter_500Medium', color: index === i ? colors.foreground : colors.mutedForeground }}>{it}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

export function TimePickerSheet({ visible, value, onDone, onClose }: {
  visible: boolean;
  value: string;
  onDone: (time: string) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const start = parts(value);
  const [h, setH] = useState(start.h);
  const [m, setM] = useState(start.m);
  const [p, setP] = useState(start.p);

  useEffect(() => {
    if (!visible) return;
    const s = parts(value);
    setH(s.h); setM(s.m); setP(s.p);
  }, [visible, value]);

  const result = () => {
    let hour = h + 1;
    if (p === 1 && hour !== 12) hour += 12;
    if (p === 0 && hour === 12) hour = 0;
    return `${String(hour).padStart(2, '0')}:${MINUTES[m]}`;
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={st.backdrop}>
        <View style={[st.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 16 }]}>
          <View style={st.header}>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_500Medium', color: colors.mutedForeground }}>Cancel</Text>
            </TouchableOpacity>
            <Text style={{ fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground }}>Injection time</Text>
            <TouchableOpacity onPress={() => onDone(result())} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary }}>Done</Text>
            </TouchableOpacity>
          </View>

          {visible ? (
            <View style={st.wheels}>
              {/* selection band */}
              <View pointerEvents="none" style={[st.band, { backgroundColor: colors.primary + '14', borderColor: colors.primary + '55' }]} />
              <Wheel key={`h${value}`} items={HOURS} index={h} onChange={setH} label="Hour" colors={colors} />
              <Text style={{ fontSize: 22, fontFamily: 'Inter_700Bold', color: colors.foreground, alignSelf: 'center' }}>:</Text>
              <Wheel key={`m${value}`} items={MINUTES} index={m} onChange={setM} label="Minute" colors={colors} />
              <Wheel key={`p${value}`} items={PERIODS} index={p} onChange={setP} label="AM or PM" colors={colors} />
            </View>
          ) : null}

          <TouchableOpacity style={[st.anyBtn, { borderColor: colors.border, backgroundColor: colors.card }]} onPress={() => onDone('any')}>
            <Text style={{ fontSize: 15, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>No set time (any time that day)</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 20, paddingTop: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, marginBottom: 6 },
  wheels: { flexDirection: 'row', alignItems: 'center', height: ROW * VISIBLE, position: 'relative' },
  band: { position: 'absolute', left: 0, right: 0, top: ROW * 2, height: ROW, borderRadius: 12, borderWidth: 1 },
  anyBtn: { marginTop: 14, alignItems: 'center', paddingVertical: 14, borderRadius: 14, borderWidth: 1 },
});
