import React from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {
  Archive,
  ArrowLeftRight,
  Camera,
  ChevronRight,
  Combine,
  FileImage,
  FileLock2,
  FileOutput,
  FileText,
  Layers,
  Minimize2,
  ScanText,
  Scissors,
  Stamp,
  Unlock,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import type {RootStackParamList} from '../navigation/types';
import {ScreenHeader} from '../components/ScreenHeader';

type ToolId = RootStackParamList['ToolRunner']['toolId'];

interface ToolGroup {
  title: string;
  items: Array<{
    id: ToolId;
    title: string;
    subtitle: string;
    Icon: React.ComponentType<{size: number; color: string}>;
  }>;
}

const TOOL_GROUPS: ToolGroup[] = [
  {
    title: 'PDF ORGANISE & EDIT',
    items: [
      {
        id: 'pdf_merge',
        title: 'Merge PDFs',
        subtitle: 'Combine multiple PDFs into a new file',
        Icon: Combine,
      },
      {
        id: 'pdf_split',
        title: 'Split & Extract Pages',
        subtitle: 'Extract selected page ranges into a new PDF',
        Icon: Scissors,
      },
      {
        id: 'pdf_pages',
        title: 'Reorder, Rotate & Remove',
        subtitle: 'Reorder pages, rotate 90°/180°, or delete pages',
        Icon: Layers,
      },
      {
        id: 'pdf_compress',
        title: 'Compress PDF',
        subtitle: 'Rebuild with compressed object streams offline',
        Icon: Minimize2,
      },
      {
        id: 'pdf_watermark',
        title: 'Watermark PDF',
        subtitle: 'Stamp a diagonal text watermark onto all pages',
        Icon: Stamp,
      },
    ],
  },
  {
    title: 'PDF SECURITY',
    items: [
      {
        id: 'pdf_protect',
        title: 'Protect PDF with Password',
        subtitle: 'Encrypt a PDF with AES-256 user password',
        Icon: FileLock2,
      },
      {
        id: 'pdf_unlock',
        title: 'Remove PDF Password',
        subtitle: 'Save an unlocked copy when you provide the password',
        Icon: Unlock,
      },
    ],
  },
  {
    title: 'CONVERT & EXTRACT',
    items: [
      {
        id: 'image_to_pdf',
        title: 'Images to PDF',
        subtitle: 'Turn PNG or JPEG images into a PDF document',
        Icon: FileImage,
      },
      {
        id: 'pdf_to_images',
        title: 'PDF to Images',
        subtitle: 'Render PDF pages as PNG images offline',
        Icon: FileOutput,
      },
      {
        id: 'text_to_pdf',
        title: 'Text to PDF',
        subtitle: 'Create a formatted PDF from any text or note',
        Icon: FileText,
      },
      {
        id: 'convert_document',
        title: 'Convert Format',
        subtitle: 'Convert between XLSX/ODS/CSV/TSV/JSON/YAML/MD/HTML/TXT/PDF',
        Icon: ArrowLeftRight,
      },
      {
        id: 'extract_text',
        title: 'Extract Text',
        subtitle: 'Extract readable text from Word, Excel, Slides, EPUB, or XML',
        Icon: FileText,
      },
    ],
  },
  {
    title: 'SCAN, OCR & ARCHIVES',
    items: [
      {
        id: 'image_crop_scan',
        title: 'Scan & Perspective Crop',
        subtitle: 'Capture or load a document photo and correct perspective',
        Icon: Camera,
      },
      {
        id: 'ocr_recognize',
        title: 'Offline OCR Text Recognition',
        subtitle: 'Extract English, Hindi, or Marathi text from images or scanned PDFs',
        Icon: ScanText,
      },
      {
        id: 'archive_extract',
        title: 'Extract Archive',
        subtitle: 'Safely unpack ZIP, TAR, or GZIP archives',
        Icon: Archive,
      },
      {
        id: 'create_zip',
        title: 'Create ZIP Archive',
        subtitle: 'Bundle selected library documents into a ZIP file',
        Icon: Archive,
      },
    ],
  },
];

export function ToolsScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      <ScreenHeader
        title="Tools"
        subtitle="Offline document utilities · Originals are preserved"
      />
      <ScrollView contentContainerStyle={styles.scroll}>
        {TOOL_GROUPS.map(group => (
          <View key={group.title} style={styles.group}>
            <Text
              accessibilityRole="header"
              style={[
                styles.groupTitle,
                {color: theme.colors.textSecondary},
              ]}>
              {group.title}
            </Text>
            <View
              style={[
                styles.groupCard,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}>
              {group.items.map((item, idx) => {
                const Icon = item.Icon;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.title}. ${item.subtitle}`}
                    onPress={() =>
                      navigation.navigate('ToolRunner', {toolId: item.id})
                    }
                    style={({pressed}) => [
                      styles.toolRow,
                      idx < group.items.length - 1 && {
                        borderBottomWidth: StyleSheet.hairlineWidth,
                        borderBottomColor: theme.colors.border,
                      },
                      pressed && {backgroundColor: theme.colors.surfaceElevated},
                    ]}>
                    <Icon size={20} color={theme.colors.accentText} />
                    <View style={styles.toolText}>
                      <Text style={[styles.toolTitle, {color: theme.colors.text}]}>
                        {item.title}
                      </Text>
                      <Text
                        style={[
                          styles.toolSub,
                          {color: theme.colors.textSecondary},
                        ]}>
                        {item.subtitle}
                      </Text>
                    </View>
                    <ChevronRight size={18} color={theme.colors.textSecondary} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  scroll: {
    padding: SPACING.md,
    gap: SPACING.lg,
    paddingBottom: SPACING.xxl,
  },
  group: {gap: SPACING.xs},
  groupTitle: {...TYPOGRAPHY.micro},
  groupCard: {
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  toolRow: {
    minHeight: TOUCH_TARGET.min + 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
    gap: SPACING.sm,
  },
  toolText: {flex: 1},
  toolTitle: {...TYPOGRAPHY.bodyStrong},
  toolSub: {...TYPOGRAPHY.caption, marginTop: 2},
});
