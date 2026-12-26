import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ChevronLeft,
  Maximize2,
  Minimize2,
  Share2,
  StickyNote,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseOdpBytes,
  parsePptxBytes,
  type ParsedPresentation,
  type ParsedSlide,
} from '../../document-engine/renderers/presentationParser';
import {parseLegacyOleTextBytes} from '../../document-engine/renderers/wordParser';
import {shareDocument} from '../../services/fileService';
import type {DocumentRecord} from '../../types/document';

interface PresentationViewerProps {
  document: DocumentRecord;
  onClose: () => void;
}

export function PresentationViewer({
  document,
  onClose,
}: PresentationViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const pagerRef = useRef<FlatList<ParsedSlide>>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [presentation, setPresentation] = useState<ParsedPresentation | null>(
    null,
  );
  const [currentIdx, setCurrentIdx] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(
    Dimensions.get('window').width,
  );

  useEffect(() => {
    const sub = Dimensions.addEventListener(
      'change',
      ({window}: {window: {width: number}}) => {
        setViewportWidth(window.width);
      },
    );
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const bytes = await readFileAsUint8(document.localPath);
        let parsed: ParsedPresentation;
        if (document.formatId === 'pptx' || document.formatId === 'ppsx') {
          parsed = parsePptxBytes(bytes);
        } else if (document.formatId === 'odp') {
          parsed = parseOdpBytes(bytes);
        } else {
          const legacy = parseLegacyOleTextBytes(
            bytes,
            document.formatId.toUpperCase(),
          );
          parsed = {
            slides: [
              {
                slideNumber: 1,
                title: document.name,
                textBlocks: legacy.blocks.map(b => b.text ?? '').filter(Boolean),
                tables: [],
                imageDataUris: [],
                notes: '',
              },
            ],
            warnings: legacy.warnings,
          };
        }
        if (active) {
          setPresentation(parsed);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to parse presentation.',
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [document.formatId, document.localPath, document.name]);

  const currentSlide = presentation?.slides[currentIdx] ?? null;

  const jumpToSlide = (idx: number) => {
    setCurrentIdx(idx);
    pagerRef.current?.scrollToIndex({index: idx, animated: true});
  };

  return (
    <View style={[styles.root, {backgroundColor: theme.colors.background}]}>
      {!fullscreen ? (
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
              {document.name}
            </Text>
            <Text style={[styles.subtitle, {color: theme.colors.textSecondary}]}>
              {presentation
                ? `Slide ${currentIdx + 1} of ${presentation.slides.length}`
                : 'Loading…'}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle speaker notes"
            onPress={() => setShowNotes(v => !v)}
            style={styles.iconBtn}>
            <StickyNote
              size={19}
              color={
                showNotes ? theme.colors.accentText : theme.colors.text
              }
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Enter full screen presentation mode"
            onPress={() => setFullscreen(true)}
            style={styles.iconBtn}>
            <Maximize2 size={18} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share presentation"
            onPress={() => shareDocument(document).catch(() => {})}
            style={styles.iconBtn}>
            <Share2 size={18} color={theme.colors.text} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Exit full screen presentation mode"
          onPress={() => setFullscreen(false)}
          style={[
            styles.exitFullBtn,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}>
          <Minimize2 size={18} color={theme.colors.text} />
        </Pressable>
      )}

      {!fullscreen && presentation?.warnings.length ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.bannerText, {color: theme.colors.warning}]}>
            {presentation.warnings[0]}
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
      ) : presentation ? (
        <>
          <FlatList
            ref={pagerRef}
            data={presentation.slides}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={item => String(item.slideNumber)}
            onMomentumScrollEnd={ev => {
              const idx = Math.round(
                ev.nativeEvent.contentOffset.x / Math.max(1, viewportWidth),
              );
              setCurrentIdx(
                Math.max(0, Math.min(presentation.slides.length - 1, idx)),
              );
            }}
            renderItem={({item}) => (
              <ScrollView
                style={{width: viewportWidth}}
                contentContainerStyle={styles.slideContainer}
                maximumZoomScale={3}
                minimumZoomScale={1}>
                <View
                  style={[
                    styles.slideCard,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.slideNumTag,
                      {color: theme.colors.accentText},
                    ]}>
                    SLIDE {item.slideNumber}
                  </Text>
                  <Text style={[styles.slideTitle, {color: theme.colors.text}]}>
                    {item.title}
                  </Text>

                  {item.imageDataUris.map((uri, idx) => (
                    <Image
                      key={idx}
                      source={{uri}}
                      style={styles.slideImage}
                      resizeMode="contain"
                    />
                  ))}

                  {item.textBlocks.map((txt, idx) => (
                    <Text
                      key={idx}
                      selectable
                      style={[styles.slideBody, {color: theme.colors.text}]}>
                      • {txt}
                    </Text>
                  ))}
                </View>
              </ScrollView>
            )}
          />

          {showNotes && currentSlide ? (
            <View
              style={[
                styles.notesBox,
                {
                  backgroundColor: theme.colors.surface,
                  borderTopColor: theme.colors.border,
                },
              ]}>
              <Text
                style={[styles.notesHeading, {color: theme.colors.accentText}]}>
                SPEAKER NOTES
              </Text>
              <ScrollView style={styles.notesScroll}>
                <Text style={[styles.notesText, {color: theme.colors.text}]}>
                  {currentSlide.notes || 'No speaker notes for this slide.'}
                </Text>
              </ScrollView>
            </View>
          ) : null}

          {!fullscreen ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={[
                styles.thumbStrip,
                {
                  backgroundColor: theme.colors.surface,
                  borderTopColor: theme.colors.border,
                },
              ]}
              contentContainerStyle={styles.thumbStripContent}>
              {presentation.slides.map((s, idx) => {
                const active = idx === currentIdx;
                return (
                  <Pressable
                    key={s.slideNumber}
                    accessibilityRole="button"
                    accessibilityLabel={`Slide ${s.slideNumber}: ${s.title}`}
                    onPress={() => jumpToSlide(idx)}
                    style={[
                      styles.thumbPill,
                      {
                        backgroundColor: active
                          ? theme.colors.accentTint
                          : theme.colors.background,
                        borderColor: active
                          ? theme.colors.accentText
                          : theme.colors.border,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.thumbText,
                        {
                          color: active
                            ? theme.colors.accentText
                            : theme.colors.text,
                        },
                      ]}>
                      {s.slideNumber}. {s.title}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </>
      ) : null}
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
  exitFullBtn: {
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
  banner: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerText: {...TYPOGRAPHY.caption},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg},
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  slideContainer: {
    padding: SPACING.md,
    flexGrow: 1,
    justifyContent: 'center',
  },
  slideCard: {
    borderRadius: RADIUS.md,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.sm,
    minHeight: 280,
  },
  slideNumTag: {...TYPOGRAPHY.micro},
  slideTitle: {...TYPOGRAPHY.h1},
  slideImage: {
    width: '100%',
    height: 220,
    borderRadius: RADIUS.xs,
  },
  slideBody: {...TYPOGRAPHY.body},
  notesBox: {
    maxHeight: 140,
    padding: SPACING.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  notesHeading: {...TYPOGRAPHY.micro, marginBottom: 4},
  notesScroll: {maxHeight: 96},
  notesText: {...TYPOGRAPHY.caption},
  thumbStrip: {
    maxHeight: 56,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  thumbStripContent: {
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    gap: SPACING.xs,
  },
  thumbPill: {
    maxWidth: 160,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 8,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
  },
  thumbText: {...TYPOGRAPHY.caption, fontWeight: '600'},
});
