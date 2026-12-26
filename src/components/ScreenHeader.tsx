import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {SPACING, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}

export function ScreenHeader({
  title,
  subtitle,
  rightSlot,
}: ScreenHeaderProps): React.JSX.Element {
  const theme = useAppTheme();

  return (
    <View style={[styles.container, {borderBottomColor: theme.colors.border}]}>
      <View style={styles.textColumn}>
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.6}
          style={[styles.title, {color: theme.colors.text}]}>
          {title}
        </Text>
        {subtitle ? (
          <Text
            maxFontSizeMultiplier={1.5}
            style={[styles.subtitle, {color: theme.colors.textSecondary}]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightSlot ? <View style={styles.right}>{rightSlot}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  textColumn: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  title: {
    ...TYPOGRAPHY.display,
  },
  subtitle: {
    ...TYPOGRAPHY.caption,
    marginTop: 2,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
});
