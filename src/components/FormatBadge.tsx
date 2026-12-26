import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {RADIUS, SPACING, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import type {DocumentCategory, FormatSupportLevel} from '../types/document';

interface FormatBadgeProps {
  extension: string;
  category: DocumentCategory;
  supportLevel?: FormatSupportLevel;
}

export function FormatBadge({
  extension,
  category,
  supportLevel,
}: FormatBadgeProps): React.JSX.Element {
  const theme = useAppTheme();
  const label = (extension || category).toUpperCase().slice(0, 5);

  const isPartial =
    supportLevel === 'partial' || supportLevel === 'text_only';

  return (
    <View
      accessible={false}
      style={[
        styles.badge,
        {
          backgroundColor: isPartial
            ? theme.colors.surfaceElevated
            : theme.colors.accentTint,
          borderColor: theme.colors.border,
        },
      ]}>
      <Text
        maxFontSizeMultiplier={1.3}
        style={[
          styles.text,
          {
            color: isPartial
              ? theme.colors.warning
              : theme.colors.accentText,
          },
        ]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 46,
    height: 36,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.xs,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...TYPOGRAPHY.micro,
    fontWeight: '700',
  },
});
