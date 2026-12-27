import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, {Rect, Text as SvgText} from 'react-native-svg';
import {
  BarChart3,
  Check,
  ChevronLeft,
  Save,
  Search,
  Share2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react-native';
import {RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY} from '../../design-system/tokens';
import {useAppTheme} from '../../hooks/useAppTheme';
import {useAppStore} from '../../state/useAppStore';
import {readFileAsUint8} from '../../utils/base64';
import {
  parseCsvOrTsvText,
  parseOdsBytes,
  parseXlsxBytes,
  serializeSheetToCsv,
  type ParsedWorkbook,
  type SheetCell,
} from '../../document-engine/renderers/spreadsheetParser';
import {evaluateCellFormula} from '../../document-engine/renderers/formulaEngine';
import {buildXlsxBytes} from '../../document-engine/converters/ooxmlWriters';
import {parseLegacyOleTextBytes} from '../../document-engine/renderers/wordParser';
import {createNewDocumentFile, shareDocument} from '../../services/fileService';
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
  const upsertDocument = useAppStore(s => s.upsertDocument);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [selectedCell, setSelectedCell] = useState<SheetCell | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [zoom, setZoom] = useState(1.0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCharts, setShowCharts] = useState(false);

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

  const handleSelectCell = (cell: SheetCell) => {
    setSelectedCell(cell);
    setEditDraft(cell.formula ?? cell.value);
  };

  const applyCellEdit = () => {
    if (!workbook || !activeSheet || !selectedCell) {
      return;
    }
    const isFormula = editDraft.trim().startsWith('=');
    const updatedSheets = workbook.sheets.map((s, sIdx) => {
      if (sIdx !== activeSheetIdx) return s;
      const nextRows = s.rows.map(r =>
        r.map(c =>
          c.rowIndex === selectedCell.rowIndex &&
          c.colIndex === selectedCell.colIndex
            ? {
                ...c,
                formula: isFormula ? editDraft.trim() : undefined,
                value: isFormula ? '' : editDraft,
              }
            : c,
        ),
      );
      // Re-evaluate formulas across the active sheet
      for (const row of nextRows) {
        for (const c of row) {
          if (c.formula) {
            c.value = evaluateCellFormula(c.formula, nextRows);
          }
        }
      }
      return {...s, rows: nextRows};
    });
    const updatedCell =
      updatedSheets[activeSheetIdx].rows[selectedCell.rowIndex]?.[
        selectedCell.colIndex
      ] ?? selectedCell;
    setWorkbook({...workbook, sheets: updatedSheets});
    setSelectedCell(updatedCell);
    setDirty(true);
  };

  const sortBySelectedColumn = (ascending: boolean) => {
    if (!workbook || !activeSheet || !selectedCell) return;
    const colIdx = selectedCell.colIndex;
    const header = activeSheet.frozenRows > 0 ? activeSheet.rows.slice(0, 1) : [];
    const body = activeSheet.frozenRows > 0 ? activeSheet.rows.slice(1) : [...activeSheet.rows];
    body.sort((a, b) => {
      const av = a[colIdx]?.value ?? '';
      const bv = b[colIdx]?.value ?? '';
      const an = Number(av);
      const bn = Number(bv);
      const cmp =
        av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn)
          ? an - bn
          : av.localeCompare(bv);
      return ascending ? cmp : -cmp;
    });
    const reindexed = [...header, ...body].map((row, rIdx) =>
      row.map(c => ({...c, rowIndex: rIdx})),
    );
    const nextSheets = workbook.sheets.map((s, idx) =>
      idx === activeSheetIdx ? {...s, rows: reindexed} : s,
    );
    setWorkbook({...workbook, sheets: nextSheets});
    setDirty(true);
  };

  const addWorksheet = () => {
    if (!workbook) return;
    const newSheet = {
      name: `Sheet${workbook.sheets.length + 1}`,
      rows: Array.from({length: 10}, (_, rIdx) =>
        Array.from({length: 6}, (__, cIdx) => ({
          value: '',
          colIndex: cIdx,
          rowIndex: rIdx,
        })),
      ),
      colCount: 6,
      frozenRows: 0,
      frozenCols: 0,
    };
    setWorkbook({...workbook, sheets: [...workbook.sheets, newSheet]});
    setActiveSheetIdx(workbook.sheets.length);
    setDirty(true);
  };

  const columnStats = useMemo(() => {
    if (!activeSheet || !selectedCell) return null;
    const nums = activeSheet.rows
      .map(r => Number(r[selectedCell.colIndex]?.value))
      .filter(n => Number.isFinite(n));
    if (nums.length === 0) return null;
    const sum = nums.reduce((a, b) => a + b, 0);
    return {
      count: nums.length,
      sum: Number(sum.toFixed(2)),
      avg: Number((sum / nums.length).toFixed(2)),
    };
  }, [activeSheet, selectedCell]);

  const saveEditedCopy = async (asXlsx = true) => {
    if (!workbook || !activeSheet) return;
    const baseName = document.name.replace(/\.[^.]+$/, '');
    if (asXlsx) {
      const bytes = buildXlsxBytes(workbook.sheets);
      const created = await createNewDocumentFile(
        `${baseName}_edited.xlsx`,
        bytes,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      upsertDocument(created);
      setDirty(false);
      Alert.alert('Saved XLSX', `Saved edited workbook as "${created.name}".`);
    } else {
      const csv = serializeSheetToCsv(activeSheet);
      const created = await createNewDocumentFile(
        `${baseName}_edited.csv`,
        new TextEncoder().encode(csv),
        'text/csv',
      );
      upsertDocument(created);
      setDirty(false);
      Alert.alert('Saved CSV', `Saved edited sheet as "${created.name}".`);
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
        {activeSheet?.charts?.length ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Toggle embedded charts"
            onPress={() => setShowCharts(v => !v)}
            style={styles.iconBtn}>
            <BarChart3
              size={19}
              color={showCharts ? theme.colors.accentText : theme.colors.text}
            />
          </Pressable>
        ) : null}
        {dirty ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save edited workbook as XLSX"
            onPress={() =>
              Alert.alert('Save Workbook Copy', 'Choose export format:', [
                {text: 'Cancel', style: 'cancel'},
                {text: 'Save XLSX', onPress: () => saveEditedCopy(true)},
                {text: 'Save CSV', onPress: () => saveEditedCopy(false)},
              ])
            }
            style={styles.iconBtn}>
            <Save size={19} color={theme.colors.accentText} />
          </Pressable>
        ) : null}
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
          onPress={() =>
            setZoom(z => Math.max(0.75, Number((z - 0.15).toFixed(2))))
          }
          style={styles.iconBtn}>
          <ZoomOut size={18} color={theme.colors.text} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom in"
          onPress={() =>
            setZoom(z => Math.min(1.5, Number((z + 0.15).toFixed(2))))
          }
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

      {/* Formula, Cell Inspection & Basic Editing Bar */}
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
        {selectedCell ? (
          <>
            <TextInput
              accessibilityLabel="Edit selected cell value"
              value={editDraft}
              onChangeText={setEditDraft}
              onSubmitEditing={applyCellEdit}
              style={[
                styles.editInput,
                {
                  color: theme.colors.text,
                  borderColor: theme.colors.border,
                  backgroundColor: theme.colors.background,
                },
              ]}
            />
            {selectedCell.formula ? (
              <Text
                numberOfLines={1}
                style={[styles.formulaTag, {color: theme.colors.textSecondary}]}>
                {selectedCell.formula}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Apply cell edit"
              onPress={applyCellEdit}
              style={styles.iconBtn}>
              <Check size={17} color={theme.colors.accentText} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sort column ascending"
              onPress={() => sortBySelectedColumn(true)}
              style={styles.sortPill}>
              <Text style={[styles.sortText, {color: theme.colors.text}]}>
                A↓
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sort column descending"
              onPress={() => sortBySelectedColumn(false)}
              style={styles.sortPill}>
              <Text style={[styles.sortText, {color: theme.colors.text}]}>
                Z↑
              </Text>
            </Pressable>
          </>
        ) : (
          <Text
            numberOfLines={1}
            style={[styles.cellFormula, {color: theme.colors.textSecondary}]}>
            Tap any cell to inspect formula (e.g. =SUM(A1:A5)) or edit value
          </Text>
        )}
      </View>

      {columnStats ? (
        <View
          style={[
            styles.statsStrip,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.statsText, {color: theme.colors.accentText}]}>
            Col {colIndexToLetter(selectedCell!.colIndex)}: COUNT{' '}
            {columnStats.count} · SUM {columnStats.sum} · AVG {columnStats.avg}
          </Text>
        </View>
      ) : null}

      {showCharts && activeSheet?.charts?.length ? (
        <ScrollView
          horizontal
          style={[
            styles.chartsStrip,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}
          contentContainerStyle={styles.chartsContent}>
          {activeSheet.charts.map((chart, idx) => {
            const maxVal = Math.max(1, ...chart.values.map(v => Math.abs(v)));
            const barW = Math.max(
              18,
              Math.floor(240 / Math.max(1, chart.values.length)) - 6,
            );
            return (
              <View
                key={idx}
                style={[
                  styles.chartCard,
                  {
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                  },
                ]}>
                <Text style={[styles.chartTitle, {color: theme.colors.text}]}>
                  {chart.title}
                </Text>
                <Svg width={260} height={120}>
                  {chart.values.map((val, bIdx) => {
                    const h = Math.max(4, Math.round((Math.abs(val) / maxVal) * 84));
                    const x = 10 + bIdx * (barW + 6);
                    const y = 96 - h;
                    return (
                      <React.Fragment key={bIdx}>
                        <Rect
                          x={x}
                          y={y}
                          width={barW}
                          height={h}
                          rx={2}
                          fill={theme.colors.accentText}
                        />
                        <SvgText
                          x={x + barW / 2}
                          y={112}
                          fontSize={9}
                          fill={theme.colors.textSecondary}
                          textAnchor="middle">
                          {(chart.categories[bIdx] ?? '').slice(0, 5)}
                        </SvgText>
                      </React.Fragment>
                    );
                  })}
                </Svg>
              </View>
            );
          })}
        </ScrollView>
      ) : null}

      {workbook?.warnings.length ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}>
          <Text style={[styles.bannerText, {color: theme.colors.warning}]}>
            {workbook.warnings[0]}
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
                    onPress={() => handleSelectCell(cell)}
                    style={[
                      styles.cell,
                      {
                        width: colWidth * (cell.colSpan ?? 1),
                        height: rowHeight,
                        borderRightColor: theme.colors.border,
                      },
                    ]}>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.headerCellText,
                        {color: theme.colors.text, fontSize: cellFontSize},
                      ]}>
                      {cell.value}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {/* Virtualized Spreadsheet Rows */}
            <FlatList
              data={dataRows}
              keyExtractor={(row, idx) => String(row[0]?.rowIndex ?? idx)}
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
                    if (cell.hiddenByMerge) {
                      return null;
                    }
                    const isSelected =
                      selectedCell?.rowIndex === cell.rowIndex &&
                      selectedCell?.colIndex === cell.colIndex;
                    const cellBg = isSelected
                      ? theme.colors.accentTint
                      : cell.style?.backgroundColor ?? 'transparent';
                    const cellTextColor = cell.style?.backgroundColor
                      ? '#101114'
                      : cell.style?.textColor &&
                          !(
                            theme.isDark &&
                            cell.style.textColor.toLowerCase() === '#000000'
                          )
                        ? cell.style.textColor
                        : theme.colors.text;

                    return (
                      <Pressable
                        key={cell.colIndex}
                        onPress={() => handleSelectCell(cell)}
                        style={[
                          styles.cell,
                          {
                            width: colWidth * (cell.colSpan ?? 1),
                            height: rowHeight,
                            borderRightColor: theme.colors.border,
                            backgroundColor: cellBg,
                          },
                        ]}>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: cellTextColor,
                            fontSize: cellFontSize,
                            fontWeight: cell.style?.bold ? '700' : '400',
                            fontStyle: cell.style?.italic ? 'italic' : 'normal',
                            textAlign: cell.style?.align ?? 'left',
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add worksheet"
            onPress={addWorksheet}
            style={[styles.sheetTab, {borderColor: theme.colors.border}]}>
            <Text style={[styles.sheetTabText, {color: theme.colors.accentText}]}>
              + Sheet
            </Text>
          </Pressable>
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
    paddingVertical: 6,
    gap: SPACING.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cellRef: {
    ...TYPOGRAPHY.mono,
    fontWeight: '700',
    minWidth: 36,
  },
  editInput: {
    flex: 1,
    minHeight: 34,
    borderWidth: 1,
    borderRadius: RADIUS.xs,
    paddingHorizontal: SPACING.xs,
    ...TYPOGRAPHY.mono,
  },
  formulaTag: {
    ...TYPOGRAPHY.mono,
    maxWidth: 110,
  },
  sortPill: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  sortText: {
    ...TYPOGRAPHY.micro,
  },
  statsStrip: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  statsText: {
    ...TYPOGRAPHY.micro,
  },
  cellFormula: {
    ...TYPOGRAPHY.mono,
    flex: 1,
  },
  chartsStrip: {
    maxHeight: 170,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chartsContent: {
    padding: SPACING.sm,
    gap: SPACING.sm,
  },
  chartCard: {
    padding: SPACING.sm,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  chartTitle: {...TYPOGRAPHY.caption, fontWeight: '600', marginBottom: 4},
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
  headerCellText: {fontWeight: '700'},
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
