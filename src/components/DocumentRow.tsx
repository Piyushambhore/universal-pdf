import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {Star, MoreVertical, CheckSquare, Square, Lock} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import type {DocumentRecord} from '../types/document';
import {getFormatCapability} from '../document-engine/registry/formatRegistry';
import {formatBytes, formatRelativeDate} from '../utils/formatters';
import {FormatBadge} from './FormatBadge';

interface DocumentRowProps {
  document: DocumentRecord;
  onPress: () => void;
  onToggleFavourite?: () => void;
  onMorePress?: () => void;
  selectionMode?: boolean;
  selected?: boolean;
  compact?: boolean;
}

export const DocumentRow = React.memo(function DocumentRow({
  document,
  onPress,
  onToggleFavourite,
  onMorePress,
  selectionMode = false,
  selected = false,
  compact = false,
}: DocumentRowProps) {
  const theme = useAppTheme();
  const cap = getFormatCapability(document.formatId);

  const progressText =
    document.pageCount && document.pageCount > 1
      ? `Page ${document.lastPage}/${document.pageCount}`
      : null;

  const metaParts = [
    cap.label.split(' ')[0],
    formatBytes(document.sizeBytes),
    progressText,
    formatRelativeDate(document.lastOpenedAt ?? document.importedAt),
  ].filter(Boolean);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${document.name}, ${cap.label}, ${formatBytes(
        document.sizeBytes,
      )}`}
      accessibilityState={selectionMode ? {selected} : undefined}
      onPress={onPress}
      style={({pressed}) => [
        styles.row,
        compact && styles.compactRow,
        {
          backgroundColor: selected
            ? theme.colors.accentTint
            : pressed
              ? theme.colors.surfaceElevated
              : theme.colors.surface,
          borderColor: selected ? theme.colors.accentText : theme.colors.border,
        },
      ]}>
      {selectionMode ? (
        <View style={styles.checkbox}>
          {selected ? (
            <CheckSquare size={20} color={theme.colors.accentText} />
          ) : (
            <Square size={20} color={theme.colors.textSecondary} />
          )}
        </View>
      ) : null}

      <FormatBadge
        extension={document.extension}
        category={document.category}
        supportLevel={cap.supportLevel}
      />

      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text
            maxFontSizeMultiplier={1.4}
            numberOfLines={1}
            style={[styles.name, {color: theme.colors.text}]}>
            {document.name}
          </Text>
          {document.isInVault ? (
            <Lock size={13} color={theme.colors.accentText} />
          ) : null}
        </View>
        <Text
          maxFontSizeMultiplier={1.4}
          numberOfLines={1}
          style={[styles.meta, {color: theme.colors.textSecondary}]}>
          {metaParts.join(' · ')}
        </Text>
      </View>

      {!selectionMode && onToggleFavourite ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            document.isFavourite
              ? `Remove ${document.name} from favourites`
              : `Add ${document.name} to favourites`
          }
          hitSlop={6}
          onPress={onToggleFavourite}
          style={styles.iconButton}>
          <Star
            size={18}
            color={
              document.isFavourite
                ? theme.colors.accentText
                : theme.colors.textSecondary
            }
            fill={document.isFavourite ? theme.colors.accentText : 'none'}
          />
        </Pressable>
      ) : null}

      {!selectionMode && onMorePress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More actions for ${document.name}`}
          hitSlop={6}
          onPress={onMorePress}
          style={styles.iconButton}>
          <MoreVertical size={18} color={theme.colors.textSecondary} />
        </Pressable>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    minHeight: 68,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  compactRow: {
    minHeight: 60,
  },
  checkbox: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    ...TYPOGRAPHY.bodyStrong,
    flexShrink: 1,
  },
  meta: {
    ...TYPOGRAPHY.caption,
    marginTop: 2,
  },
  iconButton: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
