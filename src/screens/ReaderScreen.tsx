import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  AlertTriangle,
  ChevronLeft,
  Columns2,
  Share2,
  X,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {useAppStore} from '../state/useAppStore';
import type {RootStackParamList} from '../navigation/types';
import {getFormatCapability} from '../document-engine/registry/formatRegistry';
import {shareDocument} from '../services/fileService';
import {decryptVaultDocumentToTemp} from '../features/vault/vaultService';
import {PdfViewer} from '../features/pdf/PdfViewer';
import {WordViewer} from '../features/word/WordViewer';
import {SpreadsheetViewer} from '../features/spreadsheet/SpreadsheetViewer';
import {PresentationViewer} from '../features/presentation/PresentationViewer';
import {TextCodeWebViewer} from '../features/text/TextCodeWebViewer';
import {ImageViewer} from '../features/images/ImageViewer';
import {EbookViewer} from '../features/ebook/EbookViewer';
import {ArchiveViewer} from '../features/archives/ArchiveViewer';
import {StructuredOtherViewer} from '../features/other/StructuredOtherViewer';
import {ActionButton} from '../components/ActionButton';
import type {DocumentRecord} from '../types/document';

function ViewerPane({
  doc,
  onClose,
  onReplaceDoc,
}: {
  doc: DocumentRecord;
  onClose: () => void;
  onReplaceDoc: (next: DocumentRecord) => void;
}): React.JSX.Element {
  const theme = useAppTheme();
  const fmt = doc.formatId;
  const cap = getFormatCapability(fmt);

  if (fmt === 'pdf') {
    return <PdfViewer document={doc} onClose={onClose} />;
  }
  if (
    fmt === 'docx' ||
    fmt === 'docm' ||
    fmt === 'doc' ||
    fmt === 'rtf' ||
    fmt === 'odt'
  ) {
    return <WordViewer document={doc} onClose={onClose} />;
  }
  if (
    fmt === 'xlsx' ||
    fmt === 'xlsm' ||
    fmt === 'xls' ||
    fmt === 'csv' ||
    fmt === 'tsv' ||
    fmt === 'ods'
  ) {
    return <SpreadsheetViewer document={doc} onClose={onClose} />;
  }
  if (
    fmt === 'pptx' ||
    fmt === 'ppsx' ||
    fmt === 'ppt' ||
    fmt === 'pps' ||
    fmt === 'odp'
  ) {
    return <PresentationViewer document={doc} onClose={onClose} />;
  }
  if (fmt === 'svg' || doc.category === 'text' || doc.category === 'code') {
    return <TextCodeWebViewer document={doc} onClose={onClose} />;
  }
  if (doc.category === 'image') {
    return (
      <ImageViewer
        document={doc}
        onClose={onClose}
        onOpenConverted={onReplaceDoc}
      />
    );
  }
  if (doc.category === 'ebook') {
    return <EbookViewer document={doc} onClose={onClose} />;
  }
  if (doc.category === 'archive') {
    return (
      <ArchiveViewer
        document={doc}
        onClose={onClose}
        onOpenExtracted={onReplaceDoc}
      />
    );
  }
  if (
    fmt === 'pages' ||
    fmt === 'numbers' ||
    fmt === 'key' ||
    fmt === 'xps' ||
    fmt === 'oxps' ||
    fmt === 'eml' ||
    fmt === 'vcf' ||
    fmt === 'ics'
  ) {
    return (
      <StructuredOtherViewer
        document={doc}
        onClose={onClose}
        onOpenExtractedPdf={onReplaceDoc}
      />
    );
  }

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
        <Text
          numberOfLines={1}
          style={[styles.barTitle, {color: theme.colors.text}]}>
          {doc.name}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share"
          onPress={() => shareDocument(doc).catch(() => {})}
          style={styles.iconBtn}>
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>
      <View style={styles.centerRoot}>
        <AlertTriangle size={34} color={theme.colors.warning} />
        <Text style={[styles.errTitle, {color: theme.colors.text}]}>
          Unsupported File Format
        </Text>
        <Text style={[styles.errDesc, {color: theme.colors.textSecondary}]}>
          {cap.limitationNote ??
            'unfold detected an unknown binary format and cannot safely render this file.'}
        </Text>
        <ActionButton
          label="Share or Open in Another App"
          onPress={() => shareDocument(doc).catch(() => {})}
        />
      </View>
    </View>
  );
}

