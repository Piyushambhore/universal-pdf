import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Archive,
  ChevronLeft,
  Download,
  File as FileIcon,
  Folder,
  Share2,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {readFileAsUint8} from '../../utils/base64';
import {
  inspectArchiveBytes,
  type ArchiveEntryInfo,
  type ParsedArchive,
} from '../../document-engine/renderers/archiveParser';
import {createNewDocumentFile, shareDocument} from '../../services/fileService';
import {formatBytes, getBaseFileName} from '../../utils/formatters';
import {ActionButton} from '../../components/ActionButton';
import type {DocumentRecord} from '../../types/document';

interface ArchiveViewerProps {
  document: DocumentRecord;
  onClose: () => void;
  onOpenExtracted?: (doc: DocumentRecord) => void;
}

export function ArchiveViewer({
  document,
  onClose,
  onOpenExtracted,
}: ArchiveViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [archive, setArchive] = useState<ParsedArchive | null>(null);
  const [extracting, setExtracting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const bytes = await readFileAsUint8(document.localPath);
        const parsed = inspectArchiveBytes(
          bytes,
          document.formatId,
          document.name,
        );
        if (active) {
          setArchive(parsed);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to inspect archive.',
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [document.formatId, document.localPath, document.name]);

  const extractSingle = async (entry: ArchiveEntryInfo) => {
    if (!entry.bytes || !entry.safe || entry.isDirectory) {
      return;
    }
    try {
      const created = await createNewDocumentFile(
        getBaseFileName(entry.name),
        entry.bytes,
      );
      upsertDocument(created);
      Alert.alert(
        'Extracted',
        `"${created.name}" saved to your library.`,
        [
          {text: 'Done', style: 'cancel'},
          ...(onOpenExtracted
            ? [{text: 'Open', onPress: () => onOpenExtracted(created)}]
            : []),
        ],
      );
    } catch (err) {
      Alert.alert(
        'Extraction failed',
        err instanceof Error ? err.message : 'Could not extract entry.',
      );
    }
  };

  const extractAll = async () => {
    if (!archive) {
      return;
    }
    setExtracting(true);
    let count = 0;
    try {
      for (const entry of archive.entries) {
        if (!entry.isDirectory && entry.safe && entry.bytes) {
          const created = await createNewDocumentFile(
            getBaseFileName(entry.name),
            entry.bytes,
          );
          upsertDocument(created);
          count += 1;
        }
      }
      Alert.alert(
        'Archive extracted',
        `Imported ${count} file(s) safely into your library.`,
      );
    } finally {
      setExtracting(false);
    }
  };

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
          onPress={onClose}
          style={styles.iconBtn}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <View style={styles.titleWrap}>
          <Text
            numberOfLines={1}
            style={[styles.title, {color: theme.colors.text}]}>
            {document.name}
          </Text>
          <Text style={[styles.subtitle, {color: theme.colors.textSecondary}]}>
            {archive
              ? `${archive.entries.length} items · ${formatBytes(
                  document.sizeBytes,
                )}`
              : 'Inspecting…'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share archive"
          onPress={() => shareDocument(document).catch(() => {})}
          style={styles.iconBtn}>
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>

      {archive?.warnings.length ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.bannerText, {color: theme.colors.warning}]}>
            {archive.warnings[0]}
          </Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.accentText} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.errorText, {color: theme.colors.danger}]}>
            {error}
          </Text>
        </View>
      ) : archive && archive.entries.length > 0 ? (
        <>
          {archive.canExtract ? (
            <View style={styles.extractBar}>
              <ActionButton
                label="Extract all files to library"
                loading={extracting}
                icon={<Download size={17} color={theme.colors.accentOnAccent} />}
                onPress={extractAll}
              />
            </View>
          ) : null}

          <FlatList
            data={archive.entries}
            keyExtractor={(item, idx) => `${item.name}_${idx}`}
            contentContainerStyle={styles.listContent}
            renderItem={({item}) => (
              <Pressable
                disabled={item.isDirectory || !item.bytes}
                onPress={() => extractSingle(item)}
                style={[
                  styles.entryRow,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}>
                {item.isDirectory ? (
                  <Folder size={18} color={theme.colors.accentText} />
                ) : (
                  <FileIcon size={18} color={theme.colors.textSecondary} />
                )}
                <View style={styles.entryText}>
                  <Text
                    numberOfLines={1}
                    style={[styles.entryName, {color: theme.colors.text}]}>
                    {item.name}
                  </Text>
                  <Text
                    style={[
                      styles.entryMeta,
                      {color: theme.colors.textSecondary},
                    ]}>
                    {item.isDirectory
                      ? 'Folder'
                      : `${formatBytes(item.sizeBytes)}${
                          item.safe ? ' · Tap to extract' : ' · Blocked unsafe path'
                        }`}
                  </Text>
                </View>
              </Pressable>
            )}
          />
        </>
      ) : (
        <View style={styles.center}>
          <Archive size={36} color={theme.colors.textSecondary} />
          <Text style={[styles.emptyTitle, {color: theme.colors.text}]}>
            {document.formatId.toUpperCase()} Archive Verified
          </Text>
          <Text
            style={[styles.emptyDesc, {color: theme.colors.textSecondary}]}>
            {archive?.warnings[0] ?? 'Archive contains no extractable entries.'}
          </Text>
        </View>
      )}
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
  titleWrap: {flex: 1, paddingHorizontal: SPACING.xs},
  title: {...TYPOGRAPHY.bodyStrong},
  subtitle: {...TYPOGRAPHY.caption},
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  banner: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerText: {...TYPOGRAPHY.caption},
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    gap: SPACING.xs,
  },
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  extractBar: {
    padding: SPACING.md,
    paddingBottom: SPACING.xs,
  },
  listContent: {
    padding: SPACING.md,
    gap: SPACING.xs,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  entryText: {flex: 1},
  entryName: {...TYPOGRAPHY.bodyStrong},
  entryMeta: {...TYPOGRAPHY.caption, marginTop: 2},
  emptyTitle: {...TYPOGRAPHY.h2},
  emptyDesc: {...TYPOGRAPHY.body, textAlign: 'center'},
});
