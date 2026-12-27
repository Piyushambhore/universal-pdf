import { libraryMatcher } from '../services/librarySearch';
import { DeviceFolder } from '../components/DeviceFolder';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  CheckSquare,
  Copy,
  Download,
  Edit3,
  FileSearch,
  FolderPlus,
  History,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Plus,
  Share2,
  Tag,
  Trash2,
  X,
} from 'lucide-react-native';
import {
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../design-system/tokens';
import { useAppTheme } from '../hooks/useAppTheme';
import { useAppStore, type SortField } from '../state/useAppStore';
import type { RootStackParamList } from '../navigation/types';
import {
  copyDocumentLocally,
  deleteDocumentAndFile,
  exportDocumentToDevice,
  pickAndImportDocuments,
  reportImport,
  showFileError,
  shareDocument,
} from '../services/fileService';
import { extractDocumentText } from '../document-engine/converters/documentConverters';
import { moveDocumentToVault } from '../features/vault/vaultService';
import { formatBytes } from '../utils/formatters';
import { DocumentRow } from '../components/DocumentRow';
import { EmptyState } from '../components/EmptyState';
import { ScreenHeader } from '../components/ScreenHeader';
import { ActionButton } from '../components/ActionButton';
import {
  BulkRenameModal,
  RecycleBinModal,
  TagsModal,
  VersionHistoryModal,
} from '../components/FileV2Modals';
import { FormatBadge } from '../components/FormatBadge';
import type { DocumentCategory, DocumentRecord } from '../types/document';

const FILTER_OPTIONS: Array<{
  id: DocumentCategory | 'all' | 'favourites';
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'favourites', label: 'Favourites' },
  { id: 'pdf', label: 'PDF' },
  { id: 'word', label: 'Word' },
  { id: 'spreadsheet', label: 'Excel' },
  { id: 'presentation', label: 'Slides' },
  { id: 'ebook', label: 'E-books' },
  { id: 'image', label: 'Images' },
  { id: 'text', label: 'Text' },
  { id: 'code', label: 'Code' },
  { id: 'archive', label: 'Archives' },
];

