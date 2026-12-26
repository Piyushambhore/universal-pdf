import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { AlertTriangle, ChevronLeft, Share2 } from 'lucide-react-native';
import { SPACING, TOUCH_TARGET, TYPOGRAPHY } from '../design-system/tokens';
import { useAppTheme } from '../hooks/useAppTheme';
import { useAppStore } from '../state/useAppStore';
import type { RootStackParamList } from '../navigation/types';
import { getFormatCapability } from '../document-engine/registry/formatRegistry';
import { shareDocument, showFileError } from '../services/fileService';
import { decryptVaultDocumentToTemp } from '../features/vault/vaultService';
import { PdfViewer } from '../features/pdf/PdfViewer';
import { WordViewer } from '../features/word/WordViewer';
import { SpreadsheetViewer } from '../features/spreadsheet/SpreadsheetViewer';
import { PresentationViewer } from '../features/presentation/PresentationViewer';
import { TextCodeWebViewer } from '../features/text/TextCodeWebViewer';
import { ImageViewer } from '../features/images/ImageViewer';
import { EbookViewer } from '../features/ebook/EbookViewer';
import { ArchiveViewer } from '../features/archives/ArchiveViewer';
import { StructuredOtherViewer } from '../features/other/StructuredOtherViewer';
import { ActionButton } from '../components/ActionButton';
import type { DocumentRecord } from '../types/document';

export function ReaderScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'Reader'>>();
  const { documentId } = route.params;

  const documents = useAppStore(s => s.documents);
  const vaultDocuments = useAppStore(s => s.vaultDocuments);
  const vaultUnlocked = useAppStore(s => s.vaultUnlocked);

  const storedDoc =
    documents.find(d => d.id === documentId) ??
    vaultDocuments.find(d => d.id === documentId) ??
    null;

  const [resolvedDoc, setResolvedDoc] = useState<DocumentRecord | null>(
    storedDoc && !storedDoc.isInVault ? storedDoc : null,
  );
  const [vaultError, setVaultError] = useState<string | null>(null);

  useEffect(() => {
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
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('MainTabs', { screen: 'Home' });
    }
  };

  if (!storedDoc) {
    return (
      <View
        style={[
          styles.centerRoot,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <Text style={[styles.errTitle, { color: theme.colors.text }]}>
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
          { backgroundColor: theme.colors.background },
        ]}
      >
        <AlertTriangle size={34} color={theme.colors.warning} />
        <Text style={[styles.errTitle, { color: theme.colors.text }]}>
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
          { backgroundColor: theme.colors.background },
        ]}
      >
        <ActivityIndicator size="large" color={theme.colors.accentText} />
      </View>
    );
  }

  const fmt = resolvedDoc.formatId;
  const cap = getFormatCapability(fmt);

  if (fmt === 'pdf') {
    return <PdfViewer document={resolvedDoc} onClose={handleClose} />;
  }

  if (
    fmt === 'docx' ||
    fmt === 'docm' ||
    fmt === 'doc' ||
    fmt === 'rtf' ||
    fmt === 'odt'
  ) {
    return <WordViewer document={resolvedDoc} onClose={handleClose} />;
  }

  if (
    fmt === 'xlsx' ||
    fmt === 'xlsm' ||
    fmt === 'xls' ||
    fmt === 'csv' ||
    fmt === 'tsv' ||
    fmt === 'ods'
  ) {
    return <SpreadsheetViewer document={resolvedDoc} onClose={handleClose} />;
  }

  if (
    fmt === 'pptx' ||
    fmt === 'ppsx' ||
    fmt === 'ppt' ||
    fmt === 'pps' ||
    fmt === 'odp'
  ) {
    return <PresentationViewer document={resolvedDoc} onClose={handleClose} />;
  }

  if (
    fmt === 'svg' ||
    resolvedDoc.category === 'text' ||
    resolvedDoc.category === 'code'
  ) {
    return <TextCodeWebViewer document={resolvedDoc} onClose={handleClose} />;
  }

  if (resolvedDoc.category === 'image') {
    return (
      <ImageViewer
        document={resolvedDoc}
        onClose={handleClose}
        onOpenConverted={newDoc =>
          navigation.replace('Reader', { documentId: newDoc.id })
        }
      />
    );
  }

  if (resolvedDoc.category === 'ebook') {
    return <EbookViewer document={resolvedDoc} onClose={handleClose} />;
  }

  if (resolvedDoc.category === 'archive') {
    return (
      <ArchiveViewer
        document={resolvedDoc}
        onClose={handleClose}
        onOpenExtracted={newDoc =>
          navigation.replace('Reader', { documentId: newDoc.id })
        }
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
        document={resolvedDoc}
        onClose={handleClose}
        onOpenExtractedPdf={newDoc =>
          navigation.replace('Reader', { documentId: newDoc.id })
        }
      />
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: theme.colors.surface,
            borderBottomColor: theme.colors.border,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={handleClose}
          style={styles.iconBtn}
        >
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <Text
          numberOfLines={1}
          style={[styles.barTitle, { color: theme.colors.text }]}
        >
          {resolvedDoc.name}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share"
          onPress={() => shareDocument(resolvedDoc).catch(showFileError)}
          style={styles.iconBtn}
        >
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>
      <View style={styles.centerRoot}>
        <AlertTriangle size={34} color={theme.colors.warning} />
        <Text style={[styles.errTitle, { color: theme.colors.text }]}>
          Unsupported File Format
        </Text>
        <Text style={[styles.errDesc, { color: theme.colors.textSecondary }]}>
          {cap.limitationNote ??
            'unfold detected an unknown binary format and cannot safely render this file.'}
        </Text>
        <ActionButton
          label="Share or Open in Another App"
          onPress={() => shareDocument(resolvedDoc).catch(showFileError)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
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
  barTitle: { ...TYPOGRAPHY.bodyStrong, flex: 1 },
  centerRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    gap: SPACING.sm,
  },
  errTitle: { ...TYPOGRAPHY.h2, textAlign: 'center' },
  errDesc: { ...TYPOGRAPHY.body, textAlign: 'center', maxWidth: 320 },
});
