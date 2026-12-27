import React, {useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  Edit3,
  FileText,
  Maximize2,
  Minimize2,
  Plus,
  Save,
  Share2,
  StickyNote,
  Trash2,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseOdpBytes,
  parsePptxBytes,
  type ParsedPresentation,
  type ParsedSlide,
} from '../../document-engine/renderers/presentationParser';
import {parseLegacyOleTextBytes} from '../../document-engine/renderers/wordParser';
import {buildPptxBytes} from '../../document-engine/converters/ooxmlWriters';
import {presentationToPdfBytes} from '../../document-engine/converters/pdfTools';
import {createNewDocumentFile, shareDocument} from '../../services/fileService';
import {ActionButton} from '../../components/ActionButton';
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
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const pagerRef = useRef<FlatList<ParsedSlide>>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [presentation, setPresentation] = useState<ParsedPresentation | null>(
    null,
  );
  const [currentIdx, setCurrentIdx] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [bodyDraft, setBodyDraft] = useState('');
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
                elements: [],
                aspectRatio: 16 / 9,
                notes: '',
              },
            ],
            warnings: legacy.warnings,
          };
        }
        if (active) {
          setPresentation(parsed);
          if (parsed.slides[0]) {
            setTitleDraft(parsed.slides[0].title);
            setBodyDraft(parsed.slides[0].textBlocks.join('\n'));
          }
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

  const syncDraftsForIndex = (slides: ParsedSlide[], idx: number) => {
    const s = slides[idx];
    if (s) {
      setTitleDraft(s.title);
      setBodyDraft(s.textBlocks.join('\n'));
    }
  };

  const jumpToSlide = (idx: number) => {
    if (!presentation) return;
    setCurrentIdx(idx);
    syncDraftsForIndex(presentation.slides, idx);
    pagerRef.current?.scrollToIndex({index: idx, animated: true});
  };

  const applySlideEdits = () => {
    if (!presentation || !currentSlide) return;
    const updatedSlides = presentation.slides.map((s, i) =>
      i === currentIdx
        ? {
            ...s,
            title: titleDraft.trim() || `Slide ${i + 1}`,
            textBlocks: bodyDraft
              .split('\n')
              .map(l => l.trim())
              .filter(Boolean),
            elements: [],
          }
        : s,
    );
    setPresentation({...presentation, slides: updatedSlides});
    Alert.alert('Slide updated', `Applied edits to Slide ${currentIdx + 1}.`);
  };

  const addSlide = () => {
    if (!presentation) return;
    const nextNum = presentation.slides.length + 1;
    const newSlide: ParsedSlide = {
      slideNumber: nextNum,
      title: `Slide ${nextNum}`,
      textBlocks: ['Add bullet point'],
      tables: [],
      imageDataUris: [],
      elements: [],
      aspectRatio: 16 / 9,
      notes: '',
    };
    const nextSlides = [...presentation.slides, newSlide];
    setPresentation({...presentation, slides: nextSlides});
    const newIdx = nextSlides.length - 1;
    setCurrentIdx(newIdx);
    syncDraftsForIndex(nextSlides, newIdx);
  };

  const deleteCurrentSlide = () => {
    if (!presentation || presentation.slides.length <= 1) {
      Alert.alert('Cannot delete', 'A presentation must have at least 1 slide.');
      return;
    }
    const nextSlides = presentation.slides
      .filter((_, i) => i !== currentIdx)
      .map((s, idx) => ({...s, slideNumber: idx + 1}));
    const nextIdx = Math.min(currentIdx, nextSlides.length - 1);
    setPresentation({...presentation, slides: nextSlides});
    setCurrentIdx(nextIdx);
    syncDraftsForIndex(nextSlides, nextIdx);
  };

  const moveCurrentSlide = (delta: -1 | 1) => {
    if (!presentation) return;
    const target = currentIdx + delta;
    if (target < 0 || target >= presentation.slides.length) return;
    const copy = [...presentation.slides];
    const [moved] = copy.splice(currentIdx, 1);
    copy.splice(target, 0, moved);
    const renumbered = copy.map((s, idx) => ({...s, slideNumber: idx + 1}));
    setPresentation({...presentation, slides: renumbered});
    setCurrentIdx(target);
    syncDraftsForIndex(renumbered, target);
  };

  const exportDeck = async (asPdf: boolean) => {
    if (!presentation) return;
    const base = document.name.replace(/\.[^.]+$/, '');
    if (asPdf) {
      const bytes = await presentationToPdfBytes(presentation, base);
      const created = await createNewDocumentFile(
        `${base}_exported.pdf`,
        bytes,
        'application/pdf',
      );
      upsertDocument(created);
      Alert.alert('Exported PDF', `Saved "${created.name}" to library.`);
    } else {
      const bytes = buildPptxBytes(presentation.slides);
      const created = await createNewDocumentFile(
        `${base}_edited.pptx`,
        bytes,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      );
      upsertDocument(created);
      Alert.alert('Saved PPTX', `Saved "${created.name}" to library.`);
    }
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
            accessibilityLabel="Edit slides"
            onPress={() => setEditMode(v => !v)}
            style={styles.iconBtn}>
            <Edit3
              size={18}
              color={editMode ? theme.colors.accentText : theme.colors.text}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle speaker notes"
            onPress={() => setShowNotes(v => !v)}
            style={styles.iconBtn}>
            <StickyNote
              size={19}
              color={showNotes ? theme.colors.accentText : theme.colors.text}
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

      {!fullscreen && editMode && presentation ? (
        <View
          style={[
            styles.editBar,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Pressable onPress={addSlide} style={styles.editChip}>
            <Plus size={15} color={theme.colors.accentText} />
            <Text style={{color: theme.colors.text}}>Slide</Text>
          </Pressable>
          <Pressable onPress={() => moveCurrentSlide(-1)} style={styles.iconBtn}>
            <ArrowLeft size={16} color={theme.colors.text} />
          </Pressable>
          <Pressable onPress={() => moveCurrentSlide(1)} style={styles.iconBtn}>
            <ArrowRight size={16} color={theme.colors.text} />
          </Pressable>
          <Pressable onPress={deleteCurrentSlide} style={styles.iconBtn}>
            <Trash2 size={16} color={theme.colors.danger} />
          </Pressable>
          <Pressable onPress={() => exportDeck(false)} style={styles.editChip}>
            <Save size={14} color={theme.colors.accentText} />
            <Text style={{color: theme.colors.accentText}}>PPTX</Text>
          </Pressable>
          <Pressable onPress={() => exportDeck(true)} style={styles.editChip}>
            <FileText size={14} color={theme.colors.accentText} />
            <Text style={{color: theme.colors.accentText}}>PDF</Text>
          </Pressable>
        </View>
      ) : null}

      {!fullscreen && !editMode && presentation?.warnings.length ? (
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
      ) : editMode && currentSlide ? (
        <ScrollView contentContainerStyle={styles.editorBody}>
          <Text style={[styles.editorLabel, {color: theme.colors.textSecondary}]}>
            SLIDE {currentIdx + 1} TITLE
          </Text>
          <TextInput
            value={titleDraft}
            onChangeText={setTitleDraft}
            style={[
              styles.editorInput,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          />
          <Text style={[styles.editorLabel, {color: theme.colors.textSecondary}]}>
            BULLET POINTS (ONE PER LINE)
          </Text>
          <TextInput
            multiline
            value={bodyDraft}
            onChangeText={setBodyDraft}
            style={[
              styles.editorArea,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
              },
            ]}
          />
          <ActionButton label="Apply Slide Changes" onPress={applySlideEdits} />
        </ScrollView>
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
              const clamped = Math.max(
                0,
                Math.min(presentation.slides.length - 1, idx),
              );
              setCurrentIdx(clamped);
              syncDraftsForIndex(presentation.slides, clamped);
            }}
            renderItem={({item}) => {
              const canvasW = Math.max(260, viewportWidth - SPACING.md * 2);
              const canvasH = Math.round(
                canvasW / Math.max(0.8, item.aspectRatio || 16 / 9),
              );
              const hasPositioned = item.elements.length > 0;
              const slideBg = item.backgroundColor ?? '#FFFFFF';

              return (
                <ScrollView
                  style={{width: viewportWidth}}
                  contentContainerStyle={styles.slideContainer}
                  maximumZoomScale={3}
                  minimumZoomScale={1}>
                  {hasPositioned ? (
                    <View
                      style={[
                        styles.canvasSlide,
                        {
                          width: canvasW,
                          height: canvasH,
                          backgroundColor: slideBg,
                          borderColor: theme.colors.border,
                        },
                      ]}>
                      {item.elements.map((el, eIdx) => {
                        const boxStyle = {
                          position: 'absolute' as const,
                          left: Math.round(el.x * canvasW),
                          top: Math.round(el.y * canvasH),
                          width: Math.round(el.w * canvasW),
                          height: Math.round(el.h * canvasH),
                        };

                        if (el.kind === 'image' && el.imageDataUri) {
                          return (
                            <Image
                              key={eIdx}
                              source={{uri: el.imageDataUri}}
                              style={boxStyle}
                              resizeMode="contain"
                            />
                          );
                        }

                        if (el.kind === 'table' && el.tableRows) {
                          return (
                            <View
                              key={eIdx}
                              style={[
                                boxStyle,
                                styles.slideTable,
                                {borderColor: '#CCCCCC'},
                              ]}>
                              {el.tableRows.slice(0, 6).map((row, rIdx) => (
                                <View key={rIdx} style={styles.slideTableRow}>
                                  {row.slice(0, 6).map((cell, cIdx) => (
                                    <Text
                                      key={cIdx}
                                      numberOfLines={1}
                                      style={styles.slideTableCell}>
                                      {cell}
                                    </Text>
                                  ))}
                                </View>
                              ))}
                            </View>
                          );
                        }

                        return (
                          <View
                            key={eIdx}
                            style={[
                              boxStyle,
                              {
                                backgroundColor: el.fillColor ?? 'transparent',
                                padding: 3,
                                overflow: 'hidden',
                              },
                            ]}>
                            {el.text ? (
                              <Text
                                selectable
                                style={{
                                  color: el.textColor ?? '#101114',
                                  fontWeight: el.bold ? '700' : '400',
                                  textAlign: el.align ?? 'left',
                                  fontSize: Math.max(
                                    9,
                                    Math.min(
                                      22,
                                      Math.round(
                                        ((el.fontSizePt ?? 16) / 24) *
                                          (canvasW / 24),
                                      ),
                                    ),
                                  ),
                                }}>
                                {el.text}
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : (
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
                      <Text
                        style={[styles.slideTitle, {color: theme.colors.text}]}>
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
                          style={[
                            styles.slideBody,
                            {color: theme.colors.text},
                          ]}>
                          • {txt}
                        </Text>
                      ))}
                    </View>
                  )}
                </ScrollView>
              );
            }}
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
  editBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 4,
    paddingHorizontal: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  editChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  editorBody: {
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  editorLabel: {...TYPOGRAPHY.micro},
  editorInput: {
    minHeight: TOUCH_TARGET.min,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  editorArea: {
    minHeight: 160,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    textAlignVertical: 'top',
    ...TYPOGRAPHY.body,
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
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  slideContainer: {
    padding: SPACING.md,
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  canvasSlide: {
    borderRadius: RADIUS.xs,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  slideTable: {
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  slideTableRow: {
    flexDirection: 'row',
    flex: 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#D4D4D8',
  },
  slideTableCell: {
    flex: 1,
    fontSize: 9,
    color: '#101114',
    paddingHorizontal: 3,
  },
  slideCard: {
    width: '100%',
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
