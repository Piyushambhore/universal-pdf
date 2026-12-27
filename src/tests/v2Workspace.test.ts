import {PDFDocument} from '@cantoo/pdf-lib';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  buildDocxBytes,
  buildPptxBytes,
  buildXlsxBytes,
} from '../document-engine/converters/ooxmlWriters';
import {
  fillPdfFormFieldValues,
  flattenPdfFormAndAnnotations,
  insertTextOverlayToPdf,
  listPdfFormFieldNames,
  removePdfAnnotations,
  repairRecoverablePdf,
} from '../document-engine/converters/pdfTools';
import {evaluateCellFormula} from '../document-engine/renderers/formulaEngine';
import {parsePptxBytes} from '../document-engine/renderers/presentationParser';
import {
  parseXlsxBytes,
  type SheetCell,
} from '../document-engine/renderers/spreadsheetParser';
import {parseDocxBytes} from '../document-engine/renderers/wordParser';
import {dbRepo} from '../storage/database';
import {useAppStore} from '../state/useAppStore';
import type {DocumentRecord} from '../types/document';
import {uint8ToBase64} from '../utils/base64';

describe('V2 Workspace: Formulas, OOXML Round-trips, PDF Editing & Store', () => {
  test('evaluates spreadsheet formulas safely including ranges and circular refs', () => {
    const rows: SheetCell[][] = [
      [
        {value: '10', colIndex: 0, rowIndex: 0},
        {value: '20', colIndex: 1, rowIndex: 0},
      ],
      [
        {value: '30', colIndex: 0, rowIndex: 1},
        {value: '', formula: 'B1+A2', colIndex: 1, rowIndex: 1},
      ],
      [
        {value: '', formula: 'A3', colIndex: 0, rowIndex: 2},
        {value: '5', colIndex: 1, rowIndex: 2},
      ],
    ];

    expect(evaluateCellFormula('=SUM(A1:B2)', rows)).toBe('110');
    expect(evaluateCellFormula('=AVERAGE(A1,B1,A2)', rows)).toBe('20');
    expect(evaluateCellFormula('=MIN(A1:A2)', rows)).toBe('10');
    expect(evaluateCellFormula('=MAX(A1:A2)', rows)).toBe('30');
    expect(evaluateCellFormula('=COUNT(A1:B2)', rows)).toBe('4');
    expect(evaluateCellFormula('=IF(B1>10, 100, 0)', rows)).toBe('100');
    expect(evaluateCellFormula('=(A1+B1)*2', rows)).toBe('60');
    expect(evaluateCellFormula('=A3+1', rows)).toBe('1');
  });

  test('writes and re-parses DOCX, XLSX, and PPTX cleanly', () => {
    const docxBytes = buildDocxBytes({
      headerText: 'Unfold Header',
      footerText: 'Unfold Footer',
      blocks: [
        {type: 'heading', level: 1, text: 'Quarterly Report'},
        {type: 'paragraph', text: 'Revenue exceeded projections.'},
        {type: 'list_item', listMarker: '•', text: 'Offline rendering'},
        {
          type: 'table',
          rows: [
            ['Region', 'Growth'],
            ['APAC', '24%'],
          ],
        },
      ],
    });
    const parsedDocx = parseDocxBytes(docxBytes);
    expect(parsedDocx.headers).toContain('Unfold Header');
    expect(parsedDocx.footers).toContain('Unfold Footer');
    expect(parsedDocx.plainText).toContain('Quarterly Report');
    expect(parsedDocx.plainText).toContain('APAC');

    const xlsxBytes = buildXlsxBytes([
      {
        name: 'Summary',
        colCount: 2,
        frozenRows: 1,
        frozenCols: 0,
        rows: [
          [
            {value: 'Item', colIndex: 0, rowIndex: 0},
            {value: 'Cost', colIndex: 1, rowIndex: 0},
          ],
          [
            {value: 'Paper', colIndex: 0, rowIndex: 1},
            {value: '42', colIndex: 1, rowIndex: 1},
          ],
          [
            {value: 'Total', colIndex: 0, rowIndex: 2},
            {value: '42', formula: 'SUM(B2:B2)', colIndex: 1, rowIndex: 2},
          ],
        ],
      },
    ]);
    const parsedXlsx = parseXlsxBytes(xlsxBytes);
    expect(parsedXlsx.sheets).toHaveLength(1);
    expect(parsedXlsx.sheets[0].name).toBe('Summary');
    expect(parsedXlsx.sheets[0].rows[1][0].value).toBe('Paper');
    expect(parsedXlsx.sheets[0].rows[2][1].formula).toBe('=SUM(B2:B2)');

    const pptxBytes = buildPptxBytes([
      {
        slideNumber: 1,
        title: 'Launch Deck',
        textBlocks: ['Offline first', 'Zero ads'],
        tables: [],
        imageDataUris: [],
        elements: [],
        aspectRatio: 16 / 9,
        notes: '',
      },
    ]);
    const parsedPptx = parsePptxBytes(pptxBytes);
    expect(parsedPptx.slides).toHaveLength(1);
    expect(parsedPptx.slides[0].title).toBe('Launch Deck');
    expect(parsedPptx.slides[0].textBlocks).toContain('Zero ads');
  });

  test('repairs PDFs, inserts overlays, fills & flattens AcroForms, removes annots', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 600]);
    const form = doc.getForm();
    const field = form.createTextField('applicant_name');
    field.addToPage(page, {x: 40, y: 400, width: 200, height: 30});
    const baseB64 = uint8ToBase64(await doc.save());

    (ReactNativeBlobUtil.fs.readFile as jest.Mock).mockResolvedValue(baseB64);

    const repaired = await repairRecoverablePdf('/mock_v2.pdf');
    expect(repaired.pageCount).toBe(1);

    const overlaid = await insertTextOverlayToPdf(
      '/mock_v2.pdf',
      1,
      'APPROVED',
      0.2,
      0.8,
      14,
    );
    expect((await PDFDocument.load(overlaid)).getPageCount()).toBe(1);

    const fields = await listPdfFormFieldNames('/mock_v2.pdf');
    expect(fields.map(f => f.name)).toContain('applicant_name');

    const filled = await fillPdfFormFieldValues('/mock_v2.pdf', {
      applicant_name: 'Piyush Am',
    });
    const filledDoc = await PDFDocument.load(filled);
    expect(filledDoc.getForm().getTextField('applicant_name').getText()).toBe(
      'Piyush Am',
    );

    const flattened = await flattenPdfFormAndAnnotations('/mock_v2.pdf');
    const flattenedDoc = await PDFDocument.load(flattened);
    expect(flattenedDoc.getForm().getFields()).toHaveLength(0);

    const cleaned = await removePdfAnnotations('/mock_v2.pdf');
    expect((await PDFDocument.load(cleaned)).getPageCount()).toBe(1);
  });

  test('manages Recycle Bin, tags, tabs, and Low-RAM mode in Zustand store', () => {
    const memDocs = new Map<string, DocumentRecord>();
    jest.spyOn(dbRepo, 'upsertDocument').mockImplementation(doc => {
      memDocs.set(doc.id, {...doc});
    });
    jest.spyOn(dbRepo, 'listDocuments').mockImplementation(() =>
      Array.from(memDocs.values()).filter(d => !d.isInVault && !d.deletedAt),
    );
    jest.spyOn(dbRepo, 'listTrashDocuments').mockImplementation(() =>
      Array.from(memDocs.values()).filter(d => !!d.deletedAt),
    );
    jest.spyOn(dbRepo, 'listVaultDocuments').mockImplementation(() =>
      Array.from(memDocs.values()).filter(d => d.isInVault && !d.deletedAt),
    );
    jest.spyOn(dbRepo, 'softDeleteDocument').mockImplementation(id => {
      const d = memDocs.get(id);
      if (d) memDocs.set(id, {...d, deletedAt: Date.now()});
    });
    jest.spyOn(dbRepo, 'restoreDocument').mockImplementation(id => {
      const d = memDocs.get(id);
      if (d) memDocs.set(id, {...d, deletedAt: null});
    });

    const sampleDoc: DocumentRecord = {
      id: 'doc_v2_1',
      uri: 'file:///tmp/sample.pdf',
      localPath: '/tmp/sample.pdf',
      name: 'sample.pdf',
      extension: 'pdf',
      formatId: 'pdf',
      category: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      sha256: 'abc123',
      pageCount: 3,
      lastPage: 1,
      lastOffset: 0,
      isFavourite: false,
      isInVault: false,
      folderId: null,
      thumbnailPath: null,
      importedAt: Date.now(),
      lastOpenedAt: null,
      updatedAt: Date.now(),
      tags: [],
    };

    const store = useAppStore.getState();
    store.upsertDocument(sampleDoc);
    expect(useAppStore.getState().documents.some(d => d.id === sampleDoc.id)).toBe(
      true,
    );

    store.setDocumentTags(sampleDoc.id, ['finance', 'v2']);
    expect(
      useAppStore.getState().documents.find(d => d.id === sampleDoc.id)?.tags,
    ).toEqual(['finance', 'v2']);

    store.openDocumentTab(sampleDoc.id);
    expect(useAppStore.getState().activeTabId).toBe(sampleDoc.id);
    expect(useAppStore.getState().openTabIds).toContain(sampleDoc.id);

    store.closeDocumentTab(sampleDoc.id);
    expect(useAppStore.getState().recentlyClosedIds).toContain(sampleDoc.id);

    store.softDeleteDocument(sampleDoc.id);
    expect(useAppStore.getState().documents.some(d => d.id === sampleDoc.id)).toBe(
      false,
    );
    expect(
      useAppStore.getState().trashDocuments.some(d => d.id === sampleDoc.id),
    ).toBe(true);

    store.restoreDocument(sampleDoc.id);
    expect(useAppStore.getState().documents.some(d => d.id === sampleDoc.id)).toBe(
      true,
    );

    store.setLowMemoryMode(true);
    expect(useAppStore.getState().lowMemoryMode).toBe(true);
    store.setLowMemoryMode(false);
    jest.restoreAllMocks();
  });
});
