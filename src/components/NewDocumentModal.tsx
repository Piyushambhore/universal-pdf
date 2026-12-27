import React, {useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {FilePlus2, X} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {useAppStore} from '../state/useAppStore';
import {
  DOCUMENT_TEMPLATES,
  createDocumentFromTemplate,
  type DocumentTemplate,
} from '../services/templatesService';
import type {DocumentRecord} from '../types/document';

interface NewDocumentModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated: (doc: DocumentRecord) => void;
}

export function NewDocumentModal({
  visible,
  onClose,
  onCreated,
}: NewDocumentModalProps): React.JSX.Element {
  const theme = useAppTheme();
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const [customName, setCustomName] = useState('');
  const [creatingId, setCreatingId] = useState<string | null>(null);

  const handleSelect = async (tpl: DocumentTemplate) => {
    if (creatingId) return;
    try {
      setCreatingId(tpl.id);
      const doc = await createDocumentFromTemplate(tpl.id, customName);
      upsertDocument(doc);
      setCustomName('');
      onClose();
      onCreated(doc);
    } catch (err) {
      Alert.alert(
        'Could not create document',
        err instanceof Error ? err.message : 'Unable to write template file.',
      );
    } finally {
      setCreatingId(null);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
            },
          ]}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <FilePlus2 size={18} color={theme.colors.accentText} />
              <Text style={[styles.title, {color: theme.colors.text}]}>
                New Document
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close templates modal"
              onPress={onClose}
              style={styles.closeBtn}>
              <X size={20} color={theme.colors.text} />
            </Pressable>
          </View>

          <Text style={[styles.caption, {color: theme.colors.textSecondary}]}>
            Create an offline editable file from a built-in template.
          </Text>

          <TextInput
            value={customName}
            onChangeText={setCustomName}
            placeholder="Optional file name (defaults to template title)"
            placeholderTextColor={theme.colors.textSecondary}
            accessibilityLabel="Optional file name"
            style={[
              styles.input,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          />

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {DOCUMENT_TEMPLATES.map(tpl => {
              const busy = creatingId === tpl.id;
              return (
                <Pressable
                  key={tpl.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Create ${tpl.title}`}
                  disabled={creatingId !== null}
                  onPress={() => {
                    handleSelect(tpl).catch(() => {});
                  }}
                  style={[
                    styles.item,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                    },
                  ]}>
                  <View
                    style={[
                      styles.badge,
                      {backgroundColor: theme.colors.surfaceElevated},
                    ]}>
                    <Text
                      style={[
                        styles.badgeText,
                        {color: theme.colors.accentText},
                      ]}>
                      {tpl.extension.toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.itemMeta}>
                    <Text style={[styles.itemTitle, {color: theme.colors.text}]}>
                      {tpl.title}
                    </Text>
                    <Text
                      style={[
                        styles.itemSub,
                        {color: theme.colors.textSecondary},
                      ]}>
                      {tpl.subtitle}
                    </Text>
                  </View>
                  {busy ? (
                    <ActivityIndicator
                      size="small"
                      color={theme.colors.accentText}
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  sheet: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: SPACING.md,
    maxHeight: '85%',
    gap: SPACING.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  title: {
    ...TYPOGRAPHY.h2,
  },
  closeBtn: {
    minWidth: TOUCH_TARGET.min,
    minHeight: TOUCH_TARGET.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caption: {
    ...TYPOGRAPHY.caption,
  },
  input: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  list: {
    maxHeight: 360,
  },
  listContent: {
    gap: SPACING.xs,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: TOUCH_TARGET.min,
  },
  badge: {
    minWidth: 48,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.xs,
    alignItems: 'center',
  },
  badgeText: {
    ...TYPOGRAPHY.micro,
  },
  itemMeta: {
    flex: 1,
  },
  itemTitle: {
    ...TYPOGRAPHY.bodyStrong,
  },
  itemSub: {
    ...TYPOGRAPHY.caption,
    marginTop: 2,
  },
});
