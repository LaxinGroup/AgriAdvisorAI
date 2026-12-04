import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { addBeforeSignOut } from '@/lib/auth';
import { registerPushToken, unregisterPushToken } from '@/lib/support';

// Show notifications while the app is open too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let registeredToken: string | null = null;
const supportListeners = new Set<() => void>();

// Screens showing support data subscribe to refresh when a support notification arrives.
export function onSupportNotification(listener: () => void) {
  supportListeners.add(listener);
  return () => {
    supportListeners.delete(listener);
  };
}

function supportRequestIdOf(notification: Notifications.Notification): string | null {
  const id = notification.request.content.data?.supportRequestId;
  return typeof id === 'string' ? id : null;
}

// Asks for permission and registers this device with the server.
// Push does not work on web or in Expo Go on Android; failures are ignored.
export async function registerForPushNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    if (Platform.OS === 'android') {
      // Must exist before asking for permission or a token on Android 13+.
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
      });
    }

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') return;

    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
    if (!projectId) return;

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await registerPushToken(token);
    registeredToken = token;
  } catch (error) {
    console.warn('Push notifications are unavailable.', error instanceof Error ? error.message : error);
  }
}

// Stop this device getting the account's notifications when signing out.
addBeforeSignOut(async () => {
  if (!registeredToken) return;
  const token = registeredToken;
  registeredToken = null;
  await unregisterPushToken(token);
});

// Opens the support thread when a notification is tapped (also when the tap started the app),
// and tells open support screens to refresh when one arrives in the foreground.
export function useSupportNotificationHandling(enabled: boolean) {
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;

    const openThread = (notification: Notifications.Notification) => {
      const id = supportRequestIdOf(notification);
      if (id) router.push(`/support/${encodeURIComponent(id)}` as Href);
    };

    const last = Notifications.getLastNotificationResponse();
    if (last?.notification) {
      openThread(last.notification);
      Notifications.clearLastNotificationResponse();
    }

    const tapSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      openThread(response.notification);
    });
    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      if (supportRequestIdOf(notification)) supportListeners.forEach((listener) => listener());
    });

    return () => {
      tapSubscription.remove();
      receivedSubscription.remove();
    };
  }, [enabled]);
}
