import React, {useRef, useState} from 'react';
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
import Svg, {Polyline} from 'react-native-svg';
import {
  useNavigation,
  useRoute,
  type RouteProp,
} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {Camera, CheckSquare, ChevronLeft, Square, X} from 'lucide-react-native';
import {
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../design-system/tokens';
import {useAppTheme} from '../hooks/useAppTheme';
import {useAppStore} from '../state/useAppStore';
import type {RootStackParamList} from '../navigation/types';
import {
  EXPORTS_DIR,
  pickAndImportDocuments,
  reportImport,
  showFileError,
  createNewDocumentFile,
  ensureAppDirectories,
  registerLocalFile,
} from '../services/fileService';
import {unfoldNative} from '../services/nativeBridge';
import {
  addPageNumbersToPdf,
  compressPdfFile,
  convertImagesToPdfBytes,
  convertTextToPdfBytes,
  cropPdfPages,
  fillPdfFormFieldValues,
  flattenPdfFormAndAnnotations,
  insertTextOverlayToPdf,
  listPdfFormFieldNames,
  mergePdfFiles,
  parsePageRangeSpec,
  protectPdfWithPassword,
  redactPdfPagePermanently,
  removePdfAnnotations,
  removePdfPages,
  reorderPdfPages,
  repairRecoverablePdf,
  rotatePdfPages,
  signPdfWithStrokes,
  splitPdfByRanges,
  unlockPdfWithPassword,
  watermarkPdfFile,
  type CancelToken,
  type NormalizedStroke,
} from '../document-engine/converters/pdfTools';
import {dbRepo} from '../storage/database';
import {
  convertDocumentBytes,
  extractDocumentText,
} from '../document-engine/converters/documentConverters';
import {
  createZipArchiveBuffer,
  inspectArchiveBytes,
} from '../document-engine/renderers/archiveParser';
import {getFormatCapability} from '../document-engine/registry/formatRegistry';
import {readFileAsUint8} from '../utils/base64';
import {getBaseFileName} from '../utils/formatters';
import {ActionButton} from '../components/ActionButton';
import type {
  DocumentRecord,
  FormatId,
  SavedSignatureRecord,
} from '../types/document';

export function ToolRunnerScreen(): React.JSX.Element {
  const theme = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'ToolRunner'>>();
  const {toolId} = route.params;

  const documents = useAppStore(s => s.documents);
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const hydrate = useAppStore(s => s.hydrate);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const cancelTokenRef = useRef<CancelToken>({cancelled: false});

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
  const [batchMode, setBatchMode] = useState<'compress_pdf' | 'to_pdf' | 'to_txt'>(
    'to_pdf',
  );
  const [cropMarginPt, setCropMarginPt] = useState('36');
  const [pageNumPos, setPageNumPos] = useState<'bottom-center' | 'bottom-right'>(
    'bottom-center',
  );
  const [ocrLanguage, setOcrLanguage] = useState<'en' | 'hi' | 'mr'>('en');
  const [ocrOutput, setOcrOutput] = useState('');

  // Signature pad state (normalized 0..1)
  const [sigStrokes, setSigStrokes] = useState<NormalizedStroke[]>([]);
  const sigPadSize = useRef({w: 300, h: 150});

  // Redaction normalized coordinates (0..100%)
  const [redactX, setRedactX] = useState('10');
  const [redactY, setRedactY] = useState('20');
  const [redactW, setRedactW] = useState('80');
  const [redactH, setRedactH] = useState('12');

  // Scan & 4-corner perspective crop state
  const [scanImagePath, setScanImagePath] = useState<string | null>(null);
  const [scanEnhanceMode, setScanEnhanceMode] = useState<
    'auto' | 'shadow_remove' | 'bw' | 'whiteboard'
  >('auto');
  const [scanQueue, setScanQueue] = useState<Array<{path: string; label: string}>>(
    [],
  );
  const [previewSize, setPreviewSize] = useState({w: 280, h: 360});
  const [corners, setCorners] = useState<number[]>([
    0.08, 0.08, 0.92, 0.08, 0.92, 0.92, 0.08, 0.92,
  ]);

  // Saved signatures, PDF forms, and text overlay state
  const [savedSigs, setSavedSigs] = useState<SavedSignatureRecord[]>(() =>
    dbRepo.listReusableSignatures(),
  );
  const [formFields, setFormFields] = useState<
    Array<{name: string; type: string; value: string}>
  >([]);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [overlayText, setOverlayText] = useState('');
  const [overlayX, setOverlayX] = useState('10');
  const [overlayY, setOverlayY] = useState('80');

  const filterCandidates = (list: DocumentRecord[]) => {
    switch (toolId) {
      case 'pdf_merge':
      case 'pdf_split':
      case 'pdf_compress':
      case 'pdf_repair':
      case 'pdf_pages':
      case 'pdf_page_numbers':
      case 'pdf_crop':
      case 'pdf_sign':
      case 'pdf_overlay':
      case 'pdf_forms':
      case 'pdf_flatten':
      case 'pdf_remove_annots':
      case 'pdf_redact':
      case 'pdf_to_images':
      case 'pdf_watermark':
      case 'pdf_protect':
      case 'pdf_unlock':
        return list.filter(d => d.formatId === 'pdf');
      case 'office_to_pdf':
        return list.filter(d =>
          [
            'docx',
            'docm',
            'odt',
            'rtf',
            'xlsx',
            'xlsm',
            'ods',
            'csv',
            'tsv',
            'pptx',
            'ppsx',
            'odp',
            'txt',
            'md',
          ].includes(d.formatId),
        );
      case 'image_to_pdf':
        return list.filter(
          d =>
            d.formatId === 'png' ||
            d.formatId === 'jpg' ||
            d.formatId === 'jpeg',
        );
      case 'archive_extract':
        return list.filter(
          d =>
            d.formatId === 'zip' || d.formatId === 'tar' || d.formatId === 'gz',
        );
      case 'ocr_recognize':
        return list.filter(
          d => d.category === 'image' || d.formatId === 'pdf',
        );
      case 'image_crop_scan':
        return list.filter(d => d.category === 'image');
      default:
        return list;
    }
  };
  const candidateDocs = filterCandidates(documents);

  const multiSelect =
    toolId === 'pdf_merge' ||
    toolId === 'image_to_pdf' ||
    toolId === 'create_zip' ||
    toolId === 'batch_convert';

  const selectedDocs = selectedIds
    .map(id => candidateDocs.find(d => d.id === id))
    .filter((d): d is DocumentRecord => !!d);

  const importSource = async () => {
    setBusy(true);
    try {
      const docs = reportImport(await pickAndImportDocuments());
      hydrate();
      const matches = filterCandidates(docs);
      if (!matches.length) {
        if (docs.length) {
          Alert.alert(
            'Incompatible format',
            'Choose a compatible file for this tool.',
          );
        }
        return;
      }
      if (multiSelect) {
        setSelectedIds(prev =>
          Array.from(new Set([...prev, ...matches.map(d => d.id)])),
        );
      } else {
        toggleDoc(matches[0].id, matches);
      }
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
      if (toolId === 'pdf_forms') {
        const found = source.find(d => d.id === id);
        if (found) {
          listPdfFormFieldNames(found.localPath)
            .then(fields => {
              setFormFields(fields);
              const initial: Record<string, string> = {};
              fields.forEach(f => {
                initial[f.name] = f.value;
              });
              setFormValues(initial);
            })
            .catch(() => setFormFields([]));
        }
      }
    }
  };

  const finishWithNewDoc = (doc: DocumentRecord, message: string) => {
    upsertDocument(doc);
    hydrate();
    Alert.alert('Done', message, [
      {text: 'Stay', style: 'cancel'},
      {
        text: 'Open Result',
        onPress: () => navigation.replace('Reader', {documentId: doc.id}),
      },
    ]);
  };

  const sigPanResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: ev => {
      const {locationX, locationY} = ev.nativeEvent;
      const nx = Math.max(0, Math.min(1, locationX / sigPadSize.current.w));
      const ny = Math.max(0, Math.min(1, locationY / sigPadSize.current.h));
      setSigStrokes(prev => [...prev, {points: [{x: nx, y: ny}]}]);
    },
    onPanResponderMove: ev => {
      const {locationX, locationY} = ev.nativeEvent;
      const nx = Math.max(0, Math.min(1, locationX / sigPadSize.current.w));
      const ny = Math.max(0, Math.min(1, locationY / sigPadSize.current.h));
      setSigStrokes(prev => {
        if (prev.length === 0) return prev;
        const next = [...prev];
        const last = next[next.length - 1];
        next[next.length - 1] = {points: [...last.points, {x: nx, y: ny}]};
        return next;
      });
    },
  });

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
    cancelTokenRef.current = {cancelled: false};
    try {
      setBusy(true);
      setProgressPct(10);
      setProgressText('Processing locally…');
      await ensureAppDirectories();

      switch (toolId) {
        case 'pdf_merge': {
          const bytes = await mergePdfFiles(
            selectedDocs.map(d => d.localPath),
            cancelTokenRef.current,
            (pct, label) => {
              setProgressPct(pct);
              setProgressText(label);
            },
          );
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
        case 'pdf_page_numbers': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const bytes = await addPageNumbersToPdf(
            primaryDoc.localPath,
            pageNumPos,
          );
          const created = await createNewDocumentFile(
            `numbered_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Added page numbers to new PDF copy.');
          break;
        }
        case 'pdf_crop': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const m = Math.max(0, Math.min(200, Number(cropMarginPt) || 36));
          const targetPages = pageSpec.trim()
            ? parsePageRangeSpec(pageSpec)
            : undefined;
          const bytes = await cropPdfPages(
            primaryDoc.localPath,
            {top: m, right: m, bottom: m, left: m},
            targetPages,
          );
          const created = await createNewDocumentFile(
            `cropped_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, `Cropped ${m}pt margins on new PDF copy.`);
          break;
        }
        case 'pdf_sign': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const pageNum = Math.max(1, parseInt(pageSpec, 10) || 1);
          const bytes = await signPdfWithStrokes(
            primaryDoc.localPath,
            pageNum,
            sigStrokes,
            {xRatio: 0.56, yRatio: 0.78, widthRatio: 0.34, heightRatio: 0.14},
          );
          const created = await createNewDocumentFile(
            `signed_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(
            created,
            `Embedded electronic signature on page ${pageNum}.`,
          );
          break;
        }
        case 'pdf_redact': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const pageNum = Math.max(1, parseInt(pageSpec, 10) || 1);
          const box = {
            x: Math.max(0, Math.min(0.95, (Number(redactX) || 0) / 100)),
            y: Math.max(0, Math.min(0.95, (Number(redactY) || 0) / 100)),
            width: Math.max(0.05, Math.min(1, (Number(redactW) || 50) / 100)),
            height: Math.max(0.03, Math.min(1, (Number(redactH) || 10) / 100)),
          };
          const bytes = await redactPdfPagePermanently(
            primaryDoc.localPath,
            pageNum,
            [box],
            async zeroIdx => {
              const outPng = `${EXPORTS_DIR}/redact_${primaryDoc.id}_p${zeroIdx}.png`;
              const rendered = await unfoldNative
                .renderPdfPageToPng(primaryDoc.localPath, zeroIdx, 1400, outPng)
                .catch(() => null);
              if (!rendered) return null;
              return readFileAsUint8(rendered.path);
            },
          );
          const created = await createNewDocumentFile(
            `redacted_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(
            created,
            `Permanently redacted & flattened page ${pageNum}.`,
          );
          break;
        }
        case 'pdf_repair': {
          if (!primaryDoc) throw new Error('Select a damaged PDF document.');
          const {bytes, pageCount} = await repairRecoverablePdf(
            primaryDoc.localPath,
          );
          const created = await createNewDocumentFile(
            `repaired_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(
            created,
            `Recovered ${pageCount} page(s) into a rebuilt PDF copy.`,
          );
          break;
        }
        case 'pdf_overlay': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          if (!overlayText.trim()) throw new Error('Enter overlay text.');
          const pageNum = Math.max(1, parseInt(pageSpec, 10) || 1);
          const xr = Math.max(0.02, Math.min(0.95, (Number(overlayX) || 10) / 100));
          const yr = Math.max(0.02, Math.min(0.95, (Number(overlayY) || 80) / 100));
          const bytes = await insertTextOverlayToPdf(
            primaryDoc.localPath,
            pageNum,
            overlayText.trim(),
            xr,
            yr,
          );
          const created = await createNewDocumentFile(
            `text_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(
            created,
            `Inserted text overlay on page ${pageNum}.`,
          );
          break;
        }
        case 'pdf_forms': {
          if (!primaryDoc) throw new Error('Select a PDF form.');
          if (formFields.length === 0) {
            throw new Error('This PDF has no fillable AcroForm fields.');
          }
          const bytes = await fillPdfFormFieldValues(
            primaryDoc.localPath,
            formValues,
          );
          const created = await createNewDocumentFile(
            `filled_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Saved filled PDF form copy.');
          break;
        }
        case 'pdf_flatten': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const bytes = await flattenPdfFormAndAnnotations(primaryDoc.localPath);
          const created = await createNewDocumentFile(
            `flattened_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Flattened forms & annotations.');
          break;
        }
        case 'pdf_remove_annots': {
          if (!primaryDoc) throw new Error('Select a PDF document.');
          const bytes = await removePdfAnnotations(primaryDoc.localPath);
          const created = await createNewDocumentFile(
            `clean_${primaryDoc.name}`,
            bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, 'Removed PDF annotations cleanly.');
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
            : Array.from({length: Math.min(count, 10)}, (_, i) => i + 1);
          let lastDoc: DocumentRecord | null = null;
          for (let i = 0; i < targetPages.length; i += 1) {
            if (cancelTokenRef.current.cancelled) {
              throw new Error('Operation cancelled by user.');
            }
            const p = targetPages[i];
            setProgressPct(Math.round(((i + 1) / targetPages.length) * 100));
            setProgressText(`Rendering page ${p} (${i + 1}/${targetPages.length})…`);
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
        case 'office_to_pdf': {
          if (!primaryDoc) throw new Error('Select a Word, Excel, or PowerPoint file.');
          const res = await convertDocumentBytes(
            primaryDoc,
            'pdf',
            convertTextToPdfBytes,
          );
          const base = primaryDoc.name.replace(/\.[^.]+$/, '');
          const created = await createNewDocumentFile(
            `${base}.pdf`,
            res.bytes,
            'application/pdf',
          );
          finishWithNewDoc(created, `Converted "${primaryDoc.name}" to PDF.`);
          break;
        }
        case 'batch_convert': {
          if (selectedDocs.length === 0) {
            throw new Error('Select one or more documents for batch processing.');
          }
          let doneCount = 0;
          let lastCreated: DocumentRecord | null = null;
          for (let i = 0; i < selectedDocs.length; i += 1) {
            if (cancelTokenRef.current.cancelled) {
              throw new Error(
                `Cancelled after processing ${doneCount} of ${selectedDocs.length} files.`,
              );
            }
            const d = selectedDocs[i];
            setProgressPct(Math.round(((i + 1) / selectedDocs.length) * 100));
            setProgressText(`Processing ${d.name} (${i + 1}/${selectedDocs.length})…`);
            if (batchMode === 'compress_pdf' && d.formatId === 'pdf') {
              const out = await compressPdfFile(d.localPath);
              lastCreated = await createNewDocumentFile(
                `compressed_${d.name}`,
                out,
                'application/pdf',
              );
              upsertDocument(lastCreated);
              doneCount += 1;
            } else if (batchMode === 'to_pdf' && d.formatId !== 'pdf') {
              const out = await convertDocumentBytes(
                d,
                'pdf',
                convertTextToPdfBytes,
              );
              lastCreated = await createNewDocumentFile(
                `${d.name.replace(/\.[^.]+$/, '')}.pdf`,
                out.bytes,
                'application/pdf',
              );
              upsertDocument(lastCreated);
              doneCount += 1;
            } else if (batchMode === 'to_txt') {
              const out = await convertDocumentBytes(
                d,
                'txt',
                convertTextToPdfBytes,
              );
              lastCreated = await createNewDocumentFile(
                `${d.name.replace(/\.[^.]+$/, '')}.txt`,
                out.bytes,
                'text/plain',
              );
              upsertDocument(lastCreated);
              doneCount += 1;
            }
          }
          hydrate();
          if (lastCreated) {
            finishWithNewDoc(
              lastCreated,
              `Batch completed for ${doneCount} file(s).`,
            );
          } else {
            Alert.alert('Nothing processed', 'Selected files did not match the chosen batch operation.');
          }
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
          const files: Array<{name: string; bytes: Uint8Array}> = [];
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
          const pagesToPack = [...scanQueue];
          if (scanImagePath && pagesToPack.length === 0) {
            const rawWarped = `${EXPORTS_DIR}/scan_rect_${Date.now()}.jpg`;
            const warpedPath = await unfoldNative.warpPerspectiveImage(
              scanImagePath,
              rawWarped,
              corners,
            );
            const enhancedOut = `${EXPORTS_DIR}/scan_enh_${Date.now()}.jpg`;
            const finalImgPath = await unfoldNative.enhanceScannedImage(
              warpedPath,
              enhancedOut,
              scanEnhanceMode,
            );
            pagesToPack.push({path: finalImgPath, label: 'Page 1'});
          }
          if (pagesToPack.length === 0) {
            throw new Error('Capture a photo or select an image first.');
          }
          if (pagesToPack.length === 1 && scanQueue.length === 0) {
            const imgBytes = await readFileAsUint8(pagesToPack[0].path);
            const created = await createNewDocumentFile(
              `scan_${Date.now()}.jpg`,
              imgBytes,
              'image/jpeg',
            );
            finishWithNewDoc(
              created,
              `Saved ${scanEnhanceMode} enhanced scan.`,
            );
          } else {
            setProgressPct(60);
            setProgressText(
              `Packing ${pagesToPack.length} enhanced scan page(s)…`,
            );
            const pdfBytes = await convertImagesToPdfBytes(
              pagesToPack.map(p => ({path: p.path, formatId: 'jpg'})),
            );
            const created = await createNewDocumentFile(
              `scanned_doc_${Date.now()}.pdf`,
              pdfBytes,
              'application/pdf',
            );
            setScanQueue([]);
            finishWithNewDoc(
              created,
              `Created ${pagesToPack.length}-page enhanced scan PDF.`,
            );
          }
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
      setProgressText(null);
      setProgressPct(0);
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
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <Text style={[styles.title, {color: theme.colors.text}]}>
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
              <>
                <View
                  onLayout={e =>
                    setPreviewSize({
                      w: e.nativeEvent.layout.width,
                      h: e.nativeEvent.layout.height,
                    })
                  }
                  style={[styles.scanBox, {borderColor: theme.colors.border}]}>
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

                <Text
                  style={[styles.label, {color: theme.colors.textSecondary}]}>
                  SCAN ENHANCEMENT FILTER
                </Text>
                <View style={styles.chipRow}>
                  {(
                    [
                      ['auto', 'Auto Enhance'],
                      ['shadow_remove', 'Shadow Remove'],
                      ['bw', 'B&W Crisp'],
                      ['whiteboard', 'Whiteboard'],
                    ] as const
                  ).map(([mode, lbl]) => (
                    <Pressable
                      key={mode}
                      onPress={() => setScanEnhanceMode(mode)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor:
                            scanEnhanceMode === mode
                              ? theme.colors.accentTint
                              : theme.colors.surface,
                          borderColor:
                            scanEnhanceMode === mode
                              ? theme.colors.accentText
                              : theme.colors.border,
                        },
                      ]}>
                      <Text
                        style={{
                          color:
                            scanEnhanceMode === mode
                              ? theme.colors.accentText
                              : theme.colors.text,
                        }}>
                        {lbl}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <ActionButton
                  label={`Add Rectified Page to Multi-Page PDF (${scanQueue.length} queued)`}
                  variant="secondary"
                  onPress={async () => {
                    try {
                      await ensureAppDirectories();
                      const rawWarped = `${EXPORTS_DIR}/q_warp_${Date.now()}.jpg`;
                      const warped = await unfoldNative.warpPerspectiveImage(
                        scanImagePath,
                        rawWarped,
                        corners,
                      );
                      const enhOut = `${EXPORTS_DIR}/q_enh_${Date.now()}.jpg`;
                      const finalPath = await unfoldNative.enhanceScannedImage(
                        warped,
                        enhOut,
                        scanEnhanceMode,
                      );
                      setScanQueue(q => [
                        ...q,
                        {
                          path: finalPath,
                          label: `Page ${q.length + 1} (${scanEnhanceMode})`,
                        },
                      ]);
                    } catch (err) {
                      Alert.alert(
                        'Scan failed',
                        err instanceof Error
                          ? err.message
                          : 'Unable to process page.',
                      );
                    }
                  }}
                />
              </>
            ) : null}

            {scanQueue.length > 0 ? (
              <View style={styles.chipRow}>
                {scanQueue.map((item, idx) => (
                  <Pressable
                    key={`${item.path}_${idx}`}
                    onPress={() =>
                      setScanQueue(q => q.filter((_, i) => i !== idx))
                    }
                    style={[
                      styles.chip,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                      },
                    ]}>
                    <Text style={{color: theme.colors.text}}>
                      {item.label} ×
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Signature Pad */}
        {toolId === 'pdf_sign' ? (
          <View style={styles.section}>
            <View style={styles.sigHeader}>
              <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
                DRAW OR PICK SAVED SIGNATURE
              </Text>
              <View style={styles.chipRow}>
                <Pressable
                  onPress={() => {
                    if (sigStrokes.length === 0) return;
                    const rec: SavedSignatureRecord = {
                      id: `sig_${Date.now()}`,
                      label: `Signature ${savedSigs.length + 1}`,
                      strokesJson: JSON.stringify(sigStrokes),
                      createdAt: Date.now(),
                    };
                    dbRepo.saveReusableSignature(rec);
                    setSavedSigs(dbRepo.listReusableSignatures());
                    Alert.alert('Saved', 'Signature saved for reuse offline.');
                  }}>
                  <Text style={{color: theme.colors.accentText}}>
                    Save Signature
                  </Text>
                </Pressable>
                <Pressable onPress={() => setSigStrokes([])}>
                  <Text style={{color: theme.colors.textSecondary}}>Clear</Text>
                </Pressable>
              </View>
            </View>
            {savedSigs.length > 0 ? (
              <View style={styles.chipRow}>
                {savedSigs.map(sig => (
                  <Pressable
                    key={sig.id}
                    onPress={() => {
                      try {
                        setSigStrokes(JSON.parse(sig.strokesJson));
                      } catch {
                        // ignore invalid JSON
                      }
                    }}
                    onLongPress={() => {
                      dbRepo.deleteReusableSignature(sig.id);
                      setSavedSigs(dbRepo.listReusableSignatures());
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                      },
                    ]}>
                    <Text style={{color: theme.colors.text}}>{sig.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View
              onLayout={e => {
                sigPadSize.current = {
                  w: Math.max(1, e.nativeEvent.layout.width),
                  h: Math.max(1, e.nativeEvent.layout.height),
                };
              }}
              {...sigPanResponder.panHandlers}
              style={[
                styles.sigPad,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                },
              ]}>
              <Svg width="100%" height="100%">
                {sigStrokes.map((st, idx) => (
                  <Polyline
                    key={idx}
                    points={st.points
                      .map(
                        p =>
                          `${p.x * sigPadSize.current.w},${
                            p.y * sigPadSize.current.h
                          }`,
                      )
                      .join(' ')}
                    fill="none"
                    stroke={theme.colors.text}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </Svg>
            </View>
          </View>
        ) : null}

        {/* Parameter Inputs */}
        {(toolId === 'pdf_split' ||
          toolId === 'pdf_to_images' ||
          toolId === 'pdf_crop' ||
          toolId === 'pdf_sign' ||
          toolId === 'pdf_overlay' ||
          toolId === 'pdf_redact' ||
          toolId === 'ocr_recognize') && (
          <View style={styles.section}>
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              {toolId === 'ocr_recognize' ||
              toolId === 'pdf_sign' ||
              toolId === 'pdf_overlay' ||
              toolId === 'pdf_redact'
                ? 'Target PDF page number'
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

        {toolId === 'pdf_overlay' && (
          <View style={styles.section}>
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              Overlay Text & Position (% from left, % from bottom)
            </Text>
            <TextInput
              value={overlayText}
              onChangeText={setOverlayText}
              placeholder="Enter text to stamp on page…"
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
            <View style={styles.chipRow}>
              <TextInput
                keyboardType="number-pad"
                value={overlayX}
                onChangeText={setOverlayX}
                placeholder="X%"
                style={[
                  styles.input,
                  styles.flex1,
                  {
                    color: theme.colors.text,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface,
                  },
                ]}
              />
              <TextInput
                keyboardType="number-pad"
                value={overlayY}
                onChangeText={setOverlayY}
                placeholder="Y%"
                style={[
                  styles.input,
                  styles.flex1,
                  {
                    color: theme.colors.text,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface,
                  },
                ]}
              />
            </View>
          </View>
        )}

        {toolId === 'pdf_forms' && (
          <View style={styles.section}>
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              DETECTED FORM FIELDS ({formFields.length})
            </Text>
            {formFields.length === 0 ? (
              <Text style={{color: theme.colors.textSecondary}}>
                Select a PDF containing interactive AcroForm fields above.
              </Text>
            ) : (
              formFields.map(field => (
                <View key={field.name} style={styles.section}>
                  <Text
                    style={{
                      color: theme.colors.textSecondary,
                      fontSize: 12,
                    }}>
                    {field.name} ({field.type})
                  </Text>
                  <TextInput
                    value={formValues[field.name] ?? ''}
                    onChangeText={v =>
                      setFormValues(prev => ({...prev, [field.name]: v}))
                    }
                    placeholder="Enter field value…"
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
              ))
            )}
          </View>
        )}

        {toolId === 'pdf_crop' && (
          <View style={styles.section}>
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              Margin to trim on all sides (points, 72pt = 1 inch)
            </Text>
            <TextInput
              keyboardType="number-pad"
              value={cropMarginPt}
              onChangeText={setCropMarginPt}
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

        {toolId === 'pdf_page_numbers' && (
          <View style={styles.section}>
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              Number placement
            </Text>
            <View style={styles.chipRow}>
              {(['bottom-center', 'bottom-right'] as const).map(pos => (
                <Pressable
                  key={pos}
                  onPress={() => setPageNumPos(pos)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        pageNumPos === pos
                          ? theme.colors.accentTint
                          : theme.colors.surface,
                      borderColor:
                        pageNumPos === pos
                          ? theme.colors.accentText
                          : theme.colors.border,
                    },
                  ]}>
                  <Text style={{color: theme.colors.text}}>
                    {pos.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {toolId === 'pdf_redact' && (
          <View style={styles.section}>
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              Redaction rectangle (% of page: X, Y, Width, Height)
            </Text>
            <View style={styles.chipRow}>
              {[
                {label: 'X%', val: redactX, set: setRedactX},
                {label: 'Y%', val: redactY, set: setRedactY},
                {label: 'W%', val: redactW, set: setRedactW},
                {label: 'H%', val: redactH, set: setRedactH},
              ].map(f => (
                <View key={f.label} style={styles.flex1}>
                  <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
                    {f.label}
                  </Text>
                  <TextInput
                    keyboardType="number-pad"
                    value={f.val}
                    onChangeText={f.set}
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
              ))}
            </View>
          </View>
        )}

        {toolId === 'batch_convert' && (
          <View style={styles.section}>
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              Batch operation
            </Text>
            <View style={styles.chipRow}>
              {(
                [
                  {id: 'to_pdf', label: 'Docs -> PDF'},
                  {id: 'to_txt', label: 'Extract TXT'},
                  {id: 'compress_pdf', label: 'Compress PDFs'},
                ] as const
              ).map(m => (
                <Pressable
                  key={m.id}
                  onPress={() => setBatchMode(m.id)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        batchMode === m.id
                          ? theme.colors.accentTint
                          : theme.colors.surface,
                      borderColor:
                        batchMode === m.id
                          ? theme.colors.accentText
                          : theme.colors.border,
                    },
                  ]}>
                  <Text style={{color: theme.colors.text}}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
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
                  ]}>
                  <Text style={{color: theme.colors.text}}>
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
                    ]}>
                    <Text style={{color: theme.colors.text}}>{d}°</Text>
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
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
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
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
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
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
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
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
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
                    ]}>
                    <Text style={{color: theme.colors.text}}>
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
            <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
              On-device OCR language model
            </Text>
            <View style={styles.chipRow}>
              {(
                [
                  {id: 'en', label: 'English'},
                  {id: 'hi', label: 'Hindi'},
                  {id: 'mr', label: 'Marathi'},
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
                  ]}>
                  <Text style={{color: theme.colors.text}}>{lang.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Document Selector */}
        <View style={styles.section}>
          <Text style={[styles.label, {color: theme.colors.textSecondary}]}>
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
            <Text style={{color: theme.colors.textSecondary}}>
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
                  ]}>
                  {selected ? (
                    <CheckSquare size={18} color={theme.colors.accentText} />
                  ) : (
                    <Square size={18} color={theme.colors.textSecondary} />
                  )}
                  <Text
                    numberOfLines={1}
                    style={[styles.flex1, {color: theme.colors.text}]}>
                    {doc.name}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>

        {busy && progressText ? (
          <View
            style={[
              styles.progressBox,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}>
            <View style={styles.progressHeader}>
              <Text style={[styles.progressLabel, {color: theme.colors.text}]}>
                {progressText} ({progressPct}%)
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel operation"
                onPress={() => {
                  cancelTokenRef.current.cancelled = true;
                  setProgressText('Cancelling…');
                }}
                style={styles.cancelChip}>
                <X size={15} color={theme.colors.danger} />
                <Text style={{color: theme.colors.danger}}>Cancel</Text>
              </Pressable>
            </View>
            <View
              style={[
                styles.progressTrack,
                {backgroundColor: theme.colors.border},
              ]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.max(5, progressPct)}%`,
                    backgroundColor: theme.colors.accentText,
                  },
                ]}
              />
            </View>
          </View>
        ) : null}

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
            ]}>
            <Text style={[styles.label, {color: theme.colors.accentText}]}>
              RECOGNIZED TEXT
            </Text>
            <Text selectable style={{color: theme.colors.text}}>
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
  root: {flex: 1},
  flex1: {flex: 1},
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
  title: {...TYPOGRAPHY.h2},
  scroll: {
    padding: SPACING.md,
    gap: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  section: {gap: SPACING.xs},
  label: {...TYPOGRAPHY.micro},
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
  sigHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sigPad: {
    height: 150,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  scanBox: {
    height: 320,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    position: 'relative',
    overflow: 'hidden',
  },
  scanImg: {width: '100%', height: '100%'},
  cornerHandle: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
  },
  progressBox: {
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: SPACING.xs,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {...TYPOGRAPHY.caption, fontWeight: '600'},
  cancelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 4,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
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
  flexBtn: {flex: 1},
});
