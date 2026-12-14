import React, { useEffect } from 'react';
import { ActivityIndicator, Platform, TouchableOpacity, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { DialogHost } from '@/components/DialogHost';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Feather } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SettingsProvider, useSettings } from '@/contexts/SettingsContext';
import { subscribe } from '@/services/api';
import { syncRemindersSoon } from '@/services/reminders';
import { useColors } from '@/hooks/useColors';
import {
  addNotificationResponseReceivedListener,
  requestNotificationPermissions,
  routeNotificationResponse,
} from '@/services/notifications';

SplashScreen.preventAutoHideAsync();

function HeaderRightSettings() {
  const router = useRouter();
  const colors = useColors();
  return (
    <TouchableOpacity
      onPress={() => router.push('/settings')}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={{ marginRight: Platform.OS === 'web' ? 16 : 4, padding: 4 }}
    >
      <Feather name="settings" size={20} color={colors.mutedForeground} />
    </TouchableOpacity>
  );
}

function RootLayoutNav() {
  const colors = useColors();
  const { isLoading } = useSettings();

  // Keep reminders in sync with data: once on launch, then after every change.
  useEffect(() => {
    syncRemindersSoon();
    return subscribe(syncRemindersSoon);
  }, []);

  if (isLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.foreground,
        headerShadowVisible: false,
        headerBackTitle: '',
      }}
    >
      <Stack.Screen
        name="(tabs)"
        options={{
          headerShown: Platform.OS === 'web',
          title: 'PepTrack',
          headerRight: () => <HeaderRightSettings />,
        }}
      />
      <Stack.Screen name="cycle/[id]" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="add-cycle" options={{ presentation: 'modal', headerShown: false, animation: 'slide_from_bottom' }} />
      <Stack.Screen name="select-peptide" options={{ presentation: 'modal', headerShown: false, animation: 'slide_from_bottom' }} />
      <Stack.Screen name="calculator" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="calendar" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="settings" options={{ presentation: 'modal', headerShown: false, animation: 'slide_from_bottom' }} />
    </Stack>
  );
}

export default function RootLayout() {
  const router = useRouter();
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    // Request notification permission once on startup (no-op on web)
    requestNotificationPermissions();
  }, []);

  useEffect(() => {
    let isMounted = true;
    let subscription: Awaited<
      ReturnType<typeof addNotificationResponseReceivedListener>
    > = null;

    const registerResponseListener = async () => {
      subscription = await addNotificationResponseReceivedListener((response) => {
        if (!isMounted) return;
        routeNotificationResponse(response, (route) => router.push(route));
      });

      // The lazy native module may resolve after this layout unmounts.
      // Remove the subscription immediately in that case.
      if (!isMounted) subscription?.remove();
    };

    void registerResponseListener();

    return () => {
      isMounted = false;
      subscription?.remove();
    };
  }, [router]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <KeyboardProvider>
            <SettingsProvider>
              <RootLayoutNav />
              <DialogHost />
            </SettingsProvider>
          </KeyboardProvider>
        </GestureHandlerRootView>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
