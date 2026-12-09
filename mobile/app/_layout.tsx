import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef, useState } from 'react';
import 'react-native-reanimated';
import '../global.css';

import { AuthProvider, useAuth } from '@/lib/auth';
import { LanguageProvider, useLanguage } from '@/lib/i18n';
import { registerForPushNotifications, useSupportNotificationHandling } from '@/lib/notifications';
import { ServerLoader } from '@/components/ServerLoader';
import { useColorScheme } from '@/components/useColorScheme';
import { useServerWake } from '@/lib/serverWake';
import { Redirect, useSegments, type Href } from 'expo-router';

// Sign-in check retries: same rhythm and "taking longer" timing as the server check.
const AUTH_RETRY_DELAY_MS = 3_000;
const AUTH_SLOW_AFTER_MS = 90_000;

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  if (!loaded) {
    return null;
  }

  return (
    <LanguageProvider>
      <AuthProvider>
        <RootLayoutNav />
      </AuthProvider>
    </LanguageProvider>
  );
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();
  const { error, refreshSession, state, user } = useAuth();
  const { t } = useLanguage();
  const segments = useSegments();
  const userId = user?.id ?? null;

  // Register this device for support notifications once someone is signed in.
  useEffect(() => {
    if (userId) void registerForPushNotifications();
  }, [userId]);
  useSupportNotificationHandling(userId !== null);

  // Wake the (sleeping) server as soon as the app opens, and again after a long break.
  const { state: serverState, reason: wakeReason } = useServerWake();

  // The loader below takes over from the system splash screen straight away.
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  // If the sign-in check fails (a temporary problem reaching Neon Auth), retry it
  // automatically instead of asking the user to press Retry. `error` changes on every
  // failed attempt, which schedules the next one; null means an attempt is running.
  const authCheckStartedAt = useRef(Date.now());
  const [authSlow, setAuthSlow] = useState(false);
  useEffect(() => {
    if (state !== 'error' || error === null) return;
    const timer = setTimeout(() => {
      if (Date.now() - authCheckStartedAt.current >= AUTH_SLOW_AFTER_MS) setAuthSlow(true);
      void refreshSession();
    }, AUTH_RETRY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state, error, refreshSession]);

  // On start, show the loader until sign-in is confirmed and the server is ready.
  if (
    state === 'loading' ||
    state === 'error' ||
    (wakeReason === 'start' && serverState !== 'awake')
  ) {
    return <ServerLoader slow={serverState === 'slow' || authSlow} />;
  }

  const isAuthRoute = String(segments[0]) === '(auth)';
  if (!user && !isAuthRoute) {
    return <Redirect href={'/(auth)/sign-in' as Href} />;
  }
  if (user && isAuthRoute) return <Redirect href="/(tabs)" />;

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="support/[id]" options={{ title: t('support.threadTitle') }} />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
      </Stack>
      {/* Back after a long break: cover the app (keeping its state) while the server wakes. */}
      {serverState !== 'awake' ? <ServerLoader slow={serverState === 'slow'} /> : null}
    </ThemeProvider>
  );
}
