import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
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
  ChevronLeft,
  Minus,
  Plus,
  Printer,
  Search,
  Share2,
  Volume2,
  VolumeX,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseDocxBytes,
  parseLegacyOleTextBytes,
  parseRtfBytes,
  type ParsedWordDocument,
  type WordBlock,
} from '../../document-engine/renderers/wordParser';
import {parseOdtBytes} from '../../document-engine/renderers/opendocumentTextParser';
import {shareDocument} from '../../services/fileService';
import {unfoldNative} from '../../services/nativeBridge';
import type {DocumentRecord} from '../../types/document';

interface WordViewerProps {
  document: DocumentRecord;
  onClose: () => void;
}

export function WordViewer({
  document,
  onClose,
}: WordViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const reflowFontSize = useAppStore(s => s.reflowFontSize);
  const setReflowFontSize = useAppStore(s => s.setReflowFontSize);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedWordDocument | null>(null);
  const [paginated, setPaginated] = useState(false);
  const [currentPageIdx, setCurrentPageIdx] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const bytes = await readFileAsUint8(document.localPath);
        let result: ParsedWordDocument;
        if (document.formatId === 'docx' || document.formatId === 'docm') {
          result = parseDocxBytes(bytes);
        } else if (document.formatId === 'odt') {
          result = parseOdtBytes(bytes);
        } else if (document.formatId === 'rtf') {
          result = parseRtfBytes(bytes);
        } else {
          result = parseLegacyOleTextBytes(
            bytes,
            document.formatId.toUpperCase(),
          );
        }
        if (active) {
          setParsed(result);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to parse document.',
          );
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      unfoldNative.stopSpeaking().catch(() => {});
    };
  }, [document.formatId, document.localPath]);

  const filteredBlocks = useMemo(() => {
    if (!parsed) {
      return [];
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return parsed.blocks;
    }
    return parsed.blocks.filter(b => {
      if (b.text && b.text.toLowerCase().includes(q)) {
        return true;
      }
      if (
        b.rows &&
        b.rows.some(r => r.some(c => c.toLowerCase().includes(q)))
      ) {
        return true;
      }
      return false;
    });
  }, [parsed, searchQuery]);

  // Group into pages of ~18 blocks for paginated mode
  const pages = useMemo(() => {
    const chunkSize = 18;
    const chunks: WordBlock[][] = [];
    for (let i = 0; i < filteredBlocks.length; i += chunkSize) {
      chunks.push(filteredBlocks.slice(i, i + chunkSize));
    }
    return chunks.length > 0 ? chunks : [[]];
  }, [filteredBlocks]);

  const visibleBlocks = paginated
    ? pages[Math.min(currentPageIdx, pages.length - 1)] ?? []
    : filteredBlocks;

  const handlePrint = () => {
    if (!parsed) {
      return;
    }
    const bodyHtml = parsed.blocks
      .map(b => {
        if (b.type === 'heading') {
          return `<h2>${(b.text ?? '').replace(/</g, '&lt;')}</h2>`;
        }
        if (b.type === 'table' && b.rows) {
          const rows = b.rows
            .map(
              r =>
                `<tr>${r.map(c => `<td style="border:1px solid #ccc;padding:4px">${c.replace(/</g, '&lt;')}</td>`).join('')}</tr>`,
            )
            .join('');
          return `<table style="border-collapse:collapse;width:100%;margin:8px 0">${rows}</table>`;
        }
        return `<p>${(b.text ?? '').replace(/</g, '&lt;')}</p>`;
      })
      .join('');
    unfoldNative
      .printHtml(
        `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:24px">${bodyHtml}</body></html>`,
        document.name,
      )
      .catch(() => {});
  };

  const renderBlock = ({item}: {item: WordBlock}) => {
    if (item.type === 'image' && item.imageDataUri) {
      return (
        <Image
          source={{uri: item.imageDataUri}}
          style={styles.embeddedImage}
          resizeMode="contain"
        />
      );
    }

    if (item.type === 'table' && item.rows) {
      return (
        <ScrollView
          horizontal
          style={[styles.tableScroll, {borderColor: theme.colors.border}]}>
          <View>
            {item.rows.map((row, rIdx) => (
              <View
                key={rIdx}
                style={[
                  styles.tableRow,
                  {
                    borderBottomColor: theme.colors.border,
                    backgroundColor:
                      rIdx === 0 ? theme.colors.surfaceElevated : 'transparent',
                  },
                ]}>
                {row.map((cell, cIdx) => (
                  <View
                    key={cIdx}
                    style={[
                      styles.tableCell,
                      {borderRightColor: theme.colors.border},
                    ]}>
                    <Text
                      style={{
                        color: theme.colors.text,
                        fontSize: Math.max(13, reflowFontSize - 2),
                        fontWeight: rIdx === 0 ? '600' : '400',
                      }}>
                      {cell}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      );
    }

    if (item.type === 'heading') {
      const scale =
        item.level === 1 ? 1.45 : item.level === 2 ? 1.25 : 1.12;
      return (
        <Text
          accessibilityRole="header"
          style={[
            styles.heading,
            {
              color: theme.colors.text,
              fontSize: Math.round(reflowFontSize * scale),
              lineHeight: Math.round(reflowFontSize * scale * 1.3),
            },
          ]}>
          {item.text}
        </Text>
      );
    }

    if (item.type === 'list_item') {
      return (
        <View style={styles.listItemRow}>
          <Text style={[styles.bullet, {color: theme.colors.accentText}]}>
            •
          </Text>
          <Text
            selectable
            style={[
              styles.paragraph,
              {
                color: theme.colors.text,
                fontSize: reflowFontSize,
                lineHeight: Math.round(reflowFontSize * 1.5),
                flex: 1,
              },
            ]}>
            {item.text}
          </Text>
        </View>
      );
    }

    return (
      <Text
        selectable
        style={[
          styles.paragraph,
          {
            color: theme.colors.text,
            fontSize: reflowFontSize,
            lineHeight: Math.round(reflowFontSize * 1.52),
          },
        ]}>
        {(item.runs ?? [{text: item.text ?? ''}]).map((run, idx) => (
          <Text
            key={idx}
            style={{
              fontWeight: run.bold ? '700' : '400',
              fontStyle: run.italic ? 'italic' : 'normal',
              textDecorationLine: run.underline ? 'underline' : 'none',
            }}>
            {run.text}
          </Text>
        ))}
      </Text>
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
            {document.name}
          </Text>
          <Text style={[styles.subtitle, {color: theme.colors.textSecondary}]}>
            {parsed ? `${parsed.wordCount} words` : 'Loading…'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search document"
          onPress={() => setSearchOpen(v => !v)}
          style={styles.iconBtn}>
          <Search size={19} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={speaking ? 'Stop reading aloud' : 'Read aloud'}
          onPress={async () => {
            if (speaking) {
              await unfoldNative.stopSpeaking();
              setSpeaking(false);
            } else if (parsed?.plainText) {
              setSpeaking(true);
              await unfoldNative.speakText(parsed.plainText).catch(() => {});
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
          accessibilityLabel="Print document"
          onPress={handlePrint}
          style={styles.iconBtn}>
          <Printer size={18} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share document"
          onPress={() => shareDocument(document).catch(() => {})}
          style={styles.iconBtn}>
          <Share2 size={18} color={theme.colors.text} />
        </Pressable>
      </View>

      {searchOpen ? (
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <TextInput
            accessibilityLabel="Filter paragraphs"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Filter paragraphs and tables…"
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.searchInput,
              {
                color: theme.colors.text,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.background,
              },
            ]}
          />
        </View>
      ) : null}

      {parsed?.warnings.length ? (
        <View
          style={[
            styles.warningBanner,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.warningText, {color: theme.colors.warning}]}>
            {parsed.warnings[0]}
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
        <FlatList
          data={visibleBlocks}
          keyExtractor={(_item, idx) => String(idx)}
          renderItem={renderBlock}
          contentContainerStyle={styles.listContent}
          initialNumToRender={20}
          windowSize={5}
        />
      )}

      {/* Reflow controls bar */}
      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: theme.colors.surface,
            borderTopColor: theme.colors.border,
          },
        ]}>
        <View style={styles.fontControls}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease text size"
            onPress={() => setReflowFontSize(reflowFontSize - 2)}
            style={styles.iconBtn}>
            <Minus size={18} color={theme.colors.text} />
          </Pressable>
          <Text style={[styles.fontLabel, {color: theme.colors.text}]}>
            {reflowFontSize} pt
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase text size"
            onPress={() => setReflowFontSize(reflowFontSize + 2)}
            style={styles.iconBtn}>
            <Plus size={18} color={theme.colors.text} />
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle paginated or continuous mode"
          onPress={() => {
            setPaginated(p => !p);
            setCurrentPageIdx(0);
          }}
          style={[styles.modeBtn, {borderColor: theme.colors.border}]}>
          <Text style={[styles.modeBtnText, {color: theme.colors.text}]}>
            {paginated ? `Page ${currentPageIdx + 1}/${pages.length}` : 'Continuous'}
          </Text>
        </Pressable>

        {paginated ? (
          <View style={styles.pageStepRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous page"
              disabled={currentPageIdx === 0}
              onPress={() => setCurrentPageIdx(i => Math.max(0, i - 1))}
              style={styles.stepPill}>
              <Text style={{color: theme.colors.text}}>Prev</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next page"
              disabled={currentPageIdx >= pages.length - 1}
              onPress={() =>
                setCurrentPageIdx(i => Math.min(pages.length - 1, i + 1))
              }
              style={styles.stepPill}>
              <Text style={{color: theme.colors.text}}>Next</Text>
            </Pressable>
          </View>
        ) : null}
      </View>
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
  searchBar: {
    padding: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchInput: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    ...TYPOGRAPHY.body,
  },
  warningBanner: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  warningText: {...TYPOGRAPHY.caption},
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  listContent: {
    padding: SPACING.md,
    paddingBottom: SPACING.xxl,
    gap: SPACING.sm,
  },
  heading: {
    fontWeight: '700',
    marginTop: SPACING.sm,
  },
  paragraph: {},
  listItemRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingLeft: SPACING.xs,
  },
  bullet: {
    ...TYPOGRAPHY.bodyStrong,
  },
  embeddedImage: {
    width: '100%',
    height: 240,
    marginVertical: SPACING.xs,
  },
  tableScroll: {
    borderWidth: 1,
    borderRadius: RADIUS.xs,
    marginVertical: SPACING.xs,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tableCell: {
    minWidth: 110,
    maxWidth: 220,
    padding: SPACING.xs,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  bottomBar: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  fontControls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  fontLabel: {...TYPOGRAPHY.caption, minWidth: 44, textAlign: 'center'},
  modeBtn: {
    borderWidth: 1,
    borderRadius: RADIUS.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
  },
  modeBtnText: {...TYPOGRAPHY.caption, fontWeight: '600'},
  pageStepRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  stepPill: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 6,
  },
});
