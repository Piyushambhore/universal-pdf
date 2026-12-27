import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import WebView, {type WebViewMessageEvent} from 'react-native-webview';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Highlighter,
  Layers,
  List,
  MessageSquarePlus,
  PenTool,
  Printer,
  Redo2,
  RotateCw,
  Search,
  Share2,
  Sun,
  Underline,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react-native';
import {PALETTE, RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {dbRepo} from '../../storage/database';
import {THUMBNAILS_DIR, shareDocument} from '../../services/fileService';
import {unfoldNative} from '../../services/nativeBridge';
import type {
  AnnotationRecord,
  AnnotationType,
  BookmarkRecord,
  DocumentRecord,
  OutlineItem,
  SearchHit,
} from '../../types/document';
import {PasswordModal} from '../../components/PasswordModal';
import {ActionButton} from '../../components/ActionButton';
import {buildPdfViewerHtml} from './pdfViewerHtml';

interface PdfViewerProps {
  document: DocumentRecord;
  onClose: () => void;
}

const MAX_WEBVIEW_PDF_BYTES = 40 * 1024 * 1024;

export function PdfViewer({
  document,
  onClose,
}: PdfViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const readingTheme = useAppStore(s => s.readingTheme);
  const setReadingTheme = useAppStore(s => s.setReadingTheme);
  const pdfScrollMode = useAppStore(s => s.pdfScrollMode);
  const setPdfScrollMode = useAppStore(s => s.setPdfScrollMode);
  const updateReadingProgress = useAppStore(s => s.updateReadingProgress);
  const lowMemoryMode = useAppStore(s => s.lowMemoryMode);

  const webViewRef = useRef<WebView>(null);
  const [webReady, setWebReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toolbarVisible, setToolbarVisible] = useState(true);

  const [currentPage, setCurrentPage] = useState(Math.max(1, document.lastPage));
  const [totalPages, setTotalPages] = useState(document.pageCount ?? 0);
  const [zoom, setZoom] = useState(1.0);

  // Password handling (never persisted)
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Search
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [activeHitIdx, setActiveHitIdx] = useState(0);

  // Sheets: outline | bookmarks | thumbnails | goto | note
  const [activeSheet, setActiveSheet] = useState<
    'none' | 'outline' | 'bookmarks' | 'thumbnails' | 'goto'
  >('none');
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>(() =>
    dbRepo.listBookmarks(document.id),
  );
  const [gotoInput, setGotoInput] = useState(String(document.lastPage));
  const [selectedText, setSelectedText] = useState<string | null>(null);

  // Thumbnails cache
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});

  // Annotations & Undo/Redo stacks
  const [annotations, setAnnotations] = useState<AnnotationRecord[]>(() =>
    dbRepo.listAnnotations(document.id),
  );
  const [redoStack, setRedoStack] = useState<AnnotationRecord[]>([]);
  const [activeTool, setActiveTool] = useState<'read' | AnnotationType>('read');
  const [annoBarOpen, setAnnoBarOpen] = useState(false);

  // Low-RAM Native Page mode for >40 MB unencrypted PDFs
  const effectiveWebLimit = lowMemoryMode
    ? 8 * 1024 * 1024
    : MAX_WEBVIEW_PDF_BYTES;
  const useNativePagedFallback = document.sizeBytes > effectiveWebLimit;
  const [nativePageImages, setNativePageImages] = useState<Record<number, string>>({});

  const html = useMemo(
    () =>
      buildPdfViewerHtml({
        initialTheme: readingTheme,
        initialScrollMode: pdfScrollMode,
        initialPage: document.lastPage,
      }),
    // Only build initial HTML once per document mount; live updates go via postMessage/inject
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [document.id],
  );

  const sendCommand = useCallback((cmd: Record<string, unknown>) => {
    const js = `window.__unfoldCmd && window.__unfoldCmd(${JSON.stringify(
      cmd,
    )}); true;`;
    webViewRef.current?.injectJavaScript(js);
  }, []);

  const loadPdfIntoWebView = useCallback(
    async (password?: string) => {
      try {
        setLoading(true);
        setErrorMsg(null);
        const b64 = await ReactNativeBlobUtil.fs.readFile(
          document.localPath,
          'base64',
        );
        sendCommand({type: 'loadPdf', base64: b64, password});
      } catch (err) {
        setLoading(false);
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to read PDF file.',
        );
      }
    },
    [document.localPath, sendCommand],
  );

  useEffect(() => {
    if (useNativePagedFallback) {
      unfoldNative.getPdfPageCount(document.localPath).then(count => {
        if (count && count > 0) {
          setTotalPages(count);
          setLoading(false);
          updateReadingProgress(document.id, currentPage, 0, count);
        } else {
          setLoading(false);
          setErrorMsg(
            'Large password-protected PDFs over 40 MB cannot be decrypted in low-RAM native mode.',
          );
        }
      });
      return;
    }
    if (webReady) {
      loadPdfIntoWebView();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webReady, useNativePagedFallback]);

  useEffect(() => {
    if (!webReady) {
      return;
    }
    sendCommand({type: 'setTheme', theme: readingTheme});
  }, [readingTheme, webReady, sendCommand]);

  useEffect(() => {
    if (!webReady) {
      return;
    }
    sendCommand({type: 'setScrollMode', mode: pdfScrollMode});
  }, [pdfScrollMode, webReady, sendCommand]);

  useEffect(() => {
    if (!webReady) {
      return;
    }
    sendCommand({type: 'setAnnotations', annotations});
  }, [annotations, webReady, sendCommand]);

  useEffect(() => {
    if (!webReady) {
      return;
    }
    sendCommand({
      type: 'setTool',
      tool: activeTool,
      color: activeTool === 'ink' ? '#0D6E59' : '#B7FFEB',
    });
  }, [activeTool, webReady, sendCommand]);

  const handleWebMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const msg = JSON.parse(event.nativeEvent.data) as {
          type: string;
          payload?: Record<string, unknown>;
        };
        const p = msg.payload ?? {};

        switch (msg.type) {
          case 'ready':
            setWebReady(true);
            break;
          case 'loaded': {
            const count = Number(p.pageCount ?? 0);
            setTotalPages(count);
            setOutline((p.outline as OutlineItem[]) ?? []);
            setLoading(false);
            setPasswordModalOpen(false);
            setPasswordError(null);
            updateReadingProgress(document.id, currentPage, 0, count);
            sendCommand({type: 'setAnnotations', annotations});
            break;
          }
          case 'pageChanged': {
            const page = Number(p.page ?? 1);
            setCurrentPage(page);
            updateReadingProgress(document.id, page, 0);
            break;
          }
          case 'passwordRequired': {
            setLoading(false);
            setPasswordError(
              p.code === 'INVALID_PASSWORD'
                ? 'Incorrect password. Please try again.'
                : null,
            );
            setPasswordModalOpen(true);
            break;
          }
          case 'error':
            setLoading(false);
            setErrorMsg(String(p.message ?? 'Could not render PDF.'));
            break;
          case 'searchResults': {
            const hits = (p.hits as SearchHit[]) ?? [];
            setSearchHits(hits);
            setActiveHitIdx(0);
            break;
          }
          case 'textSelected': {
            const txt = String(p.text ?? '').trim();
            if (txt.length > 0) {
              setSelectedText(txt);
            }
            break;
          }
          case 'zoomChanged':
            setZoom(Number(p.zoom ?? 1));
            break;
          case 'annotationCreated': {
            const now = Date.now();
            const ann: AnnotationRecord = {
              id: `ann_${now}_${Math.random().toString(36).slice(2, 6)}`,
              documentId: document.id,
              page: Number(p.page ?? currentPage),
              type: (p.type as AnnotationType) ?? 'highlight',
              color: String(p.color ?? '#B7FFEB'),
              rects: p.rects as AnnotationRecord['rects'],
              points: p.points as AnnotationRecord['points'],
              text:
                p.type === 'note'
                  ? `Note on page ${Number(p.page ?? currentPage)}`
                  : undefined,
              createdAt: now,
              updatedAt: now,
            };
            dbRepo.saveAnnotation(ann);
            setAnnotations(prev => [...prev, ann]);
            setRedoStack([]);
            break;
          }
        }
      } catch {
        // Ignore malformed bridge events
      }
    },
    [annotations, currentPage, document.id, sendCommand, updateReadingProgress],
  );

  const handleGoToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(totalPages || 1, page));
    setCurrentPage(clamped);
    updateReadingProgress(document.id, clamped, 0);
    if (!useNativePagedFallback) {
      sendCommand({type: 'goToPage', page: clamped});
    }
  };

  const handleUndoAnnotation = () => {
    if (annotations.length === 0) {
      return;
    }
    const last = annotations[annotations.length - 1];
    dbRepo.deleteAnnotation(last.id);
    setAnnotations(prev => prev.slice(0, -1));
    setRedoStack(prev => [...prev, last]);
  };

  const handleRedoAnnotation = () => {
    if (redoStack.length === 0) {
      return;
    }
    const restore = redoStack[redoStack.length - 1];
    dbRepo.saveAnnotation(restore);
    setRedoStack(prev => prev.slice(0, -1));
    setAnnotations(prev => [...prev, restore]);
  };

  const handleAddBookmark = () => {
    const exists = bookmarks.some(b => b.page === currentPage);
    if (exists) {
      const target = bookmarks.find(b => b.page === currentPage);
      if (target) {
        dbRepo.deleteBookmark(target.id);
        setBookmarks(dbRepo.listBookmarks(document.id));
      }
      return;
    }
    dbRepo.addBookmark({
      id: `bm_${Date.now()}`,
      documentId: document.id,
      page: currentPage,
      label: `Page ${currentPage}`,
      excerpt: document.name,
      createdAt: Date.now(),
    });
    setBookmarks(dbRepo.listBookmarks(document.id));
  };

  const loadThumbnails = useCallback(async () => {
    const limit = Math.min(totalPages, 24);
    for (let p = 1; p <= limit; p += 1) {
      if (thumbnails[p]) {
        continue;
      }
      const outPath = `${THUMBNAILS_DIR}/${document.id}_p${p}.png`;
      const res = await unfoldNative
        .renderPdfPageToPng(document.localPath, p - 1, 220, outPath)
        .catch(() => null);
      if (res) {
        setThumbnails(prev => ({...prev, [p]: `file://${res.path}`}));
      }
    }
  }, [document.id, document.localPath, thumbnails, totalPages]);

  const loadNativePage = useCallback(
    async (pageNum: number) => {
      if (nativePageImages[pageNum]) {
        return;
      }
      const outPath = `${THUMBNAILS_DIR}/${document.id}_hd_${pageNum}.png`;
      const res = await unfoldNative
        .renderPdfPageToPng(document.localPath, pageNum - 1, 1080, outPath)
        .catch(() => null);
      if (res) {
        setNativePageImages(prev => ({...prev, [pageNum]: `file://${res.path}`}));
      }
    },
    [document.id, document.localPath, nativePageImages],
  );

  const cycleReadingTheme = () => {
    const next =
      readingTheme === 'light'
        ? 'dark'
        : readingTheme === 'dark'
          ? 'sepia'
          : 'light';
    setReadingTheme(next);
  };

  const isBookmarked = bookmarks.some(b => b.page === currentPage);

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      {/* Top minimal toolbar */}
      {toolbarVisible ? (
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
            accessibilityLabel="Close reader"
            onPress={onClose}
            style={styles.iconBtn}>
            <ChevronLeft size={22} color={theme.colors.text} />
          </Pressable>

          <View style={styles.titleBlock}>
            <Text
              numberOfLines={1}
              style={[styles.docTitle, {color: theme.colors.text}]}>
              {document.name}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Page ${currentPage} of ${totalPages || '?'}. Tap to jump to page.`}
              onPress={() => {
                setGotoInput(String(currentPage));
                setActiveSheet('goto');
              }}>
              <Text style={[styles.pageSub, {color: theme.colors.textSecondary}]}>
                {totalPages > 0
                  ? `Page ${currentPage} of ${totalPages}`
                  : 'Loading document…'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search in PDF"
            onPress={() => setSearchOpen(s => !s)}
            style={styles.iconBtn}>
            <Search size={19} color={theme.colors.text} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isBookmarked ? 'Remove bookmark' : 'Bookmark current page'
            }
            onPress={handleAddBookmark}
            style={styles.iconBtn}>
            <Bookmark
              size={19}
              color={
                isBookmarked ? theme.colors.accentText : theme.colors.text
              }
              fill={isBookmarked ? theme.colors.accentText : 'none'}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Hide reader controls"
            onPress={() => setToolbarVisible(false)}
            style={styles.iconBtn}>
            <EyeOff size={19} color={theme.colors.textSecondary} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show reader controls"
          onPress={() => setToolbarVisible(true)}
          style={[
            styles.floatingReveal,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <Eye size={18} color={theme.colors.text} />
        </Pressable>
      )}

      {/* Inline Search Bar */}
      {searchOpen && toolbarVisible ? (
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <TextInput
            accessibilityLabel="Search text in PDF"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Find in document…"
            placeholderTextColor={theme.colors.textSecondary}
            returnKeyType="search"
            onSubmitEditing={() => sendCommand({type: 'search', query: searchQuery})}
            style={[
              styles.searchInput,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.border,
              },
            ]}
          />
          <ActionButton
            label="Find"
            variant="primary"
            onPress={() => sendCommand({type: 'search', query: searchQuery})}
            style={styles.findBtn}
          />
          {searchHits.length > 0 ? (
            <View style={styles.hitNav}>
              <Text style={[styles.hitCount, {color: theme.colors.textSecondary}]}>
                {activeHitIdx + 1}/{searchHits.length}
              </Text>
              <Pressable
                accessibilityLabel="Previous search result"
                onPress={() => {
                  const next =
                    (activeHitIdx - 1 + searchHits.length) % searchHits.length;
                  setActiveHitIdx(next);
                  handleGoToPage(searchHits[next].page);
                }}
                style={styles.iconBtn}>
                <ChevronLeft size={18} color={theme.colors.text} />
              </Pressable>
              <Pressable
                accessibilityLabel="Next search result"
                onPress={() => {
                  const next = (activeHitIdx + 1) % searchHits.length;
                  setActiveHitIdx(next);
                  handleGoToPage(searchHits[next].page);
                }}
                style={styles.iconBtn}>
                <ChevronRight size={18} color={theme.colors.text} />
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Text selection clipboard bar */}
      {selectedText ? (
        <View
          style={[
            styles.selectionBar,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text
            numberOfLines={1}
            style={[styles.selectionPreview, {color: theme.colors.text}]}>
            "{selectedText}"
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy selected text"
            onPress={async () => {
              await unfoldNative.copyToClipboard(selectedText);
              setSelectedText(null);
            }}
            style={styles.copyChip}>
            <Copy size={15} color={theme.colors.accentText} />
            <Text style={[styles.copyLabel, {color: theme.colors.accentText}]}>
              Copy
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss text selection"
            onPress={() => setSelectedText(null)}
            style={styles.iconBtn}>
            <X size={16} color={theme.colors.textSecondary} />
          </Pressable>
        </View>
      ) : null}

      {/* Main Reader Surface */}
      <View style={styles.readerBody}>
        {errorMsg ? (
          <View style={styles.centerState}>
            <FileText size={32} color={theme.colors.danger} />
            <Text style={[styles.errorTitle, {color: theme.colors.text}]}>
              Cannot display PDF
            </Text>
            <Text
              style={[styles.errorDesc, {color: theme.colors.textSecondary}]}>
              {errorMsg}
            </Text>
          </View>
        ) : useNativePagedFallback ? (
          <FlatList
            data={Array.from({length: totalPages}, (_, i) => i + 1)}
            keyExtractor={item => String(item)}
            windowSize={3}
            maxToRenderPerBatch={2}
            onViewableItemsChanged={({viewableItems}) => {
              const first = viewableItems[0]?.item as number | undefined;
              if (first) {
                setCurrentPage(first);
                updateReadingProgress(document.id, first, 0);
                loadNativePage(first);
                if (first < totalPages) {
                  loadNativePage(first + 1);
                }
              }
            }}
            renderItem={({item}) => (
              <View style={styles.nativePageCard}>
                {nativePageImages[item] ? (
                  <Image
                    source={{uri: nativePageImages[item]}}
                    style={styles.nativePageImg}
                    resizeMode="contain"
                  />
                ) : (
                  <View style={styles.nativePagePlaceholder}>
                    <ActivityIndicator color={theme.colors.accentText} />
                    <Text style={{color: theme.colors.textSecondary}}>
                      Rendering page {item}…
                    </Text>
                  </View>
                )}
              </View>
            )}
          />
        ) : (
          <WebView
            ref={webViewRef}
            source={{html, baseUrl: 'file:///android_asset/pdfjs/'}}
            originWhitelist={['file://*', 'about:blank']}
            javaScriptEnabled
            allowFileAccess
            allowUniversalAccessFromFileURLs={false}
            allowFileAccessFromFileURLs={false}
            mixedContentMode="never"
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={req =>
              req.url.startsWith('about:') || req.url.startsWith('file://')
            }
            onMessage={handleWebMessage}
            style={styles.webview}
          />
        )}

        {loading && !errorMsg ? (
          <View
            style={[
              styles.loadingOverlay,
              {backgroundColor: theme.colors.background},
            ]}>
            <ActivityIndicator size="large" color={theme.colors.accentText} />
            <Text style={[styles.loadingText, {color: theme.colors.textSecondary}]}>
              Opening PDF…
            </Text>
          </View>
        ) : null}
      </View>

      {/* Annotation Sub-toolbar */}
      {annoBarOpen && toolbarVisible ? (
        <View
          style={[
            styles.annoBar,
            {
              backgroundColor: theme.colors.surface,
              borderTopColor: theme.colors.border,
            },
          ]}>
          {(
            [
              {id: 'read', label: 'Read', Icon: FileText},
              {id: 'highlight', label: 'Highlight', Icon: Highlighter},
              {id: 'underline', label: 'Underline', Icon: Underline},
              {id: 'ink', label: 'Draw', Icon: PenTool},
              {id: 'note', label: 'Note', Icon: MessageSquarePlus},
            ] as const
          ).map(({id, label, Icon}) => {
            const active = activeTool === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{selected: active}}
                onPress={() => setActiveTool(id)}
                style={[
                  styles.annoToolBtn,
                  active && {backgroundColor: theme.colors.accentTint},
                ]}>
                <Icon
                  size={17}
                  color={
                    active ? theme.colors.accentText : theme.colors.textSecondary
                  }
                />
                <Text
                  style={[
                    styles.annoLabel,
                    {
                      color: active
                        ? theme.colors.accentText
                        : theme.colors.textSecondary,
                    },
                  ]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo annotation"
            onPress={handleUndoAnnotation}
            style={styles.iconBtn}>
            <Undo2
              size={17}
              color={
                annotations.length > 0
                  ? theme.colors.text
                  : theme.colors.textSecondary
              }
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Redo annotation"
            onPress={handleRedoAnnotation}
            style={styles.iconBtn}>
            <Redo2
              size={17}
              color={
                redoStack.length > 0
                  ? theme.colors.text
                  : theme.colors.textSecondary
              }
            />
          </Pressable>
        </View>
      ) : null}

      {/* Bottom minimal action bar */}
      {toolbarVisible ? (
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: theme.colors.surface,
              borderTopColor: theme.colors.border,
            },
          ]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pages and thumbnails"
            onPress={() => {
              setActiveSheet('thumbnails');
              loadThumbnails();
            }}
            style={styles.iconBtn}>
            <Layers size={19} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Outline and bookmarks"
            onPress={() => setActiveSheet('outline')}
            style={styles.iconBtn}>
            <List size={19} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle annotations"
            onPress={() => setAnnoBarOpen(v => !v)}
            style={styles.iconBtn}>
            <PenTool
              size={19}
              color={annoBarOpen ? theme.colors.accentText : theme.colors.text}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Switch reading theme, current ${readingTheme}`}
            onPress={cycleReadingTheme}
            style={styles.iconBtn}>
            <Sun size={19} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Switch reading mode, current ${pdfScrollMode}`}
            onPress={() =>
              setPdfScrollMode(
                pdfScrollMode === 'vertical'
                  ? 'horizontal'
                  : pdfScrollMode === 'horizontal'
                    ? 'single'
                    : 'vertical',
              )
            }
            style={styles.modePill}>
            <Text style={[styles.modeText, {color: theme.colors.text}]}>
              {pdfScrollMode === 'vertical'
                ? 'VERT'
                : pdfScrollMode === 'horizontal'
                  ? 'HORIZ'
                  : 'SINGLE'}
            </Text>
          </Pressable>
          {pdfScrollMode === 'single' ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous page"
                disabled={currentPage <= 1}
                onPress={() => handleGoToPage(currentPage - 1)}
                style={styles.iconBtn}>
                <ChevronLeft
                  size={18}
                  color={
                    currentPage <= 1
                      ? theme.colors.textSecondary
                      : theme.colors.text
                  }
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next page"
                disabled={totalPages > 0 && currentPage >= totalPages}
                onPress={() => handleGoToPage(currentPage + 1)}
                style={styles.iconBtn}>
                <ChevronRight
                  size={18}
                  color={
                    totalPages > 0 && currentPage >= totalPages
                      ? theme.colors.textSecondary
                      : theme.colors.text
                  }
                />
              </Pressable>
            </>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Rotate page 90 degrees"
            onPress={() => sendCommand({type: 'rotate'})}
            style={styles.iconBtn}>
            <RotateCw size={18} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom out"
            onPress={() => {
              const next = Math.max(0.75, Number((zoom - 0.25).toFixed(2)));
              setZoom(next);
              sendCommand({type: 'setZoom', zoom: next});
            }}
            style={styles.iconBtn}>
            <ZoomOut size={18} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zoom in"
            onPress={() => {
              const next = Math.min(3.0, Number((zoom + 0.25).toFixed(2)));
              setZoom(next);
              sendCommand({type: 'setZoom', zoom: next});
            }}
            style={styles.iconBtn}>
            <ZoomIn size={18} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Print PDF"
            onPress={() =>
              unfoldNative
                .printPdf(document.localPath, document.name)
                .catch(err =>
                  Alert.alert(
                    'Print failed',
                    err instanceof Error ? err.message : 'Unable to print.',
                  ),
                )
            }
            style={styles.iconBtn}>
            <Printer size={18} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share PDF"
            onPress={() => shareDocument(document).catch(() => {})}
            style={styles.iconBtn}>
            <Share2 size={18} color={theme.colors.text} />
          </Pressable>
        </View>
      ) : null}

      {/* Password Modal */}
      <PasswordModal
        visible={passwordModalOpen}
        title="Password-protected PDF"
        description={`Enter the password to open "${document.name}". Passwords are never saved.`}
        errorText={passwordError}
        onCancel={() => {
          setPasswordModalOpen(false);
          onClose();
        }}
        onSubmit={pwd => {
          setPasswordModalOpen(false);
          loadPdfIntoWebView(pwd);
        }}
      />

      {/* Go-To-Page / Outline / Bookmarks / Thumbnails Modal */}
      <Modal
        visible={activeSheet !== 'none'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet('none')}>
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
                {activeSheet === 'goto'
                  ? 'Go to page'
                  : activeSheet === 'thumbnails'
                    ? 'Page thumbnails'
                    : 'Contents & bookmarks'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close sheet"
                onPress={() => setActiveSheet('none')}
                style={styles.iconBtn}>
                <X size={20} color={theme.colors.text} />
              </Pressable>
            </View>

            {activeSheet === 'goto' ? (
              <View style={styles.gotoBox}>
                <TextInput
                  accessibilityLabel="Page number"
                  keyboardType="number-pad"
                  value={gotoInput}
                  onChangeText={setGotoInput}
                  placeholder={`1 - ${totalPages}`}
                  placeholderTextColor={theme.colors.textSecondary}
                  style={[
                    styles.gotoInput,
                    {
                      color: theme.colors.text,
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.background,
                    },
                  ]}
                />
                <ActionButton
                  label="Jump"
                  onPress={() => {
                    const p = parseInt(gotoInput, 10);
                    if (!Number.isNaN(p)) {
                      handleGoToPage(p);
                    }
                    setActiveSheet('none');
                  }}
                />
              </View>
            ) : null}

            {activeSheet === 'thumbnails' ? (
              <ScrollView contentContainerStyle={styles.thumbGrid}>
                {Array.from(
                  {length: Math.min(totalPages, 24)},
                  (_, idx) => idx + 1,
                ).map(p => (
                  <Pressable
                    key={p}
                    accessibilityRole="button"
                    accessibilityLabel={`Go to page ${p}`}
                    onPress={() => {
                      handleGoToPage(p);
                      setActiveSheet('none');
                    }}
                    style={[
                      styles.thumbCard,
                      {
                        borderColor:
                          p === currentPage
                            ? theme.colors.accentText
                            : theme.colors.border,
                      },
                    ]}>
                    {thumbnails[p] ? (
                      <Image
                        source={{uri: thumbnails[p]}}
                        style={styles.thumbImg}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.thumbEmpty}>
                        <Text style={{color: theme.colors.textSecondary}}>
                          {p}
                        </Text>
                      </View>
                    )}
                    <Text
                      style={[
                        styles.thumbPageNum,
                        {color: theme.colors.text},
                      ]}>
                      {p}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}

            {activeSheet === 'outline' ? (
              <ScrollView style={styles.outlineScroll}>
                <Text
                  style={[
                    styles.sectionLabel,
                    {color: theme.colors.textSecondary},
                  ]}>
                  BOOKMARKS ({bookmarks.length})
                </Text>
                {bookmarks.length === 0 ? (
                  <Text
                    style={[
                      styles.emptyNote,
                      {color: theme.colors.textSecondary},
                    ]}>
                    No bookmarks yet.
                  </Text>
                ) : (
                  bookmarks.map(bm => (
                    <Pressable
                      key={bm.id}
                      onPress={() => {
                        handleGoToPage(bm.page);
                        setActiveSheet('none');
                      }}
                      style={[
                        styles.outlineItem,
                        {borderBottomColor: theme.colors.border},
                      ]}>
                      <Text style={{color: theme.colors.text}}>{bm.label}</Text>
                      <Text style={{color: theme.colors.accentText}}>
                        p. {bm.page}
                      </Text>
                    </Pressable>
                  ))
                )}

                <Text
                  style={[
                    styles.sectionLabel,
                    {color: theme.colors.textSecondary, marginTop: SPACING.md},
                  ]}>
                  TABLE OF CONTENTS ({outline.length})
                </Text>
                {outline.length === 0 ? (
                  <Text
                    style={[
                      styles.emptyNote,
                      {color: theme.colors.textSecondary},
                    ]}>
                    No outline embedded in this PDF.
                  </Text>
                ) : (
                  outline.map(item => (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        handleGoToPage(item.page);
                        setActiveSheet('none');
                      }}
                      style={[
                        styles.outlineItem,
                        {borderBottomColor: theme.colors.border},
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={[styles.outlineTitleText, {color: theme.colors.text}]}>
                        {item.title}
                      </Text>
                      <Text style={{color: theme.colors.accentText}}>
                        p. {item.page}
                      </Text>
                    </Pressable>
                  ))
                )}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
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
  titleBlock: {
    flex: 1,
    paddingHorizontal: SPACING.xs,
  },
  docTitle: {
    ...TYPOGRAPHY.bodyStrong,
  },
  pageSub: {
    ...TYPOGRAPHY.caption,
  },
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingReveal: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 20,
    width: TOUCH_TARGET.min,
    height: TOUCH_TARGET.min,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.xs,
    gap: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  findBtn: {
    minHeight: 42,
    paddingHorizontal: SPACING.sm,
  },
  hitNav: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  hitCount: {
    ...TYPOGRAPHY.caption,
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: SPACING.xs,
  },
  selectionPreview: {
    flex: 1,
    ...TYPOGRAPHY.caption,
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 6,
  },
  copyLabel: {
    ...TYPOGRAPHY.caption,
    fontWeight: '600',
  },
  readerBody: {
    flex: 1,
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  loadingText: {
    ...TYPOGRAPHY.body,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
    gap: SPACING.xs,
  },
  errorTitle: {
    ...TYPOGRAPHY.h2,
  },
  errorDesc: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
  },
  annoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 4,
    paddingHorizontal: SPACING.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  annoToolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 8,
    borderRadius: RADIUS.xs,
  },
  annoLabel: {
    ...TYPOGRAPHY.micro,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  modePill: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADIUS.xs,
  },
  modeText: {
    ...TYPOGRAPHY.micro,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 17, 20, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '72%',
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderTopWidth: 1,
    padding: SPACING.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  sheetTitle: {
    ...TYPOGRAPHY.h2,
  },
  gotoBox: {
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingBottom: SPACING.md,
  },
  gotoInput: {
    flex: 1,
    minHeight: TOUCH_TARGET.min,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  thumbGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    paddingBottom: SPACING.lg,
  },
  thumbCard: {
    width: '30%',
    aspectRatio: 0.72,
    borderWidth: 1.5,
    borderRadius: RADIUS.xs,
    overflow: 'hidden',
    alignItems: 'center',
  },
  thumbImg: {
    width: '100%',
    flex: 1,
  },
  thumbEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbPageNum: {
    ...TYPOGRAPHY.micro,
    paddingVertical: 2,
  },
  outlineScroll: {
    maxHeight: 360,
  },
  sectionLabel: {
    ...TYPOGRAPHY.micro,
    marginBottom: SPACING.xs,
  },
  emptyNote: {
    ...TYPOGRAPHY.caption,
    paddingVertical: SPACING.xs,
  },
  outlineItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  outlineTitleText: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  nativePageCard: {
    height: 540,
    margin: SPACING.sm,
    backgroundColor: PALETTE.softWhiteSurface,
    borderRadius: RADIUS.xs,
    overflow: 'hidden',
  },
  nativePageImg: {
    width: '100%',
    height: '100%',
  },
  nativePagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
});
