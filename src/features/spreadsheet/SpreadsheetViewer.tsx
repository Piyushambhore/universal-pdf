import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ChevronLeft,
  Search,
  Share2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseCsvOrTsvText,
  parseOdsBytes,
  parseXlsxBytes,
  type ParsedWorkbook,
  type SheetCell,
} from '../../document-engine/renderers/spreadsheetParser';
import {parseLegacyOleTextBytes} from '../../document-engine/renderers/wordParser';
import {shareDocument} from '../../services/fileService';
import type {DocumentRecord} from '../../types/document';

interface SpreadsheetViewerProps {
  document: DocumentRecord;
  onClose: () => void;
}

function colIndexToLetter(col: number): string {
  let n = col + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function SpreadsheetViewer({
  document,
  onClose,
}: SpreadsheetViewerProps): React.JSX.Element {
  const theme = useAppTheme();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [selectedCell, setSelectedCell] = useState<SheetCell | null>(null);
  const [zoom, setZoom] = useState(1.0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        const bytes = await readFileAsUint8(document.localPath);
        let parsed: ParsedWorkbook;
        if (document.formatId === 'xlsx' || document.formatId === 'xlsm') {
          parsed = parseXlsxBytes(bytes);
        } else if (document.formatId === 'ods') {
          parsed = parseOdsBytes(bytes);
        } else if (document.formatId === 'csv' || document.formatId === 'tsv') {
          const text = new TextDecoder('utf-8', {fatal: false}).decode(bytes);
          parsed = parseCsvOrTsvText(
            text,
            document.formatId === 'tsv' ? '\t' : ',',
            document.name,
          );
        } else {
          // Legacy BIFF8 XLS text/cell fallback
          const legacy = parseLegacyOleTextBytes(bytes, 'XLS');
          parsed = {
            sheets: [
              {
                name: 'Extracted Data',
                rows: legacy.blocks.map((b, rIdx) => [
                  {value: b.text ?? '', colIndex: 0, rowIndex: rIdx},
                ]),
                colCount: 1,
                frozenRows: 0,
                frozenCols: 0,
              },
            ],
            warnings: legacy.warnings,
          };
        }
        if (active) {
          setWorkbook(parsed);
          setLoading(false);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to parse spreadsheet.',
          );
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [document.formatId, document.localPath, document.name]);

  const activeSheet = workbook?.sheets[activeSheetIdx] ?? null;
  const colWidth = Math.round(112 * zoom);
  const rowHeight = Math.round(36 * zoom);
  const cellFontSize = Math.round(13 * zoom);

  const visibleRows = useMemo(() => {
    if (!activeSheet) {
      return [];
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return activeSheet.rows;
    }
    return activeSheet.rows.filter(row =>
      row.some(
        c =>
          c.value.toLowerCase().includes(q) ||
          (c.formula && c.formula.toLowerCase().includes(q)),
      ),
    );
  }, [activeSheet, searchQuery]);

  const headerRow =
    activeSheet && activeSheet.frozenRows > 0 && activeSheet.rows.length > 0
      ? activeSheet.rows[0]
      : null;

  const dataRows = headerRow ? visibleRows.slice(1) : visibleRows;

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
            {activeSheet
              ? `${activeSheet.rows.length} rows × ${activeSheet.colCount} cols`
              : 'Loading…'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search cells"
          onPress={() => setSearchOpen(v => !v)}
          style={styles.iconBtn}>
          <Search size={19} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom out"
          onPress={() => setZoom(z => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
          style={styles.iconBtn}>
          <ZoomOut size={18} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom in"
          onPress={() => setZoom(z => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
          style={styles.iconBtn}>
          <ZoomIn size={18} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share spreadsheet"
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
            accessibilityLabel="Search spreadsheet values or formulas"
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Filter rows by cell value or formula…"
            placeholderTextColor={theme.colors.textSecondary}
            style={[
              styles.searchInput,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.background,
                borderColor: theme.colors.border,
              },
            ]}
          />
        </View>
      ) : null}

      {/* Formula & Cell Inspection Bar */}
      <View
        style={[
          styles.inspectorBar,
          {
            backgroundColor: theme.colors.surfaceElevated,
            borderBottomColor: theme.colors.border,
          },
        ]}>
        <Text style={[styles.cellRef, {color: theme.colors.accentText}]}>
          {selectedCell
            ? `${colIndexToLetter(selectedCell.colIndex)}${
                selectedCell.rowIndex + 1
              }`
            : 'fx'}
        </Text>
        <Text
          selectable
          numberOfLines={2}
          style={[styles.cellFormula, {color: theme.colors.text}]}>
          {selectedCell
            ? selectedCell.formula
              ? `${selectedCell.formula}  →  ${selectedCell.value}`
              : selectedCell.value || '(empty)'
            : 'Tap any cell to inspect its full value or formula'}
        </Text>
      </View>

      {workbook?.warnings.length || activeSheet?.chartTitles?.length ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.bannerText, {color: theme.colors.warning}]}>
            {workbook?.warnings[0] ??
              `Embedded charts detected: ${activeSheet?.chartTitles?.join(', ')}`}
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
      ) : activeSheet ? (
        <ScrollView horizontal style={styles.gridScroll}>
          <View>
            {/* Column Letters Header */}
            <View
              style={[
                styles.row,
                {
                  backgroundColor: theme.colors.surfaceElevated,
                  borderBottomColor: theme.colors.border,
                },
              ]}>
              <View
                style={[
                  styles.rowNumHeader,
                  {borderRightColor: theme.colors.border},
                ]}
              />
              {Array.from({length: activeSheet.colCount}, (_, c) => (
                <View
                  key={c}
                  style={[
                    styles.colHeaderCell,
                    {
                      width: colWidth,
                      borderRightColor: theme.colors.border,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.colHeaderText,
                      {color: theme.colors.textSecondary},
                    ]}>
                    {colIndexToLetter(c)}
                  </Text>
                </View>
              ))}
            </View>

            {/* Frozen Row 1 if detected */}
            {headerRow ? (
              <View
                style={[
                  styles.row,
                  {
                    height: rowHeight,
                    backgroundColor: theme.colors.accentTint,
                    borderBottomColor: theme.colors.border,
                  },
                ]}>
                <View
                  style={[
                    styles.rowNumCell,
                    {borderRightColor: theme.colors.border},
                  ]}>
                  <Text
                    style={[
                      styles.rowNumText,
                      {color: theme.colors.accentText},
                    ]}>
                    1
                  </Text>
                </View>
                {headerRow.map(cell => (
                  <Pressable
                    key={cell.colIndex}
                    onPress={() => setSelectedCell(cell)}
                    style={[
                      styles.cell,
                      {
                        width: colWidth,
                        height: rowHeight,
                        borderRightColor: theme.colors.border,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.text,
                        fontSize: cellFontSize,
                        fontWeight: '700',
                      }}>
                      {cell.value}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {/* Virtualized Spreadsheet Rows */}
            <FlatList
              data={dataRows}
              keyExtractor={(row, idx) =>
                String(row[0]?.rowIndex ?? idx)
              }
              initialNumToRender={30}
              maxToRenderPerBatch={25}
              windowSize={7}
              getItemLayout={(_d, index) => ({
                length: rowHeight,
                offset: rowHeight * index,
                index,
              })}
              renderItem={({item: row}) => (
                <View
                  style={[
                    styles.row,
                    {
                      height: rowHeight,
                      borderBottomColor: theme.colors.border,
                    },
                  ]}>
                  <View
                    style={[
                      styles.rowNumCell,
                      {
                        backgroundColor: theme.colors.surface,
                        borderRightColor: theme.colors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.rowNumText,
                        {color: theme.colors.textSecondary},
                      ]}>
                      {(row[0]?.rowIndex ?? 0) + 1}
                    </Text>
                  </View>
                  {row.map(cell => {
                    const isSelected =
                      selectedCell?.rowIndex === cell.rowIndex &&
                      selectedCell?.colIndex === cell.colIndex;
                    return (
                      <Pressable
                        key={cell.colIndex}
                        onPress={() => setSelectedCell(cell)}
                        style={[
                          styles.cell,
                          {
                            width: colWidth,
                            height: rowHeight,
                            borderRightColor: theme.colors.border,
                            backgroundColor: isSelected
                              ? theme.colors.accentTint
                              : 'transparent',
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: theme.colors.text,
                            fontSize: cellFontSize,
                          }}>
                          {cell.value}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            />
          </View>
        </ScrollView>
      ) : null}

      {/* Worksheet Tabs Bar */}
      {workbook && workbook.sheets.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[
            styles.tabsBar,
            {
              backgroundColor: theme.colors.surface,
              borderTopColor: theme.colors.border,
            },
          ]}
          contentContainerStyle={styles.tabsContent}>
          {workbook.sheets.map((s, idx) => {
            const active = idx === activeSheetIdx;
            return (
              <Pressable
                key={s.name + idx}
                accessibilityRole="tab"
                accessibilityState={{selected: active}}
                onPress={() => {
                  setActiveSheetIdx(idx);
                  setSelectedCell(null);
                }}
                style={[
                  styles.sheetTab,
                  {
                    backgroundColor: active
                      ? theme.colors.accentTint
                      : 'transparent',
                    borderColor: active
                      ? theme.colors.accentText
                      : theme.colors.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.sheetTabText,
                    {
                      color: active
                        ? theme.colors.accentText
                        : theme.colors.textSecondary,
                    },
                  ]}>
                  {s.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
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
  inspectorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    gap: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cellRef: {
    ...TYPOGRAPHY.mono,
    fontWeight: '700',
    minWidth: 38,
  },
  cellFormula: {
    ...TYPOGRAPHY.mono,
    flex: 1,
  },
  banner: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerText: {...TYPOGRAPHY.caption},
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg},
  errorText: {...TYPOGRAPHY.body, textAlign: 'center'},
  gridScroll: {flex: 1},
  row: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
  },
  rowNumHeader: {
    width: 44,
    height: 28,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  colHeaderCell: {
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  colHeaderText: {...TYPOGRAPHY.micro},
  rowNumCell: {
    width: 44,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  rowNumText: {...TYPOGRAPHY.micro},
  cell: {
    paddingHorizontal: 6,
    justifyContent: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  tabsBar: {
    maxHeight: 52,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tabsContent: {
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    gap: SPACING.xs,
  },
  sheetTab: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 7,
    borderRadius: RADIUS.xs,
    borderWidth: 1,
  },
  sheetTabText: {...TYPOGRAPHY.caption, fontWeight: '600'},
});
