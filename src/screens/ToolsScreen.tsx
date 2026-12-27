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
  Crop,
  Eraser,
  FileCheck2,
  FileImage,
  FileLock2,
  FileOutput,
  FileText,
  Hash,
  Layers,
  Minimize2,
  PenLine,
  ScanText,
  Scissors,
  Stamp,
  Unlock,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import type {RootStackParamList, ToolRunnerId} from '../navigation/types';
import {ScreenHeader} from '../components/ScreenHeader';

interface ToolGroup {
  title: string;
  items: Array<{
    id: ToolRunnerId;
    title: string;
    subtitle: string;
    Icon: React.ComponentType<{size: number; color: string}>;
  }>;
}

const TOOL_GROUPS: ToolGroup[] = [
  {
    title: 'ORGANIZE',
    items: [
      {
        id: 'pdf_merge',
        title: 'Merge PDFs',
        subtitle: 'Combine multiple PDFs into a new file with progress & cancel',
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
        title: 'Reorder, Rotate & Delete Pages',
        subtitle: 'Reorder pages, rotate 90°/180°/270°, or remove pages',
        Icon: Layers,
      },
      {
        id: 'pdf_compress',
        title: 'Compress PDF',
        subtitle: 'Rebuild with compressed object streams offline',
        Icon: Minimize2,
      },
      {
        id: 'pdf_repair',
        title: 'Repair Damaged PDF',
        subtitle: 'Recover readable pages and rebuild broken cross-references',
        Icon: FileCheck2,
      },
    ],
  },
  {
    title: 'EDIT & SIGN',
    items: [
      {
        id: 'pdf_sign',
        title: 'Electronic Signature',
        subtitle: 'Draw or reuse saved signatures onto any PDF page',
        Icon: PenLine,
      },
      {
        id: 'pdf_overlay',
        title: 'Insert Text Overlay',
        subtitle: 'Place custom typed text onto any position of a PDF page',
        Icon: FileText,
      },
      {
        id: 'pdf_forms',
        title: 'Fill PDF Forms',
        subtitle: 'Detect and populate interactive AcroForm fields offline',
        Icon: FileText,
      },
      {
        id: 'pdf_flatten',
        title: 'Flatten Annotations & Forms',
        subtitle: 'Lock form fields and annotations into static page content',
        Icon: Layers,
      },
      {
        id: 'pdf_remove_annots',
        title: 'Remove PDF Annotations',
        subtitle: 'Strip comments and markup annotations into a clean copy',
        Icon: Eraser,
      },
      {
        id: 'pdf_watermark',
        title: 'Add Watermark',
        subtitle: 'Stamp a diagonal text watermark onto all pages',
        Icon: Stamp,
      },
      {
        id: 'pdf_page_numbers',
        title: 'Add Page Numbers',
        subtitle: 'Stamp "1 / N" page numbering at the bottom of each page',
        Icon: Hash,
      },
      {
        id: 'pdf_crop',
        title: 'Crop PDF Pages',
        subtitle: 'Trim page margins cleanly across selected or all pages',
        Icon: Crop,
      },
    ],
  },
  {
    title: 'CONVERT',
    items: [
      {
        id: 'office_to_pdf',
        title: 'Word, Excel & PowerPoint to PDF',
        subtitle: 'Convert DOCX, ODT, RTF, XLSX, CSV, PPTX, ODP to PDF offline',
        Icon: FileText,
      },
      {
        id: 'image_to_pdf',
        title: 'Images to PDF',
        subtitle: 'Turn PNG or JPEG images into a PDF document',
        Icon: FileImage,
      },
      {
        id: 'pdf_to_images',
        title: 'PDF to Images',
        subtitle: 'Render PDF pages as high-resolution PNG images offline',
        Icon: FileOutput,
      },
      {
        id: 'text_to_pdf',
        title: 'Text to PDF',
        subtitle: 'Create a formatted PDF from typed notes or text files',
        Icon: FileText,
      },
      {
        id: 'convert_document',
        title: 'Universal Format Converter',
        subtitle: 'Convert between XLSX/ODS/CSV/TSV/JSON/YAML/MD/HTML/TXT/PDF',
        Icon: ArrowLeftRight,
      },
      {
        id: 'batch_convert',
        title: 'Batch Export & Compress',
        subtitle: 'Batch compress PDFs or batch convert multiple files to TXT/PDF',
        Icon: Layers,
      },
    ],
  },
  {
    title: 'SCAN & EXTRACT',
    items: [
      {
        id: 'image_crop_scan',
        title: 'Camera Document Scanner',
        subtitle: 'Capture a document photo and apply 4-corner perspective crop',
        Icon: Camera,
      },
      {
        id: 'ocr_recognize',
        title: 'Offline OCR Text Recognition',
        subtitle: 'Recognize English, Hindi, or Marathi text from images or PDFs',
        Icon: ScanText,
      },
      {
        id: 'extract_text',
        title: 'Extract Text',
        subtitle: 'Extract readable text from Word, Excel, Slides, EPUB, or XML',
        Icon: FileText,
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
  {
    title: 'SECURE',
    items: [
      {
        id: 'pdf_redact',
        title: 'Permanent PDF Redaction',
        subtitle: 'Flatten & blackout sensitive regions so text cannot be copied',
        Icon: Eraser,
      },
      {
        id: 'pdf_protect',
        title: 'Password-Protect PDF',
        subtitle: 'Encrypt a PDF with AES-256 user & owner passwords',
        Icon: FileLock2,
      },
      {
        id: 'pdf_unlock',
        title: 'Remove PDF Password',
        subtitle: 'Save an unlocked copy when you provide the current password',
        Icon: Unlock,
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
        subtitle="Free offline document utilities · Originals are preserved"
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
