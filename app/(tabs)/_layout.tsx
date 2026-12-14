import React from 'react';
import { Platform, StyleSheet, useColorScheme, View } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { BlurView } from 'expo-blur';
import { Tabs, usePathname } from 'expo-router';
import { Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarNumberIcon, CycleIcon, JournalIcon } from '@/components/TabIcons';

// App opens on the monthly calendar.
export const unstable_settings = { initialRouteName: 'index' };

export default function TabLayout() {
  const colors = useColors();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const isIOS = Platform.OS === 'ios';
  const isWeb = Platform.OS === 'web';
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: {
          position: 'absolute',
          backgroundColor: isIOS ? 'transparent' : colors.background,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          elevation: 0,
          paddingBottom: isWeb ? 0 : insets.bottom,
          ...(isWeb ? { height: 64 } : {}),
        },
        tabBarBackground: () =>
          isIOS ? (
            <BlurView
              intensity={100}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />
          ),
        tabBarLabelStyle: {
          fontSize: 11,
          fontFamily: 'Inter_500Medium',
        },
      }}
    >
      <Tabs.Screen
        name="cycles"
        options={{
          title: 'Cycle',
          tabBarIcon: ({ color }) => <CycleIcon size={23} color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: 'Calendar',
          // Stay highlighted on the full month view too (a hidden route of this tab).
          tabBarIcon: ({ color }) => <CalendarTabIcon color={color as string} />,
          tabBarLabel: ({ color }) => <CalendarTabLabel color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="journal"
        options={{
          title: 'Journal',
          tabBarIcon: ({ color }) => <JournalIcon size={23} color={color as string} />,
        }}
      />
      {/* Full month calendar: opened from Today's Month button; keeps the tab bar, hidden from it. */}
      <Tabs.Screen name="calendar" options={{ href: null }} />
    </Tabs>
  );
}

function useOnMonthView() {
  return usePathname() === '/calendar';
}

function CalendarTabIcon({ color }: { color: string }) {
  const colors = useColors();
  return <CalendarNumberIcon size={23} color={useOnMonthView() ? colors.primary : color} />;
}

function CalendarTabLabel({ color }: { color: string }) {
  const colors = useColors();
  const active = useOnMonthView();
  return (
    <Text style={{ fontSize: 11, fontFamily: 'Inter_500Medium', color: active ? colors.primary : color }}>Calendar</Text>
  );
}
