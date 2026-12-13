import React, { useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/services/api';
import { DisclaimerModal } from '@/components/DisclaimerModal';

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, updateUser, resetPrivateData } = useAuth();
  const topPad = Platform.OS === 'web' ? 20 : insets.top;
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [legalPage, setLegalPage] = useState<'privacy' | 'terms' | null>(null);
  const openLegal = async (page: 'privacy' | 'terms') => {
    const url = page === 'privacy' ? process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL : process.env.EXPO_PUBLIC_TERMS_URL;
    if (url && /^https:\/\//i.test(url)) {
      try { await Linking.openURL(url); return; } catch { /* show the in-app draft */ }
    }
    setLegalPage(page);
  };

  const handleThemeChange = async (theme: string) => {
    if (!user) return;
    try {
      const { user: updated } = await api.auth.updateSettings({ theme });
      updateUser(updated);
      Haptics.selectionAsync();
    } catch { }
  };

  const handleFirstDayChange = async (day: string) => {
    if (!user) return;
    try {
      const { user: updated } = await api.auth.updateSettings({ firstDayOfWeek: day });
      updateUser(updated);
      Haptics.selectionAsync();
    } catch { }
  };

  const handleDefaultSyringeChange = async (size: string) => {
    if (!user) return;
    try {
      const { user: updated } = await api.auth.updateSettings({ defaultSyringeSize: size });
      updateUser(updated);
      Haptics.selectionAsync();
    } catch { }
  };

  const handleDeletePrivateData = () => {
    Alert.alert(
      'Delete All Data',
      'This requests deletion of the cycles, injection records, journal entries, and settings associated with this private session from PepTrack’s server. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All Data', style: 'destructive', onPress: async () => {
            try {
              await resetPrivateData();
              router.back();
            } catch {
              Alert.alert('Error', 'Failed to delete your data. Please try again.');
            }
          }
        }
      ]
    );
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
                <Text style={s.rowLabel}>Private session</Text>
              </View>
              <Text style={s.dataInfoText}>
                Your records are stored on PepTrack’s server and linked to a private session on this installation. No email or password is required for a new session. If you lose your session, you may be unable to recover your records.
              </Text>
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
        {Platform.OS === 'android' && <View style={s.section}>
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
        </View>}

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
            <TouchableOpacity style={s.cardRow} onPress={() => void openLegal("privacy")} accessibilityRole="button">
              <View style={s.rowLeft}>
                <Feather name="lock" size={18} color={colors.mutedForeground} />
                <Text style={s.rowLabel}>Privacy Policy</Text>
              </View>
              <Feather name="chevron-right" size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            <TouchableOpacity style={[s.cardRow, { borderBottomWidth: 0 }]} onPress={() => void openLegal("terms")} accessibilityRole="button">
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
            {Platform.OS === 'android' ? 'For informational tracking and mathematical calculation only.' : 'For personal tracking and record keeping only.'} This app does not provide medical advice, recommend dosages, diagnose conditions, or replace a licensed healthcare professional.
          </Text>
        </View>

        <View style={s.section}>
          <TouchableOpacity style={s.deleteAccountBtn} onPress={handleDeletePrivateData}>
            <Text style={s.deleteAccountText}>Delete All Data</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal visible={legalPage !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setLegalPage(null)}>
        <View style={[s.container, { paddingTop: 24 }]}>
          <View style={s.header}>
            <TouchableOpacity onPress={() => setLegalPage(null)} accessibilityRole="button" accessibilityLabel="Close legal information"><Feather name="x" size={22} color={colors.foreground} /></TouchableOpacity>
            <Text style={s.headerTitle}>{legalPage === 'privacy' ? 'Privacy information' : 'Terms information'}</Text>
            <View style={{ width: 22 }} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
            <Text style={{ color: colors.warning, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>Prototype notice — final published policy and terms pending.</Text>
            <Text style={{ color: colors.foreground, fontSize: 15, lineHeight: 24, fontFamily: 'Inter_400Regular' }}>{legalPage === 'privacy' ? 'The current prototype sends your tracking records and settings to the PepTrack API, where they are stored in a database linked to an anonymous session. The session credential is stored on your installation. Losing that credential can prevent access to your history. You can request deletion of your session and associated records using Delete All Data. Local notifications may be scheduled on your device. The final privacy policy must identify the operator, contact, retention, hosting and data practices before distribution.' : 'PepTrack is intended to record information you enter. It is not a substitute for professional medical care and does not establish a treatment plan. Follow your qualified healthcare professional’s instructions. This is a development prototype, not a finalized legal agreement.'}</Text>
          </ScrollView>
        </View>
      </Modal>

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
    segmented: { flexDirection: 'row', backgroundColor: colors.muted, borderRadius: 8, padding: 2 },
    segment: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
    segmentText: { fontSize: 12, fontFamily: 'Inter_500Medium', color: colors.mutedForeground },
    dataInfo: { paddingHorizontal: 16, paddingVertical: 14 },
    dataInfoText: { marginTop: 10, fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, lineHeight: 19 },
    disclaimerBox: { backgroundColor: colors.muted, borderRadius: colors.radius - 4, padding: 14, marginTop: 16 },
    disclaimerText: { fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center', lineHeight: 16 },
    deleteAccountBtn: { alignItems: 'center', marginTop: 12, paddingVertical: 12 },
    deleteAccountText: { fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.destructive },
  });
}
