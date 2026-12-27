import React, {useEffect, useState} from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {History, RotateCcw, Tag, Trash2, X} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {useAppStore} from '../state/useAppStore';
import {dbRepo} from '../storage/database';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  DOCUMENTS_DIR,
  createNewDocumentFile,
  deleteDocumentAndFile,
  ensureAppDirectories,
  showFileError,
} from '../services/fileService';
import {readFileAsUint8, uint8ToBase64} from '../utils/base64';
import {formatBytes, formatRelativeDate} from '../utils/formatters';
import {ActionButton} from './ActionButton';
import type {DocumentRecord, DocumentVersionRecord} from '../types/document';

export function RecycleBinModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const theme = useAppTheme();
  const trashDocuments = useAppStore(s => s.trashDocuments);
  const restoreDocument = useAppStore(s => s.restoreDocument);
  const hydrate = useAppStore(s => s.hydrate);

  const permanentDelete = async (doc: DocumentRecord) => {
    try {
      await deleteDocumentAndFile(doc);
      hydrate();
    } catch (err) {
      showFileError(err);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <View style={styles.header}>
            <View style={styles.row}>
              <Trash2 size={18} color={theme.colors.danger} />
              <Text style={[styles.title, {color: theme.colors.text}]}>
                Recycle Bin ({trashDocuments.length})
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Recycle Bin"
              onPress={onClose}
              style={styles.iconBtn}>
              <X size={20} color={theme.colors.text} />
            </Pressable>
          </View>

          <ScrollView style={styles.scroll}>
            {trashDocuments.length === 0 ? (
              <Text style={[styles.empty, {color: theme.colors.textSecondary}]}>
                Recycle Bin is empty. Deleted documents are kept here until you
                permanently remove them.
              </Text>
            ) : (
              trashDocuments.map(doc => (
                <View
                  key={doc.id}
                  style={[
                    styles.itemCard,
                    {
                      backgroundColor: theme.colors.background,
                      borderColor: theme.colors.border,
                    },
                  ]}>
                  <View style={styles.flex1}>
                    <Text
                      numberOfLines={1}
                      style={[styles.itemTitle, {color: theme.colors.text}]}>
                      {doc.name}
                    </Text>
                    <Text
                      style={[
                        styles.itemSub,
                        {color: theme.colors.textSecondary},
                      ]}>
                      {formatBytes(doc.sizeBytes)} · Deleted{' '}
                      {doc.deletedAt
                        ? formatRelativeDate(doc.deletedAt)
                        : 'recently'}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Restore ${doc.name}`}
                    onPress={() => restoreDocument(doc.id)}
                    style={[
                      styles.chipBtn,
                      {borderColor: theme.colors.accentText},
                    ]}>
                    <RotateCcw size={14} color={theme.colors.accentText} />
                    <Text style={{color: theme.colors.accentText, fontSize: 12}}>
                      Restore
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Permanently delete ${doc.name}`}
                    onPress={() =>
                      Alert.alert(
                        'Delete Permanently',
                        `Permanently erase "${doc.name}"? This cannot be undone.`,
                        [
                          {text: 'Cancel', style: 'cancel'},
                          {
                            text: 'Delete Forever',
                            style: 'destructive',
                            onPress: () => {
                              permanentDelete(doc).catch(() => {});
                            },
                          },
                        ],
                      )
                    }
                    style={[styles.chipBtn, {borderColor: theme.colors.danger}]}>
                    <Trash2 size={14} color={theme.colors.danger} />
                  </Pressable>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function VersionHistoryModal({
  document,
  onClose,
}: {
  document: DocumentRecord | null;
  onClose: () => void;
}): React.JSX.Element {
  const theme = useAppTheme();
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const [versions, setVersions] = useState<DocumentVersionRecord[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (document) {
      setVersions(dbRepo.listVersions(document.id));
    } else {
      setVersions([]);
    }
  }, [document]);

  const handleSaveSnapshot = async () => {
    if (!document) return;
    try {
      setBusy(true);
      await ensureAppDirectories();
      const snapDir = `${DOCUMENTS_DIR}/versions`;
      const exists = await ReactNativeBlobUtil.fs.exists(snapDir);
      if (!exists) {
        await ReactNativeBlobUtil.fs.mkdir(snapDir);
      }
      const bytes = await readFileAsUint8(document.localPath);
      const snapId = `ver_${Date.now()}`;
      const snapPath = `${snapDir}/${snapId}_${document.name}`;
      await ReactNativeBlobUtil.fs.writeFile(
        snapPath,
        uint8ToBase64(bytes),
        'base64',
      );
      const rec: DocumentVersionRecord = {
        id: snapId,
        documentId: document.id,
        snapshotPath: snapPath,
        label: `Snapshot (${formatRelativeDate(Date.now())})`,
        sizeBytes: bytes.byteLength,
        createdAt: Date.now(),
      };
      dbRepo.addVersionSnapshot(rec);
      setVersions(dbRepo.listVersions(document.id));
    } catch (err) {
      showFileError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreCopy = async (ver: DocumentVersionRecord) => {
    if (!document) return;
    try {
      const bytes = await readFileAsUint8(ver.snapshotPath);
      const restored = await createNewDocumentFile(
        `restored_${document.name}`,
        bytes,
        document.mimeType,
      );
      upsertDocument(restored);
      Alert.alert(
        'Snapshot Restored',
        `Saved restored copy "${restored.name}" in your library.`,
      );
    } catch (err) {
      showFileError(err);
    }
  };

  return (
    <Modal
      visible={document !== null}
      transparent
      animationType="slide"
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <View style={styles.header}>
            <View style={styles.row}>
              <History size={18} color={theme.colors.accentText} />
              <Text
                numberOfLines={1}
                style={[styles.title, {color: theme.colors.text}]}>
                Versions · {document?.name}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close Version History"
              onPress={onClose}
              style={styles.iconBtn}>
              <X size={20} color={theme.colors.text} />
            </Pressable>
          </View>

          <ActionButton
            label="Create Snapshot Now"
            loading={busy}
            onPress={handleSaveSnapshot}
          />

          <ScrollView style={styles.scroll}>
            {versions.length === 0 ? (
              <Text style={[styles.empty, {color: theme.colors.textSecondary}]}>
                No saved snapshots yet. Create a snapshot before major edits so
                you can restore a copy anytime.
              </Text>
            ) : (
              versions.map(ver => (
                <View
                  key={ver.id}
                  style={[
                    styles.itemCard,
                    {
                      backgroundColor: theme.colors.background,
                      borderColor: theme.colors.border,
                    },
                  ]}>
                  <View style={styles.flex1}>
                    <Text
                      style={[styles.itemTitle, {color: theme.colors.text}]}>
                      {ver.label}
                    </Text>
                    <Text
                      style={[
                        styles.itemSub,
                        {color: theme.colors.textSecondary},
                      ]}>
                      {formatBytes(ver.sizeBytes)}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      handleRestoreCopy(ver).catch(() => {});
                    }}
                    style={[
                      styles.chipBtn,
                      {borderColor: theme.colors.accentText},
                    ]}>
                    <RotateCcw size={14} color={theme.colors.accentText} />
                    <Text style={{color: theme.colors.accentText, fontSize: 12}}>
                      Restore Copy
                    </Text>
                  </Pressable>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function TagsModal({
  document,
  onClose,
}: {
  document: DocumentRecord | null;
  onClose: () => void;
}): React.JSX.Element {
  const theme = useAppTheme();
  const setDocumentTags = useAppStore(s => s.setDocumentTags);
  const [tagsText, setTagsText] = useState('');

  useEffect(() => {
    setTagsText((document?.tags ?? []).join(', '));
  }, [document]);

  return (
    <Modal
      visible={document !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <View style={styles.dialogBackdrop}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <View style={styles.row}>
            <Tag size={18} color={theme.colors.accentText} />
            <Text style={[styles.title, {color: theme.colors.text}]}>
              Edit Tags
            </Text>
          </View>
          <TextInput
            value={tagsText}
            onChangeText={setTagsText}
            placeholder="finance, tax, 2026 (comma-separated)"
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.background,
              },
            ]}
          />
          <View style={styles.actions}>
            <ActionButton
              label="Cancel"
              variant="secondary"
              onPress={onClose}
              style={styles.flex1}
            />
            <ActionButton
              label="Save Tags"
              onPress={() => {
                if (document) {
                  const parsed = tagsText
                    .split(',')
                    .map(t => t.trim())
                    .filter(Boolean);
                  setDocumentTags(document.id, Array.from(new Set(parsed)));
                }
                onClose();
              }}
              style={styles.flex1}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function BulkRenameModal({
  visible,
  count,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  count: number;
  onCancel: () => void;
  onConfirm: (prefix: string) => void;
}): React.JSX.Element {
  const theme = useAppTheme();
  const [prefix, setPrefix] = useState('Document');

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}>
      <View style={styles.dialogBackdrop}>
        <View
          style={[
            styles.dialog,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.title, {color: theme.colors.text}]}>
            Bulk Rename ({count} files)
          </Text>
          <Text style={[styles.itemSub, {color: theme.colors.textSecondary}]}>
            Files will be named &quot;{prefix || 'Document'}_1&quot;, &quot;
            {prefix || 'Document'}_2&quot;, keeping their extensions.
          </Text>
          <TextInput
            value={prefix}
            onChangeText={setPrefix}
            placeholder="Base prefix"
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.background,
              },
            ]}
          />
          <View style={styles.actions}>
            <ActionButton
              label="Cancel"
              variant="secondary"
              onPress={onCancel}
              style={styles.flex1}
            />
            <ActionButton
              label="Rename All"
              onPress={() => onConfirm(prefix.trim() || 'Document')}
              style={styles.flex1}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(16,17,20,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderTopWidth: 1,
    padding: SPACING.md,
    maxHeight: '80%',
    gap: SPACING.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    flex: 1,
  },
  title: {...TYPOGRAPHY.h2, flexShrink: 1},
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {maxHeight: 360},
  empty: {...TYPOGRAPHY.body, paddingVertical: SPACING.lg},
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: SPACING.xs,
  },
  flex1: {flex: 1},
  itemTitle: {...TYPOGRAPHY.bodyStrong},
  itemSub: {...TYPOGRAPHY.caption, marginTop: 2},
  chipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    minHeight: 34,
  },
  dialogBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16,17,20,0.72)',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  dialog: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  input: {
    minHeight: TOUCH_TARGET.min,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  actions: {flexDirection: 'row', gap: SPACING.sm},
});