export function ReaderScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'Reader'>>();
  const {documentId} = route.params;

  const documents = useAppStore(s => s.documents);
  const vaultDocuments = useAppStore(s => s.vaultDocuments);
  const vaultUnlocked = useAppStore(s => s.vaultUnlocked);
  const openTabIds = useAppStore(s => s.openTabIds);
  const openDocumentTab = useAppStore(s => s.openDocumentTab);
  const closeDocumentTab = useAppStore(s => s.closeDocumentTab);
  const compareDocumentId = useAppStore(s => s.compareDocumentId);
  const setCompareDocumentId = useAppStore(s => s.setCompareDocumentId);

  const [comparePickerOpen, setComparePickerOpen] = useState(false);
  const isWide = Dimensions.get('window').width >= 720;

  useEffect(() => {
    openDocumentTab(documentId);
  }, [documentId, openDocumentTab]);

  const storedDoc =
    documents.find(d => d.id === documentId) ??
    vaultDocuments.find(d => d.id === documentId) ??
    null;

  const compareDoc = compareDocumentId
    ? documents.find(d => d.id === compareDocumentId) ?? null
    : null;

  const [resolvedDoc, setResolvedDoc] = useState<DocumentRecord | null>(
    storedDoc && !storedDoc.isInVault ? storedDoc : null,
  );
  const [vaultError, setVaultError] = useState<string | null>(null);

  useEffect(() => {
    setVaultError(null);
    if (!storedDoc) {
      setResolvedDoc(null);
      return;
    }
    if (!storedDoc.isInVault) {
      setResolvedDoc(storedDoc);
      return;
    }
    if (!vaultUnlocked) {
      setVaultError('Vault is locked. Unlock the Encrypted Vault to view.');
      return;
    }
    let tempPathToClean: string | null = null;
    (async () => {
      try {
        const tempDoc = await decryptVaultDocumentToTemp(storedDoc);
        tempPathToClean = tempDoc.localPath;
        setResolvedDoc(tempDoc);
      } catch (err) {
        setVaultError(
          err instanceof Error ? err.message : 'Unable to decrypt vault file.',
        );
      }
    })();

    return () => {
      if (tempPathToClean) {
        ReactNativeBlobUtil.fs.unlink(tempPathToClean).catch(() => {});
      }
    };
  }, [storedDoc, vaultUnlocked]);

  const handleClose = () => {
    setCompareDocumentId(null);
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('MainTabs', {screen: 'Home'});
    }
  };

  if (!storedDoc) {
    return (
      <View
        style={[
          styles.centerRoot,
          {backgroundColor: theme.colors.background},
        ]}>
        <Text style={[styles.errTitle, {color: theme.colors.text}]}>
          Document not found
        </Text>
        <ActionButton label="Back to library" onPress={handleClose} />
      </View>
    );
  }

  if (vaultError) {
    return (
      <View
        style={[
          styles.centerRoot,
          {backgroundColor: theme.colors.background},
        ]}>
        <AlertTriangle size={34} color={theme.colors.warning} />
        <Text style={[styles.errTitle, {color: theme.colors.text}]}>
          {vaultError}
        </Text>
        <ActionButton label="Back" onPress={handleClose} />
      </View>
    );
  }

  if (!resolvedDoc) {
    return (
      <View
        style={[
          styles.centerRoot,
          {backgroundColor: theme.colors.background},
        ]}>
        <ActivityIndicator size="large" color={theme.colors.accentText} />
      </View>
    );
  }

  const openTabs = openTabIds
    .map(id => documents.find(d => d.id === id))
    .filter((d): d is DocumentRecord => !!d);

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      {/* Multitasking Open Document Tabs & Side-by-Side Split Compare Toggle */}
      {openTabs.length > 1 || documents.length > 1 ? (
        <View
          style={[
            styles.tabStrip,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabScroll}>
            {openTabs.map(tab => {
              const active = tab.id === documentId;
              return (
                <View
                  key={tab.id}
                  style={[
                    styles.docTab,
                    {
                      backgroundColor: active
                        ? theme.colors.accentTint
                        : theme.colors.background,
                      borderColor: active
                        ? theme.colors.accentText
                        : theme.colors.border,
                    },
                  ]}>
                  <Pressable
                    onPress={() => {
                      if (!active) {
                        navigation.replace('Reader', {documentId: tab.id});
                      }
                    }}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.tabName,
                        {
                          color: active
                            ? theme.colors.accentText
                            : theme.colors.text,
                        },
                      ]}>
                      {tab.name}
                    </Text>
                  </Pressable>
                  {openTabs.length > 1 ? (
                    <Pressable
                      accessibilityLabel={`Close ${tab.name} tab`}
                      onPress={() => {
                        closeDocumentTab(tab.id);
                        if (active) {
                          const remaining = openTabs.filter(t => t.id !== tab.id);
                          if (remaining[0]) {
                            navigation.replace('Reader', {
                              documentId: remaining[0].id,
                            });
                          }
                        }
                      }}>
                      <X size={13} color={theme.colors.textSecondary} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Compare two documents side by side"
            onPress={() =>
              compareDoc
                ? setCompareDocumentId(null)
                : setComparePickerOpen(true)
            }
            style={styles.compareBtn}>
            <Columns2
              size={17}
              color={compareDoc ? theme.colors.accentText : theme.colors.text}
            />
          </Pressable>
        </View>
      ) : null}

      {/* Main Split/Single Workspace */}
      <View
        style={[
          styles.workspace,
          {flexDirection: isWide && compareDoc ? 'row' : 'column'},
        ]}>
        <View style={styles.pane}>
          <ViewerPane
            doc={resolvedDoc}
            onClose={handleClose}
            onReplaceDoc={newDoc =>
              navigation.replace('Reader', {documentId: newDoc.id})
            }
          />
        </View>
        {compareDoc ? (
          <View
            style={[
              styles.pane,
              isWide
                ? {borderLeftWidth: 1, borderLeftColor: theme.colors.border}
                : {borderTopWidth: 1, borderTopColor: theme.colors.border},
            ]}>
            <ViewerPane
              doc={compareDoc}
              onClose={() => setCompareDocumentId(null)}
              onReplaceDoc={newDoc => setCompareDocumentId(newDoc.id)}
            />
          </View>
        ) : null}
      </View>

      {/* Compare Document Picker Modal */}
      <Modal
        visible={comparePickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setComparePickerOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, {color: theme.colors.text}]}>
                Compare Side-by-Side With
              </Text>
              <Pressable
                onPress={() => setComparePickerOpen(false)}
                style={styles.iconBtn}>
                <X size={20} color={theme.colors.text} />
              </Pressable>
            </View>
            <ScrollView style={styles.compareList}>
              {documents
                .filter(d => d.id !== documentId)
                .map(d => (
                  <Pressable
                    key={d.id}
                    onPress={() => {
                      setCompareDocumentId(d.id);
                      setComparePickerOpen(false);
                    }}
                    style={[
                      styles.compareRow,
                      {borderBottomColor: theme.colors.border},
                    ]}>
                    <Text numberOfLines={1} style={{color: theme.colors.text}}>
                      {d.name}
                    </Text>
                  </Pressable>
                ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  tabStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: SPACING.xs,
    minHeight: 40,
  },
  tabScroll: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  docTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    maxWidth: 150,
  },
  tabName: {...TYPOGRAPHY.micro, maxWidth: 112},
  compareBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workspace: {flex: 1},
  pane: {flex: 1},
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
  barTitle: {...TYPOGRAPHY.bodyStrong, flex: 1},
  centerRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  errTitle: {...TYPOGRAPHY.h2, textAlign: 'center'},
  errDesc: {...TYPOGRAPHY.body, textAlign: 'center', maxWidth: 320},
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16,17,20,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '65%',
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderTopWidth: 1,
    padding: SPACING.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  sheetTitle: {...TYPOGRAPHY.h2},
  compareList: {maxHeight: 320},
  compareRow: {
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
