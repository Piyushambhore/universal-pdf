import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {ActionButton} from '../components/ActionButton';
import {DocumentRow} from '../components/DocumentRow';
import {createAppTheme} from '../design-system/theme';
import {listAllSupportedFormats} from '../document-engine/registry/formatRegistry';
import type {DocumentRecord} from '../types/document';

// Mock native dependencies that require native runtime in Jest
jest.mock('@op-engineering/op-sqlite', () => ({
  open: () => ({executeSync: () => ({rows: []})}),
}));

describe('Format Registry, Theme & Accessibility', () => {
  test('format capability registry covers all required document formats', () => {
    const ids = new Set(listAllSupportedFormats().map(f => f.id));
    const expected = [
      'pdf',
      'doc',
      'docx',
      'docm',
      'rtf',
      'xls',
      'xlsx',
      'xlsm',
      'csv',
      'tsv',
      'ppt',
      'pptx',
      'pps',
      'ppsx',
      'odt',
      'ods',
      'odp',
      'pages',
      'numbers',
      'key',
      'txt',
      'md',
      'html',
      'htm',
      'xml',
      'json',
      'yaml',
      'log',
      'epub',
      'mobi',
      'fb2',
      'jpeg',
      'jpg',
      'png',
      'webp',
      'gif',
      'bmp',
      'tiff',
      'heic',
      'heif',
      'svg',
      'py',
      'java',
      'c',
      'cpp',
      'js',
      'ts',
      'kt',
      'swift',
      'sql',
      'css',
      'sh',
      'conf',
      'zip',
      'rar',
      '7z',
      'tar',
      'gz',
      'xps',
      'oxps',
      'eml',
      'vcf',
      'ics',
    ];
    for (const fmt of expected) {
      expect(ids.has(fmt as never)).toBe(true);
    }
  });

  test('high contrast theme maximizes text/background contrast', () => {
    const darkHC = createAppTheme(true, true);
    const lightHC = createAppTheme(false, true);
    expect(darkHC.colors.text).toBe('#FFFFFF');
    expect(darkHC.colors.background).toBe('#101114');
    expect(lightHC.colors.text).toBe('#000000');
    expect(lightHC.colors.background).toBe('#F5F5F0');
  });

  test('ActionButton and DocumentRow expose accessible roles, labels, and states', async () => {
    const sampleDoc: DocumentRecord = {
      id: 'd1',
      uri: 'file:///a.pdf',
      localPath: '/a.pdf',
      name: 'Annual_Report.pdf',
      extension: 'pdf',
      formatId: 'pdf',
      category: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 204800,
      sha256: 'abc',
      pageCount: 12,
      lastPage: 4,
      lastOffset: 0,
      isFavourite: true,
      isInVault: false,
      folderId: null,
      thumbnailPath: null,
      importedAt: Date.now(),
      lastOpenedAt: Date.now(),
      updatedAt: Date.now(),
    };

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(
        <>
          <ActionButton label="Open Document" onPress={jest.fn()} />
          <DocumentRow
            document={sampleDoc}
            onPress={jest.fn()}
            onToggleFavourite={jest.fn()}
          />
        </>,
      );
    });

    const buttons = tree.root.findAll(
      node => node.props != null && node.props.accessibilityRole === 'button',
    );
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    expect(buttons[0].props.accessibilityLabel).toBe('Open Document');
  });
});
