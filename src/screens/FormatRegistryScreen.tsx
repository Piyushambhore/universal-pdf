import React, {useMemo, useState} from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {ChevronLeft} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {listAllSupportedFormats} from '../document-engine/registry/formatRegistry';

export function FormatRegistryScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation = useNavigation();
  const [query, setQuery] = useState('');

  const formats = useMemo(() => {
    const all = listAllSupportedFormats();
    const q = query.trim().toLowerCase();
    if (!q) {
      return all;
    }
    return all.filter(
      f =>
        f.label.toLowerCase().includes(q) ||
        f.id.toLowerCase().includes(q) ||
        f.extensions.some(e => e.includes(q)),
    );
  }, [query]);

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: theme.colors.surface,
            borderBottomColor: theme.colors.border,
          },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <Text style={[styles.title, {color: theme.colors.text}]}>
          Supported Formats ({formats.length})
        </Text>
      </View>

      <View style={styles.searchWrap}>
        <TextInput
          accessibilityLabel="Filter supported formats"
          value={query}
          onChangeText={setQuery}
          placeholder="Search extension or format (e.g. pdf, docx, heic)…"
          placeholderTextColor={theme.colors.textSecondary}
          style={[
            styles.input,
            {
              color: theme.colors.text,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
            },
          ]}
        />
      </View>

      <FlatList
        data={formats}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.list}
        renderItem={({item}) => {
          const levelColor =
            item.supportLevel === 'full'
              ? theme.colors.success
              : item.supportLevel === 'partial'
                ? theme.colors.warning
                : theme.colors.textSecondary;

          return (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}>
              <View style={styles.cardTop}>
                <Text style={[styles.cardTitle, {color: theme.colors.text}]}>
                  {item.label}
                </Text>
                <Text style={[styles.levelTag, {color: levelColor}]}>
                  {item.supportLevel.replace('_', ' ').toUpperCase()}
                </Text>
              </View>
              <Text style={[styles.exts, {color: theme.colors.accentText}]}>
                .{item.extensions.join(', .')}
              </Text>
              <Text style={[styles.caps, {color: theme.colors.textSecondary}]}>
                {[
                  item.supportsSearch ? 'Search' : null,
                  item.supportsPassword ? 'Password' : null,
                  item.supportsAnnotations ? 'Annotations' : null,
                  item.supportsConversion ? 'Convertible' : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Read-only preview'}
              </Text>
              {item.limitationNote ? (
                <Text
                  style={[styles.note, {color: theme.colors.textSecondary}]}>
                  {item.limitationNote}
                </Text>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  topBar: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {...TYPOGRAPHY.h2},
  searchWrap: {padding: SPACING.md, paddingBottom: SPACING.xs},
  input: {
    minHeight: TOUCH_TARGET.min,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  list: {padding: SPACING.md, gap: SPACING.xs},
  card: {
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  cardTitle: {...TYPOGRAPHY.bodyStrong, flex: 1},
  levelTag: {...TYPOGRAPHY.micro},
  exts: {...TYPOGRAPHY.mono},
  caps: {...TYPOGRAPHY.caption},
  note: {...TYPOGRAPHY.caption, marginTop: 2},
});
