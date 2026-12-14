import React, { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { useSettings } from '@/contexts/SettingsContext';
import { DisclaimerModal } from '@/components/DisclaimerModal';
import { exportBackup, importBackup } from '@/services/backup';
import { cancelAllNotifications } from '@/services/notifications';
import { confirm, notify } from '@/lib/confirm';

const LEAD_DAYS = [3, 5, 7, 10, 14];
const REMINDER_HOURS = [7, 8, 9, 12, 18, 20];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'a' : 'p'}`;

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { settings, updateSettings, deleteAllData, reload } = useSettings();
  const topPad = Platform.OS === 'web' ? 20 : insets.top;
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const user = settings;

  const set = async (patch: Parameters<typeof updateSettings>[0]) => {
    Haptics.selectionAsync();
    try { await updateSettings(patch); } catch { notify('Error', 'Could not save that setting.'); }
  };

  const ToggleRow = ({ icon, label, hint, value, onChange, last }: {
    icon: React.ComponentProps<typeof Feather>['name']; label: string; hint: string;
    value: boolean; onChange: (v: boolean) => void; last?: boolean;
  }) => (
    <View style={[s.cardRow, last && { borderBottomWidth: 0 }]}>
      <View style={[s.rowLeft, { flex: 1, paddingRight: 12 }]}>
        <Feather name={icon} size={18} color={value ? colors.primary : colors.mutedForeground} />
        <View style={{ flex: 1 }}>
          <Text style={s.rowLabel}>{label}</Text>
          <Text style={s.hint}>{hint}</Text>
        </View>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.primary, false: colors.border }}
        accessibilityLabel={label}
      />
    </View>
  );
  const handleThemeChange = (theme: string) => set({ theme });
  const handleFirstDayChange = (firstDayOfWeek: string) => set({ firstDayOfWeek });
  const handleDefaultSyringeChange = (defaultSyringeSize: string) => set({ defaultSyringeSize });

  const handleExport = async () => {
    setBusy('export');
    try { await exportBackup(); } catch (e: any) { notify('Export failed', e?.message ?? 'Please try again.'); }
    finally { setBusy(null); }
  };

  const handleImport = async () => {
    const ok = await confirm('Restore from backup?', 'This replaces everything currently in the app with the backup file.', 'Choose file', true);
    if (!ok) return;
    setBusy('import');
    try {
      const restored = await importBackup();
      if (restored) {
        await reload();
        notify('Restored', 'Your cycles, history and journal were restored.');
      }
    } catch (e: any) {
      notify('Restore failed', e?.message ?? 'That file could not be read.');
    } finally { setBusy(null); }
  };

  const handleDeletePrivateData = async () => {
    const ok = await confirm(
      'Delete All Data',
      'This permanently deletes all cycles, injections, journal entries and settings on this device. Export a backup first if you might want them. This cannot be undone.',
      'Delete All Data',
      true,
    );
    if (!ok) return;
    try {
      await cancelAllNotifications();
      await deleteAllData();
      router.back();
    } catch {
      notify('Error', 'Failed to delete your data. Please try again.');
    }
  };

  const s = makeStyles(colors);

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Feather name="x" size={22} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Settings</Text>
        <View style={{ width: 22 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
        <View style={s.section}>
          <Text style={s.sectionTitle}>Your Data</Text>
          <View style={s.card}>
            <View style={s.dataInfo}>
              <View style={s.rowLeft}>
                <Feather name="smartphone" size={18} color={colors.primary} />
                <Text style={s.rowLabel}>Private to this device</Text>
              </View>
              <Text style={s.dataInfoText}>
                No account, no servers. Everything stays on this phone. Export a backup before you switch phones or delete the app — otherwise it can’t be recovered.
              </Text>
            </View>
            <TouchableOpacity style={s.cardRow} onPress={handleExport} disabled={busy !== null}>
              <View style={s.rowLeft}>
                <Feather name="upload" size={18} color={colors.primary} />
                <Text style={s.rowLabel}>Export backup</Text>
              </View>
              {busy === 'export' ? <ActivityIndicator color={colors.primary} /> : <Feather name="chevron-right" size={16} color={colors.mutedForeground} />}
            </TouchableOpacity>
            <TouchableOpacity style={[s.cardRow, { borderBottomWidth: 0 }]} onPress={handleImport} disabled={busy !== null}>
              <View style={s.rowLeft}>
                <Feather name="download" size={18} color={colors.primary} />
                <Text style={s.rowLabel}>Restore from backup</Text>
              </View>
              {busy === 'import' ? <ActivityIndicator color={colors.primary} /> : <Feather name="chevron-right" size={16} color={colors.mutedForeground} />}
            </TouchableOpacity>
          </View>
        </View>

        {/* Logging */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Logging</Text>
          <View style={s.card}>
            <View style={[s.cardRow, { borderBottomWidth: 0 }]}>
              <View style={[s.rowLeft, { flex: 1, paddingRight: 12 }]}>
                <Feather name="target" size={18} color={colors.mutedForeground} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowLabel}>Track injection sites</Text>
                  <Text style={s.hint}>When on, logging a dose asks where and suggests the next spot in your rotation.</Text>
                </View>
              </View>
              <Switch
                value={settings.trackInjectionSites}
                onValueChange={(v) => set({ trackInjectionSites: v })}
                trackColor={{ true: colors.primary, false: colors.border }}
                accessibilityLabel="Track injection sites"
              />
            </View>
          </View>
        </View>

        {/* Reminders */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Reminders</Text>
          <Text style={s.sectionNote}>Choose which notifications you get. They apply to every cycle.</Text>
          <View style={s.card}>
            <ToggleRow
              icon="bell"
              label="Injection time"
              hint="At each scheduled dose."
              value={settings.remindDoses}
              onChange={(v) => set({ remindDoses: v })}
            />
            <ToggleRow
              icon="clock"
              label="3 weeks left in vial"
              hint="On your injection day about 3 weeks before the vial runs out."
              value={settings.remindThreeWeeks}
              onChange={(v) => set({ remindThreeWeeks: v })}
            />
            <ToggleRow
              icon="clock"
              label="2 weeks left in vial"
              hint="On your injection day about 2 weeks before it runs out."
              value={settings.remindTwoWeeks}
              onChange={(v) => set({ remindTwoWeeks: v })}
            />
            <ToggleRow
              icon="alert-circle"
              label="Last dose in vial"
              hint="With the dose that finishes the vial."
              value={settings.remindLastDose}
              onChange={(v) => set({ remindLastDose: v })}
            />
            <ToggleRow
              icon="package"
              label="Reorder reminder"
              hint="A set number of days before the vial runs out."
              value={settings.remindReorder}
              onChange={(v) => set({ remindReorder: v })}
              last={!settings.remindReorder}
            />
            {settings.remindReorder ? (
              <View style={[s.cardRow, { flexDirection: 'column', alignItems: 'flex-start', gap: 10, borderBottomWidth: 0, paddingTop: 0 }]}>
                <View style={s.segmented}>
                  {LEAD_DAYS.map((d) => (
                    <TouchableOpacity key={d} style={[s.segment, settings.reorderLeadDays === d && { backgroundColor: colors.primary }]} onPress={() => set({ reorderLeadDays: d })} accessibilityLabel={`Reorder ${d} days before`}>
                      <Text style={[s.segmentText, settings.reorderLeadDays === d && { color: colors.primaryForeground }]}>{d} days</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={s.hint}>Set it to your usual shipping time plus a buffer.</Text>
              </View>
            ) : null}
          </View>

          <View style={[s.card, { marginTop: 12 }]}>
            <View style={[s.cardRow, { flexDirection: 'column', alignItems: 'flex-start', gap: 10, borderBottomWidth: 0 }]}>
              <View style={s.rowLeft}>
                <Feather name="sun" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>“Any time” doses remind at</Text>
              </View>
              <View style={s.segmented}>
                {REMINDER_HOURS.map((h) => (
                  <TouchableOpacity key={h} style={[s.segment, settings.anyTimeReminderHour === h && { backgroundColor: colors.primary }]} onPress={() => set({ anyTimeReminderHour: h })}>
                    <Text style={[s.segmentText, settings.anyTimeReminderHour === h && { color: colors.primaryForeground }]}>{hourLabel(h)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        </View>

        {/* Appearance */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Appearance</Text>
          <View style={s.card}>
            <View style={s.cardRow}>
              <View style={s.rowLeft}>
                <Feather name="sun" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>Theme</Text>
              </View>
              <View style={s.segmented}>
                {(['light', 'dark', 'system'] as const).map((t) => (
                  <TouchableOpacity
                    key={t}
                    style={[s.segment, (user?.theme ?? 'system') === t && { backgroundColor: colors.primary }]}
                    onPress={() => handleThemeChange(t)}
                  >
                    <Text style={[s.segmentText, (user?.theme ?? 'system') === t && { color: colors.primaryForeground }]}>
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        </View>

        {/* Calendar */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Calendar</Text>
          <View style={s.card}>
            <View style={s.cardRow}>
              <View style={s.rowLeft}>
                <Feather name="calendar" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>Week starts on</Text>
              </View>
              <View style={s.segmented}>
                {(['sunday', 'monday'] as const).map((d) => (
                  <TouchableOpacity
                    key={d}
                    style={[s.segment, (user?.firstDayOfWeek ?? 'sunday') === d && { backgroundColor: colors.primary }]}
                    onPress={() => handleFirstDayChange(d)}
                  >
                    <Text style={[s.segmentText, (user?.firstDayOfWeek ?? 'sunday') === d && { color: colors.primaryForeground }]}>
                      {d.charAt(0).toUpperCase() + d.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        </View>

        {/* Defaults */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Calculator Defaults</Text>
          <View style={s.card}>
            <View style={s.cardRow}>
              <View style={s.rowLeft}>
                <Feather name="activity" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>Default syringe</Text>
              </View>
              <View style={s.segmented}>
                {(['1.0', '0.5'] as const).map((size) => (
                  <TouchableOpacity
                    key={size}
                    style={[s.segment, (user?.defaultSyringeSize ?? '1.0') === size && { backgroundColor: colors.primary }]}
                    onPress={() => handleDefaultSyringeChange(size)}
                  >
                    <Text style={[s.segmentText, (user?.defaultSyringeSize ?? '1.0') === size && { color: colors.primaryForeground }]}>
                      {size === '1.0' ? '1.0 mL' : '0.5 mL'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        </View>

        {/* Legal */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Legal</Text>
          <View style={s.card}>
            <TouchableOpacity
              style={s.cardRow}
              onPress={() => setShowDisclaimer(true)}
              testID="safety-disclaimer-row"
            >
              <View style={s.rowLeft}>
                <Feather name="shield" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>Safety Disclaimer</Text>
              </View>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity
              style={s.cardRow}
              onPress={() => notify('Privacy', 'PepTrack has no accounts, analytics or servers. Everything you enter is stored only on this device and is never sent anywhere. Backups only leave the phone when you export them yourself.')}
            >
              <View style={s.rowLeft}>
                <Feather name="lock" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>Privacy Policy</Text>
              </View>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.cardRow, { borderBottomWidth: 0 }]}
              onPress={() => notify('Terms of Use', 'PepTrack is a personal tracking tool. It does not give medical advice or recommend doses. Use it alongside, not instead of, a licensed healthcare professional.')}
            >
              <View style={s.rowLeft}>
                <Feather name="file-text" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>Terms of Use</Text>
              </View>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Disclaimer */}
        <View style={[s.disclaimerBox, { marginHorizontal: 20 }]}>
          <Text style={s.disclaimerText}>
            For personal tracking only. This app does not provide medical advice, recommend dosages, diagnose conditions, or replace a licensed healthcare professional.
          </Text>
        </View>

        <View style={s.section}>
          <TouchableOpacity style={s.deleteAccountBtn} onPress={handleDeletePrivateData}>
            <Text style={s.deleteAccountText}>Delete All Data</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <DisclaimerModal
        visible={showDisclaimer}
        readOnly
        onDecline={() => setShowDisclaimer(false)}
      />
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
    headerTitle: { fontSize: 17, fontFamily: 'Inter_700Bold', color: colors.foreground },
    section: { paddingHorizontal: 20, marginTop: 24 },
    sectionTitle: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 },
    card: { backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
    cardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
    rowLabel: { fontSize: 15, fontFamily: 'Inter_400Regular', color: colors.foreground },
    segmented: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.muted, borderRadius: 8, padding: 2 },
    segment: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
    segmentText: { fontSize: 12, fontFamily: 'Inter_500Medium', color: colors.mutedForeground },
    dataInfo: { paddingHorizontal: 16, paddingVertical: 14 },
    sectionNote: { fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginBottom: 8, marginTop: -4 },
    hint: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, lineHeight: 17 },
    dataInfoText: { marginTop: 10, fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, lineHeight: 19 },
    disclaimerBox: { backgroundColor: colors.muted, borderRadius: colors.radius - 4, padding: 14, marginTop: 16 },
    disclaimerText: { fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center', lineHeight: 16 },
    deleteAccountBtn: { alignItems: 'center', marginTop: 12, paddingVertical: 12 },
    deleteAccountText: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.destructive },
  });
}
