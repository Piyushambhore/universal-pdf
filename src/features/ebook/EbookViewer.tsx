import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import WebView from 'react-native-webview';
import {
  ChevronLeft,
  ChevronRight,
  List,
  Minus,
  Plus,
  Share2,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseEpubBytes,
  parseFb2Bytes,
  parseMobiBytes,
  type ParsedEbook,
} from '../../document-engine/renderers/ebookParser';
import {shareDocument} from '../../services/fileService';
import {unfoldNative} from '../../services/nativeBridge';
import type {DocumentRecord} from '../../types/document';

interface EbookViewerProps {
  document: DocumentRecord;
  onClose: () => void;
}

export function EbookViewer({
  document,
  onClose,
}: EbookViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const readingTheme = useAppStore(s => s.readingTheme);
  const setReadingTheme = useAppStore(s => s.setReadingTheme);
  const reflowFontSize = useAppStore(s => s.reflowFontSize);
  const setReflowFontSize = useAppStore(s => s.setReflowFontSize);
  const updateReadingProgress = useAppStore(s => s.updateReadingProgress);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [book, setBook] = useState<ParsedEbook | null>(null);
  const [chapterIdx, setChapterIdx] = useState(
    Math.max(0, document.lastPage - 1),
  );
  const [tocOpen, setTocOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const bytes = await readFileAsUint8(document.localPath);
        let parsed: ParsedEbook;
        if (document.formatId === 'epub') {
          parsed = parseEpubBytes(bytes);
        } else if (document.formatId === 'fb2') {
          parsed = parseFb2Bytes(bytes);
        } else {
          parsed = parseMobiBytes(bytes);
        }
        if (active) {
          setBook(parsed);
          const safeIdx = Math.min(
            Math.max(0, document.lastPage - 1),
            Math.max(0, parsed.chapters.length - 1),
          );
          setChapterIdx(safeIdx);
          updateReadingProgress(
            document.id,
            safeIdx + 1,
            0,
            parsed.chapters.length,
          );
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to open e-book.',
          );
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      unfoldNative.stopSpeaking().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document.id, document.localPath, document.formatId]);

  const chapter = book?.chapters[chapterIdx] ?? null;

  const chapterHtml = useMemo(() => {
    if (!chapter) {
      return '';
    }
    const bg =
      readingTheme === 'dark'
        ? '#101114'
        : readingTheme === 'sepia'
          ? '#F4ECD8'
          : '#F5F5F0';
    const fg =
      readingTheme === 'dark'
        ? '#F5F5F0'
        : readingTheme === 'sepia'
          ? '#3B2E1E'
          : '#101114';

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none';"><style>body{margin:0;padding:20px 18px 60px;background:${bg};color:${fg};font-family:Georgia,serif;font-size:${reflowFontSize}px;line-height:1.68;word-break:break-word;}h1,h2,h3{font-family:-apple-system,sans-serif;line-height:1.3;}img{max-width:100%;height:auto;}</style></head><body>${chapter.html}</body></html>`;
  }, [chapter, readingTheme, reflowFontSize]);

  const selectChapter = (idx: number) => {
    if (!book) {
      return;
    }
    const clamped = Math.max(0, Math.min(book.chapters.length - 1, idx));
    setChapterIdx(clamped);
    updateReadingProgress(
      document.id,
      clamped + 1,
      0,
      book.chapters.length,
    );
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
          onPress={onClose}
          style={styles.iconBtn}>
          <ChevronLeft size={22} color={theme.colors.text} />
        </Pressable>
        <View style={styles.titleWrap}>
          <Text
            numberOfLines={1}
            style={[styles.title, {color: theme.colors.text}]}>
            {book?.title || document.name}
          </Text>
          <Text
            numberOfLines={1}
            style={[styles.subtitle, {color: theme.colors.textSecondary}]}>
            {chapter
              ? `${chapter.title} (${chapterIdx + 1}/${book?.chapters.length ?? 1})`
              : 'Loading…'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Table of contents"
          onPress={() => setTocOpen(true)}
          style={styles.iconBtn}>
          <List size={19} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={speaking ? 'Stop reading aloud' : 'Read chapter aloud'}
          onPress={async () => {
            if (speaking) {
              await unfoldNative.stopSpeaking();
              setSpeaking(false);
            } else if (chapter?.plainText) {
              setSpeaking(true);
              await unfoldNative.speakText(chapter.plainText).catch(() => {});
            }
          }}
          style={styles.iconBtn}>
          {speaking ? (
            <VolumeX size={19} color={theme.colors.accentText} />
          ) : (
            <Volume2 size={19} color={theme.colors.text} />
          )}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share e-book"
          onPress={() => shareDocument(document).catch(() => {})}
          style={styles.iconBtn}>
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>

      {book?.warnings.length ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.bannerText, {color: theme.colors.warning}]}>
            {book.warnings[0]}
          </Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={theme.colors.accentText} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.errorText, {color: theme.colors.danger}]}>
            {error}
          </Text>
        </View>
      ) : (
        <WebView
          source={{html: chapterHtml}}
          originWhitelist={['about:blank', 'data:*']}
          javaScriptEnabled={false}
          allowFileAccess={false}
          mixedContentMode="never"
          onShouldStartLoadWithRequest={req => req.url.startsWith('about:')}
          style={styles.webview}
        />
      )}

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
          accessibilityLabel="Previous chapter"
          disabled={chapterIdx === 0}
          onPress={() => selectChapter(chapterIdx - 1)}
          style={styles.iconBtn}>
          <ChevronLeft
            size={20}
            color={chapterIdx === 0 ? theme.colors.textSecondary : theme.colors.text}
          />
        </Pressable>

        <View style={styles.fontRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease reading size"
            onPress={() => setReflowFontSize(reflowFontSize - 2)}
            style={styles.iconBtn}>
            <Minus size={18} color={theme.colors.text} />
          </Pressable>
          <Text style={[styles.fontLabel, {color: theme.colors.text}]}>
            {reflowFontSize} pt
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase reading size"
            onPress={() => setReflowFontSize(reflowFontSize + 2)}
            style={styles.iconBtn}>
            <Plus size={18} color={theme.colors.text} />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Cycle theme, current ${readingTheme}`}
          onPress={() =>
            setReadingTheme(
              readingTheme === 'light'
                ? 'dark'
                : readingTheme === 'dark'
                  ? 'sepia'
                  : 'light',
            )
          }
          style={styles.iconBtn}>
          <Sun size={18} color={theme.colors.text} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next chapter"
          disabled={!book || chapterIdx >= book.chapters.length - 1}
          onPress={() => selectChapter(chapterIdx + 1)}
          style={styles.iconBtn}>
          <ChevronRight
            size={20}
            color={
              !book || chapterIdx >= book.chapters.length - 1
                ? theme.colors.textSecondary
                : theme.colors.text
            }
          />
        </Pressable>
      </View>

      <Modal
        visible={tocOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTocOpen(false)}>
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
                Chapters ({book?.chapters.length ?? 0})
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close chapters"
                onPress={() => setTocOpen(false)}
                style={styles.iconBtn}>
                <X size={20} color={theme.colors.text} />
              </Pressable>
            </View>
            <ScrollView>
              {(book?.chapters ?? []).map((ch, idx) => (
                <Pressable
                  key={ch.id}
                  onPress={() => {
                    selectChapter(idx);
                    setTocOpen(false);
                  }}
                  style={[
                    styles.tocRow,
                    {borderBottomColor: theme.colors.border},
                  ]}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color:
                        idx === chapterIdx
                          ? theme.colors.accentText
                          : theme.colors.text,
                      fontWeight: idx === chapterIdx ? '700' : '400',
                    }}>
                    {idx + 1}. {ch.title}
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
  topBar: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleWrap: {flex: 1, paddingHorizontal: SPACING.xs},
  title: {...TYPOGRAPHY.bodyStrong},
  subtitle: {...TYPOGRAPHY.caption},
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  banner: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerText: {...TYPOGRAPHY.caption},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg},
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  webview: {flex: 1, backgroundColor: 'transparent'},
  bottomBar: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  fontRow: {flexDirection: 'row', alignItems: 'center'},
  fontLabel: {...TYPOGRAPHY.caption, minWidth: 44, textAlign: 'center'},
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16,17,20,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '70%',
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderTopWidth: 1,
    padding: SPACING.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  sheetTitle: {...TYPOGRAPHY.h2},
  tocRow: {
    paddingVertical: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
