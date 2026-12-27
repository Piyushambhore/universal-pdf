import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ChevronLeft,
  Edit3,
  FileText,
  Minus,
  Plus,
  Printer,
  Redo2,
  Save,
  Search,
  Share2,
  StickyNote,
  Undo2,
  Volume2,
  VolumeX,
  X,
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
  type WordTableCell,
} from '../../document-engine/renderers/wordParser';
import {parseOdtBytes} from '../../document-engine/renderers/opendocumentTextParser';
import {buildDocxBytes} from '../../document-engine/converters/ooxmlWriters';
import {wordDocToPdfBytes} from '../../document-engine/converters/pdfTools';
import {createNewDocumentFile, shareDocument} from '../../services/fileService';
import {dbRepo} from '../../storage/database';
import {unfoldNative} from '../../services/nativeBridge';
import {ActionButton} from '../../components/ActionButton';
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
  const upsertDocument = useAppStore(s => s.upsertDocument);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedWordDocument | null>(null);
  const [undoStack, setUndoStack] = useState<WordBlock[][]>([]);
  const [redoStack, setRedoStack] = useState<WordBlock[][]>([]);
  const [editMode, setEditMode] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const [paginated, setPaginated] = useState(false);
  const [currentPageIdx, setCurrentPageIdx] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [speaking, setSpeaking] = useState(false);

  // Attached Document Notes
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState(
    () => dbRepo.getDocumentNote(document.id)?.content ?? '',
  );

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

  const commitBlocks = (nextBlocks: WordBlock[]) => {
    if (!parsed) return;
    setUndoStack(prev => [...prev.slice(-19), parsed.blocks]);
    setRedoStack([]);
    const plainText = nextBlocks
      .map(b => b.text ?? '')
      .filter(Boolean)
      .join('\n\n');
    setParsed({
      ...parsed,
      blocks: nextBlocks,
      plainText,
      wordCount: plainText ? plainText.split(/\s+/).length : 0,
    });
  };

  const handleUndo = () => {
    if (!parsed || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack(r => [...r, parsed.blocks]);
    setUndoStack(u => u.slice(0, -1));
    setParsed({...parsed, blocks: prev});
  };

  const handleRedo = () => {
    if (!parsed || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack(u => [...u, parsed.blocks]);
    setRedoStack(r => r.slice(0, -1));
    setParsed({...parsed, blocks: next});
  };

  const saveEditedDocx = async (asPdf = false) => {
    if (!parsed) return;
    try {
      const base = document.name.replace(/\.[^.]+$/, '');
      if (asPdf) {
        const pdfBytes = await wordDocToPdfBytes(parsed, base);
        const created = await createNewDocumentFile(
          `${base}_exported.pdf`,
          pdfBytes,
          'application/pdf',
        );
        upsertDocument(created);
        Alert.alert('Exported PDF', `Saved "${created.name}" to library.`);
      } else {
        const docxBytes = buildDocxBytes({
          blocks: parsed.blocks,
          headerText: parsed.headers[0],
          footerText: parsed.footers[0],
        });
        const created = await createNewDocumentFile(
          `${base}_edited.docx`,
          docxBytes,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        );
        upsertDocument(created);
        Alert.alert('Saved DOCX', `Saved "${created.name}" to library.`);
      }
    } catch (err) {
      Alert.alert(
        'Export failed',
        err instanceof Error ? err.message : 'Unable to save document.',
      );
    }
  };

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

  const pages = useMemo(() => {
    const chunks: WordBlock[][] = [];
    let current: WordBlock[] = [];
    for (const block of filteredBlocks) {
      if (block.type === 'page_break') {
        if (current.length > 0) {
          chunks.push(current);
          current = [];
        }
        continue;
      }
      current.push(block);
      if (current.length >= 18) {
        chunks.push(current);
        current = [];
      }
    }
    if (current.length > 0) {
      chunks.push(current);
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
        if (b.type === 'page_break') {
          return '<div style="page-break-after:always;"></div>';
        }
        if (b.type === 'heading') {
          return `<h2 style="text-align:${b.alignment ?? 'left'}">${(
            b.text ?? ''
          ).replace(/</g, '&lt;')}</h2>`;
        }
        if (b.type === 'table' && b.rows) {
          const rows = b.rows
            .map(
              r =>
                `<tr>${r
                  .map(
                    c =>
                      `<td style="border:1px solid #ccc;padding:4px">${c.replace(
                        /</g,
                        '&lt;',
                      )}</td>`,
                  )
                  .join('')}</tr>`,
            )
            .join('');
          return `<table style="border-collapse:collapse;width:100%;margin:8px 0">${rows}</table>`;
        }
        return `<p style="text-align:${b.alignment ?? 'left'}">${(
          b.text ?? ''
        ).replace(/</g, '&lt;')}</p>`;
      })
      .join('');
    unfoldNative
      .printHtml(
        `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:24px">${bodyHtml}</body></html>`,
        document.name,
      )
      .catch(() => {});
  };

  const openHyperlink = (url: string) => {
    Alert.alert('Open external link?', url, [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Open', onPress: () => Linking.openURL(url).catch(() => {})},
    ]);
  };

  const renderBlock = ({item, index}: {item: WordBlock; index: number}) => {
    if (editMode && editingIdx === index) {
      return (
        <View
          style={[
            styles.editCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.accentText,
            },
          ]}>
          <TextInput
            multiline
            autoFocus
            value={editDraft}
            onChangeText={setEditDraft}
            style={[styles.editArea, {color: theme.colors.text}]}
          />
          <View style={styles.editActions}>
            <ActionButton
              label="Apply"
              onPress={() => {
                if (!parsed) return;
                const next = [...parsed.blocks];
                next[index] = {
                  ...item,
                  text: editDraft,
                  runs: [{...(item.runs?.[0] ?? {}), text: editDraft}],
                };
                commitBlocks(next);
                setEditingIdx(null);
              }}
              style={styles.flex1}
            />
            <ActionButton
              label="Cancel"
              variant="secondary"
              onPress={() => setEditingIdx(null)}
              style={styles.flex1}
            />
          </View>
        </View>
      );
    }

    const wrapEditable = (node: React.ReactNode) => {
      if (!editMode || item.type === 'image' || item.type === 'page_break') {
        return node;
      }
      return (
        <Pressable
          onPress={() => {
            setEditingIdx(index);
            setEditDraft(item.text ?? '');
          }}>
          {node}
        </Pressable>
      );
    };

    if (item.type === 'page_break') {
      return (
        <View style={styles.pageBreakRow}>
          <View
            style={[styles.pageBreakLine, {backgroundColor: theme.colors.border}]}
          />
          <Text
            style={[styles.pageBreakLabel, {color: theme.colors.textSecondary}]}>
            Page Break
          </Text>
          <View
            style={[styles.pageBreakLine, {backgroundColor: theme.colors.border}]}
          />
        </View>
      );
    }

    if (item.type === 'image' && item.imageDataUri) {
      return (
        <Image
          source={{uri: item.imageDataUri}}
          style={styles.embeddedImage}
          resizeMode="contain"
        />
      );
    }

    if (item.type === 'table' && (item.styledRows || item.rows)) {
      const tableRows: WordTableCell[][] =
        item.styledRows ??
        (item.rows ?? []).map((row, rIdx) =>
          row.map((cell): WordTableCell => ({text: cell, bold: rIdx === 0})),
        );
      return (
        <ScrollView
          horizontal
          style={[styles.tableScroll, {borderColor: theme.colors.border}]}>
          <View>
            {tableRows.map((row, rIdx) => (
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
                      {
                        borderRightColor: theme.colors.border,
                        backgroundColor: cell.backgroundColor,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.tableCellText,
                        cell.bold && styles.boldText,
                        {
                          color: cell.backgroundColor
                            ? '#101114'
                            : theme.colors.text,
                          fontSize: Math.max(13, reflowFontSize - 2),
                        },
                      ]}>
                      {cell.text}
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
      return wrapEditable(
        <Text
          accessibilityRole="header"
          style={[
            styles.heading,
            {
              color: theme.colors.text,
              fontSize: Math.round(reflowFontSize * scale),
              lineHeight: Math.round(reflowFontSize * scale * 1.3),
              textAlign: item.alignment ?? 'left',
            },
          ]}>
          {item.text}
        </Text>,
      );
    }

    if (item.type === 'list_item') {
      return wrapEditable(
        <View style={styles.listItemRow}>
          <Text style={[styles.bullet, {color: theme.colors.accentText}]}>
            {item.listMarker ?? '•'}
          </Text>
          <Text
            selectable
            style={[
              styles.flex1,
              {
                color: theme.colors.text,
                fontSize: reflowFontSize,
                lineHeight: Math.round(reflowFontSize * 1.5),
                textAlign: item.alignment ?? 'left',
              },
            ]}>
            {item.text}
          </Text>
        </View>,
      );
    }

    return wrapEditable(
      <Text
        selectable
        style={{
          color: theme.colors.text,
          fontSize: reflowFontSize,
          lineHeight: Math.round(reflowFontSize * 1.52),
          textAlign: item.alignment ?? 'left',
        }}>
        {(item.runs ?? [{text: item.text ?? ''}]).map((run, idx) => (
          <Text
            key={idx}
            onPress={run.linkUrl ? () => openHyperlink(run.linkUrl!) : undefined}
            style={{
              fontWeight: run.bold ? '700' : '400',
              fontStyle: run.italic ? 'italic' : 'normal',
              textDecorationLine:
                run.underline && run.strike
                  ? 'underline line-through'
                  : run.underline
                    ? 'underline'
                    : run.strike
                      ? 'line-through'
                      : 'none',
              color: run.linkUrl
                ? theme.colors.accentText
                : run.color &&
                    !(theme.isDark && run.color.toLowerCase() === '#000000')
                  ? run.color
                  : theme.colors.text,
              backgroundColor: run.highlightColor,
              fontSize: run.fontSizePt
                ? Math.round((run.fontSizePt / 11) * reflowFontSize)
                : reflowFontSize,
            }}>
            {run.text}
          </Text>
        ))}
      </Text>,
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
          accessibilityLabel="Toggle edit mode"
          onPress={() => setEditMode(v => !v)}
          style={styles.iconBtn}>
          <Edit3
            size={18}
            color={editMode ? theme.colors.accentText : theme.colors.text}
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Document notes"
          onPress={() => setNoteOpen(true)}
          style={styles.iconBtn}>
          <StickyNote size={18} color={theme.colors.text} />
        </Pressable>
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

      {editMode && parsed ? (
        <View
          style={[
            styles.editToolbar,
            {
              backgroundColor: theme.colors.surfaceElevated,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Pressable
            onPress={() =>
              commitBlocks([
                ...parsed.blocks,
                {type: 'paragraph', text: 'New paragraph', runs: [{text: 'New paragraph'}]},
              ])
            }
            style={styles.toolChip}>
            <Text style={{color: theme.colors.text}}>+ Para</Text>
          </Pressable>
          <Pressable
            onPress={() =>
              commitBlocks([
                ...parsed.blocks,
                {type: 'heading', level: 2, text: 'New Heading', runs: [{text: 'New Heading', bold: true}]},
              ])
            }
            style={styles.toolChip}>
            <Text style={{color: theme.colors.text}}>+ H2</Text>
          </Pressable>
          <Pressable
            onPress={() =>
              commitBlocks([
                ...parsed.blocks,
                {type: 'table', rows: [['Col A', 'Col B'], ['Value 1', 'Value 2']]},
              ])
            }
            style={styles.toolChip}>
            <Text style={{color: theme.colors.text}}>+ Table</Text>
          </Pressable>
          <Pressable onPress={handleUndo} style={styles.iconBtn}>
            <Undo2
              size={16}
              color={
                undoStack.length ? theme.colors.text : theme.colors.textSecondary
              }
            />
          </Pressable>
          <Pressable onPress={handleRedo} style={styles.iconBtn}>
            <Redo2
              size={16}
              color={
                redoStack.length ? theme.colors.text : theme.colors.textSecondary
              }
            />
          </Pressable>
          <Pressable
            accessibilityLabel="Save as DOCX"
            onPress={() => saveEditedDocx(false)}
            style={styles.toolChip}>
            <Save size={14} color={theme.colors.accentText} />
            <Text style={{color: theme.colors.accentText}}>DOCX</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Export as PDF"
            onPress={() => saveEditedDocx(true)}
            style={styles.toolChip}>
            <FileText size={14} color={theme.colors.accentText} />
            <Text style={{color: theme.colors.accentText}}>PDF</Text>
          </Pressable>
        </View>
      ) : null}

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
          ListHeaderComponent={
            parsed?.headers.length ? (
              <View
                style={[
                  styles.headerFooterBox,
                  {borderBottomColor: theme.colors.border},
                ]}>
                <Text
                  style={[
                    styles.headerFooterText,
                    {color: theme.colors.textSecondary},
                  ]}>
                  {parsed.headers.join(' · ')}
                </Text>
              </View>
            ) : undefined
          }
          ListFooterComponent={
            parsed?.footers.length ? (
              <View
                style={[
                  styles.headerFooterBox,
                  {borderTopColor: theme.colors.border, borderBottomWidth: 0},
                ]}>
                <Text
                  style={[
                    styles.headerFooterText,
                    {color: theme.colors.textSecondary},
                  ]}>
                  {parsed.footers.join(' · ')}
                </Text>
              </View>
            ) : undefined
          }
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
            {paginated
              ? `Page ${currentPageIdx + 1}/${pages.length}`
              : 'Continuous'}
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

      {/* Attached Document Notes Modal */}
      <Modal
        visible={noteOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setNoteOpen(false)}>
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
              <Text style={[styles.title, {color: theme.colors.text}]}>
                Document Notes
              </Text>
              <Pressable
                onPress={() => setNoteOpen(false)}
                style={styles.iconBtn}>
                <X size={20} color={theme.colors.text} />
              </Pressable>
            </View>
            <TextInput
              multiline
              value={noteText}
              onChangeText={val => {
                setNoteText(val);
                dbRepo.saveDocumentNote({
                  documentId: document.id,
                  content: val,
                  updatedAt: Date.now(),
                });
              }}
              placeholder="Write private notes attached to this document…"
              placeholderTextColor={theme.colors.textSecondary}
              style={[
                styles.noteInput,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.background,
                },
              ]}
            />
          </View>
        </View>
      </Modal>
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
  titleWrap: {flex: 1, paddingHorizontal: SPACING.xs},
  title: {...TYPOGRAPHY.bodyStrong},
  subtitle: {...TYPOGRAPHY.caption},
  iconBtn: {
    minWidth: TOUCH_TARGET.compact,
    minHeight: TOUCH_TARGET.compact,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    paddingHorizontal: SPACING.xs,
    paddingVertical: 4,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  editCard: {
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    gap: SPACING.xs,
  },
  editArea: {
    minHeight: 80,
    ...TYPOGRAPHY.body,
  },
  editActions: {
    flexDirection: 'row',
    gap: SPACING.xs,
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
  headerFooterBox: {
    paddingVertical: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerFooterText: {
    ...TYPOGRAPHY.caption,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  pageBreakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginVertical: SPACING.xs,
  },
  pageBreakLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  pageBreakLabel: {
    ...TYPOGRAPHY.micro,
  },
  heading: {
    fontWeight: '700',
    marginTop: SPACING.sm,
  },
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
  tableCellText: {
    fontWeight: '400',
  },
  boldText: {
    fontWeight: '700',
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
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(16,17,20,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    borderTopWidth: 1,
    padding: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.sm,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  noteInput: {
    minHeight: 160,
    borderWidth: 1,
    borderRadius: RADIUS.sm,
    padding: SPACING.sm,
    textAlignVertical: 'top',
    ...TYPOGRAPHY.body,
  },
});
