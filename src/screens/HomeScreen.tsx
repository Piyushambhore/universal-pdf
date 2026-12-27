import {DeviceFolder} from '../components/DeviceFolder';
import React, {useMemo, useState} from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {BottomTabNavigationProp} from '@react-navigation/bottom-tabs';
import {
  BookOpen,
  Camera,
  FilePlus,
  FilePlus2,
  FolderOpen,
  Lock,
  ScanText,
  Search,
  Star,
} from 'lucide-react-native';
import {
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {useAppStore} from '../state/useAppStore';
import type {MainTabParamList, RootStackParamList} from '../navigation/types';
import {
  pickAndImportDocuments,
  reportImport,
  showFileError,
} from '../services/fileService';
import {libraryMatcher} from '../services/librarySearch';
import {ActionButton} from '../components/ActionButton';
import {DocumentRow} from '../components/DocumentRow';
import {EmptyState} from '../components/EmptyState';
import {NewDocumentModal} from '../components/NewDocumentModal';
import {ScreenHeader} from '../components/ScreenHeader';
import type {DocumentCategory} from '../types/document';

const HOME_CATEGORIES: Array<{id: DocumentCategory; label: string}> = [
  {id: 'pdf', label: 'PDF'},
  {id: 'word', label: 'Word'},
  {id: 'spreadsheet', label: 'Excel'},
  {id: 'presentation', label: 'Slides'},
  {id: 'ebook', label: 'E-books'},
  {id: 'image', label: 'Images'},
  {id: 'archive', label: 'Archives'},
];

export function HomeScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const tabNav = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const documents = useAppStore(s => s.documents);
  const hydrate = useAppStore(s => s.hydrate);
  const toggleFavourite = useAppStore(s => s.toggleFavourite);
  const setCategoryFilter = useAppStore(s => s.setCategoryFilter);
  const [importing, setImporting] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [newModalOpen, setNewModalOpen] = useState(false);

  const sortedRecent = useMemo(
    () =>
      [...documents].sort(
        (a, b) =>
          (b.lastOpenedAt ?? b.importedAt) - (a.lastOpenedAt ?? a.importedAt),
      ),
    [documents],
  );

  const continueReadingDoc = useMemo(
    () =>
      sortedRecent.find(
        d => d.lastOpenedAt != null && (d.pageCount == null || d.lastPage <= d.pageCount),
      ) ?? null,
    [sortedRecent],
  );

  const recentDocuments = useMemo(
    () => sortedRecent.slice(0, 6),
    [sortedRecent],
  );

  const favouriteDocuments = useMemo(
    () => documents.filter(d => d.isFavourite).slice(0, 5),
    [documents],
  );

  const globalResults = useMemo(() => {
    const q = globalQuery.trim();
    if (!q) return [];
    const matcher = libraryMatcher(q, documents);
    return documents.filter(matcher).slice(0, 8);
  }, [documents, globalQuery]);

  const handleOpenDocument = async () => {
    try {
      setImporting(true);
      const res = await pickAndImportDocuments();
      hydrate();
      const docs = reportImport(res);
      if (docs.length === 1) {
        navigation.navigate('Reader', {documentId: docs[0].id});
      }
    } catch (error) {
      showFileError(error);
    } finally {
      setImporting(false);
    }
  };

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      <ScreenHeader
        title="unfold."
        subtitle="Every document. One app. Zero ads."
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}>
        {/* Global Search */}
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <Search size={17} color={theme.colors.textSecondary} />
          <TextInput
            accessibilityLabel="Search all imported documents"
            value={globalQuery}
            onChangeText={setGlobalQuery}
            placeholder="Search library (e.g. pdfs, over 2mb, duplicates)…"
            placeholderTextColor={theme.colors.textSecondary}
            style={[styles.searchInput, {color: theme.colors.text}]}
          />
        </View>

        {globalQuery.trim().length > 0 ? (
          <View style={styles.section}>
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.textSecondary},
              ]}>
              SEARCH RESULTS ({globalResults.length})
            </Text>
            {globalResults.length === 0 ? (
              <Text style={{color: theme.colors.textSecondary}}>
                No matching documents in library.
              </Text>
            ) : (
              <View style={styles.listGap}>
                {globalResults.map(doc => (
                  <DocumentRow
                    key={doc.id}
                    document={doc}
                    compact
                    onPress={() =>
                      navigation.navigate('Reader', {documentId: doc.id})
                    }
                    onToggleFavourite={() => toggleFavourite(doc.id)}
                  />
                ))}
              </View>
            )}
          </View>
        ) : null}

        {/* Primary CTA */}
        <ActionButton
          label="Open Document"
          loading={importing}
          icon={<FolderOpen size={19} color={theme.colors.accentOnAccent} />}
          accessibilityHint="Pick any PDF, Word, Excel, PowerPoint, e-book, text, image, or archive from your device"
          onPress={handleOpenDocument}
        />

        <DeviceFolder />

        {/* Continue Reading */}
        {continueReadingDoc ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Continue reading ${continueReadingDoc.name}`}
            onPress={() =>
              navigation.navigate('Reader', {documentId: continueReadingDoc.id})
            }
            style={[
              styles.continueCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <BookOpen size={20} color={theme.colors.accentText} />
            <View style={styles.flex1}>
              <Text
                style={[styles.continueLabel, {color: theme.colors.accentText}]}>
                CONTINUE READING
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.continueTitle, {color: theme.colors.text}]}>
                {continueReadingDoc.name}
              </Text>
              {continueReadingDoc.pageCount ? (
                <Text
                  style={[
                    styles.continueMeta,
                    {color: theme.colors.textSecondary},
                  ]}>
                  Page {continueReadingDoc.lastPage} of{' '}
                  {continueReadingDoc.pageCount}
                </Text>
              ) : null}
            </View>
          </Pressable>
        ) : null}

        {/* Frequently Used Tools */}
        <View style={styles.shortcutRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan document with camera"
            onPress={() =>
              navigation.navigate('ToolRunner', {toolId: 'image_crop_scan'})
            }
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <Camera size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, {color: theme.colors.text}]}>
              Scan
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Recognize text with offline OCR"
            onPress={() =>
              navigation.navigate('ToolRunner', {toolId: 'ocr_recognize'})
            }
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <ScanText size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, {color: theme.colors.text}]}>
              OCR
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Merge PDFs"
            onPress={() =>
              navigation.navigate('ToolRunner', {toolId: 'pdf_merge'})
            }
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <FilePlus size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, {color: theme.colors.text}]}>
              Merge PDF
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create new document from template"
            onPress={() => setNewModalOpen(true)}
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <FilePlus2 size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, {color: theme.colors.text}]}>
              New
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open encrypted vault"
            onPress={() => navigation.navigate('Vault')}
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <Lock size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, {color: theme.colors.text}]}>
              Vault
            </Text>
          </Pressable>
        </View>

        {/* Document Categories */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.catRow}>
          {HOME_CATEGORIES.map(cat => {
            const count = documents.filter(d => d.category === cat.id).length;
            return (
              <Pressable
                key={cat.id}
                accessibilityRole="button"
                accessibilityLabel={`Open ${cat.label} files (${count})`}
                onPress={() => {
                  setCategoryFilter(cat.id);
                  tabNav.navigate('Files');
                }}
                style={[
                  styles.catChip,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  },
                ]}>
                <Text style={[styles.catLabel, {color: theme.colors.text}]}>
                  {cat.label}
                </Text>
                <Text
                  style={[
                    styles.catCount,
                    {color: theme.colors.accentText},
                  ]}>
                  {count}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Favourites */}
        {favouriteDocuments.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Star size={14} color={theme.colors.accentText} />
              <Text
                accessibilityRole="header"
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.textSecondary},
                ]}>
                FAVOURITES
              </Text>
            </View>
            <View style={styles.listGap}>
              {favouriteDocuments.map(doc => (
                <DocumentRow
                  key={doc.id}
                  document={doc}
                  compact
                  onPress={() =>
                    navigation.navigate('Reader', {documentId: doc.id})
                  }
                  onToggleFavourite={() => toggleFavourite(doc.id)}
                />
              ))}
            </View>
          </View>
        ) : null}

        {/* Recent Documents */}
        <View style={styles.section}>
          <Text
            accessibilityRole="header"
            style={[styles.sectionTitle, {color: theme.colors.textSecondary}]}>
            RECENT DOCUMENTS
          </Text>

          {recentDocuments.length === 0 ? (
            <EmptyState
              title="Ready when you are"
              description="Open any document from your device or share a file to unfold from WhatsApp, Gmail, or your browser. Everything stays offline."
            />
          ) : (
            <View style={styles.listGap}>
              {recentDocuments.map(doc => (
                <DocumentRow
                  key={doc.id}
                  document={doc}
                  onPress={() =>
                    navigation.navigate('Reader', {documentId: doc.id})
                  }
                  onToggleFavourite={() => toggleFavourite(doc.id)}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      <NewDocumentModal
        visible={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onCreated={doc => navigation.navigate('Reader', {documentId: doc.id})}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  flex1: {flex: 1},
  scroll: {
    padding: SPACING.md,
    gap: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  searchBox: {
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  searchInput: {
    flex: 1,
    ...TYPOGRAPHY.body,
  },
  continueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  continueLabel: {...TYPOGRAPHY.micro},
  continueTitle: {...TYPOGRAPHY.bodyStrong, marginTop: 2},
  continueMeta: {...TYPOGRAPHY.caption},
  shortcutRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  shortcutItem: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xs,
    gap: 4,
  },
  shortcutLabel: {
    ...TYPOGRAPHY.micro,
  },
  catRow: {
    gap: SPACING.xs,
  },
  catChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  catLabel: {...TYPOGRAPHY.caption, fontWeight: '600'},
  catCount: {...TYPOGRAPHY.micro},
  section: {
    gap: SPACING.xs,
    marginTop: SPACING.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    ...TYPOGRAPHY.micro,
  },
  listGap: {
    gap: SPACING.xs,
  },
});
