import {useEffect, useMemo, useState} from 'react';
import {AccessibilityInfo, useColorScheme} from 'react-native';
import {createAppTheme, type AppTheme} from '../design-system/theme';
import {useAppStore} from '../state/useAppStore';

export function useAppTheme(): AppTheme & {reduceMotion: boolean} {
  const systemScheme = useColorScheme();
  const themePreference = useAppStore(s => s.themePreference);
  const highContrast = useAppStore(s => s.highContrast);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(enabled => {
        if (mounted) {
          setReduceMotion(Boolean(enabled));
        }
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      enabled => setReduceMotion(Boolean(enabled)),
    );
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const isDark =
    themePreference === 'dark' ||
    (themePreference === 'system' && systemScheme === 'dark');

  const theme = useMemo(
    () => createAppTheme(isDark, highContrast),
    [isDark, highContrast],
  );

  return useMemo(
    () => ({
      ...theme,
      reduceMotion,
    }),
    [theme, reduceMotion],
  );
}
