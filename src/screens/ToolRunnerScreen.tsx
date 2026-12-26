import React, { useState } from 'react';
import {
  Alert,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Camera, CheckSquare, ChevronLeft, Square } from 'lucide-react-native';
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
  EXPORTS_DIR,
  pickAndImportDocuments,
  reportImport,
  showFileError,
  createNewDocumentFile,
  ensureAppDirectories,
  registerLocalFile,
} from '../services/fileService';
import { unfoldNative } from '../services/nativeBridge';
import {
  compressPdfFile,
  convertImagesToPdfBytes,
  convertTextToPdfBytes,
  mergePdfFiles,
  parsePageRangeSpec,
  protectPdfWithPassword,
  removePdfPages,
  reorderPdfPages,
  rotatePdfPages,
  splitPdfByRanges,
  unlockPdfWithPassword,
  watermarkPdfFile,
} from '../document-engine/converters/pdfTools';
import {
  convertDocumentBytes,
  extractDocumentText,
} from '../document-engine/converters/documentConverters';
import {
  createZipArchiveBuffer,
  inspectArchiveBytes,
} from '../document-engine/renderers/archiveParser';
import { getFormatCapability } from '../document-engine/registry/formatRegistry';
import { readFileAsUint8 } from '../utils/base64';
import { getBaseFileName } from '../utils/formatters';
import { ActionButton } from '../components/ActionButton';
import type { DocumentRecord, FormatId } from '../types/document';

