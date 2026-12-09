import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';

import { useLanguage } from '@/lib/i18n';

const EMBLEM = require('../assets/images/splash-icon.png');
const EMBLEM_SIZE = 140;

// Full-screen loader shown while the server wakes up: the AgriSETA emblem gently pulsing.
// `slow` adds a message once the wait is longer than usual (checking continues meanwhile).
export function ServerLoader({ slow }: { slow: boolean }) {
  const { t } = useLanguage();
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, {
          toValue: 1.08,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [scale]);

  return (
    <View
      accessibilityLabel="AgriAdvisor AI"
      accessibilityLiveRegion="polite"
      className="items-center justify-center bg-slate-50 px-8 dark:bg-zinc-950"
      style={[StyleSheet.absoluteFill, { zIndex: 100 }]}>
      <Animated.Image
        accessibilityIgnoresInvertColors
        resizeMode="contain"
        source={EMBLEM}
        style={{ width: EMBLEM_SIZE, height: EMBLEM_SIZE, transform: [{ scale }] }}
      />
      <Text className="mt-6 text-xl font-semibold text-slate-900 dark:text-slate-100">
        AgriAdvisor AI
      </Text>
      {slow ? (
        <Text className="mt-3 max-w-sm text-center text-sm leading-5 text-slate-600 dark:text-slate-300">
          {t('loader.slow')}
        </Text>
      ) : null}
    </View>
  );
}
