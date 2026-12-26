import { DeviceFolder } from '../components/DeviceFolder';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Camera,
  FilePlus,
  FolderOpen,
  Lock,
  ScanText,
  Star,
} from 'lucide-react-native';
import {
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../design-system/tokens';
import { useAppTheme } from '../hooks/useAppTheme';
import { useAppStore } from '../state/useAppStore';
import type { RootStackParamList } from '../navigation/types';
import {
  pickAndImportDocuments,
  reportImport,
  showFileError,
} from '../services/fileService';
import { ActionButton } from '../components/ActionButton';
import { DocumentRow } from '../components/DocumentRow';
import { EmptyState } from '../components/EmptyState';
import { ScreenHeader } from '../components/ScreenHeader';

export function HomeScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const documents = useAppStore(s => s.documents);
  const hydrate = useAppStore(s => s.hydrate);
  const toggleFavourite = useAppStore(s => s.toggleFavourite);
  const [importing, setImporting] = useState(false);

  const recentDocuments = useMemo(
    () =>
      [...documents]
        .sort(
          (a, b) =>
            (b.lastOpenedAt ?? b.importedAt) - (a.lastOpenedAt ?? a.importedAt),
        )
        .slice(0, 6),
    [documents],
  );

  const favouriteDocuments = useMemo(
    () => documents.filter(d => d.isFavourite).slice(0, 5),
    [documents],
  );

  const handleOpenDocument = async () => {
    try {
      setImporting(true);
      const res = await pickAndImportDocuments();
      hydrate();
      const docs = reportImport(res);
      if (docs.length === 1)
        navigation.navigate('Reader', { documentId: docs[0].id });
    } catch (error) {
      showFileError(error);
    } finally {
      setImporting(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <ScreenHeader
        title="unfold."
        subtitle="Every document. One app. Zero ads."
      />

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Primary CTA */}
        <ActionButton
          label="Open Document"
          loading={importing}
          icon={<FolderOpen size={19} color={theme.colors.accentOnAccent} />}
          accessibilityHint="Pick any PDF, Word, Excel, PowerPoint, e-book, text, image, or archive from your device"
          onPress={handleOpenDocument}
        />

        <DeviceFolder />
        <View style={styles.shortcutRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Scan document with camera"
            onPress={() =>
              navigation.navigate('ToolRunner', { toolId: 'image_crop_scan' })
            }
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Camera size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, { color: theme.colors.text }]}>
              Scan
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Recognize text with offline OCR"
            onPress={() =>
              navigation.navigate('ToolRunner', { toolId: 'ocr_recognize' })
            }
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <ScanText size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, { color: theme.colors.text }]}>
              OCR
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Merge PDFs"
            onPress={() =>
              navigation.navigate('ToolRunner', { toolId: 'pdf_merge' })
            }
            style={[
              styles.shortcutItem,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <FilePlus size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, { color: theme.colors.text }]}>
              Merge PDF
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
            ]}
          >
            <Lock size={18} color={theme.colors.accentText} />
            <Text style={[styles.shortcutLabel, { color: theme.colors.text }]}>
              Vault
            </Text>
          </Pressable>
        </View>

        {/* Favourites */}
        {favouriteDocuments.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Star size={14} color={theme.colors.accentText} />
              <Text
                accessibilityRole="header"
                style={[
                  styles.sectionTitle,
                  { color: theme.colors.textSecondary },
                ]}
              >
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
                    navigation.navigate('Reader', { documentId: doc.id })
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
            style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}
          >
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
                    navigation.navigate('Reader', { documentId: doc.id })
                  }
                  onToggleFavourite={() => toggleFavourite(doc.id)}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: {
    padding: SPACING.md,
    gap: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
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