export function ToolRunnerScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'ToolRunner'>>();
  const { toolId } = route.params;

  const documents = useAppStore(s => s.documents);
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const hydrate = useAppStore(s => s.hydrate);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Tool parameters
  const [pageSpec, setPageSpec] = useState('1');
  const [rotateDeg, setRotateDeg] = useState<90 | 180 | 270>(90);
  const [pageOpMode, setPageOpMode] = useState<'reorder' | 'rotate' | 'remove'>(
    'rotate',
  );
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL');
  const [passwordInput, setPasswordInput] = useState('');
  const [freeTextInput, setFreeTextInput] = useState('');
  const [targetFormat, setTargetFormat] = useState<FormatId>('txt');
  const [ocrLanguage, setOcrLanguage] = useState<'en' | 'hi' | 'mr'>('en');
  const [ocrOutput, setOcrOutput] = useState('');

  // Scan & 4-corner perspective crop state
  const [scanImagePath, setScanImagePath] = useState<string | null>(null);
  const [previewSize, setPreviewSize] = useState({ w: 280, h: 360 });
  const [corners, setCorners] = useState<number[]>([
    0.08, 0.08, 0.92, 0.08, 0.92, 0.92, 0.08, 0.92,
  ]);

  const candidates = (documents: DocumentRecord[]) => {
    switch (toolId) {
      case 'pdf_merge':
      case 'pdf_split':
      case 'pdf_compress':
      case 'pdf_pages':
      case 'pdf_to_images':
      case 'pdf_watermark':
      case 'pdf_protect':
      case 'pdf_unlock':
        return documents.filter(d => d.formatId === 'pdf');
      case 'image_to_pdf':
        return documents.filter(
          d =>
            d.formatId === 'png' ||
            d.formatId === 'jpg' ||
            d.formatId === 'jpeg',
        );
      case 'archive_extract':
        return documents.filter(
          d =>
            d.formatId === 'zip' || d.formatId === 'tar' || d.formatId === 'gz',
        );
      case 'ocr_recognize':
        return documents.filter(
          d => d.category === 'image' || d.formatId === 'pdf',
        );
      case 'image_crop_scan':
        return documents.filter(d => d.category === 'image');
      default:
        return documents;
    }
  };
  const candidateDocs = candidates(documents);

  const multiSelect =
    toolId === 'pdf_merge' ||
    toolId === 'image_to_pdf' ||
    toolId === 'create_zip';

  const selectedDocs = selectedIds
    .map(id => candidateDocs.find(d => d.id === id))
    .filter((d): d is DocumentRecord => !!d);
  const importSource = async () => {
    setBusy(true);
    try {
      const docs = reportImport(await pickAndImportDocuments());
      hydrate();
      const matches = candidates(docs);
      if (!matches.length) {
        if (docs.length)
          Alert.alert(
            'Incompatible format',
            'Choose a compatible file for this tool.',
          );
        return;
      }
      if (multiSelect)
        setSelectedIds(prev =>
          Array.from(new Set([...prev, ...matches.map(d => d.id)])),
        );
      else toggleDoc(matches[0].id, matches);
    } catch (error) {
      showFileError(error);
    } finally {
      setBusy(false);
    }
  };
  const primaryDoc = selectedDocs[0] ?? null;

  const toggleDoc = (id: string, source = candidateDocs) => {
    if (multiSelect) {
      setSelectedIds(prev =>
        prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id],
      );
    } else {
      setSelectedIds([id]);
      if (toolId === 'image_crop_scan') {
        const found = source.find(d => d.id === id);
        if (found) setScanImagePath(found.localPath);
      }
      if (toolId === 'convert_document') {
        const found = source.find(d => d.id === id);
        if (found) {
          const cap = getFormatCapability(found.formatId);
          if (cap.convertibleTo.length > 0) {
            setTargetFormat(cap.convertibleTo[0]);
          }
        }
      }
    }
  };

  const finishWithNewDoc = (doc: DocumentRecord, message: string) => {
    upsertDocument(doc);
    hydrate();
    Alert.alert('Done', message, [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Open Result',
        onPress: () => navigation.replace('Reader', { documentId: doc.id }),
      },
    ]);
  };

  const makeCornerResponder = (cornerIdx: number) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_ev, gesture) => {
        setCorners(prev => {
          const next = [...prev];
          const nx = Math.max(
            0.02,
            Math.min(0.98, prev[cornerIdx * 2] + gesture.dx / previewSize.w),
          );
          const ny = Math.max(
            0.02,
            Math.min(
              0.98,
              prev[cornerIdx * 2 + 1] + gesture.dy / previewSize.h,
            ),
          );
          next[cornerIdx * 2] = nx;
          next[cornerIdx * 2 + 1] = ny;
          return next;
        });
      },
    });

  const handleRun = async () => {
    try {
      setBusy(true);
      await ensureAppDirectories();

      switch (toolId) {
        case 'pdf_merge': {
          const bytes = await mergePdfFiles(selectedDocs.map(d => d.localPath));
          const created = await createNewDocumentFile(
            `merged_${Date.now()}.pdf`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, `Merged ${selectedDocs.length} PDFs.`);
          break;
        }
        case 'pdf_split': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const pages = parsePageRangeSpec(pageSpec);
          const bytes = await splitPdfByRanges(primaryDoc.localPath, pages);
          const created = await createNewDocumentFile(
            `split_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, `Extracted ${pages.length} page(s).`);
          break;
        }
        case 'pdf_compress': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const bytes = await compressPdfFile(primaryDoc.localPath);
          const created = await createNewDocumentFile(
            `compressed_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Saved compressed PDF copy.');
          break;
        }
        case 'pdf_pages': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          let bytes: Uint8Array;
          if (pageOpMode === 'rotate') {
            bytes = await rotatePdfPages(primaryDoc.localPath, rotateDeg);
          } else if (pageOpMode === 'remove') {
            bytes = await removePdfPages(
              primaryDoc.localPath,
              parsePageRangeSpec(pageSpec),
            );
          } else {
            const order = pageSpec
              .split(',')
              .map(s => Number(s.trim()))
              .filter(n => !Number.isNaN(n) && n >= 1);
            bytes = await reorderPdfPages(primaryDoc.localPath, order);
          }
          const created = await createNewDocumentFile(
            `edited_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Saved edited PDF copy.');
          break;
        }
        case 'image_to_pdf': {
          const bytes = await convertImagesToPdfBytes(
            selectedDocs.map(d => ({
              path: d.localPath,
              formatId: d.formatId,
            })),
          );
          const created = await createNewDocumentFile(
            `images_${Date.now()}.pdf`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(
            created,
            `Created PDF from ${selectedDocs.length} image(s).`,
          );
          break;
        }
        case 'pdf_to_images': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const count =
            (await unfoldNative.getPdfPageCount(primaryDoc.localPath)) ?? 0;
          if (count <= 0) {
            throw new Error(
              'Unable to render PDF pages (encrypted or invalid PDF).',
            );
          }
          const targetPages = pageSpec.trim()
            ? parsePageRangeSpec(pageSpec, count)
            : Array.from({ length: Math.min(count, 10) }, (_, i) => i + 1);
          let lastDoc: DocumentRecord | null = null;
          for (const p of targetPages) {
            const outPath = `${EXPORTS_DIR}/${primaryDoc.id}_page_${p}.png`;
            const res = await unfoldNative.renderPdfPageToPng(
              primaryDoc.localPath,
              p - 1,
              1400,
              outPath,
            );
            if (res) {
              const imgBytes = await readFileAsUint8(res.path);
              lastDoc = await createNewDocumentFile(
                `${primaryDoc.name.replace(/\.pdf$/i, '')}_p${p}.png`,
                imgBytes,
                'image/png',
              );
              upsertDocument(lastDoc);
            }
          }
          hydrate();
          if (lastDoc) {
            finishWithNewDoc(
              lastDoc,
              `Rendered ${targetPages.length} PNG page image(s).`,
            );
          }
          break;
        }
        case 'text_to_pdf': {
          let sourceText = freeTextInput.trim();
          if (!sourceText && primaryDoc) {
            sourceText = await extractDocumentText(primaryDoc);
          }
          if (!sourceText) {
            throw new Error('Enter text or select a document.');
          }
          const bytes = await convertTextToPdfBytes(
            sourceText,
            primaryDoc?.name ?? 'unfold Note',
          );
          const created = await createNewDocumentFile(
            `text_${Date.now()}.pdf`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Created PDF from text.');
          break;
        }
        case 'pdf_watermark': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const bytes = await watermarkPdfFile(
            primaryDoc.localPath,
            watermarkText,
          );
          const created = await createNewDocumentFile(
            `watermarked_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Applied watermark to new PDF copy.');
          break;
        }
        case 'pdf_protect': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const bytes = await protectPdfWithPassword(
            primaryDoc.localPath,
            passwordInput,
          );
          const created = await createNewDocumentFile(
            `protected_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          setPasswordInput('');
          finishWithNewDoc(created, 'Encrypted PDF with AES-256 password.');
          break;
        }
        case 'pdf_unlock': {
          if (!primaryDoc) throw new Error('Select a password-protected PDF.');
          const bytes = await unlockPdfWithPassword(
            primaryDoc.localPath,
            passwordInput,
          );
          const created = await createNewDocumentFile(
            `unlocked_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          setPasswordInput('');
          finishWithNewDoc(created, 'Saved unlocked PDF copy.');
          break;
        }
        case 'extract_text': {
          if (!primaryDoc) throw new Error('Select a document.');
          const txt = await extractDocumentText(primaryDoc);
          const created = await createNewDocumentFile(
            `${primaryDoc.name.replace(/\.[^.]+$/, '')}_extracted.txt`,
            new TextEncoder().encode(txt),
            'text/plain',
          );
          finishWithNewDoc(created, 'Extracted text saved as TXT.');
          break;
        }
        case 'convert_document': {
          if (!primaryDoc) throw new Error('Select a document.');
          const res = await convertDocumentBytes(
            primaryDoc,
            targetFormat,
            convertTextToPdfBytes,
          );
          const base = primaryDoc.name.replace(/\.[^.]+$/, '');
          const created = await createNewDocumentFile(
            `${base}.${res.extension}`,
            res.bytes,
            res.mimeType,
          );
          finishWithNewDoc(
            created,
            `Converted to ${res.extension.toUpperCase()}.`,
          );
          break;
        }
        case 'archive_extract': {
          if (!primaryDoc) throw new Error('Select an archive.');
          const bytes = await readFileAsUint8(primaryDoc.localPath);
          const parsed = inspectArchiveBytes(
            bytes,
            primaryDoc.formatId,
            primaryDoc.name,
          );
          let count = 0;
          for (const e of parsed.entries) {
            if (!e.isDirectory && e.safe && e.bytes) {
              const created = await createNewDocumentFile(
                getBaseFileName(e.name),
                e.bytes,
              );
              upsertDocument(created);
              count += 1;
            }
          }
          hydrate();
          Alert.alert('Extracted', `Imported ${count} file(s) safely.`);
          break;
        }
        case 'create_zip': {
          if (selectedDocs.length === 0) {
            throw new Error('Select one or more documents.');
          }
          const files: Array<{ name: string; bytes: Uint8Array }> = [];
          for (const d of selectedDocs) {
            files.push({
              name: d.name,
              bytes: await readFileAsUint8(d.localPath),
            });
          }
          const zipBytes = createZipArchiveBuffer(files);
          const created = await createNewDocumentFile(
            `bundle_${Date.now()}.zip`,
            zipBytes,
            'application/zip',
          );
          finishWithNewDoc(
            created,
            `Bundled ${selectedDocs.length} file(s) into ZIP.`,
          );
          break;
        }
        case 'image_crop_scan': {
          if (!scanImagePath) {
            throw new Error('Capture a photo or select an image first.');
          }
          const outPath = `${EXPORTS_DIR}/scan_rectified_${Date.now()}.jpg`;
          const warpedPath = await unfoldNative.warpPerspectiveImage(
            scanImagePath,
            outPath,
            corners,
          );
          const imgBytes = await readFileAsUint8(warpedPath);
          const created = await createNewDocumentFile(
            `scan_${Date.now()}.jpg`,
            imgBytes,
            'image/jpeg',
          );
          finishWithNewDoc(created, 'Saved perspective-corrected scan.');
          break;
        }
        case 'ocr_recognize': {
          if (!primaryDoc) {
            throw new Error('Select an image or scanned PDF.');
          }
          let targetImage = primaryDoc.localPath;
          if (primaryDoc.formatId === 'pdf') {
            const p = Math.max(1, parseInt(pageSpec, 10) || 1);
            const outPath = `${EXPORTS_DIR}/ocr_${primaryDoc.id}_p${p}.png`;
            const rendered = await unfoldNative.renderPdfPageToPng(
              primaryDoc.localPath,
              p - 1,
              1600,
              outPath,
            );
            if (!rendered) {
              throw new Error('Unable to rasterize PDF page for OCR.');
            }
            targetImage = rendered.path;
          }
          const result = await unfoldNative.recognizeTextFromImage(
            targetImage,
            ocrLanguage,
          );
          setOcrOutput(result.text || '(No text detected)');
          break;
        }
      }
    } catch (err) {
      Alert.alert(
        'Operation failed',
        err instanceof Error ? err.message : 'Unable to complete operation.',
      );
    } finally {
      setBusy(false);
    }
  };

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
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}
        >
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <Text style={[styles.title, { color: theme.colors.text }]}>
          {toolId.replace(/_/g, ' ').toUpperCase()}
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Scan camera trigger */}
        {toolId === 'image_crop_scan' ? (
          <View style={styles.section}>
            <ActionButton
              label="Capture Document with Camera"
              variant="secondary"
              icon={<Camera size={18} color={theme.colors.text} />}
              onPress={async () => {
                try {
                  const captured = await unfoldNative.captureDocumentPhoto();
                  if (captured) {
                    const registered = await registerLocalFile(captured, {
                      displayName: `camera_${Date.now()}.jpg`,
                      mimeType: 'image/jpeg',
                    });
                    upsertDocument(registered);
                    setScanImagePath(registered.localPath);
                    setSelectedIds([registered.id]);
                  }
                } catch (err) {
                  Alert.alert(
                    'Camera unavailable',
                    err instanceof Error
                      ? err.message
                      : 'Unable to open camera.',
                  );
                }
              }}
            />

            {scanImagePath ? (
              <View
                onLayout={e =>
                  setPreviewSize({
                    w: e.nativeEvent.layout.width,
                    h: e.nativeEvent.layout.height,
                  })
                }
                style={[styles.scanBox, { borderColor: theme.colors.border }]}
              >
                <Image
                  source={{
                    uri: scanImagePath.startsWith('file://')
                      ? scanImagePath
                      : `file://${scanImagePath}`,
                  }}
                  style={styles.scanImg}
                  resizeMode="contain"
                />
                {[0, 1, 2, 3].map(idx => {
                  const responder = makeCornerResponder(idx);
                  return (
                    <View
                      key={idx}
                      {...responder.panHandlers}
                      style={[
                        styles.cornerHandle,
                        {
                          left: corners[idx * 2] * previewSize.w - 14,
                          top: corners[idx * 2 + 1] * previewSize.h - 14,
                          backgroundColor: theme.colors.accent,
                          borderColor: theme.colors.accentOnAccent,
                        },
                      ]}
                    />
                  );
                })}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Parameter Inputs */}
        {(toolId === 'pdf_split' ||
          toolId === 'pdf_to_images' ||
          toolId === 'ocr_recognize') && (
          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              {toolId === 'ocr_recognize'
                ? 'PDF page number (ignored for images)'
                : 'Page numbers or ranges (e.g. 1,3,5-7)'}
            </Text>
            <TextInput
              value={pageSpec}
              onChangeText={setPageSpec}
              placeholder="1,2,3-5"
              placeholderTextColor={theme.colors.textSecondary}
              style={[
                styles.input,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                },
              ]}
            />
          </View>
        )}

        {toolId === 'pdf_pages' && (
          <View style={styles.section}>
            <View style={styles.chipRow}>
              {(['rotate', 'reorder', 'remove'] as const).map(m => (
                <Pressable
                  key={m}
                  onPress={() => setPageOpMode(m)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        pageOpMode === m
                          ? theme.colors.accentTint
                          : theme.colors.surface,
                      borderColor:
                        pageOpMode === m
                          ? theme.colors.accentText
                          : theme.colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.colors.text }}>
                    {m.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
            {pageOpMode === 'rotate' ? (
              <View style={styles.chipRow}>
                {([90, 180, 270] as const).map(d => (
                  <Pressable
                    key={d}
                    onPress={() => setRotateDeg(d)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor:
                          rotateDeg === d
                            ? theme.colors.accentTint
                            : theme.colors.surface,
                        borderColor: theme.colors.border,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.colors.text }}>{d}°</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <TextInput
                value={pageSpec}
                onChangeText={setPageSpec}
                placeholder={
                  pageOpMode === 'reorder'
                    ? 'New order: e.g. 2,1,3'
                    : 'Pages to remove: e.g. 2,4-5'
                }
                placeholderTextColor={theme.colors.textSecondary}
                style={[
                  styles.input,
                  {
                    color: theme.colors.text,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface,
                  },
                ]}
              />
            )}
          </View>
        )}

        {toolId === 'pdf_watermark' && (
          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              Watermark text
            </Text>
            <TextInput
              value={watermarkText}
              onChangeText={setWatermarkText}
              style={[
                styles.input,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                },
              ]}
            />
          </View>
        )}

        {(toolId === 'pdf_protect' || toolId === 'pdf_unlock') && (
          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              {toolId === 'pdf_protect'
                ? 'New PDF password (AES-256)'
                : 'Current PDF password'}
            </Text>
            <TextInput
              secureTextEntry
              value={passwordInput}
              onChangeText={setPasswordInput}
              placeholder="Enter password"
              placeholderTextColor={theme.colors.textSecondary}
              style={[
                styles.input,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                },
              ]}
            />
          </View>
        )}

        {toolId === 'text_to_pdf' && (
          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              Enter text (or select a document below)
            </Text>
            <TextInput
              multiline
              value={freeTextInput}
              onChangeText={setFreeTextInput}
              placeholder="Write or paste text here…"
              placeholderTextColor={theme.colors.textSecondary}
              style={[
                styles.textArea,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.surface,
                },
              ]}
            />
          </View>
        )}

        {toolId === 'convert_document' && primaryDoc && (
          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              Target format
            </Text>
            <View style={styles.chipRow}>
              {getFormatCapability(primaryDoc.formatId).convertibleTo.map(
                fmt => (
                  <Pressable
                    key={fmt}
                    onPress={() => setTargetFormat(fmt)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor:
                          targetFormat === fmt
                            ? theme.colors.accentTint
                            : theme.colors.surface,
                        borderColor:
                          targetFormat === fmt
                            ? theme.colors.accentText
                            : theme.colors.border,
                      },
                    ]}
                  >
                    <Text style={{ color: theme.colors.text }}>
                      {fmt.toUpperCase()}
                    </Text>
                  </Pressable>
                ),
              )}
            </View>
          </View>
        )}

        {toolId === 'ocr_recognize' && (
          <View style={styles.section}>
            <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
              On-device OCR language model
            </Text>
            <View style={styles.chipRow}>
              {(
                [
                  { id: 'en', label: 'English' },
                  { id: 'hi', label: 'Hindi' },
                  { id: 'mr', label: 'Marathi' },
                ] as const
              ).map(lang => (
                <Pressable
                  key={lang.id}
                  onPress={() => setOcrLanguage(lang.id)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        ocrLanguage === lang.id
                          ? theme.colors.accentTint
                          : theme.colors.surface,
                      borderColor:
                        ocrLanguage === lang.id
                          ? theme.colors.accentText
                          : theme.colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.colors.text }}>{lang.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Document Selector */}
        <View style={styles.section}>
          <Text style={[styles.label, { color: theme.colors.textSecondary }]}>
            {multiSelect
              ? `SELECT DOCUMENTS (${selectedIds.length} SELECTED)`
              : 'SELECT SOURCE DOCUMENT'}
          </Text>
          <ActionButton
            variant="secondary"
            label="Import from device"
            disabled={busy}
            onPress={importSource}
          />
          {candidateDocs.length === 0 ? (
            <Text style={{ color: theme.colors.textSecondary }}>
              Select a compatible file from your device.
            </Text>
          ) : (
            candidateDocs.map(doc => {
              const selected = selectedIds.includes(doc.id);
              return (
                <Pressable
                  key={doc.id}
                  onPress={() => toggleDoc(doc.id)}
                  style={[
                    styles.docPickRow,
                    {
                      backgroundColor: selected
                        ? theme.colors.accentTint
                        : theme.colors.surface,
                      borderColor: selected
                        ? theme.colors.accentText
                        : theme.colors.border,
                    },
                  ]}
                >
                  {selected ? (
                    <CheckSquare size={18} color={theme.colors.accentText} />
                  ) : (
                    <Square size={18} color={theme.colors.textSecondary} />
                  )}
                  <Text
                    numberOfLines={1}
                    style={{ color: theme.colors.text, flex: 1 }}
                  >
                    {doc.name}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>

        <ActionButton
          label={toolId === 'ocr_recognize' ? 'Run Offline OCR' : 'Run Tool'}
          loading={busy}
          onPress={handleRun}
        />

        {ocrOutput ? (
          <View
            style={[
              styles.ocrResult,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.label, { color: theme.colors.accentText }]}>
              RECOGNIZED TEXT
            </Text>
            <Text selectable style={{ color: theme.colors.text }}>
              {ocrOutput}
            </Text>
            <View style={styles.ocrActions}>
              <ActionButton
                label="Copy Text"
                variant="secondary"
                onPress={() => unfoldNative.copyToClipboard(ocrOutput)}
                style={styles.flexBtn}
              />
              <ActionButton
                label="Save as TXT"
                onPress={async () => {
                  const created = await createNewDocumentFile(
                    `ocr_${Date.now()}.txt`,
                    new TextEncoder().encode(ocrOutput),
                    'text/plain',
                  );
                  finishWithNewDoc(created, 'Saved recognized text.');
                }}
                style={styles.flexBtn}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>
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
  title: { ...TYPOGRAPHY.h2 },
  scroll: {
    padding: SPACING.md,
    gap: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  section: { gap: SPACING.xs },
  label: { ...TYPOGRAPHY.micro },
  input: {
    minHeight: TOUCH_TARGET.min,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  textArea: {
    minHeight: 120,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    textAlignVertical: 'top',
    ...TYPOGRAPHY.body,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  chip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 8,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
  },
  docPickRow: {
    minHeight: TOUCH_TARGET.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  scanBox: {
    height: 320,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    position: 'relative',
    overflow: 'hidden',
  },
  scanImg: { width: '100%', height: '100%' },
  cornerHandle: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
  },
  ocrResult: {
    padding: SPACING.md,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  ocrActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  flexBtn: { flex: 1 },
});
