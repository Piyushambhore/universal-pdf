import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {SPACING, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: EmptyStateProps): React.JSX.Element {
  const theme = useAppTheme();

  return (
    <View style={styles.container}>
      {icon ? <View style={styles.icon}>{icon}</View> : null}
      <Text
        maxFontSizeMultiplier={1.5}
        style={[styles.title, {color: theme.colors.text}]}>
        {title}
      </Text>
      <Text
        maxFontSizeMultiplier={1.5}
        style={[styles.description, {color: theme.colors.textSecondary}]}>
        {description}
      </Text>
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    marginBottom: SPACING.sm,
  },
  title: {
    ...TYPOGRAPHY.h2,
    textAlign: 'center',
  },
  description: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
    marginTop: SPACING.xs,
    maxWidth: 320,
  },
  action: {
    marginTop: SPACING.md,
  },
});