export function FilesScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const documents = useAppStore(s => s.documents);
  const collections = useAppStore(s => s.collections);
  const activeFilter = useAppStore(s => s.activeCategoryFilter);
  const setCategoryFilter = useAppStore(s => s.setCategoryFilter);
  const searchQuery = useAppStore(s => s.searchQuery);
  const setSearchQuery = useAppStore(s => s.setSearchQuery);
  const sortField = useAppStore(s => s.sortField);
  const sortDirection = useAppStore(s => s.sortDirection);
  const setSort = useAppStore(s => s.setSort);
  const viewMode = useAppStore(s => s.viewMode);
  const setViewMode = useAppStore(s => s.setViewMode);
  const toggleFavourite = useAppStore(s => s.toggleFavourite);
  const renameDocument = useAppStore(s => s.renameDocument);
  const createCollection = useAppStore(s => s.createCollection);
  const trashDocuments = useAppStore(s => s.trashDocuments);
  const softDeleteDocument = useAppStore(s => s.softDeleteDocument);
  const hydrate = useAppStore(s => s.hydrate);
  const [trashOpen, setTrashOpen] = useState(false);
  const [versionDoc, setVersionDoc] = useState<DocumentRecord | null>(null);
  const [tagsDoc, setTagsDoc] = useState<DocumentRecord | null>(null);
  const [bulkRenameOpen, setBulkRenameOpen] = useState(false);

  const handleBatchTrash = () => {
    if (selectedIds.length === 0) return;
    selectedIds.forEach(id => softDeleteDocument(id));
    setSelectedIds([]);
    setSelectionMode(false);
  };

  const handleBulkRename = (prefix: string) => {
    selectedIds.forEach((id, idx) => {
      const target = documents.find(d => d.id === id);
      if (!target) return;
      const extMatch = target.name.match(/(\.[^.]+)$/);
      const ext = extMatch ? extMatch[1] : '';
      renameDocument(id, `${prefix}_${idx + 1}${ext}`);
    });
    setBulkRenameOpen(false);
    setSelectedIds([]);
    setSelectionMode(false);
  };

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionDoc, setActionDoc] = useState<DocumentRecord | null>(null);
  const [renameText, setRenameText] = useState('');
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const searchVersion = React.useRef(0);
  const [contentMatchIds, setContentMatchIds] = useState<Set<string> | null>(
    null,
  );
  const [searchingContent, setSearchingContent] = useState(false);

  const [importing, setImporting] = useState(false);
  const addFiles = async () => {
    setImporting(true);
    try {
      const docs = reportImport(await pickAndImportDocuments());
      if (docs.length) {
        setContentMatchIds(null);
        setSearchQuery('');
        setCategoryFilter('all');
        hydrate();
      }
    } catch (error) {
      showFileError(error);
    } finally {
      setImporting(false);
    }
  };

  const filteredDocs = useMemo(() => {
    let list = [...documents];

    if (activeFilter === 'favourites') {
      list = list.filter(d => d.isFavourite);
    } else if (activeFilter !== 'all') {
      list = list.filter(d => d.category === activeFilter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const matches = libraryMatcher(q, documents);
      list = list.filter(d => matches(d) || contentMatchIds?.has(d.id));
    }

    list.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'size':
          cmp = a.sizeBytes - b.sizeBytes;
          break;
        case 'type':
          cmp = a.extension.localeCompare(b.extension);
          break;
        case 'date':
          cmp = a.importedAt - b.importedAt;
          break;
        case 'recent':
        default:
          cmp =
            (a.lastOpenedAt ?? a.importedAt) - (b.lastOpenedAt ?? b.importedAt);
          break;
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [
    documents,
    activeFilter,
    searchQuery,
    contentMatchIds,
    sortField,
    sortDirection,
  ]);

  const handleFullTextSearch = async () => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      setContentMatchIds(null);
      return;
    }
    const version = ++searchVersion.current;
    setSearchingContent(true);
    const hits = new Set<string>();
    for (const doc of documents) {
      if (version !== searchVersion.current) return;
      if (
        doc.sizeBytes > 8 * 1024 * 1024 ||
        doc.category === 'image' ||
        doc.category === 'archive'
      ) {
        continue;
      }
      try {
        const text = await extractDocumentText(doc);
        if (text.toLowerCase().includes(q)) {
          hits.add(doc.id);
        }
      } catch {
        // Skip unreadable docs
      }
    }
    if (
      version !== searchVersion.current ||
      useAppStore.getState().searchQuery.trim().toLowerCase() !== q
    ) {
      setSearchingContent(false);
      return;
    }
    setContentMatchIds(hits);
    setSearchingContent(false);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id],
    );
  };

  const handleBatchDelete = () => {
    if (selectedIds.length === 0) {
      return;
    }
    Alert.alert(
      'Delete selected files',
      `Permanently delete ${selectedIds.length} document(s) from unfold?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            for (const id of selectedIds) {
              const target = documents.find(d => d.id === id);
              if (target) {
                await deleteDocumentAndFile(target);
              }
            }
            setSelectedIds([]);
            setSelectionMode(false);
            hydrate();
          },
        },
      ],
    );
  };

  const cycleSort = () => {
    const order: SortField[] = ['recent', 'name', 'date', 'size', 'type'];
    const idx = order.indexOf(sortField);
    setSort(order[(idx + 1) % order.length]);
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <ScreenHeader
        title="Files"
        subtitle={`${filteredDocs.length} document${
          filteredDocs.length === 1 ? '' : 's'
        }${collections.length ? ` · ${collections.length} collection(s)` : ''}`}
        rightSlot={
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Import document"
              disabled={importing}
              onPress={addFiles}
              style={styles.iconBtn}
            >
              <Plus size={20} color={theme.colors.text} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                viewMode === 'list'
                  ? 'Switch to grid view'
                  : 'Switch to list view'
              }
              onPress={() => setViewMode(viewMode === 'list' ? 'grid' : 'list')}
              style={styles.iconBtn}
            >
              {viewMode === 'list' ? (
                <LayoutGrid size={19} color={theme.colors.text} />
              ) : (
                <ListIcon size={19} color={theme.colors.text} />
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Toggle multi-file selection"
              onPress={() => {
                setSelectionMode(v => !v);
                setSelectedIds([]);
              }}
              style={styles.iconBtn}
            >
              <CheckSquare
                size={19}
                color={
                  selectionMode ? theme.colors.accentText : theme.colors.text
                }
              />
            </Pressable>
          </>
        }
      />

      <DeviceFolder />
      <View style={styles.controlsWrap}>
        <View style={styles.searchRow}>
          <TextInput
            accessibilityLabel="Search documents by name or content"
            value={searchQuery}
            onChangeText={val => {
              setSearchQuery(val);
              searchVersion.current++;
              setSearchingContent(false);
              setContentMatchIds(null);
            }}
            placeholder="Search files…"
            placeholderTextColor={theme.colors.textSecondary}
            onSubmitEditing={handleFullTextSearch}
            style={[
              styles.searchInput,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search inside supported documents"
            onPress={handleFullTextSearch}
            style={[
              styles.controlChip,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <FileSearch size={16} color={theme.colors.accentText} />
            <Text style={[styles.chipText, { color: theme.colors.text }]}>
              {searchingContent ? '…' : 'Inside'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Sort by ${sortField}`}
            onPress={cycleSort}
            style={[
              styles.controlChip,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.chipText, { color: theme.colors.text }]}>
              {sortField.toUpperCase()} {sortDirection === 'asc' ? '↑' : '↓'}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTER_OPTIONS.map(opt => {
            const active = activeFilter === opt.id;
            return (
              <Pressable
                key={opt.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setCategoryFilter(opt.id)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active
                      ? theme.colors.accentTint
                      : theme.colors.surface,
                    borderColor: active
                      ? theme.colors.accentText
                      : theme.colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    {
                      color: active
                        ? theme.colors.accentText
                        : theme.colors.textSecondary,
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open Recycle Bin (${trashDocuments.length})`}
            onPress={() => setTrashOpen(true)}
            style={[
              styles.filterChip,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.filterText, { color: theme.colors.danger }]}>
              Trash ({trashDocuments.length})
            </Text>
          </Pressable>
        </ScrollView>
      </View>

      {selectionMode ? (
        <View
          style={[
            styles.selectionBar,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}
        >
          <Text style={[styles.selCount, { color: theme.colors.text }]}>
            {selectedIds.length} selected
          </Text>
          <View style={styles.searchRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bulk rename selected documents"
              onPress={() => setBulkRenameOpen(true)}
              style={styles.batchBtn}
            >
              <Edit3 size={16} color={theme.colors.accentText} />
              <Text style={{ color: theme.colors.accentText, fontWeight: '600' }}>
                Rename
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Move selected documents to Recycle Bin"
              onPress={handleBatchTrash}
              style={styles.batchBtn}
            >
              <Trash2 size={16} color={theme.colors.danger} />
              <Text style={{ color: theme.colors.danger, fontWeight: '600' }}>
                Trash
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Erase selected documents permanently"
              onPress={handleBatchDelete}
              style={styles.batchBtn}
            >
              <Text style={{ color: theme.colors.textSecondary, fontWeight: '600' }}>
                Erase
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {filteredDocs.length === 0 ? (
        <EmptyState
          title="No matching documents"
          description="Import documents using the + button above, or clear your active search and filters."
          action={
            <ActionButton
              label="Import Documents"
              disabled={importing}
              onPress={addFiles}
            />
          }
        />
      ) : (
        <FlatList
          key={viewMode}
          numColumns={viewMode === 'grid' ? 2 : 1}
          data={filteredDocs}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          columnWrapperStyle={
            viewMode === 'grid' ? { gap: SPACING.xs } : undefined
          }
          renderItem={({ item }) =>
            viewMode === 'grid' ? (
              <Pressable
                onPress={() =>
                  selectionMode
                    ? toggleSelect(item.id)
                    : navigation.navigate('Reader', { documentId: item.id })
                }
                style={[
                  styles.gridCard,
                  {
                    backgroundColor: selectedIds.includes(item.id)
                      ? theme.colors.accentTint
                      : theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <FormatBadge
                  extension={item.extension}
                  category={item.category}
                />
                <Text
                  numberOfLines={2}
                  style={[styles.gridName, { color: theme.colors.text }]}
                >
                  {item.name}
                </Text>
                <Text
                  style={[
                    styles.gridMeta,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  {formatBytes(item.sizeBytes)}
                </Text>
              </Pressable>
            ) : (
              <DocumentRow
                document={item}
                selectionMode={selectionMode}
                selected={selectedIds.includes(item.id)}
                onPress={() =>
                  selectionMode
                    ? toggleSelect(item.id)
                    : navigation.navigate('Reader', { documentId: item.id })
                }
                onToggleFavourite={() => toggleFavourite(item.id)}
                onMorePress={() => setActionDoc(item)}
              />
            )
          }
        />
      )}

      {/* File Context Actions Bottom Sheet */}
      <Modal
        visible={actionDoc !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setActionDoc(null)}
      >
        <View style={styles.sheetBackdrop}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text
                numberOfLines={1}
                style={[styles.sheetTitle, { color: theme.colors.text }]}
              >
                {actionDoc?.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close actions"
                onPress={() => setActionDoc(null)}
                style={styles.iconBtn}
              >
                <X size={20} color={theme.colors.text} />
              </Pressable>
            </View>

            {actionDoc ? (
              <View style={styles.actionList}>
                <Text
                  style={[
                    styles.infoText,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  Format: {actionDoc.formatId.toUpperCase()} · Size:{' '}
                  {formatBytes(actionDoc.sizeBytes)} · SHA-256:{' '}
                  {actionDoc.sha256
                    ? actionDoc.sha256.slice(0, 12) + '…'
                    : 'N/A'}
                </Text>

                <Pressable
                  style={styles.actionItem}
                  onPress={() => {
                    setRenameText(actionDoc.name);
                    setRenameModalOpen(true);
                  }}
                >
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.text }]}
                  >
                    Rename
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={async () => {
                    const target = actionDoc;
                    setActionDoc(null);
                    await copyDocumentLocally(target).catch(showFileError);
                    hydrate();
                  }}
                >
                  <Copy size={17} color={theme.colors.text} />
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.text }]}
                  >
                    Duplicate Copy
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={async () => {
                    const target = actionDoc;
                    setActionDoc(null);
                    await shareDocument(target).catch(showFileError);
                  }}
                >
                  <Share2 size={17} color={theme.colors.text} />
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.text }]}
                  >
                    Share
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={async () => {
                    const target = actionDoc;
                    setActionDoc(null);
                    await exportDocumentToDevice(target).catch(showFileError);
                  }}
                >
                  <Download size={17} color={theme.colors.text} />
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.text }]}
                  >
                    Export to Device Storage
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={async () => {
                    const target = actionDoc;
                    setActionDoc(null);
                    try {
                      await moveDocumentToVault(target);
                      hydrate();
                      Alert.alert(
                        'Moved to Vault',
                        `"${target.name}" is now AES-256-GCM encrypted in your Vault.`,
                      );
                    } catch (err) {
                      Alert.alert(
                        'Vault not configured',
                        err instanceof Error
                          ? err.message
                          : 'Set up a Vault PIN first.',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Open Vault',
                            onPress: () => navigation.navigate('Vault'),
                          },
                        ],
                      );
                    }
                  }}
                >
                  <Lock size={17} color={theme.colors.accentText} />
                  <Text
                    style={[
                      styles.actionLabel,
                      { color: theme.colors.accentText },
                    ]}
                  >
                    Move to Encrypted Vault
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={() => {
                    const target = actionDoc;
                    setActionDoc(null);
                    setTagsDoc(target);
                  }}
                >
                  <Tag size={17} color={theme.colors.text} />
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.text }]}
                  >
                    Tags ({actionDoc.tags?.length ?? 0})
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={() => {
                    const target = actionDoc;
                    setActionDoc(null);
                    setVersionDoc(target);
                  }}
                >
                  <History size={17} color={theme.colors.text} />
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.text }]}
                  >
                    Version History & Snapshots
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={() => {
                    const name = `Collection ${collections.length + 1}`;
                    createCollection(name);
                    Alert.alert('Collection Created', `Created "${name}".`);
                  }}
                >
                  <FolderPlus size={17} color={theme.colors.text} />
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.text }]}
                  >
                    New Collection
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.actionItem}
                  onPress={() => {
                    const target = actionDoc;
                    setActionDoc(null);
                    softDeleteDocument(target.id);
                    Alert.alert(
                      'Moved to Recycle Bin',
                      `"${target.name}" was moved to Trash. You can restore or permanently delete it anytime.`,
                    );
                  }}
                >
                  <Trash2 size={17} color={theme.colors.danger} />
                  <Text
                    style={[styles.actionLabel, { color: theme.colors.danger }]}
                  >
                    Move to Recycle Bin
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Rename Modal */}
      <Modal
        visible={renameModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameModalOpen(false)}
      >
        <View style={styles.dialogBackdrop}>
          <View
            style={[
              styles.dialog,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.sheetTitle, { color: theme.colors.text }]}>
              Rename Document
            </Text>
            <TextInput
              value={renameText}
              onChangeText={setRenameText}
              style={[
                styles.renameInput,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.background,
                },
              ]}
            />
            <View style={styles.dialogActions}>
              <ActionButton
                label="Cancel"
                variant="secondary"
                onPress={() => setRenameModalOpen(false)}
                style={styles.flexBtn}
              />
              <ActionButton
                label="Save"
                onPress={() => {
                  if (actionDoc && renameText.trim()) {
                    renameDocument(actionDoc.id, renameText.trim());
                  }
                  setRenameModalOpen(false);
                  setActionDoc(null);
                }}
                style={styles.flexBtn}
              />
            </View>
          </View>
        </View>
      </Modal>

      <RecycleBinModal
        visible={trashOpen}
        onClose={() => setTrashOpen(false)}
      />
      <VersionHistoryModal
        document={versionDoc}
        onClose={() => setVersionDoc(null)}
      />
      <TagsModal document={tagsDoc} onClose={() => setTagsDoc(null)} />
      <BulkRenameModal
        visible={bulkRenameOpen}
        count={selectedIds.length}
        onCancel={() => setBulkRenameOpen(false)}
        onConfirm={handleBulkRename}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsWrap: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    gap: SPACING.xs,
  },
  searchRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  controlChip: {
    minHeight: 44,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chipText: { ...TYPOGRAPHY.micro },
  filterRow: {
    gap: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  filterChip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  filterText: { ...TYPOGRAPHY.caption, fontWeight: '600' },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  selCount: { ...TYPOGRAPHY.bodyStrong },
  batchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 6,
  },
  listContent: {
    padding: SPACING.md,
    gap: SPACING.xs,
    paddingBottom: SPACING.xxl,
  },
  gridCard: {
    flex: 1,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    gap: SPACING.xs,
    minHeight: 120,
    justifyContent: 'space-between',
  },
  gridName: { ...TYPOGRAPHY.bodyStrong },
  gridMeta: { ...TYPOGRAPHY.caption },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16,17,20,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderTopWidth: 1,
    padding: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
  },
  sheetTitle: { ...TYPOGRAPHY.h2, flex: 1 },
  actionList: { gap: 2 },
  infoText: { ...TYPOGRAPHY.caption, marginBottom: SPACING.xs },
  actionItem: {
    minHeight: TOUCH_TARGET.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.xs,
  },
  actionLabel: { ...TYPOGRAPHY.body },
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
  renameInput: {
    minHeight: TOUCH_TARGET.min,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  dialogActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  flexBtn: { flex: 1 },
});
